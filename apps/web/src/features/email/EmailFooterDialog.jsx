import { DEFAULT_EMAIL_TEMPLATE, EMAIL_FOOTER, EMAIL_FOOTER_MAX, emailFooterErrors } from "@vera/shared";
import { RotateCcw, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { DraftBanner } from "@/components/shared/DraftBanner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { SheetContent } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useDebounce } from "@/hooks/useDebounce";
import { useFormDraft } from "@/hooks/useFormDraft";
import { DRAFT_FORMS } from "@/lib/formDrafts";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";

import { useEmailPreview, useResetEmailFooter, useSaveEmailFooter } from "./api";
import { PREVIEW_DELAY_MS } from "./EmailTemplateDialog";
import { EmailPreview } from "./EmailPreview";

/** The sample email the footer is previewed under (any type works: the footer is the same under every email). */
export const FOOTER_SAMPLE_TYPE = "application_submitted";

/**
 * Item 65: edit the footer added under every applicant email (one setting; none saved = the default text). Plain text,
 * no placeholders, never {client_name} (rule 4; @vera/shared emailFooterErrors, the API's own rule). The preview is the
 * "Application received" email as sent with this draft footer. Save and Restore default ask first (decision 49).
 * `footer` = GET /admin/email-footer; `sample` = that type's saved template (its subject and body), when loaded.
 */
export function EmailFooterDialog({ footer, sample, onClose }) {
  const phone = useMediaQuery(PHONE_QUERY);
  const [draft, setDraft] = useState(footer.footer);
  const [confirm, setConfirm] = useState(null); // "save" | "reset"
  const save = useSaveEmailFooter();
  const reset = useResetEmailFooter();

  const errors = emailFooterErrors(draft);
  const changed = draft.trim() !== footer.footer;

  // Item 72: the unsaved footer is kept in this tab (Cancel keeps it); Restore fills it, Save still asks first.
  const kept = useFormDraft(DRAFT_FORMS.emailFooter, "email_footer");
  const keep = kept.save;
  useEffect(() => {
    keep(() => (changed ? { footer: draft } : null));
  }, [keep, draft, changed]);

  const shown = useDebounce(draft, PREVIEW_DELAY_MS);
  const template = sample ?? DEFAULT_EMAIL_TEMPLATE;
  const preview = useEmailPreview(
    FOOTER_SAMPLE_TYPE,
    { subject: template.subject, body: template.body, footer: shown },
    emailFooterErrors(shown).length === 0,
  );

  function ask(kind) {
    save.reset();
    reset.reset();
    setConfirm(kind);
  }

  function confirmed() {
    if (confirm === "save") {
      save.mutate(draft, {
        onSuccess: (result) => {
          kept.clear(); // item 72
          if (result?.changed === false) toast.info("No changes to save.");
          else toast.success("Email footer saved");
          onClose();
        },
      });
    } else {
      reset.mutate(undefined, {
        onSuccess: () => {
          kept.clear(); // item 72
          toast.success("Email footer restored to the default text");
          onClose();
        },
      });
    }
  }
  const pending = confirm === "save" ? save : reset;

  const body = (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>Edit the email footer</DialogTitle>
        <DialogDescription>
          VERA adds this text under every applicant email, after a &quot;--&quot; line. Plain text, up to {EMAIL_FOOTER_MAX} characters, no
          placeholders, and never the client company.
        </DialogDescription>
      </DialogHeader>

      {kept.saved && (
        <DraftBanner
          onRestore={() => {
            const data = kept.restore();
            if (typeof data.footer === "string") setDraft(data.footer);
          }}
          onDiscard={kept.discard}
        />
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email-footer">Footer</Label>
        <Textarea
          id="email-footer"
          rows={4}
          value={draft}
          aria-invalid={errors.length ? true : undefined}
          aria-describedby={errors.length ? "email-footer-error" : undefined}
          onChange={(e) => setDraft(e.target.value)}
        />
        {errors.length > 0 && (
          <p id="email-footer-error" className="text-body-sm text-error">
            {errors.map((e) => e.message).join(" ")}
          </p>
        )}
      </div>

      <EmailPreview preview={preview} blocked={errors.length > 0} updating={shown !== draft} />

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <Button type="button" variant="secondary" disabled={footer.isDefault} onClick={() => ask("reset")}>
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
          title={confirm === "save" ? "Save the email footer?" : "Restore the default footer?"}
          description={
            confirm === "save"
              ? "Every email not sent yet, and every new one, ends with this text. Emails already sent do not change."
              : `The footer goes back to: "${EMAIL_FOOTER.replace("\n", " / ")}". Emails not sent yet use it too; emails already sent do not change.`
          }
          confirmLabel={confirm === "save" ? "Save footer" : "Restore default"}
          pending={pending.isPending}
          error={pending.error?.message}
          onConfirm={confirmed}
        />
      )}
    </>
  );
}
