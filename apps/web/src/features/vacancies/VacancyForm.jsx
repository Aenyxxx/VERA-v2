import { zodResolver } from "@hookform/resolvers/zod";
import {
  CLIENT_APPROVAL_STATUS as CA,
  EDUCATION_LEVEL_LABELS,
  EDUCATION_LEVELS,
  EMPLOYMENT_TYPES,
  GENDER_REQUIREMENT,
  WAITING_FOR_CLIENT_APPROVAL,
} from "@vera/shared";
import {
  BookmarkPlus,
  BriefcaseBusiness,
  FileText,
  GraduationCap,
  History,
  ListChecks,
  Loader2,
  Lock,
  Scale,
  ShieldAlert,
  SlidersHorizontal,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { useConfirmedSubmit } from "@/components/shared/useConfirmedSubmit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { VacancyReapplySection } from "@/features/reapply/VacancyReapplySection";
import { useSaveTemplate } from "@/features/templates/api";
import { sameValues } from "@/hooks/useFormDraft";
import { ApiError } from "@/lib/apiClient";
import { cn } from "@/lib/utils";

import {
  POSTING_FIELDS,
  publishedFormSchema,
  startValues,
  toFormValues,
  toPayload,
  toTemplateBody,
  vacancyFormSchema,
  weightTotal,
} from "./schemas";
import { DeploymentCities } from "./DeploymentCities";
import { SkillList, SkillPicker } from "./SkillPicker";

const GENDER_LABELS = { any: "Any", male: "Male only", female: "Female only" };

function Field({ id, label, hint, error, className, children }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <FieldError id={`${id}-error`} message={error} /> : hint && <p className="text-body-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

// Section card (design 07): white card with a soft blue icon disc next to the heading.
function Section({ title, icon: Icon, description, locked, children, className }) {
  return (
    <fieldset disabled={locked} className="flex min-w-0 flex-col gap-5 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
      <legend className="sr-only">{title}</legend>
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary" aria-hidden="true">
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 pt-1.5">
          <h2 className="flex items-center gap-2 font-heading text-card-title font-bold text-heading">
            {title}
            {locked && <Lock className="size-4 text-muted-foreground" aria-label="Locked after publishing" />}
          </h2>
          {description && <p className="mt-1 text-body-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      <div className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", className)}>{children}</div>
    </fieldset>
  );
}

/**
 * Vacancy form (FR-VAC-01; UI_GUIDELINES §6 groups). mode:
 * - "new" / "draft": everything editable; Save draft or Save and publish (needs weights = 100%).
 * - "published": only posting text and a higher application cap (PRD FR-VAC-03); other groups are locked.
 * `rubric` = GET /api/admin/competencies (sections with items); weights are per section (S9b).
 * onSubmit(payload, { publish, sendForApproval }) must return a promise; API field errors are shown next to their fields.
 * Decision 49: Save and publish, Save and send for approval and (published) Save changes ask first; Save draft saves at
 * once (answer A30). Decision 68: a company that requires client approval gets Save and send for approval in place of
 * Save and publish until this draft is approved; Save as a new template is enabled only when a template can be saved.
 * Decision 51: `jobRoles` = the active job roles (required on every vacancy); a new vacancy starts from `start` (a
 * template or a past posting chosen on New vacancy; never a company or slots) and sends `createdFromTemplateId`.
 * "Save as a new template" (new and draft) saves the form's role, posting text, experience, education, weights and
 * skills as a template; never the company or slots.
 * Item 72 (new and draft only): `onDraftChange(getData)` is called on every change; getData() = { values, skills,
 * createdFromTemplateId } or null when the form is back to its saved / start values. `restored` (a draft's data, the
 * parent remounts the form with it) fills the fields over the saved values, which stay the baseline (changed fields
 * are dirty, so the cap and endorsement count keep the restored numbers).
 */
export function VacancyForm({
  mode,
  vacancy,
  defaults,
  rubric,
  companies,
  jobRoles = [],
  start,
  createdFromTemplateId,
  onSubmit,
  restored = null,
  onDraftChange,
}) {
  const published = mode === "published";
  const [formError, setFormError] = useState("");
  const [sending, setSending] = useState(false); // a confirmed save runs outside handleSubmit's isSubmitting
  const [askedSend, setAskedSend] = useState(false); // the open confirm is Save and send for approval (kept while it closes)
  const [templateName, setTemplateName] = useState(null); // the "Save as a new template" dialog's name, null = closed
  const [templateError, setTemplateError] = useState("");
  const saveTemplate = useSaveTemplate();
  const [baseline] = useState(() => (vacancy ? toFormValues(vacancy) : startValues(defaults, start)));
  const chosenSkills = useRef([]); // item 72: the chosen skills with names (SkillPicker), for the draft
  const rememberSkills = useCallback((skills) => {
    chosenSkills.current = skills;
  }, []);

  const {
    register,
    handleSubmit,
    control,
    getValues,
    setValue,
    setError,
    getFieldState,
    reset,
    subscribe,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(published ? publishedFormSchema(vacancy.applicationCap) : vacancyFormSchema),
    defaultValues: baseline,
  });

  // Item 72: a restored draft fills the fields; the saved / start values stay the defaults (dirty = changed).
  useEffect(() => {
    if (restored) reset(restored.values, { keepDefaultValues: true });
  }, [restored, reset]);

  // Item 72: every change hands the parent a getter; the draft is read when it is written (after the delay).
  useEffect(() => {
    if (!onDraftChange) return undefined;
    const getData = () => {
      const values = getValues();
      if (sameValues(values, baseline)) return null;
      return { values, skills: chosenSkills.current, createdFromTemplateId: createdFromTemplateId ?? null };
    };
    return subscribe({ formState: { values: true }, callback: () => onDraftChange(getData) });
  }, [onDraftChange, subscribe, getValues, baseline, createdFromTemplateId]);

  const slots = useWatch({ control, name: "slotsNeeded" });
  const companyId = useWatch({ control, name: "companyId" });
  // Decision 67: no Deployment location input (the API writes it from the cities; DeploymentCities previews it). An
  // employment type saved before the fixed list starts empty and is named here, so HR picks one on the next save.
  const oldEmploymentType =
    vacancy?.employmentType && !EMPLOYMENT_TYPES.includes(vacancy.employmentType) ? vacancy.employmentType : null;
  const weights = useWatch({ control, name: "weights" });
  const total = weightTotal(weights);
  const jobRoleId = useWatch({ control, name: "jobRoleId" });
  const skillIds = useWatch({ control, name: "skillIds" });

  // Decision 59: a company that requires client approval cannot publish unless this draft, with its saved company, is
  // approved. Decision 68: for such a company the form offers Save and send for approval instead of Save and publish
  // (disabled while the client already has it). A pending or approved draft warns that changing what the client sees
  // takes it back; a draft that was ever sent keeps its company.
  const approval = vacancy?.clientApproval;
  const chosenCompany = companies.find((c) => c.companyId === companyId);
  const approvedHere = approval?.status === CA.APPROVED && companyId === vacancy?.companyId;
  const sendsForApproval = !published && Boolean(chosenCompany?.requiresClientApproval) && !approvedHere;
  const sendBlocked = sendsForApproval && approval?.status === CA.PENDING ? WAITING_FOR_CLIENT_APPROVAL : null;
  const approvalWatched = !published && (approval?.status === CA.PENDING || approval?.status === CA.APPROVED);
  const companySent = !published && Boolean(approval?.sent);

  // Decision 68: a template needs an active job role, at least one skill and weights totalling 100% (what the template
  // API checks), so the button is enabled only then; it follows the form as HR edits it.
  const templateReady =
    jobRoles.some((r) => r.jobRoleId === jobRoleId) && (skillIds ?? []).length > 0 && total === 100;

  // New vacancy: cap follows slots × capMultiplier and the endorsement count follows slots until HR edits them (BR-02/03).
  useEffect(() => {
    if (mode !== "new") return;
    const n = Number(slots);
    if (!Number.isInteger(n) || n < 1) return;
    if (!getFieldState("applicationCap").isDirty) setValue("applicationCap", String(n * defaults.capMultiplier));
    if (!getFieldState("endorsementCount").isDirty) setValue("endorsementCount", String(n));
  }, [mode, slots, defaults, getFieldState, setValue]);

  const field = (name) => ({
    id: name,
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
    ...register(name),
  });
  const error = (name) => errors[name]?.message;

  async function send(values, { publish, sendForApproval }) {
    setFormError("");
    setSending(true);
    const payload = published
      ? Object.fromEntries([...POSTING_FIELDS, "applicationCap"].map((key) => [key, values[key]]))
      : { ...toPayload(values), ...(mode === "new" && createdFromTemplateId ? { createdFromTemplateId } : {}) };
    try {
      await onSubmit(payload, { publish, sendForApproval });
    } catch (err) {
      const details = err instanceof ApiError && Array.isArray(err.details) ? err.details : [];
      // decision 47: cityCodes (or cityCodes.0) belongs to the cities picker
      const fieldOf = (path) => (path.startsWith("cityCodes") ? "cities" : path.startsWith("reapply") ? "reapply" : path); // 47, 52
      const known = details.filter((d) => d.path && d.path !== "sectionWeights");
      known.forEach((d) => setError(fieldOf(d.path), { message: d.message }));
      const weightIssue = details.find((d) => d.path === "sectionWeights");
      if (weightIssue) setError("weights", { message: weightIssue.message });
      if (known.length === 0 && !weightIssue) setFormError(err.message);
    } finally {
      setSending(false);
    }
  }
  const confirm = useConfirmedSubmit(({ values, publish, sendForApproval }) => send(values, { publish, sendForApproval }));

  // The clicked button (the form submitter's value: save, publish or send) says what to do. Decision 49: publishing,
  // sending for approval (decision 68) and saving a published vacancy ask first; Save draft does not (answer A30).
  async function submit(values, event) {
    const action = event?.nativeEvent?.submitter?.value;
    const publish = action === "publish";
    const sendForApproval = action === "send";
    if (published || publish || sendForApproval) {
      setAskedSend(sendForApproval);
      confirm.ask({ values, publish, sendForApproval });
      return;
    }
    await send(values, { publish: false, sendForApproval: false });
  }
  const busy = isSubmitting || sending;
  const jobTitle = confirm.values?.values.jobTitle?.trim() || "this vacancy";
  const confirmCompany = companies.find((c) => c.companyId === confirm.values?.values.companyId)?.companyName ?? "the client";

  // The roles offered: the active ones, plus the vacancy's own role if it was deactivated later (kept, decision 51).
  const roleOptions =
    vacancy?.jobRoleId && !jobRoles.some((r) => r.jobRoleId === vacancy.jobRoleId)
      ? [...jobRoles, { jobRoleId: vacancy.jobRoleId, name: `${vacancy.jobRoleName} (inactive)` }]
      : jobRoles;

  function saveAsTemplate() {
    setTemplateError("");
    saveTemplate.mutate(toTemplateBody(getValues(), templateName), {
      onSuccess: (template) => {
        toast.success(`Template "${template.name}" saved`);
        setTemplateName(null);
      },
      onError: (err) => {
        const details = err instanceof ApiError && Array.isArray(err.details) ? err.details : [];
        setTemplateError(details.length > 0 ? details.map((d) => d.message).join(" ") : err.message);
      },
    });
  }

  const totalTone = total === 100 ? "bg-success-soft text-success" : total === 0 ? "bg-surface-subtle text-muted-foreground" : "bg-error-soft text-error";

  return (
    <>
      <form noValidate onSubmit={handleSubmit(submit)} className="flex flex-col gap-6">
        {published && (
          <p className="flex gap-2 rounded-xl bg-info-soft px-4 py-3 text-body text-info ring-1 ring-info/15">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            This vacancy is published. Only the posting text and a higher application cap can change, so every applicant is
            screened and scored by the same rules.
          </p>
        )}

        {approvalWatched && (
          <p role="note" className="flex gap-2 rounded-xl bg-warning-soft px-4 py-3 text-body text-warning ring-1 ring-warning/15">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Changing what the client sees takes this vacancy back; send it again for approval.
          </p>
        )}

        <Section title="Company & position" icon={BriefcaseBusiness}>
          <Field
            id="companyId"
            label="Company"
            error={error("companyId")}
            hint={companySent ? "Sent to this client already. Start a new vacancy for another client." : undefined}
          >
            <select className={SELECT_CLASS} disabled={published || companySent} {...field("companyId")}>
              <option value="">Select a company</option>
              {companies.map((c) => (
                <option key={c.companyId} value={c.companyId}>
                  {c.companyName}
                </option>
              ))}
            </select>
          </Field>
          <Field
            id="jobRoleId"
            label="Job role"
            error={error("jobRoleId")}
            hint="Groups this job for templates, the applicants' Job role filter and reports. The job posting shows the Job title."
          >
            <select className={SELECT_CLASS} disabled={published} {...field("jobRoleId")}>
              <option value="">Select a job role</option>
              {roleOptions.map((r) => (
                <option key={r.jobRoleId} value={r.jobRoleId}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          <Field id="jobTitle" label="Job title" error={error("jobTitle")}>
            <Input {...field("jobTitle")} />
          </Field>
          <Field
            id="employmentType"
            label="Employment type"
            error={error("employmentType")}
            hint={oldEmploymentType ? `Saved as "${oldEmploymentType}", which is not on the list. Choose an employment type.` : undefined}
          >
            <select className={SELECT_CLASS} {...field("employmentType")}>
              <option value="">Select an employment type</option>
              {EMPLOYMENT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </Field>
        </Section>

        <Section title="Job description" icon={FileText} className="sm:grid-cols-1 lg:grid-cols-2">
          <Field id="jobDescription" label="Description" error={error("jobDescription")}>
            <Textarea {...field("jobDescription")} />
          </Field>
          <Field id="keyResponsibilities" label="Key responsibilities" hint="One per line." error={error("keyResponsibilities")}>
            <Textarea {...field("keyResponsibilities")} />
          </Field>
        </Section>

        <Section title="Requirements" icon={ListChecks} locked={published} className="sm:grid-cols-1 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-3 lg:col-span-2">
            {vacancy && !vacancy.skillsLinked && vacancy.requiredSkills && (
              // decision 50 Part A: a vacancy made before the skills bank keeps its typed text until it is edited
              <div role="status" className="flex flex-col gap-1 rounded-md bg-warning-soft px-3 py-2 text-body text-warning">
                <p>
                  <Badge variant="secondary" className="mr-2">
                    Not linked to the bank
                  </Badge>
                  {published
                    ? "This vacancy was made before the skills bank; its typed skills are used for matching."
                    : "This vacancy was made before the skills bank. Choose its skills from the bank before saving."}
                </p>
                {!published && <p className="whitespace-pre-line text-heading">Typed skills: {vacancy.requiredSkills}</p>}
              </div>
            )}
            {published ? (
              <>
                <Label>Required skills</Label>
                <SkillList skills={vacancy.skills ?? []} text={vacancy.requiredSkills} />
              </>
            ) : (
              <SkillPicker
                control={control}
                initialSkills={[...(vacancy?.skills ?? start?.skills ?? []), ...(restored?.skills ?? [])]}
                onChosenSkills={rememberSkills}
              />
            )}
          </div>
          <Field id="experienceRequirement" label="Experience requirement (optional)" error={error("experienceRequirement")}>
            <Textarea {...field("experienceRequirement")} />
          </Field>
        </Section>

        <Section title="Qualifications (prescreen)" icon={GraduationCap} locked={published} className="lg:grid-cols-3">
          <Field id="minAge" label="Minimum age (optional)" error={error("minAge")}>
            <Input type="number" min="15" step="1" {...field("minAge")} />
          </Field>
          <Field id="maxAge" label="Maximum age (optional)" error={error("maxAge")}>
            <Input type="number" min="15" step="1" {...field("maxAge")} />
          </Field>
          <Field id="genderRequirement" label="Gender" error={error("genderRequirement")}>
            <select className={SELECT_CLASS} {...field("genderRequirement")}>
              {Object.values(GENDER_REQUIREMENT).map((g) => (
                <option key={g} value={g}>
                  {GENDER_LABELS[g]}
                </option>
              ))}
            </select>
          </Field>
          <Field id="minEducationLevel" label="Minimum education (optional)" error={error("minEducationLevel")}>
            <select className={SELECT_CLASS} {...field("minEducationLevel")}>
              <option value="">Any</option>
              {EDUCATION_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {EDUCATION_LEVEL_LABELS[level]}
                </option>
              ))}
            </select>
          </Field>
          <Field id="minHeightCm" label="Minimum height in cm (optional)" error={error("minHeightCm")}>
            <Input type="number" min="100" max="250" step="0.1" {...field("minHeightCm")} />
          </Field>
          <div className="sm:col-span-2 lg:col-span-3">
            {published ? (
              <div className="flex flex-col gap-1.5">
                <Label>Deployment cities</Label>
                <p className="text-body text-heading">
                  {(vacancy.cities ?? []).length > 0
                    ? vacancy.cities.map((c) => `${c.cityName}, ${c.provinceName}`).join(" · ")
                    : "Any location"}
                </p>
              </div>
            ) : (
              <DeploymentCities control={control} />
            )}
          </div>
        </Section>

        <Section title="Selection Settings" icon={SlidersHorizontal} className="lg:grid-cols-3">
          <fieldset disabled={published} className="contents">
            <Field id="slotsNeeded" label="Slots needed" error={error("slotsNeeded")}>
              <Input type="number" min="1" step="1" {...field("slotsNeeded")} />
            </Field>
          </fieldset>
          <Field
            id="applicationCap"
            label="Application cap"
            hint={published ? `Can only be raised (now ${vacancy.applicationCap}).` : undefined}
            error={error("applicationCap")}
          >
            <Input type="number" min="1" step="1" {...field("applicationCap")} />
          </Field>
          <fieldset disabled={published} className="contents">
            <Field id="endorsementCount" label="Endorsement count" hint="At least the number of slots." error={error("endorsementCount")}>
              <Input type="number" min="1" step="1" {...field("endorsementCount")} />
            </Field>
            <Field id="matchingThreshold" label="Matching threshold (%)" error={error("matchingThreshold")}>
              <Input type="number" min="0" max="100" step="0.01" {...field("matchingThreshold")} />
            </Field>
            <Field id="passingScore" label="Passing score (%)" hint="Final score needed to pass." error={error("passingScore")}>
              <Input type="number" min="0" max="100" step="0.01" {...field("passingScore")} />
            </Field>
          </fieldset>
        </Section>

        <Section
          title="Reapply rule"
          icon={History}
          description="How long an applicant who applied to this client before waits to apply again."
          locked={published}
          className="sm:grid-cols-1"
        >
          <VacancyReapplySection control={control} companyId={companyId} published={published} vacancy={vacancy} />
        </Section>

        <Section
          title="Competency weights"
          icon={Scale}
          description="Set how much each section counts. Weights must total 100%."
          locked={published}
          className="sm:grid-cols-1"
        >
          <ul className="flex flex-col gap-2">
            {rubric.map((section) => {
              const name = `weights.${section.sectionCode}`;
              const weightError = errors.weights?.[section.sectionCode]?.message;
              return (
                <li key={section.sectionCode} className="flex flex-col gap-2 rounded-lg bg-surface-blue px-4 py-3 ring-1 ring-border/80">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Label htmlFor={name} className="font-semibold text-heading">
                      {section.sectionCode}. {section.sectionName}
                    </Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id={name}
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        placeholder="0"
                        className="w-24 text-right tabular"
                        aria-invalid={Boolean(weightError)}
                        {...register(name)}
                      />
                      <span className="text-body text-muted-foreground">%</span>
                    </div>
                  </div>
                  <p className="text-body-sm text-muted-foreground">{section.items.map((item) => item.competencyName).join(" · ")}</p>
                  {weightError && <FieldError id={`${name}-error`} message={weightError} />}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <span className="text-body-sm text-muted-foreground">An empty section counts as 0%.</span>
            <Badge className={cn("px-3 py-1 font-heading text-body font-bold tabular", totalTone)} role="status" aria-label={`Total ${total}%`}>
              Total {total}%
            </Badge>
          </div>
          <FieldError id="weights-error" message={errors.weights?.message} />
        </Section>

        {formError && (
          <p role="alert" className="rounded-lg bg-error-soft px-4 py-3 text-body text-error">
            {formError}
          </p>
        )}

        {/* Decision 68: each disabled reason sits right under its button (phones: one column, the main action on top). */}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-end">
          {published ? (
            <Button type="submit" value="save" disabled={busy}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              Save changes
            </Button>
          ) : (
            <>
              <div className="flex flex-col gap-1 sm:mr-auto sm:items-start">
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy || !templateReady}
                  aria-describedby={templateReady ? undefined : "save-template-blocked"}
                  onClick={() => {
                    setTemplateError("");
                    setTemplateName("");
                  }}
                >
                  <BookmarkPlus aria-hidden="true" />
                  Save as a new template
                </Button>
                {!templateReady && (
                  <p id="save-template-blocked" className="text-body-sm text-muted-foreground sm:max-w-72">
                    A template needs an active job role, at least one skill and weights that total 100%.
                  </p>
                )}
              </div>
              <Button type="submit" value="save" variant="secondary" disabled={busy}>
                Save draft
              </Button>
              {sendsForApproval ? (
                <div className="flex flex-col gap-1 sm:items-end">
                  <Button
                    type="submit"
                    value="send"
                    disabled={busy || Boolean(sendBlocked)}
                    aria-describedby={sendBlocked ? "save-send-blocked" : undefined}
                  >
                    {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                    Save and send for approval
                  </Button>
                  {sendBlocked && (
                    <p id="save-send-blocked" className="text-body-sm font-medium text-warning sm:max-w-72 sm:text-right">
                      {sendBlocked}
                    </p>
                  )}
                </div>
              ) : (
                <Button type="submit" value="publish" disabled={busy || total !== 100}>
                  {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                  Save and publish
                </Button>
              )}
            </>
          )}
        </div>
      </form>
      {published ? (
        <ConfirmDialog
          {...confirm.confirmProps}
          title={`Save the changes to ${jobTitle}?`}
          description="Applicants see the new posting text right away. The requirements, prescreen and scoring settings stay as published."
          confirmLabel="Save changes"
        />
      ) : askedSend ? (
        <ConfirmDialog
          {...confirm.confirmProps}
          title={`Send ${jobTitle} to ${confirmCompany} for approval?`}
          description={`The vacancy is saved as a draft and sent to ${confirmCompany}. The client sees the job details (no applicants or settings) and approves it or asks for changes. You can publish it only after ${confirmCompany} approves it.`}
          confirmLabel="Save and send for approval"
        />
      ) : (
        <ConfirmDialog
          {...confirm.confirmProps}
          title={`Publish ${jobTitle}?`}
          description="The vacancy is saved and published: applicants can see it and apply, and VERA invites fitting applicants from the applicant pool. After publishing, only the posting text and a higher application cap can change."
          confirmLabel="Save and publish"
        />
      )}
      {!published && (
        <ConfirmDialog
          open={templateName !== null}
          onOpenChange={(open) => !open && setTemplateName(null)}
          title="Save as a new template?"
          description="The job role, description, responsibilities, experience, minimum education, competency weights and skills are saved as a template for the next vacancy. The company and slots are never saved."
          confirmLabel="Save template"
          pending={saveTemplate.isPending}
          confirmDisabled={!templateName?.trim()}
          error={templateError}
          onConfirm={saveAsTemplate}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="template-name">Template name</Label>
            <Input
              id="template-name"
              maxLength={100}
              placeholder="e.g. Cashier · standard"
              value={templateName ?? ""}
              onChange={(event) => setTemplateName(event.target.value)}
            />
          </div>
        </ConfirmDialog>
      )}
    </>
  );
}
