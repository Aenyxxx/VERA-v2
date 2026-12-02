import { REAPPLY_WAIT_MAX } from "@vera/shared";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ApiError } from "@/lib/apiClient";

import { useSaveReapplyRule } from "./api";
import { ReapplyRuleFields } from "./ReapplyRuleFields";
import { ruleSummary, ruleValues } from "./summary";

/**
 * Decision 52 (p9 "Edit rule"): edit the default rule (`target.companyId` null) or one client's rule. Save asks first
 * (decision 49). A client with its own rule can go back to the default ("Use the default rule", asks first).
 * New vacancies copy the rule; vacancies already saved keep theirs.
 */
export function ReapplyRuleDialog({ target, onClose }) {
  const { save, remove } = useSaveReapplyRule(target.companyId);
  const [value, setValue] = useState(() => ruleValues(target.rule));
  const [errors, setErrors] = useState({});
  const [confirming, setConfirming] = useState(null); // "save" | "default"
  const [error, setError] = useState("");
  const name = target.companyId ? target.companyName : "the default rule";

  function submit(event) {
    event.preventDefault();
    event.stopPropagation();
    const ok = Number.isInteger(value.waitValue) && value.waitValue >= 1 && value.waitValue <= REAPPLY_WAIT_MAX;
    setErrors(ok ? {} : { waitValue: `Use a whole number from 1 to ${REAPPLY_WAIT_MAX}` });
    if (ok) {
      setError("");
      setConfirming("save");
    }
  }

  const failed = (err) => {
    const details = err instanceof ApiError && Array.isArray(err.details) ? err.details : [];
    setError(details.length > 0 ? details.map((d) => d.message).join(" ") : err.message);
  };
  function confirm() {
    if (confirming === "save") {
      save.mutate(value, {
        onSuccess: () => {
          toast.success(target.companyId ? `Reapply rule saved for ${target.companyName}` : "Default reapply rule saved");
          onClose();
        },
        onError: failed,
      });
    } else {
      remove.mutate(undefined, {
        onSuccess: () => {
          toast.success(`${target.companyName} now uses the default rule`);
          onClose();
        },
        onError: failed,
      });
    }
  }

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{target.companyId ? `Reapply rule: ${target.companyName}` : "Default reapply rule"}</DialogTitle>
            <DialogDescription>
              {target.companyId
                ? target.hasOwnRule
                  ? "This client has its own rule."
                  : "This client uses the default rule. Saving gives it its own rule."
                : "Clients without their own rule use this rule."}{" "}
              New vacancies copy the rule; vacancies already saved keep theirs.
            </DialogDescription>
          </DialogHeader>
          <form noValidate className="flex flex-col gap-5" onSubmit={submit}>
            <ReapplyRuleFields value={value} onChange={setValue} errors={errors} idPrefix="rule" />
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              {target.companyId && target.hasOwnRule && (
                <Button type="button" variant="ghost" className="sm:mr-auto" onClick={() => setConfirming("default")}>
                  Use the default rule
                </Button>
              )}
              <Button type="button" variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={save.isPending}>
                {save.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
                Save rule
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={confirming === "default" ? `Use the default rule for ${target.companyName}?` : `Save the reapply rule for ${name}?`}
        description={
          confirming === "default"
            ? "The client's own rule is removed. New vacancies of this client copy the default rule."
            : `${ruleSummary(value)}. New vacancies copy it; vacancies already saved keep their rule.`
        }
        confirmLabel={confirming === "default" ? "Use the default rule" : "Save rule"}
        pending={save.isPending || remove.isPending}
        error={error}
        onConfirm={confirm}
      />
    </>
  );
}
