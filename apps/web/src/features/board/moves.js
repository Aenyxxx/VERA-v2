// Decision 58 (A4, A18, A24; Q35): what a card may do on the Application board. An ALLOWLIST of HR actions, each mapped
// to an endpoint that already exists; it does NOT mirror the status machine's MOVES (statusMachine.js): the system-only
// moves there (the fill close-out, account deactivation) are never offered. The server still decides every move through
// transition(). moves.test.js checks every action against the real API routes and the status machine.
// Item 85 (owner): the board is the only view of a vacancy's endorsement page; cards move FORWARD only (a later
// column), and every allowed move asks HR to confirm first (no Undo window). Item 81's board shows only the
// endorsement stages, so the earlier actions (Schedule interview, Evaluate, Notify, Drop, No-show, reused ratings) are
// gone from here; their own pages keep them.
import { APPLICATION_STATUS as A, BOARD_COLUMN as C, BOARD_COLUMN_LABELS, BOARD_COLUMNS, boardColumnOf } from "@vera/shared";

const WITH_CLIENT_OPEN = [A.ENDORSED, A.FINAL_INTERVIEW_SCHEDULED, A.FOR_TRAINING, A.FOR_REQUIREMENTS, A.FOR_ORIENTATION, A.FOR_HIRING];

/**
 * The HR actions. `from` = card statuses, `to` = the statuses the server may write, `toColumn` = where the card is
 * dropped (Closed actions have their own drop zone, `closed:<id>`). `api` = the existing route ("METHOD /admin…";
 * `route` = where moves.test.js finds it). Every action opens a confirmation (BoardMoveDialogs.jsx): the three stage
 * steps the new Move confirm, the others their existing dialog with the same sentence.
 */
export const BOARD_ACTIONS = Object.freeze({
  proceed: {
    label: "Proceed",
    from: [A.FINAL_INTERVIEW_SCHEDULED],
    to: [A.FOR_TRAINING],
    toColumn: C.TRAINING,
    api: "POST /admin/endorsement-items/:id/advance",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "post", path: "/endorsement-items/:id/advance" },
  },
  trainingPassed: {
    label: "Training passed",
    from: [A.FOR_TRAINING],
    to: [A.FOR_REQUIREMENTS],
    toColumn: C.REQUIREMENTS,
    api: "POST /admin/endorsement-items/:id/advance",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "post", path: "/endorsement-items/:id/advance" },
  },
  forOrientation: {
    label: "For orientation",
    from: [A.FOR_REQUIREMENTS],
    to: [A.FOR_ORIENTATION],
    toColumn: C.ORIENTATION,
    api: "POST /admin/endorsement-items/:id/advance",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "post", path: "/endorsement-items/:id/advance" },
  },
  deploy: {
    label: "Mark as deployed",
    from: [A.FOR_ORIENTATION, A.FOR_HIRING],
    to: [A.HIRED],
    toColumn: C.DEPLOYED, // may fill the vacancy and run the close-out for everyone else
    api: "PATCH /admin/endorsement-items/:id/outcome",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "patch", path: "/endorsement-items/:id/outcome" },
  },
  notHired: {
    label: "Not hired",
    from: WITH_CLIENT_OPEN,
    to: [A.NOT_HIRED],
    toColumn: C.CLOSED,
    api: "PATCH /admin/endorsement-items/:id/outcome",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "patch", path: "/endorsement-items/:id/outcome" },
  },
  removeFromEndorsement: {
    label: "Remove from endorsement",
    from: [A.FINAL_INTERVIEW_SCHEDULED],
    to: [A.ARCHIVED],
    toColumn: C.CLOSED,
    api: "POST /admin/endorsement-items/:id/remove",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "post", path: "/endorsement-items/:id/remove" },
  },
  trainingFailed: {
    label: "Training failed",
    from: [A.FOR_TRAINING],
    to: [A.TRAINING_FAILED],
    toColumn: C.CLOSED,
    api: "POST /admin/endorsement-items/:id/training-failed",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "post", path: "/endorsement-items/:id/training-failed" },
  },
});

const ACTIONS = Object.entries(BOARD_ACTIONS).map(([id, action]) => ({ id, ...action }));

/** Why a move is refused (shown, and read out by the screen reader). */
export const REASONS = Object.freeze({
  deployed: "Deployed is final.",
  closed: "This application is closed.",
  backward: "Stages only move forward.",
  scheduleFinalFirst: "Schedule the final interview first (Details on the card).",
  noItem: "This applicant has no endorsement on file. Refresh the page.",
  chooseZone: "Drop the card on one of the Closed actions.",
});

