import { UsersRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "@/hooks/useMe";

import { useSetTalentPool } from "./api";

export const TALENT_POOL_LABEL = "Keep my profile in the talent pool for future job openings.";

/**
 * Decision 42 / A8: the applicant's talent-pool choice (first made at sign-up, changeable here). Invitations to new jobs
 * from the applicant pool (RANK-05) go only to applicants who keep this on. Changing it asks first (decision 49) and
 * the API stores the choice as consent evidence.
 */
export function TalentPoolCard() {
  const me = useMe();
  const setTalentPool = useSetTalentPool();
  const [next, setNext] = useState(null); // the value being confirmed

  const optIn = me.data?.talentPoolOptIn === true;

  return (
    <section aria-labelledby="talent-pool-title" className="rounded-xl bg-card p-4 shadow-card ring-1 ring-border/80 sm:p-6">
      <div className="mb-4 flex items-center gap-3 border-b border-border pb-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
          <UsersRound className="size-5" aria-hidden="true" />
        </span>
        <h2 id="talent-pool-title" className="text-card-title font-bold">
          Talent pool
        </h2>
      </div>
      {me.isPending ? (
        <Skeleton className="h-11 w-full" />
      ) : (
        <>
          <Label className="items-start gap-3 font-normal leading-normal text-text">
            <Checkbox
              className="mt-0.5"
              checked={optIn}
              disabled={setTalentPool.isPending}
              onCheckedChange={(checked) => {
                setTalentPool.reset();
                setNext(checked === true);
              }}
            />
            {TALENT_POOL_LABEL}
          </Label>
          <p className="mt-2 text-body-sm text-muted-foreground">
            {optIn
              ? "The agency may invite you to new jobs that fit your profile."
              : "You are not invited to new jobs from the talent pool. You can still apply to any job yourself."}
          </p>
        </>
      )}

      <ConfirmDialog
        open={next !== null}
        onOpenChange={(open) => !open && setNext(null)}
        title={next ? "Stay in the talent pool?" : "Leave the talent pool?"}
        description={
          next
            ? "The agency may invite you to new jobs that fit your profile. You can change this at any time."
            : "The agency will not invite you to new jobs from the talent pool. Your applications are not affected, and you can change this at any time."
        }
        confirmLabel={next ? "Stay in the talent pool" : "Leave the talent pool"}
        pending={setTalentPool.isPending}
        error={setTalentPool.error?.message}
        onConfirm={() =>
          setTalentPool.mutate(next, {
            onSuccess: () => {
              toast.success(next ? "You are in the talent pool." : "You left the talent pool.");
              setNext(null);
            },
          })
        }
      />
    </section>
  );
}
