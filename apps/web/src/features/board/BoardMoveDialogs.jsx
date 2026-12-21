import { Loader2 } from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SheetContent } from "@/components/ui/sheet";
import { useAdvanceStage } from "@/features/endorsements/api";
import { OutcomeDialog, RemoveDialog, TrainingFailedDialog } from "@/features/endorsements/EndorsementDialogs";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";

import { confirmQuestion, confirmSentence, NO_MOVE_BACK, targetLabel, targetOf } from "./moves";

/**
 * Item 85: the Move confirm of the three stage steps (Proceed, Training passed, For orientation; the existing
 * /advance route). It replaces item 81's 6 s Undo: nothing is sent before Move. It opens on Cancel, so Enter alone
 * never moves anyone; Move is disabled while the request runs (a double click sends one request). Success → the
 * owner's toast; an error → the dialog closes and the server's message shows (the card returns). Not ConfirmDialog
 * (shared with the applicant pages): this one needs the initial focus on Cancel.
 */
function BoardAdvanceDialog({ card, action, onClose }) {
  const phone = useMediaQuery(PHONE_QUERY);
  const advance = useAdvanceStage();
  const cancelRef = useRef(null);
  const target = targetOf(action);
  const pending = advance.isPending; // disables Move (and Cancel) from the first click: a double click sends one request

  function move() {
    advance.mutate(
      { itemId: card.itemId, to: action.to[0] },
      {
        onSuccess: () => {
          // decision 58 (owner): the in-app notice always goes out; the email depends on the type's active template (55)
          toast.success(`${card.applicantName} moved to ${targetLabel(target)}. They were notified in VERA.`);
          onClose();
        },
        onError: (error) => {
          toast.error(error.message);
          onClose();
        },
      },
    );
  }

  const content = (
    <div className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{confirmQuestion(card, target)}</DialogTitle>
        <DialogDescription>{NO_MOVE_BACK}</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button ref={cancelRef} type="button" variant="secondary" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="button" onClick={move} disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
          Move
        </Button>
      </DialogFooter>
    </div>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      {phone ? (
        <SheetContent
          side="bottom"
          initialFocus={cancelRef}
          className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto rounded-t-xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-body"
        >
          {content}
        </SheetContent>
      ) : (
        <DialogContent initialFocus={cancelRef} className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          {content}
        </DialogContent>
      )}
    </Dialog>
  );
}

/**
 * Decision 58 (A4, A24) / item 85: every board move opens a confirmation. The stage steps open the Move confirm; a move
 * with consequences or input opens the EXISTING dialog of that action with the same sentence added (one dialog; its
 * errors stay inside it, so typed remarks or a reason are not lost). Cancel is the undo. `onClose` runs after Cancel,
 * an error of the Move confirm, and a success (the board refetches).
 */
export function BoardMoveDialog({ move, vacancy, onClose }) {
  const { card, action } = move;
  const item = { itemId: card.itemId, applicantName: card.applicantName, status: card.status };
  const note = confirmSentence(card, targetOf(action));
  switch (action.id) {
    case "proceed":
    case "trainingPassed":
    case "forOrientation":
      return <BoardAdvanceDialog card={card} action={action} onClose={onClose} />;
    case "deploy":
      return <OutcomeDialog item={item} outcome="hired" vacancy={vacancy} note={note} onClose={onClose} />;
    case "notHired":
      return <OutcomeDialog item={item} outcome="not_hired" vacancy={vacancy} note={note} onClose={onClose} />;
    case "removeFromEndorsement":
      return <RemoveDialog item={item} vacancy={vacancy} note={note} onClose={onClose} />;
    case "trainingFailed":
      return <TrainingFailedDialog item={item} vacancy={vacancy} note={note} onClose={onClose} />;
    default:
      return null;
  }
}