const ORDER = BOARD_COLUMNS.map((c) => c.id);

/** The drop target of an action: its column, or its own zone in Closed. */
export const targetOf = (action) => (action.toColumn === C.CLOSED ? `${C.CLOSED}:${action.id}` : action.toColumn);

/** "Closed: Not hired", "For training", … (column labels from @vera/shared). */
export function targetLabel(target) {
  const [column, zone] = String(target).split(":");
  return zone ? `${BOARD_COLUMN_LABELS[C.CLOSED]}: ${BOARD_ACTIONS[zone]?.label ?? zone}` : (BOARD_COLUMN_LABELS[column] ?? column);
}

/** The card's actions, by status only (guards not checked). */
export const actionsFor = (card) => ACTIONS.filter((action) => action.from.includes(card.status));

/** The actions that close this card (each one a drop zone in Closed while the card is dragged). */
export const closingActionsFor = (card) => actionsFor(card).filter((action) => action.toColumn === C.CLOSED);

/** Why the card cannot move at all (no handle, no Move to), or null. */
export function lockedReason(card) {
  const column = boardColumnOf(card.status);
  if (column === C.DEPLOYED) return REASONS.deployed;
  if (column === C.CLOSED || column === null) return REASONS.closed;
  return null;
}

const refused = (reason) => ({ type: "refused", reason });
// every action here uses an endorsement-item route, so it needs the card's item; the server checks the status again
const allowed = (action, card) => (card.itemId ? { type: "confirm", action } : refused(REASONS.noItem));

/**
 * What dropping `card` on `target` does: { type: "confirm", action } (a later column, allowed now), or
 * { type: "refused", reason }, or { type: "none" } (its own column). `target` = a column id, or `closed:<actionId>`
 * for a Closed drop zone. Item 85: an earlier column is always refused, even where transition() would allow it.
 * @param {{ status: string, itemId?: string|null }} card
 * @param {string} target
 */
export function resolveMove(card, target) {
  const from = boardColumnOf(card.status);
  const [toColumn, zone] = String(target).split(":");
  if (toColumn === from && !zone) return { type: "none" };
  const locked = lockedReason(card);
  if (locked) return refused(locked);
  if (ORDER.indexOf(toColumn) < ORDER.indexOf(from)) return refused(REASONS.backward);

  if (toColumn === C.CLOSED) {
    const closing = closingActionsFor(card);
    const action = zone ? closing.find((a) => a.id === zone) : closing.length === 1 ? closing[0] : null;
    return action ? allowed(action, card) : refused(REASONS.chooseZone);
  }

  const action = actionsFor(card).find((a) => a.toColumn === toColumn);
  if (action) return allowed(action, card);
  // no action into that later column: the old endorsed row needs its final interview, else name the next step
  if (card.status === A.ENDORSED) return refused(REASONS.scheduleFinalFirst);
  const next = actionsFor(card).filter((a) => a.toColumn !== C.CLOSED);
  return refused(next.length > 0 ? `One stage at a time. Next: ${next.map((a) => a.label).join(" or ")}.` : REASONS.closed);
}

/**
 * The "Move to…" choices: every action of the card that is allowed now, with its result. Phones list only these
 * (p15); `reason` explains an empty list.
 */
export function moveTargets(card) {
  const locked = lockedReason(card);
  if (locked) return { targets: [], reason: locked };
  const results = actionsFor(card).map((action) => ({ action, target: targetOf(action), result: resolveMove(card, targetOf(action)) }));
  const targets = results.filter((r) => r.result.type === "confirm");
  if (targets.length > 0) return { targets, reason: null };
  // no choice: the first refusal (no item), else why the next stage is refused (the old endorsed row)
  const next = ORDER[ORDER.indexOf(boardColumnOf(card.status)) + 1];
  return { targets, reason: results.find((r) => r.result.type === "refused")?.result.reason ?? resolveMove(card, next).reason };
}

/** Item 85: the drop targets allowed for `card` now (columns and Closed zones); the others look disabled while it is dragged. */
export const allowedTargets = (card) => new Set(moveTargets(card).targets.map((t) => t.target));

export const NO_MOVE_BACK = "This can't be moved back on the board.";

/** Item 85: "Move <name> from <stage> to <target>?" (the new Move confirm's title). */
export function confirmQuestion(card, target) {
  return `Move ${card.applicantName} from ${BOARD_COLUMN_LABELS[boardColumnOf(card.status)]} to ${targetLabel(target)}?`;
}

/** Item 85 (owner): the sentence every board confirmation shows. */
export const confirmSentence = (card, target) => `${confirmQuestion(card, target)} ${NO_MOVE_BACK}`;
