import {
  DEFAULT_EMAIL_TEMPLATE,
  EMAIL_NO_MESSAGE_WARNING,
  EMAIL_PLACEHOLDER_HELP,
  emailLeavesOutNotice,
  emailPlaceholdersFor,
  emailTemplateErrors,
} from "@vera/shared";
import { RotateCcw, Save } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DraftBanner } from "@/components/shared/DraftBanner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SheetContent } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useDebounce } from "@/hooks/useDebounce";
import { useFormDraft } from "@/hooks/useFormDraft";
import { DRAFT_FORMS } from "@/lib/formDrafts";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";

import { useEmailPreview, useResetEmailTemplate, useSaveEmailTemplate } from "./api";
import { EmailPreview } from "./EmailPreview";

const errorFor = (errors, path) => errors.filter((e) => e.path === path).map((e) => e.message);

/** How long the draft must stay unchanged before the preview is asked for again. */
export const PREVIEW_DELAY_MS = 400;

/** Item 65 (owner point 3): why {message} is not edited here. */
export const MESSAGE_HELP =
  "{message} is the system notice (job, schedule, link). VERA writes it, and the in-app notice shows the same text, so it cannot be edited here.";

/** Decision 73: "{title} the notice title; {message} the notice (job, time, link); …" for one email type. */
const placeholderHelp = (names) => names.map((name) => `{${name}} ${EMAIL_PLACEHOLDER_HELP[name]}`).join("; ");

/**
 * Decision 55 remainder: edit one applicant email (Settings → Email templates). Decision 73: HR and the admin write the
 * whole email: subject and body may use {title} {message} {first_name} {link} and this type's detail placeholders
 * (emailPlaceholdersFor); {message} is optional, and without it a warning shows (repeated in the Save confirm; Save
 * stays enabled); never {client_name} (rule 4). Item 65: the preview follows the draft (the server's renderEmail with
 * sample values and the saved footer, so it is the email as sent); the footer is edited on the tab. Save and Restore
 * default ask first. A bottom sheet on phones.
 */
