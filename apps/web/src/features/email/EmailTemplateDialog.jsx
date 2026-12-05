import { DEFAULT_EMAIL_TEMPLATE, EMAIL_FOOTER, EMAIL_PLACEHOLDERS, emailTemplateErrors } from "@vera/shared";
import { Eye, Loader2, RotateCcw, Save } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SheetContent } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";

import { usePreviewEmailTemplate, useResetEmailTemplate, useSaveEmailTemplate } from "./api";

const errorFor = (errors, path) => errors.filter((e) => e.path === path).map((e) => e.message);

/**
 * Decision 55 remainder: edit one applicant email (Settings → Email templates). The template only WRAPS the in-app
 * notice (Q29): subject and body may use {title} {message} {first_name} {link}; the body must keep {message}; never
 * {client_name} (rule 4). The footer is fixed. Preview = the server's renderEmail on this draft with sample values.
 * Save and Reset to default ask first. A bottom sheet on phones.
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
  const preview = usePreviewEmailTemplate();

  const errors = emailTemplateErrors(draft);
  const changed = draft.subject !== template.subject || draft.body !== template.body;
  const atDefault = template.subject === DEFAULT_EMAIL_TEMPLATE.subject && template.body === DEFAULT_EMAIL_TEMPLATE.body;

  const runPreview = (text = draft) => {
    if (emailTemplateErrors(text).length === 0) preview.mutate({ templateKey: template.templateKey, ...text });
  };
  // the first preview of the saved text, once
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    runPreview({ subject: template.subject, body: template.body });
  });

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

  function confirmed() {
    if (confirm === "save") {
      save.mutate(
        { templateKey: template.templateKey, ...draft },
        {
          onSuccess: () => {
            toast.success("Email template saved");
            onClose();
          },
        },
      );
    } else {
      reset.mutate(template.templateKey, {
        onSuccess: () => {
          toast.success("Email template reset to the default text");
          onClose();
        },
      });
    }
  }
  const pending = confirm === "save" ? save : reset;

  const body = (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>Edit email: {template.label}</DialogTitle>
        <DialogDescription>
          The email wraps the notice VERA shows in the app. Placeholders: {"{title}"} the notice title, {"{message}"} the notice,
          {" {first_name}"} the applicant&apos;s first name, {"{link}"} the link to VERA.
        </DialogDescription>
      </DialogHeader>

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
          aria-invalid={errorFor(errors, "body").length ? true : undefined}
          aria-describedby={errorFor(errors, "body").length ? "email-body-error" : undefined}
          onFocus={() => (lastField.current = "body")}
          onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))}
        />
        {errorFor(errors, "body").length > 0 && (
          <p id="email-body-error" className="text-body-sm text-error">
            {errorFor(errors, "body").join(" ")}
          </p>
        )}
        <div className="flex flex-wrap gap-2" role="group" aria-label="Insert a placeholder">
          {EMAIL_PLACEHOLDERS.map((name) => (
            <Button key={name} type="button" variant="secondary" size="sm" onClick={() => insert(name)}>
              {`{${name}}`}
            </Button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-label-sm font-semibold text-muted-foreground">Added to every email (cannot be edited)</span>
        <pre aria-label="Fixed footer" className="rounded-md bg-surface-subtle p-3 font-sans text-body-sm whitespace-pre-wrap text-muted-foreground">
          {`--\n${EMAIL_FOOTER}`}
        </pre>
      </div>

      <section aria-labelledby="email-preview-heading" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 id="email-preview-heading" className="font-heading text-body font-bold text-heading">
            Preview (sample values)
          </h3>
          <Button type="button" variant="secondary" size="sm" disabled={errors.length > 0 || preview.isPending} onClick={() => runPreview()}>
            {preview.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Eye aria-hidden="true" />}
            Preview
          </Button>
        </div>
        {preview.isError && (
          <p role="alert" className="rounded-md bg-error-soft px-3 py-2 text-body-sm text-error">
            {preview.error.message}
          </p>
        )}
        {preview.data && (
          <div className="flex flex-col gap-1 rounded-md ring-1 ring-border/80">
            <p className="border-b border-border/70 px-3 py-2 text-body font-semibold text-heading" aria-label="Preview subject">
              {preview.data.subject}
            </p>
            <pre aria-label="Preview message" className="px-3 py-2 font-sans text-body-sm whitespace-pre-wrap text-text">
              {preview.data.text}
            </pre>
          </div>
        )}
      </section>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <Button type="button" variant="secondary" disabled={atDefault} onClick={() => setConfirm("reset")}>
          <RotateCcw aria-hidden="true" />
          Reset to default
        </Button>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!changed || errors.length > 0} onClick={() => setConfirm("save")}>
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
          title={confirm === "save" ? `Save the email for "${template.label}"?` : `Reset "${template.label}" to the default text?`}
          description={
            confirm === "save"
              ? "New emails of this type use this text. Emails already sent do not change."
              : `Subject "${DEFAULT_EMAIL_TEMPLATE.subject}"; the body greets the applicant, then the notice and the link to VERA. Emails already sent do not change.`
          }
          confirmLabel={confirm === "save" ? "Save email" : "Reset to default"}
          pending={pending.isPending}
          error={pending.error?.message}
          onConfirm={confirmed}
        />
      )}
    </>
  );
}
