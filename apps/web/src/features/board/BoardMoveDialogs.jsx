import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { OutcomeDialog, RemoveDialog, TrainingFailedDialog } from "@/features/endorsements/OutcomesTab";
import { useMarkNoShow } from "@/features/interviews/api";
import { noShowDescription } from "@/features/interviews/rules";
import { NotifyDialog } from "@/features/ranking/NotifyDialog";
import { useDropApplication } from "@/features/screening/api";
import { DropDialog } from "@/features/screening/ReviewSheet";

/** Drop, as on the review sheet (same dialog, same request, same toast). */
function BoardDropDialog({ card, vacancy, onClose }) {
  const drop = useDropApplication();
  return (
    <DropDialog
      companyName={vacancy.companyName}
      applicantName={card.applicantName}
      pending={drop.isPending}
      error={drop.error?.message}
      onClose={onClose}
      onConfirm={(body) =>
        drop.mutate(
          { applicationId: card.applicationId, ...body },
          {
            onSuccess: () => {
              toast.success("Application dropped");
              onClose();
            },
          },
        )
      }
    />
  );
}

/** Mark no-show, as on Interview Assessment (same text, request and toasts). */
function BoardNoShowDialog({ card, vacancy, onClose }) {
  const noShow = useMarkNoShow();
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Mark ${card.applicantName} as no-show?`}
      description={noShowDescription({ status: card.interview.status, jobTitle: vacancy.jobTitle, companyName: vacancy.companyName })}
      confirmLabel="Mark no-show"
      destructive
      pending={noShow.isPending}
      error={noShow.error?.message}
      onConfirm={() =>
        noShow.mutate(card.interview.interviewId, {
          onSuccess: (result) => {
            const moved = result?.promoted?.length ?? 0;
            toast.success(
              moved > 0
                ? `Marked as no-show. ${moved} applicant${moved === 1 ? "" : "s"} moved up to the shortlist.`
                : "Marked as no-show. The application is closed.",
            );
            onClose();
          },
        })
      }
    />
  );
}

/**
 * Decision 58 (A4, A24): a board move that changes data for others or needs input opens the EXISTING dialog of that
 * action (no Undo window; Cancel is the undo). `onClose` runs after Cancel and after a success (the board refetches).
 */
export function BoardMoveDialog({ move, vacancy, onClose }) {
  const { card, action } = move;
  const item = { itemId: card.itemId, applicantName: card.applicantName, status: card.status };
  switch (action.id) {
    case "notify":
      return (
        <NotifyDialog
          vacancy={vacancy}
          applicants={[{ applicationId: card.applicationId, applicantName: card.applicantName }]}
          onClose={onClose}
          onDone={onClose}
        />
      );
    case "deploy":
      return <OutcomeDialog item={item} outcome="hired" vacancy={vacancy} onClose={onClose} />;
    case "notHired":
      return <OutcomeDialog item={item} outcome="not_hired" vacancy={vacancy} onClose={onClose} />;
    case "removeFromEndorsement":
      return <RemoveDialog item={item} vacancy={vacancy} onClose={onClose} />;
    case "trainingFailed":
      return <TrainingFailedDialog item={item} vacancy={vacancy} onClose={onClose} />;
    case "drop":
      return <BoardDropDialog card={card} vacancy={vacancy} onClose={onClose} />;
    case "noShow":
      return <BoardNoShowDialog card={card} vacancy={vacancy} onClose={onClose} />;
    default:
      return null;
  }
}
