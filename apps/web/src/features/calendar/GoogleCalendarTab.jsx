import {
  agencyEventText,
  applicantInviteText,
  CALENDAR_TIME_ZONE,
  reminderLabel,
  ROLES,
} from "@vera/shared";
import { AlertCircle, CalendarDays, CheckCircle2, Eye, Loader2, Send, Settings2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { TONE_CLASSES } from "@/components/shared/tones";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/hooks/useMe";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useCalendarStatus, useConnectCalendar, useDisconnectCalendar, useSaveCalendarSettings, useSendTestInvite } from "./api";
import { connectErrorMessage, goToGoogle } from "./messages";

const STATE = {
  connected: { label: "Connected", tone: "success" },
  reconnect_needed: { label: "Reconnect needed", tone: "warning" },
  not_connected: { label: "Not connected", tone: "neutral" },
};

const OPTIONS = [
  { key: "autoMeet", label: "Create a Google Meet link automatically", help: "HR can still use their own meeting link." },
  {
    key: "inviteWithNotice",
    label: "Send the calendar invite together with the interview notification",
    help: "The applicant's email carries an .ics invite.",
  },
  { key: "addInterviewerGuest", label: "Add the interviewer as a guest", help: "Google emails the interviewer the invite and every change." },
];

function Card({ id, icon: Icon, title, children, className }) {
  return (
    <section aria-labelledby={id} className={cn("flex min-w-0 flex-col gap-4 rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6", className)}>
      <h2 id={id} className="flex items-center gap-2 font-heading text-card-title font-bold text-heading">
        <Icon className="size-5 text-primary" aria-hidden="true" />
        {title}
      </h2>
      {children}
    </section>
  );
}

function ReadOnly({ label, value }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-body-sm font-medium text-heading">{label}</span>
      <span className="rounded-md bg-surface-subtle px-3 py-2 text-body text-muted-foreground">{value}</span>
    </div>
  );
}

