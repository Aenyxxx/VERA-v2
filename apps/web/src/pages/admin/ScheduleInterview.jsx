import { zodResolver } from "@hookform/resolvers/zod";
import { APPLICATION_STATUS, MEETING_LINK_SOURCE as LINK, ROLE_LABELS } from "@vera/shared";
import { AlertCircle, ArrowLeft, CalendarClock, CheckCircle2, Link2, Loader2, Mail, Paperclip, Send } from "lucide-react";
import { useMemo } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { SELECT_CLASS } from "@/components/shared/fieldClasses";
import { FieldError } from "@/components/shared/FieldError";
import { PageHeader } from "@/components/shared/PageHeader";
import { useConfirmedSubmit } from "@/components/shared/useConfirmedSubmit";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useCalendarStatus } from "@/features/calendar/api";
import { ReminderPicker } from "@/features/calendar/ReminderPicker";
import {
  useApproveReschedule,
  useEditInterview,
  useEmailPreview,
  useInterview,
  useInterviewers,
  useScheduleInterview,
} from "@/features/interviews/api";
import { DURATIONS, interviewSchema, toInterviewBody } from "@/features/interviews/schemas";
import { useReviewApplication } from "@/features/screening/api";
import { useDebounce } from "@/hooks/useDebounce";
import { useMe } from "@/hooks/useMe";
import { formatDateTime } from "@/lib/format";
import { manilaIso, manilaParts, manilaToday } from "@/lib/manilaTime";
import { cn } from "@/lib/utils";

// Decision 53 (schedule-interview.png): one page for Schedule (from the review sheet), Edit time and Approve a
// reschedule (from Interview Assessment); it replaces the 560px dialog. The words per mode are the dialog's (49).
const MODES = {
  schedule: {
    title: "Schedule interview",
    submit: "Schedule interview",
    confirm: "Schedule the interview?",
    done: "Interview scheduled. The applicant was notified.",
    note: "The interview is set at once. The applicant is notified and sees the meeting link on their dashboard.",
  },
  edit: {
    title: "Edit interview time",
    submit: "Save new time",
    confirm: "Save the new interview time?",
    done: "Interview time updated. The applicant was notified.",
    note: "The new time is set at once; the applicant is notified and asked to contact the agency if they can't attend.",
  },
  approve: {
    title: "Set the new interview time",
    submit: "Approve with this time",
    confirm: "Approve with the new time?",
    done: "New time set. The applicant was notified.",
    note: null, // the applicant's reason, below
  },
};

const durationLabel = (m) => (m < 60 ? `${m} minutes` : m === 60 ? "1 hour" : `${m / 60} hours`);
const fullName = (a) => [a.firstName, a.middleName, a.lastName, a.suffix].filter(Boolean).join(" ");

function Field({ id, label, error, className, children }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function Card({ id, icon: Icon, title, children }) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-4 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
      <h2 id={id} className="flex items-center gap-2 font-heading text-card-title font-bold text-heading">
        <Icon className="size-5 text-primary" aria-hidden="true" />
        {title}
      </h2>
      {children}
    </section>
  );
}

