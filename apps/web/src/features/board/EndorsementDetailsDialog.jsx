import { APPLICANT_TYPE_LABELS, APPLICATION_STATUS as A } from "@vera/shared";
import { CalendarClock, Printer } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SheetContent } from "@/components/ui/sheet";
import { FinalInterviewDialog } from "@/features/endorsements/EndorsementDialogs";
import { ItemInfo, OutcomeBadge } from "@/features/endorsements/OutcomesHistory";
import { formatDateTime } from "@/lib/format";
import { PHONE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";

/**
 * Item 85: what the List view showed per endorsed applicant, now behind the card's Details button: rank, applicant
 * type, the batch (sent date + Printable page), the client's decision, the final interview (Philippine time),
 * instructions and HR's remarks; plus Schedule final interview (an old `endorsed` row) or Change time (decision 14),
 * which open the existing dialog in its place. `item` / `batch` come from GET /admin/endorsements/:vacancyId (null when
 * that list has no row for the card). A bottom sheet on phones, a dialog otherwise.
 */
export function EndorsementDetailsDialog({ card, item, batch, vacancyId, onClose }) {
  const phone = useMediaQuery(PHONE_QUERY);
  const [scheduling, setScheduling] = useState(false);
  const canSchedule = card.status === A.ENDORSED || card.status === A.FINAL_INTERVIEW_SCHEDULED;
  const rescheduling = card.status === A.FINAL_INTERVIEW_SCHEDULED;

  if (scheduling) {
    const finalItem = {
      itemId: card.itemId,
      applicantName: card.applicantName,
      status: card.status,
      clientInterviewAt: item?.clientInterviewAt ?? null,
      finalInterviewDetails: item?.finalInterviewDetails ?? null,
    };
    return <FinalInterviewDialog item={finalItem} onClose={onClose} />;
  }

  const content = (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Endorsement details: {card.applicantName}</DialogTitle>
        <DialogDescription>{item ? `Rank #${item.rank} · ${APPLICANT_TYPE_LABELS[item.applicantType]}` : "No endorsement row on file."}</DialogDescription>
      </DialogHeader>
      {item && (
        <div className="flex flex-wrap items-center gap-2">
          <OutcomeBadge outcome={item.outcome} />
        </div>
      )}
      {item && (item.outcomeRemarks || item.clientInterviewAt || item.finalInterviewDetails) && <ItemInfo item={item} />}
      {batch && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-subtle px-3 py-2.5">
          <span className="text-body-sm text-text">Endorsement sent {formatDateTime(batch.sentAt)}</span>
          <Link to={`/admin/endorsements/${vacancyId}/print/${batch.endorsementId}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
            <Printer aria-hidden="true" />
            Printable page
          </Link>
        </div>
      )}
      {canSchedule && (
        <DialogFooter>
          <Button
            type="button"
            variant={rescheduling ? "secondary" : "default"}
            aria-label={rescheduling ? `Change ${card.applicantName}'s final interview time` : `Schedule ${card.applicantName}'s final interview`}
            onClick={() => setScheduling(true)}
          >
            <CalendarClock aria-hidden="true" />
            {rescheduling ? "Change time" : "Schedule final interview"}
          </Button>
        </DialogFooter>
      )}
    </div>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {phone ? (
        <SheetContent side="bottom" className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto rounded-t-xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-body">
          {content}
        </SheetContent>
      ) : (
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">{content}</DialogContent>
      )}
    </Dialog>
  );
}