function ConnectionCard({ status, isAdmin }) {
  const connect = useConnectCalendar();
  const disconnect = useDisconnectCalendar();
  const testInvite = useSendTestInvite();
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const state = STATE[status.state];
  const connected = status.state !== "not_connected";

  const start = () =>
    connect.mutate(undefined, {
      onSuccess: ({ url }) => goToGoogle(url),
    });

  return (
    <Card id="calendar-connection-title" icon={CalendarDays} title="Google Calendar">
      {!status.configured && (
        <p role="alert" className="rounded-md bg-warning-soft px-3 py-2 text-body text-warning">
          Google Calendar is not set up on this server. Missing in apps/api/.env: {status.missingKeys.join(", ")}.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("rounded-md px-2 py-0.5 text-label-sm font-semibold", TONE_CLASSES[state.tone])}>{state.label}</span>
        {connected && (
          <span className="text-body text-text">
            {status.accountEmail} · connected {formatDate(status.connectedAt)}
            {status.connectedByName ? ` by ${status.connectedByName}` : ""}
          </span>
        )}
      </div>

      {status.state === "reconnect_needed" && (
        <p className="rounded-md bg-warning-soft px-3 py-2 text-body text-warning">
          Google ended the connection. {isAdmin ? "Reconnect" : "The admin must reconnect"} to create Meet links again; until then HR
          schedules with their own meeting link.
        </p>
      )}
      {connected && (
        <p className="text-body-sm text-muted-foreground">
          Testing mode: Google ends the connection 7 days after connecting (about {formatDateTime(status.expiresAround)}). Reconnect
          before then.
          {status.lastOkAt ? ` Last worked ${formatDateTime(status.lastOkAt)}.` : ""}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <ReadOnly label="Calendar" value={connected ? `Primary calendar (${status.accountEmail})` : "Connect an account first"} />
        <ReadOnly label="Time zone" value={`Philippine Time (${CALENDAR_TIME_ZONE})`} />
      </div>

      {connect.error && (
        <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
          {connect.error.message}
        </p>
      )}
      {testInvite.error && (
        <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
          {testInvite.error.message}
        </p>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {isAdmin && (
          <Button onClick={start} disabled={!status.configured || connect.isPending}>
            {connect.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
            {!connected ? "Connect Google Calendar" : status.state === "reconnect_needed" ? "Reconnect" : "Change account"}
          </Button>
        )}
        {connected && (
          <Button
            variant="secondary"
            disabled={status.state !== "connected" || testInvite.isPending}
            onClick={() =>
              testInvite.mutate(undefined, {
                onSuccess: (result) => toast.success(`Test invite sent to ${result.sentTo}. Check that inbox and the calendar.`),
              })
            }
          >
            {testInvite.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
            Send test invite
          </Button>
        )}
        {isAdmin && connected && (
          <Button variant="destructive" onClick={() => setConfirmDisconnect(true)}>
            Disconnect
          </Button>
        )}
      </div>
      {!isAdmin && <p className="text-body-sm text-muted-foreground">Only the admin can connect, change or disconnect Google Calendar.</p>}

      <ConfirmDialog
        open={confirmDisconnect}
        onOpenChange={setConfirmDisconnect}
        title="Disconnect Google Calendar?"
        description="VERA stops creating Meet links and calendar events; HR schedules with their own meeting link. Events already in the calendar stay."
        confirmLabel="Disconnect"
        destructive
        pending={disconnect.isPending}
        error={disconnect.error?.message}
        onConfirm={() =>
          disconnect.mutate(undefined, {
            onSuccess: () => {
              setConfirmDisconnect(false);
              toast.success("Google Calendar disconnected.");
            },
          })
        }
      />
    </Card>
  );
}

function OptionsCard({ settings }) {
  const save = useSaveCalendarSettings();
  const [values, setValues] = useState(settings);
  const [confirm, setConfirm] = useState(false);
  const changed = OPTIONS.some((o) => values[o.key] !== settings[o.key]);

  return (
    <Card id="calendar-options-title" icon={Settings2} title="Calendar options">
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">Calendar options</legend>
        {OPTIONS.map((o) => (
          <label key={o.key} className="flex items-start gap-3 text-body text-text">
            <Checkbox className="mt-0.5" checked={values[o.key]} onCheckedChange={(checked) => setValues((v) => ({ ...v, [o.key]: checked === true }))} />
            <span>
              {o.label}
              <span className="block text-body-sm text-muted-foreground">{o.help}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div>
        <Button disabled={!changed} onClick={() => setConfirm(true)}>
          Save settings
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Save the calendar options?"
        description="They apply to interviews scheduled from now on."
        confirmLabel="Save settings"
        pending={save.isPending}
        error={save.error?.message}
        onConfirm={() =>
          save.mutate(values, {
            onSuccess: () => {
              setConfirm(false);
              toast.success("Calendar options saved.");
            },
          })
        }
      />
    </Card>
  );
}

/** Sample event and invite text from @vera/shared, the same words the API sends. Never a client company. */
function InvitePreview({ status }) {
  const agency = agencyEventText({ applicantName: "Ana Cruz", jobTitle: "Cashier" });
  const link = status.settings.autoMeet ? "Google Meet link (created when HR schedules)" : "HR's own meeting link";
  const invite = applicantInviteText({ jobTitle: "Cashier", link });
  return (
    <Card id="calendar-preview-title" icon={Eye} title="Invite preview">
      <div className="flex flex-col gap-1 rounded-md bg-surface-blue p-3">
        <span className="text-label-sm font-semibold text-muted-foreground">In the agency calendar</span>
        <span className="font-semibold text-heading">{agency.summary}</span>
        <span className="text-body-sm text-text">Dec 12, 2026, 10:00–10:30 AM (Philippine time)</span>
        <span className="text-body-sm text-text">{agency.description}</span>
        <span className="text-body-sm text-text">{link}</span>
        <span className="text-body-sm text-text">
          {status.settings.addInterviewerGuest ? "Guest: the interviewer" : "No guests"}
        </span>
      </div>
      <div className="flex flex-col gap-1 rounded-md bg-surface-blue p-3">
        <span className="text-label-sm font-semibold text-muted-foreground">The applicant's invite (.ics)</span>
        <span className="font-semibold text-heading">{invite.summary}</span>
        <span className="text-body-sm text-text">{invite.description}</span>
        <span className="text-body-sm text-text">
          {status.settings.inviteWithNotice ? "Attached to the interview email" : "Not attached (option off)"}
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-body-sm font-medium text-heading">Reminders</span>
        <span className="text-body-sm text-text">
          {status.defaultReminders.length > 0 ? status.defaultReminders.map(reminderLabel).join(", ") : "None"}
        </span>
      </div>
      <p className="flex items-center gap-2 text-body-sm text-muted-foreground">
        <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
        No client company is shown in the event or the invite.
      </p>
    </Card>
  );
}

/**
 * System Settings → Google Calendar (decision 53, p8). One agency Gmail account (A5); only the admin connects,
 * changes or disconnects it (A14); HR and the admin edit the options and send a test invite. `callback` is Google's
 * redirect result ({ result: "connected" | "error", reason }).
 */
export function GoogleCalendarTab({ callback = null }) {
  const status = useCalendarStatus();
  const me = useMe();
  const isAdmin = me.data?.role === ROLES.ADMIN;

  if (status.isError) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="Google Calendar settings could not be loaded"
        description={status.error.message}
        action={<Button onClick={() => status.refetch()}>Try again</Button>}
      />
    );
  }
  if (status.isPending) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {callback?.result === "error" && (
        <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body text-error">
          {connectErrorMessage(callback.reason)}
        </p>
      )}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-5">
        <div className="flex min-w-0 flex-col gap-6 xl:col-span-3">
          <ConnectionCard status={status.data} isAdmin={isAdmin} />
          <OptionsCard key={JSON.stringify(status.data.settings)} settings={status.data.settings} />
        </div>
        <div className="min-w-0 xl:col-span-2">
          <InvitePreview status={status.data} />
        </div>
      </div>
    </div>
  );
}
