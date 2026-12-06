// Decision 58 (accessibility): what dnd-kit's live region says while a card is dragged, and the instructions read with
// each drag handle. Pure functions of the card and the move result (moves.js), so every message is unit-tested
// (announcements.test.js): in the page, dnd-kit draws only the latest message (pick-up and the first "over" come in
// the same render).
import { BOARD_COLUMN_LABELS, boardColumnOf } from "@vera/shared";

import { resolveMove, targetLabel, UNDO_MS } from "./moves";

/** What a drop on the target would do, in words. */
export function describeResult(result) {
  if (!result || result.type === "none") return "the same stage";
  if (result.type === "refused") return result.reason;
  if (result.type === "simple") return `${result.action.label}, you can undo for ${UNDO_MS / 1000} seconds`;
  return `${result.action.label}, ${result.type === "dialog" ? "opens a confirmation" : "opens its page"}`;
}

export const SCREEN_READER_INSTRUCTIONS = {
  draggable:
    "To move a card, press Space or Enter. Use the arrow keys to choose a stage, then press Space or Enter to drop it, or Escape to cancel. The Move to button lists the same choices.",
};

/**
 * The announcements for DndContext. `getContext` gives the move context ({ vacancy, now }) at the time of each event.
 * @param {() => { vacancy?: object, now?: Date }} getContext
 */
export function boardAnnouncements(getContext) {
  const cardOf = (active) => active.data.current?.card;
  const stageOf = (card) => BOARD_COLUMN_LABELS[boardColumnOf(card.status)];
  const about = (card, over) => describeResult(resolveMove(card, String(over.id), getContext()));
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