export function EmailTemplateDialog({ template, onClose }) {
  const phone = useMediaQuery(PHONE_QUERY);
  const [draft, setDraft] = useState({ subject: template.subject, body: template.body });
  const [confirm, setConfirm] = useState(null); // "save" | "reset"
  const lastField = useRef("body");
  const subjectRef = useRef(null);
  const bodyRef = useRef(null);
  const save = useSaveEmailTemplate();
  const reset = useResetEmailTemplate();

  const placeholders = emailPlaceholdersFor(template.templateKey);
  const errors = emailTemplateErrors(draft, template.templateKey);
  const leavesOutNotice = emailLeavesOutNotice(draft);
  // the API saves trimmed text, so spaces alone are not a change
  const changed = draft.subject.trim() !== template.subject || draft.body.trim() !== template.body;

  // Item 72: the unsaved text is kept in this tab (Cancel keeps it); Restore fills the fields, Save still asks first.
  const kept = useFormDraft(DRAFT_FORMS.emailTemplate, template.templateKey);
  const keep = kept.save;
  useEffect(() => {
    keep(() => (changed ? { subject: draft.subject, body: draft.body } : null));
  }, [keep, draft, changed]);
  const atDefault = template.subject === DEFAULT_EMAIL_TEMPLATE.subject && template.body === DEFAULT_EMAIL_TEMPLATE.body;

  const shown = useDebounce(draft, PREVIEW_DELAY_MS);
  const shownValid = emailTemplateErrors(shown, template.templateKey).length === 0;
  const preview = useEmailPreview(template.templateKey, { subject: shown.subject, body: shown.body }, shownValid);

  /** Inserts a placeholder at the cursor of the last field used (the body by default). */
  function insert(name) {
    const key = lastField.current;
    const el = (key === "subject" ? subjectRef : bodyRef).current;
    const token = `{${name}}`;
    const value = draft[key];
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    setDraft((d) => ({ ...d, [key]: `${value.slice(0, start)}${token}${value.slice(end)}` }));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  /** Opens a confirm without the error of an earlier attempt. */
  function ask(kind) {
    save.reset();
    reset.reset();
    setConfirm(kind);
  }

  function confirmed() {
    if (confirm === "save") {
      save.mutate(
        { templateKey: template.templateKey, ...draft },
        {
          onSuccess: (result) => {
            kept.clear(); // item 72
            if (result?.changed === false) toast.info("No changes to save.");
            else toast.success("Email template saved");
            onClose();
          },
        },
      );
    } else {
      reset.mutate(template.templateKey, {
        onSuccess: () => {
          kept.clear(); // item 72
          toast.success("Email template restored to the default text");
          onClose();
        },
      });
    }
  }
  const pending = confirm === "save" ? save : reset;

  const bodyErrors = errorFor(errors, "body");
  const body = (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>Edit email: {template.label}</DialogTitle>
        <DialogDescription>
          Write the email applicants get. Keep {"{message}"} to include the notice VERA shows in the app. Placeholders:{" "}
          {placeholderHelp(placeholders)}.
        </DialogDescription>
      </DialogHeader>

      {kept.saved && (
        <DraftBanner
          onRestore={() => {
            const data = kept.restore();
            if (typeof data.subject === "string" && typeof data.body === "string") setDraft({ subject: data.subject, body: data.body });
          }}
          onDiscard={kept.discard}
        />
      )}

      {!template.isActive && (
        <p className="rounded-md bg-warning-soft px-3 py-2 text-body-sm text-warning">
          This email is off: applicants get only the notice in VERA until it is turned on.
        </p>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email-subject">Subject</Label>
        <Input
          id="email-subject"
          ref={subjectRef}
          value={draft.subject}
          aria-invalid={errorFor(errors, "subject").length ? true : undefined}
          aria-describedby={errorFor(errors, "subject").length ? "email-subject-error" : undefined}
          onFocus={() => (lastField.current = "subject")}
          onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))}
        />
        {errorFor(errors, "subject").length > 0 && (
          <p id="email-subject-error" className="text-body-sm text-error">
            {errorFor(errors, "subject").join(" ")}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email-body">Body</Label>
        <Textarea
          id="email-body"
          ref={bodyRef}
          rows={8}
          value={draft.body}
          aria-invalid={bodyErrors.length ? true : undefined}
          aria-describedby={[bodyErrors.length && "email-body-error", leavesOutNotice && "email-body-warning", "email-body-help"].filter(Boolean).join(" ")}
          onFocus={() => (lastField.current = "body")}
          onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
        />
        {bodyErrors.length > 0 && (
          <p id="email-body-error" className="text-body-sm text-error">
            {bodyErrors.join(" ")}
          </p>
        )}
        {leavesOutNotice && (
          <p id="email-body-warning" className="rounded-md bg-warning-soft px-3 py-2 text-body-sm text-warning">
            {EMAIL_NO_MESSAGE_WARNING}
          </p>
        )}
        <p id="email-body-help" className="text-body-sm text-muted-foreground">
          {MESSAGE_HELP}
        </p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Insert a placeholder">
          {placeholders.map((name) => (
            <Button key={name} type="button" variant="secondary" size="sm" onClick={() => insert(name)}>
              {`{${name}}`}
            </Button>
          ))}
        </div>
      </div>

      <p className="text-body-sm text-muted-foreground">
        The footer under every email is shown in the preview. Change it with <span className="font-semibold">Edit footer</span> on the
        Email templates tab.
      </p>

      <EmailPreview preview={preview} blocked={errors.length > 0} updating={shown !== draft} />

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <Button type="button" variant="secondary" disabled={atDefault} onClick={() => ask("reset")}>
          <RotateCcw aria-hidden="true" />
          Restore default
        </Button>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!changed || errors.length > 0} onClick={() => ask("save")}>
            <Save aria-hidden="true" />
            Save
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        {phone ? (
          <SheetContent side="bottom" className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto rounded-t-xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-body">
            {body}
          </SheetContent>
        ) : (
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">{body}</DialogContent>
        )}
      </Dialog>
      {confirm && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setConfirm(null)}
          title={confirm === "save" ? `Save the email for "${template.label}"?` : `Restore the default text of "${template.label}"?`}
          description={
            confirm === "save"
              ? `Emails of this type not sent yet, and new ones, use this text. Emails already sent do not change.${leavesOutNotice ? ` ${EMAIL_NO_MESSAGE_WARNING}` : ""}`
              :`Subject "${DEFAULT_EMAIL_TEMPLATE.subject}"; the body greets the applicant, then the notice and the link to VERA. Emails not sent yet use it too; emails already sent do not change.`
          }
          confirmLabel={confirm === "save" ? "Save email" : "Restore default"}
          pending={pending.isPending}
          error={pending.error?.message}
          onConfirm={confirmed}
        />
      )}
    </>
  );
}