/** What one click sends (schedule-interview.png "Sent together in one step"), from the real settings only. */
function SentTogether({ calendar, linkMode }) {
  const usable = calendar?.state === "connected" && calendar.configured;
  const items = [
    calendar?.emailEnabled ? "Interview notice in VERA and by email" : "Interview notice in VERA",
    calendar?.emailEnabled && "The meeting link inside the email",
    calendar?.emailEnabled && calendar.settings.inviteWithNotice && "Calendar invite (.ics) attached, with the reminders",
    usable &&
      (linkMode === LINK.GOOGLE_MEET
        ? "Google Meet event in the agency calendar"
        : "Event in the agency calendar (after saving; your own link)"),
    usable && calendar.settings.addInterviewerGuest && "Calendar invite for the interviewer too",
  ].filter(Boolean);
  return (
    <Card id="sent-together-title" icon={Send} title="Sent together in one step">
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-2 text-body text-text">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
            {item}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Read-only: the exact email (Q29: the notice wrapped by its template; never edited here, never the company). */
function EmailPreview({ body }) {
  const preview = useEmailPreview(body);
  const data = preview.data;
  return (
    <Card id="email-preview-title" icon={Mail} title="Email to the applicant">
      {preview.isError ? (
        <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
          {preview.error.message}
        </p>
      ) : !data ? (
        <Skeleton className="h-48 w-full" aria-label="Loading the email preview" />
      ) : (
        <>
          {!data.emailEnabled && (
            <p className="rounded-md bg-surface-subtle px-3 py-2 text-body-sm text-muted-foreground">
              Emails are off on this server. The applicant sees the notice in VERA.
            </p>
          )}
          {data.active ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-label-sm font-semibold text-muted-foreground">Subject</span>
                <span className="text-body font-semibold text-heading">{data.subject}</span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-label-sm font-semibold text-muted-foreground">Message</span>
                <pre className="rounded-md bg-surface-subtle p-3 font-sans text-body-sm whitespace-pre-wrap text-text" aria-label="Email message">
                  {data.text}
                </pre>
              </div>
              {data.emailEnabled && data.attachInvite && (
                <p className="flex items-center gap-2 text-body-sm text-text">
                  <Paperclip className="size-4 text-primary" aria-hidden="true" />
                  Calendar invite (.ics) attached
                </p>
              )}
            </div>
          ) : (
            <p className="text-body-sm text-muted-foreground">No email for this notice: its template is off.</p>
          )}
          <p className="text-caption text-muted-foreground">The wording comes from VERA&apos;s notice; it is not edited here.</p>
          {/* decision 55 remainder: what was already sent about this application, with its delivery */}
          <Link
            to={`/admin/settings?tab=email-log&applicationId=${body.applicationId}`}
            className="self-start text-body-sm font-semibold text-primary hover:underline"
          >
            Email log for this application
          </Link>
        </>
      )}
    </Card>
  );
}

/** The page's own data: the application (Schedule) or the open attempt (Edit time / Approve). */
function useTarget(mode, { applicationId, interviewId }) {
  const review = useReviewApplication(mode === "schedule" ? applicationId : null);
  const interview = useInterview(mode === "schedule" ? null : interviewId);
  if (mode === "schedule") {
    const d = review.data;
    return {
      isPending: review.isPending,
      error: review.error,
      refetch: review.refetch,
      target: d && {
        applicationId: d.application.applicationId,
        applicantName: fullName(d.applicant),
        jobTitle: d.vacancy.jobTitle,
        allowed: d.application.status === APPLICATION_STATUS.SHORTLISTED && d.nextStep === "schedule_interview",
        interview: null,
      },
    };
  }
  const i = interview.data;
  return {
    isPending: interview.isPending,
    error: interview.error,
    refetch: interview.refetch,
    target: i && {
      applicationId: i.applicationId,
      applicantName: i.applicantName,
      jobTitle: i.jobTitle,
      allowed: mode === "approve" ? i.status === "reschedule_requested" : i.status !== "reschedule_requested",
      interview: i,
    },
  };
}

function defaultsFor(mode, target, calendar, interviewers, myId) {
  const usable = calendar?.state === "connected" && calendar.configured;
  const i = target.interview;
  if (!i) {
    const mine = interviewers.some((x) => x.userId === myId) ? myId : "";
    return {
      date: "",
      time: "",
      durationMinutes: calendar?.defaultDurationMinutes ?? 30,
      interviewerId: mine,
      linkMode: usable && calendar.settings.autoMeet ? LINK.GOOGLE_MEET : LINK.MANUAL,
      meetingLink: "",
      reminders: calendar?.defaultReminders ?? [],
    };
  }
  const meet = i.meetingLinkSource === LINK.GOOGLE_MEET;
  return {
    // Approve: the applicant could not make the current time, so the date and time start empty.
    ...(mode === "approve" ? { date: "", time: "" } : manilaParts(i.scheduledAt)),
    durationMinutes: i.durationMinutes,
    interviewerId: i.interviewerId ?? "",
    linkMode: meet && usable ? LINK.GOOGLE_MEET : LINK.MANUAL,
    // A Meet link while Google is not usable: kept as the own link, so HR can save without Google.
    meetingLink: meet && usable ? "" : (i.meetingLink ?? ""),
    reminders: i.remindersMinutes ?? [],
  };
}

function ScheduleForm({ mode, target, calendar, interviewers, myId, backTo, vacancyId }) {
  const words = MODES[mode];
  const navigate = useNavigate();
  const schedule = useScheduleInterview();
  const edit = useEditInterview();
  const approve = useApproveReschedule();
  const mutation = mode === "approve" ? approve : mode === "edit" ? edit : schedule;
  const usable = calendar?.state === "connected" && calendar.configured;
  const keepsMeet = target.interview?.meetingLinkSource === LINK.GOOGLE_MEET;

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm({ resolver: zodResolver(interviewSchema), defaultValues: defaultsFor(mode, target, calendar, interviewers, myId) });
  const values = useWatch({ control });
  const field = (name) => ({
    id: `interview-${name}`,
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": errors[name] ? `interview-${name}-error` : undefined,
    ...register(name),
  });

  // The read-only preview follows the form (debounced); a time that is not complete yet is left out.
  const previewBody = useDebounce(
    useMemo(() => {
      const scheduledAt = /^\d{4}-\d{2}-\d{2}$/.test(values.date ?? "") && /^\d{2}:\d{2}$/.test(values.time ?? "") ? manilaIso(values.date, values.time) : undefined;
      return {
        mode,
        applicationId: target.applicationId,
        ...(scheduledAt ? { scheduledAt } : {}),
        durationMinutes: Number(values.durationMinutes) || 30,
        ...(values.interviewerId ? { interviewerId: values.interviewerId } : {}),
        linkMode: values.linkMode,
        ...(values.linkMode === LINK.MANUAL && values.meetingLink ? { meetingLink: values.meetingLink } : {}),
      };
    }, [mode, target.applicationId, values.date, values.time, values.durationMinutes, values.interviewerId, values.linkMode, values.meetingLink]),
    400,
  );

  const confirm = useConfirmedSubmit(submit);
  const confirmAt = confirm.values ? formatDateTime(toInterviewBody(confirm.values).scheduledAt) : "";

  function submit(formValues) {
    const body = toInterviewBody(formValues);
    const variables = target.interview ? { interviewId: target.interview.interviewId, ...body } : { applicationId: target.applicationId, ...body };
    mutation.mutate(variables, {
      onSuccess: () => {
        toast.success(words.done);
        navigate(mode === "schedule" ? `/admin/screening/${vacancyId}` : backTo);
      },
    });
  }

  const meet = values.linkMode === LINK.GOOGLE_MEET;
  return (
    <>
      <form noValidate onSubmit={handleSubmit(confirm.ask)} className="grid grid-cols-1 items-start gap-6 xl:grid-cols-5">
        <div className="flex min-w-0 flex-col gap-6 xl:col-span-3">
          <Card id="interview-details-title" icon={CalendarClock} title="Interview details">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field id="interview-date" label="Date" error={errors.date?.message}>
                <Input type="date" min={manilaToday()} {...field("date")} />
              </Field>
              <Field id="interview-time" label="Time (Philippine time)" error={errors.time?.message}>
                <Input type="time" step={60} {...field("time")} />
              </Field>
              <Field id="interview-durationMinutes" label="Duration" error={errors.durationMinutes?.message}>
                <select className={SELECT_CLASS} {...field("durationMinutes")}>
                  {[...new Set([...DURATIONS, Number(values.durationMinutes) || 30])]
                    .sort((a, b) => a - b)
                    .map((m) => (
                      <option key={m} value={m}>
                        {durationLabel(m)}
                      </option>
                    ))}
                </select>
              </Field>
              <Field id="interview-interviewerId" label="Interviewer" error={errors.interviewerId?.message}>
                <select className={SELECT_CLASS} {...field("interviewerId")}>
                  <option value="">Select the interviewer</option>
                  {interviewers.map((i) => (
                    <option key={i.userId} value={i.userId}>
                      {i.fullName} ({ROLE_LABELS[i.role]}){i.userId === myId ? " — you" : ""}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-heading">Reminders</span>
              <Controller
                control={control}
                name="reminders"
                render={({ field: { value, onChange } }) => <ReminderPicker value={value} onChange={onChange} label="Interview reminders" />}
              />
            </div>
          </Card>

          <Card id="meeting-link-title" icon={Link2} title="Meeting link">
            {usable ? (
              <>
                {meet && (
                  <p className="flex flex-wrap items-center gap-2 rounded-md bg-surface-blue px-3 py-2 text-body text-text">
                    <span className="rounded-md bg-success-soft px-2 py-0.5 text-label-sm font-semibold text-success">Created automatically</span>
                    {keepsMeet ? `The Google Meet link stays: ${target.interview.meetingLink}` : "VERA creates the Google Meet link when you save. You do not need to make one."}
                  </p>
                )}
                <Controller
                  control={control}
                  name="linkMode"
                  render={({ field: { value, onChange } }) => (
                    <label className="flex items-start gap-3 text-body text-text">
                      <Checkbox className="mt-0.5" checked={value === LINK.MANUAL} onCheckedChange={(checked) => onChange(checked === true ? LINK.MANUAL : LINK.GOOGLE_MEET)} />
                      Use my own meeting link instead
                    </label>
                  )}
                />
                <p className="text-body-sm text-muted-foreground">Invites are sent from {calendar.accountEmail}, set in System Settings.</p>
              </>
            ) : (
              <p className="rounded-md bg-warning-soft px-3 py-2 text-body-sm text-warning">
                {calendar?.state === "reconnect_needed"
                  ? "Google Calendar must be reconnected by the admin (System Settings → Google Calendar). Use your own meeting link for now."
                  : "Google Calendar is not connected, so enter your own meeting link."}
              </p>
            )}
            {!meet && (
              <Field id="interview-meetingLink" label="Meeting link" error={errors.meetingLink?.message}>
                <Input type="url" inputMode="url" placeholder="https://…" {...field("meetingLink")} />
              </Field>
            )}
          </Card>

          <SentTogether calendar={calendar} linkMode={values.linkMode} />
        </div>

        <div className="min-w-0 xl:col-span-2">
          <EmailPreview body={previewBody} />
        </div>

        <div className="flex flex-col gap-4 xl:col-span-3">
          <p className="rounded-md bg-surface-subtle px-3 py-2 text-body-sm text-muted-foreground">
            {mode === "approve"
              ? `The applicant asked to reschedule: "${target.interview.rescheduleReason ?? ""}". The current time is cancelled and the new time is set at once; the applicant is notified.`
              : words.note}
          </p>
          {mutation.error && (
            <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
              {mutation.error.message}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Link to={backTo} className={cn(buttonVariants({ variant: "secondary" }), "w-full sm:w-auto")}>
              Cancel
            </Link>
            <Button type="submit" className="w-full sm:w-auto" disabled={mutation.isPending}>
              {mutation.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {words.submit}
            </Button>
          </div>
        </div>
      </form>
      <ConfirmDialog
        {...confirm.confirmProps}
        title={words.confirm}
        description={`${target.applicantName} · ${target.jobTitle}: ${confirmAt} (Philippine time). The applicant is notified.${
          confirm.values?.linkMode === LINK.GOOGLE_MEET && !keepsMeet ? " VERA creates the Google Meet link." : ""
        }`}
        confirmLabel={words.submit}
      />
    </>
  );
}

/**
 * Schedule interview (decision 53, schedule-interview.png; FR-INT-02, decisions 37 / 20 / 49). `mode`: schedule
 * (/admin/screening/:vacancyId/:applicationId/schedule), edit or approve (/admin/interviews/:vacancyId/:interviewId/…).
 * Date and time are Philippine time and sent with +08:00. With Google Calendar connected the Meet link is created
 * automatically (or HR uses their own link); otherwise HR's own link is required. Reminders go to the event and the
 * .ics. The email preview is read-only. One column on phones (details → link → sent together → email → actions).
 */
export default function ScheduleInterview({ mode }) {
  const { vacancyId, applicationId, interviewId } = useParams();
  const words = MODES[mode];
  const backTo = mode === "schedule" ? `/admin/screening/${vacancyId}/${applicationId}` : "/admin/interviews";
  const { isPending, error, refetch, target } = useTarget(mode, { applicationId, interviewId });
  const interviewers = useInterviewers();
  const calendar = useCalendarStatus();
  const me = useMe();

  const back = (
    <Link
      to={backTo}
      className="mb-3 inline-flex min-h-11 items-center gap-1.5 rounded-md text-body font-semibold text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/40"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      {mode === "schedule" ? "Back to the review sheet" : "Interview Assessment"}
    </Link>
  );

  const loadError = error ?? interviewers.error;
  if (loadError) {
    return (
      <>
        {back}
        <EmptyState
          icon={AlertCircle}
          title="This interview could not be loaded"
          description={loadError.message}
          action={
            <Button
              onClick={() => {
                refetch();
                interviewers.refetch();
              }}
            >
              Try again
            </Button>
          }
        />
      </>
    );
  }
  if (isPending || interviewers.isPending || calendar.isPending || me.isLoading) {
    return (
      <>
        {back}
        <PageHeader title={words.title} />
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-56 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      </>
    );
  }
  if (!target.allowed) {
    return (
      <>
        {back}
        <PageHeader title={words.title} />
        <EmptyState
          icon={AlertCircle}
          title={mode === "schedule" ? "This application cannot be scheduled now" : "This interview cannot be changed here now"}
          description="Refresh the page: it may have changed meanwhile."
        />
      </>
    );
  }
  return (
    <>
      {back}
      <PageHeader title={words.title} description={`${target.applicantName} · ${target.jobTitle}. Online interview; all times are Philippine time.`} />
      <ScheduleForm
        mode={mode}
        target={target}
        calendar={calendar.data ?? null}
        interviewers={interviewers.data}
        myId={me.data?.userId}
        backTo={backTo}
        vacancyId={vacancyId}
      />
    </>
  );
}
