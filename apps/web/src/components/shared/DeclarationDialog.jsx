import { DECLARATION } from "@vera/shared";
import { useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

import { ConfirmDialog } from "./ConfirmDialog";

// Mockup p3 wording (decision 49); the text and its version live in @vera/shared DECLARATION (stored with the consent).
export const DECLARATION_AGREE = "I have read the declaration and I agree.";

/**
 * The applicant's declaration before a profile save or an application (decision 49, mockup p3): the declaration text and
 * a required checkbox; **Confirm and save** stays disabled until it is ticked, **Go back** sends nothing. Part B: the
 * caller then sends `declarationAccepted: true` and the API records it as a consent_record (version + text hash).
 * `children` adds content above the declaration (Apply's checklist). The box starts unticked every time it opens.
 */
export function DeclarationDialog({
  open,
  onOpenChange,
  onConfirm,
  title = "Declaration",
  description = "Please confirm before we save your details.",
  confirmLabel = "Confirm and save",
  cancelLabel = "Go back",
  pending = false,
  error,
  children,
}) {
  const [agreed, setAgreed] = useState(false);

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setAgreed(false);
        onOpenChange(next);
      }}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      pending={pending}
      confirmDisabled={!agreed}
      error={error}
      onConfirm={() => {
        setAgreed(false);
        onConfirm();
      }}
    >
      {children}
      <p className="rounded-lg bg-surface-blue px-4 py-3 text-body text-text ring-1 ring-border">{DECLARATION.text}</p>
      <Label className="items-start gap-3 font-semibold leading-normal text-heading">
        <Checkbox className="mt-0.5" checked={agreed} onCheckedChange={(checked) => setAgreed(checked === true)} />
        {DECLARATION_AGREE}
      </Label>
    </ConfirmDialog>
  );
}
