import { useQueryClient } from "@tanstack/react-query";
import { Info, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { DraftBanner } from "@/components/shared/DraftBanner";
import { FileDropzone } from "@/components/shared/FileDropzone";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { useConfirmProfile, useParseResume, useUploadProfilePhoto } from "@/features/profile/api";
import { reviewIssues } from "@/features/profile/fields";
import { initials } from "@/features/profile/initials";
import { ProfileForm } from "@/features/profile/ProfileForm";
import { ProfilePhotoPicker } from "@/features/profile/ProfilePhotoPicker";
import { toFormValues } from "@/features/profile/schemas";
import { JobsEditor } from "@/features/employment/JobsEditor";
import { SkillChips } from "@/features/extracted/SkillChips";
import { CaptureCheck } from "@/features/resume/CaptureCheck";
import { useAuth } from "@/hooks/useAuth";
import { useFormDraft } from "@/hooks/useFormDraft";
import { useMe } from "@/hooks/useMe";
import { ApiError } from "@/lib/apiClient";
import { RESUME_UPLOAD } from "@/lib/files";
import { DRAFT_FORMS } from "@/lib/formDrafts";
import { cn } from "@/lib/utils";

export const SETUP_DRAFT_TEXT =
  "You were reviewing your resume in this tab. Restore it to continue where you left off. Your profile photo was not kept; choose it again.";
// Item 87 (owner): one text for "the uploaded resume is gone" (no draft, or its file is gone). Was: "We could not find
// the resume you uploaded. Upload it again to continue."
export const RESUME_NOT_FOUND = "Please upload your resume again.";
export const ALREADY_SAVED = "Your profile is already saved. Please check your details.";
export const CHECK_AGAIN_NOTE = "Your resume was read again. Check your skills and work history: they come from the new file.";

// Item 87: Confirm's answers are told apart by their code (applicant-profile.service.js), never by the message text.
const hasCode = (error, code) => error instanceof ApiError && error.code === code;
// The previous press got no answer (the browser lost the connection) or a 503: it may have saved.
const answerLost = (error) => error instanceof ApiError && (error.status === 0 || error.status === 503);
// The simple fields kept when the resume has to be uploaded again (the address dropdowns follow the new file).
const SIMPLE_FIELDS = ["firstName", "middleName", "lastName", "suffix", "contactNumber", "birthdate", "gender", "heightCm", "addressLine", "educationLevel"];

/** Item 88: an entry of the invalid-fields list takes the applicant there (scrolled to the middle, focused). */
function focusOn(element) {
  element?.scrollIntoView?.({ block: "center" });
  element?.focus({ preventScroll: true });
}

function Step({ number, label, active }) {
  return (
    <li className={cn("flex items-center gap-3 text-body", active ? "font-semibold text-heading" : "text-muted-foreground")}>
      <span
        className={cn(
          "flex size-8 items-center justify-center rounded-full font-heading text-body font-bold",
          active ? "bg-primary text-primary-foreground ring-4 ring-primary-soft" : "bg-surface-subtle text-muted-foreground",
        )}
      >
        {number}
      </span>
      {label}
    </li>
  );
}

/**
 * First-time setup (APP_FLOW §3.1): upload resume → check your file (decision 43, p2: the Capture check) → review the
 * auto-filled profile → Confirm profile. Decision 43: the resume may be a PDF, Word (DOCX), JPG or PNG.
 * Nothing is saved as the applicant's profile until Confirm (FR-PROF-04). Decision 48: the chosen profile photo is
 * previewed here and uploaded right after Confirm succeeds (the profile must exist first); if that upload fails, the
 * profile is still saved and the applicant is told to add the photo on My Profile.
 * Decision 66: the review step is the place to correct the skills (chips) and the work history (JobsEditor); after
 * Confirm they change only with a new resume (Replace resume has the same review).
 * Item 88: Confirm also checks the skills and the jobs in the browser (the API's rules, fields.js checkReview), so one
 * press lists every field to fix at the bottom ("Skill 3", "Work history 2: Start month", then the profile fields),
 * together with what the API's 400 still says (`sent` = the jobs and skills that went with that confirm).
 * Item 87: a failed Confirm keeps the form as typed and shows the API's message; nothing is sent again by itself.
 * PROFILE_EXISTS → My Profile with "check your details"; UPLOAD_AGAIN → the upload step, the typed simple fields kept.
 */
export default function Setup() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const { data: me } = useMe();
  const parse = useParseResume();
  const confirm = useConfirmProfile();
  const uploadPhoto = useUploadProfilePhoto();
  const [parsed, setParsed] = useState(null);
  const [checked, setChecked] = useState(false); // decision 43: the Capture check was passed
  const [skills, setSkills] = useState(null); // decision 44: the chips as the applicant corrected them (null = as read)
  const [jobs, setJobs] = useState(null); // decision 66: the jobs as the applicant reviewed them (null = as read)
  const [photo, setPhoto] = useState(null); // the prepared photo (Blob) or null
  const [sent, setSent] = useState(null); // item 88: { jobs, skills } of the last confirm (its 400 names them)
  const jobsEditor = useRef(null);
  const profile = parsed?.profile ?? null; // filled from the resume only (decision 42 owner change 2: no sign-up pre-fill)
  const reviewing = Boolean(parsed) && (checked || !parsed.capture); // an older API answer has no capture: straight to review

  // Item 72: the parse answer and the review are kept in this tab, so a reload can return to the Capture check or the
  // review (Restore draft?). Never the file or the photo. Restoring saves nothing: only Confirm writes (rule 5).
  const draft = useFormDraft(DRAFT_FORMS.setup, "profile");
  const [restoredValues, setRestoredValues] = useState(null); // the ProfileForm values of a restored draft
  const [notice, setNotice] = useState(""); // shown on the upload step (the uploaded resume was not found)
  const [checkAgain, setCheckAgain] = useState(false); // item 87: the review after an "upload again" shows CHECK_AGAIN_NOTE
  const profileValues = useRef(null);
  const typedBeforeUpload = useRef(null); // item 87: the simple fields the applicant typed, re-applied after the new parse
  const lastPressLost = useRef(false); // item 87: the previous Confirm ended in 503 / no answer (it may have saved)
  const keep = draft.save;
  const draftData = useCallback(
    () => (parsed ? { parsed, checked, skills, jobs, profile: profileValues.current } : null),
    [parsed, checked, skills, jobs],
  );
  useEffect(() => keep(draftData), [keep, draftData]);
  const profileChanged = useCallback(
    (values) => {
      profileValues.current = values;
      keep(draftData);
    },
    [keep, draftData],
  );

  function restoreDraft() {
    const data = draft.restore();
    profileValues.current = data.profile ?? null;
    setRestoredValues(data.profile ?? null);
    setParsed(data.parsed ?? null);
    setChecked(Boolean(data.checked));
    setSkills(data.skills ?? null);
    setJobs(data.jobs ?? null);
  }

  function startOver() {
    setParsed(null);
    setChecked(false);
    setSkills(null);
    setJobs(null);
    setPhoto(null);
    setSent(null);
    setRestoredValues(null);
    setNotice("");
    setCheckAgain(false);
    profileValues.current = null;
    typedBeforeUpload.current = null;
    lastPressLost.current = false;
    parse.reset();
    confirm.reset();
  }

  /** Item 87: the simple fields whose value differs from what the resume filled in (typed by the applicant), or null. */
  function typedFields() {
    const values = profileValues.current;
    if (!values) return null;
    const autoFilled = toFormValues(profile ?? {});
    const typed = Object.fromEntries(
      SIMPLE_FIELDS.filter((name) => values[name] !== undefined && String(values[name]) !== autoFilled[name]).map((name) => [name, values[name]]),
    );
    return Object.keys(typed).length > 0 ? typed : null;
  }

  function upload(file) {
    setNotice("");
    parse.mutate(file, {
      onSuccess: (result) => {
        draft.discard(); // an older draft described the resume this upload replaced
        // item 87: after "upload again", what the applicant typed wins over the new file's auto-fill
        const typed = typedBeforeUpload.current;
        typedBeforeUpload.current = null;
        setRestoredValues(typed ? { ...toFormValues(result.profile ?? {}), ...typed } : null);
        profileValues.current = null;
        setParsed(result);
      },
    });
  }

  /** The profile is saved: the header and the guards learn it, the photo goes up (if asked), then My Profile. */
  async function finishSaved({ message, withPhoto, kind = "success" }) {
    draft.clear(); // item 72
    queryClient.setQueryData(["me", session.user.id], (current) => ({ ...current, hasProfile: true }));
    toast[kind](message);
    if (photo && withPhoto) {
      try {
        await uploadPhoto.mutateAsync(photo);
      } catch {
        toast.warning("Your profile is saved, but the photo was not uploaded. Add it on My Profile.");
      }
    }
    navigate("/applicant", { replace: true });
  }

  function handleConfirm(values) {
    // decision 44: the reviewed chips go with the profile (v1 of the applicant's data); decision 66: so do the reviewed
    // jobs. An older parse answer has neither, and then none is sent.
    const reviewedSkills = skills ?? parsed?.skills;
    const reviewedJobs = jobs ?? parsed?.jobs;
    const body = { ...values, ...(reviewedSkills ? { skills: reviewedSkills } : {}), ...(reviewedJobs ? { jobs: reviewedJobs } : {}) };
    setSent({ jobs: reviewedJobs, skills: reviewedSkills });
    confirm.mutate(body, {
      onError: (error) => {
        const previousLost = lastPressLost.current;
        lastPressLost.current = answerLost(error);
        // Item 87: the profile is already saved (another tab, or this press's earlier answer was lost). It may differ
        // from this form, so My Profile opens with "check your details"; the photo only when the last press got no answer.
        if (hasCode(error, "PROFILE_EXISTS")) {
          finishSaved({ message: ALREADY_SAVED, withPhoto: previousLost, kind: "info" });
          return;
        }
        // Item 72 / item 87: the uploaded resume is gone (no draft, its file is gone, or another tab replaced it).
        // Back to the upload step; the simple fields typed so far come back after the new parse.
        if (!hasCode(error, "UPLOAD_AGAIN")) return;
        const typed = typedFields();
        draft.clear();
        startOver();
        typedBeforeUpload.current = typed;
        setCheckAgain(true);
        setNotice(RESUME_NOT_FOUND);
      },
      onSuccess: () => finishSaved({ message: "Profile confirmed", withPhoto: true }),
    });
  }

  // item 88: the skills and work history entries of the invalid-fields list (the browser's check + the last 400)
  const serverIssues = confirm.error?.status === 400 ? confirm.error.details : undefined;
  const extraIssues = reviewing
    ? reviewIssues({ details: serverIssues, sent, jobs: jobs ?? parsed.jobs, skills: skills ?? parsed.skills }).map((issue) => ({
        ...issue,
        onSelect: () => goTo(issue),
      }))
    : [];

  function goTo(issue) {
    if (issue.kind === "job") return jobsEditor.current?.edit(issue.index, issue.field);
    if (issue.kind === "skill") {
      // SkillChips' list (SkillGrid: a plain <ul aria-label="Skills">, no role attribute), one li per chip in order
      const chip = document.querySelectorAll('[aria-labelledby="setup-skills-title"] ul[aria-label="Skills"] > li')[issue.index];
      return focusOn(chip?.querySelector("button") ?? document.getElementById("setup-skills-title"));
    }
    focusOn(document.getElementById(issue.kind === "jobs" ? "setup-jobs-title" : "setup-skills-title"));
  }

  return (
    <div>
      <PageHeader
        title="Set up your profile"
        description="Upload your resume to get started."
      />
      {draft.saved && <DraftBanner className="mb-6" description={SETUP_DRAFT_TEXT} onRestore={restoreDraft} onDiscard={draft.discard} />}
      <ol className="mb-6 flex flex-wrap gap-6" aria-label="Setup steps">
        <Step number={1} label="Upload resume" active={!parsed} />
        <Step number={2} label="Check your file" active={Boolean(parsed) && !reviewing} />
        <Step number={3} label="Review your profile" active={reviewing} />
      </ol>

      <section className="rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
        {!parsed ? (
          <FileDropzone
            {...RESUME_UPLOAD}
            title="Upload your resume"
            description="Your resume in English. A scan or a phone photo works too."
            busy={parse.isPending}
            busyText="Reading your resume…"
            error={parse.error?.message ?? (notice || undefined)}
            onFile={upload}
          />
        ) : !reviewing ? (
          <CaptureCheck capture={parsed.capture} onReplace={startOver} onContinue={() => setChecked(true)} />
        ) : (
          <>
            <div className="mb-6">
              <ProfilePhotoPicker
                initials={initials(profile.firstName, profile.lastName)}
                onChange={setPhoto}
                disabled={confirm.isPending || uploadPhoto.isPending}
              />
            </div>
            <p className="mb-4 text-body text-muted-foreground">Check your profile and fill in any missing fields.</p>
            {checkAgain && (
              // item 87: after "Please upload your resume again": the typed fields were kept, skills and jobs are new
              <p role="note" className="mb-6 flex gap-2 rounded-md bg-info-soft px-3 py-2 text-body text-info">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {CHECK_AGAIN_NOTE}
              </p>
            )}
            {parsed.warnings.length > 0 && (
              <div className="mb-6 flex gap-2 rounded-md bg-warning-soft px-3 py-2 text-body text-warning">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <ul>
                  {parsed.warnings.map((warning) => (
                    <li key={warning}>Note: {warning}.</li>
                  ))}
                </ul>
              </div>
            )}
            {parsed.skills && (
              // decision 44 (p2): the skills VERA read, as chips the applicant corrects before confirming
              <section aria-labelledby="setup-skills-title" className="mb-6 flex flex-col gap-3">
                <h2 id="setup-skills-title" tabIndex={-1} className="font-heading text-card-title font-bold text-heading outline-none">
                  Skills
                </h2>
                <p className="text-body-sm text-muted-foreground">Remove what is wrong and add what is missing.</p>
                <SkillChips
                  skills={skills ?? parsed.skills}
                  onChange={setSkills}
                  lowConfidenceWords={(parsed.capture?.ocr?.lowConfidenceWords ?? []).map((w) => w.text)}
                  disabled={confirm.isPending}
                />
              </section>
            )}
            {parsed.jobs && (
              // decision 66: the jobs VERA read, reviewed here; after Confirm they change only with a new resume
              <section aria-labelledby="setup-jobs-title" className="mb-6 flex flex-col gap-3">
                <h2 id="setup-jobs-title" tabIndex={-1} className="font-heading text-card-title font-bold text-heading outline-none">
                  Work history
                </h2>
                <p className="text-body-sm text-muted-foreground">
                  Fix what we read wrong, add a missing job or remove one. After you confirm, your jobs change only when you upload
                  a new resume; the reason for leaving can be added now or later on My Profile.
                </p>
                <JobsEditor ref={jobsEditor} jobs={jobs ?? parsed.jobs} onChange={setJobs} disabled={confirm.isPending} />
              </section>
            )}
            <ProfileForm
              profile={profile}
              restoredValues={restoredValues}
              onValuesChange={profileChanged}
              email={me?.email}
              onSubmit={handleConfirm}
              submitting={confirm.isPending || uploadPhoto.isPending}
              serverError={confirm.error?.message}
              serverIssues={serverIssues}
              extraIssues={extraIssues}
              secondaryAction={
                <Button type="button" variant="secondary" onClick={startOver} disabled={confirm.isPending}>
                  Upload a different resume
                </Button>
              }
            />
          </>
        )}
      </section>
    </div>
  );
}
