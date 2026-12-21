// Decision 58 (accessibility): what dnd-kit's live region says while a card is dragged, and the instructions read with
// each drag handle. Pure functions of the card and the move result (moves.js), so every message is unit-tested
// (announcements.test.js): in the page, dnd-kit draws only the latest message (pick-up and the first "over" come in
// the same render).
import { BOARD_COLUMN_LABELS, boardColumnOf } from "@vera/shared";

import { resolveMove, targetLabel } from "./moves";

/** What a drop on the target would do, in words (item 85: every allowed move opens a confirmation). */
export function describeResult(result) {
  if (!result || result.type === "none") return "the same stage";
  if (result.type === "refused") return result.reason;
  return `${result.action.label}, opens a confirmation`;
}

export const SCREEN_READER_INSTRUCTIONS = {
  draggable:
    "To move a card, press Space or Enter. Use the arrow keys to choose a later stage, then press Space or Enter to drop it, or Escape to cancel. The Move to button lists the same choices.",
};

/** The announcements for DndContext. */
export function boardAnnouncements() {
  const cardOf = (active) => active.data.current?.card;
  const stageOf = (card) => BOARD_COLUMN_LABELS[boardColumnOf(card.status)];
  const about = (card, over) => describeResult(resolveMove(card, String(over.id)));
  return {
    onDragStart: ({ active }) => `Picked up ${cardOf(active).applicantName} from ${stageOf(cardOf(active))}.`,
    onDragOver: ({ active, over }) => {
      const card = cardOf(active);
      return over ? `${card.applicantName} is over ${targetLabel(over.id)}: ${about(card, over)}.` : `${card.applicantName} is not over a stage.`;
    },
    onDragEnd: ({ active, over }) => {
      const card = cardOf(active);
      return over ? `Dropped on ${targetLabel(over.id)}. ${about(card, over)}.` : `${card.applicantName} was dropped outside the stages.`;
    },
    onDragCancel: ({ active }) => `Move cancelled. ${cardOf(active).applicantName} stays in ${stageOf(cardOf(active))}.`,
  };
}
