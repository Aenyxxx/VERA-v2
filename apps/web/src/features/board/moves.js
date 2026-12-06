// Decision 58 (A4, A18, A24; Q35): what a card may do on the Application board. An ALLOWLIST of HR actions, each mapped
// to an endpoint (or page) that already exists; it does NOT mirror the status machine's MOVES (statusMachine.js): the
// system-only moves there (the automatic shortlist, a recompute below the threshold, the close-out, account
// deactivation, expiry) are refused here with a reason. The server still decides every move through transition().
// moves.test.js checks every action against the real API routes and the status machine.
import { APPLICATION_STATUS as A, BOARD_COLUMN as C, BOARD_COLUMN_LABELS, BOARD_COLUMNS, boardColumnOf, VACANCY_STATUS as V } from "@vera/shared";

import { evaluateState, noShowState } from "@/features/interviews/rules";

/** The Undo window of a simple move (A4): nothing is sent before it ends. */
export const UNDO_MS = 6000;

const WITH_CLIENT_OPEN = [A.ENDORSED, A.FINAL_INTERVIEW_SCHEDULED, A.FOR_TRAINING, A.FOR_REQUIREMENTS, A.FOR_ORIENTATION, A.FOR_HIRING];

/**
 * The HR actions. `from` = card statuses, `to` = the statuses the server may write, `toColumn` = where the card is
 * dropped (Closed actions have their own drop zone, `closed:<id>`), `kind`:
 * - simple: one step forward, no input, only the applicant's own notice → delayed commit with Undo (A4);
 * - dialog: the existing confirm / dialog opens; Cancel is the undo (A24);
 * - page: the existing page opens (input needed there); leaving it is the undo.
 * `api` = the existing route ("METHOD /admin…"; `route` = where moves.test.js finds it), `page` = the existing web page.
 */
export const BOARD_ACTIONS = Object.freeze({
  proceed: {
    label: "Proceed",
    from: [A.FINAL_INTERVIEW_SCHEDULED],
    to: [A.FOR_TRAINING],
    toColumn: C.TRAINING,
    kind: "simple",
    api: "POST /admin/endorsement-items/:id/advance",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "post", path: "/endorsement-items/:id/advance" },
  },
  trainingPassed: {
    label: "Training passed",
    from: [A.FOR_TRAINING],
    to: [A.FOR_REQUIREMENTS],
    toColumn: C.REQUIREMENTS,
    kind: "simple",
    api: "POST /admin/endorsement-items/:id/advance",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "post", path: "/endorsement-items/:id/advance" },
  },
  forOrientation: {
    label: "For orientation",
    from: [A.FOR_REQUIREMENTS],
    to: [A.FOR_ORIENTATION],
    toColumn: C.ORIENTATION,
    kind: "simple",
    api: "POST /admin/endorsement-items/:id/advance",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "post", path: "/endorsement-items/:id/advance" },
  },
  scheduleInterview: {
    label: "Schedule interview",
    from: [A.SHORTLISTED],
    to: [A.INTERVIEW_CONFIRMED],
    toColumn: C.INTERVIEW,
    kind: "page",
    page: "/admin/screening/:vacancyId/:applicationId/schedule",
    api: "POST /admin/interviews",
    route: { module: "interviews", router: "adminInterviewsRouter", mount: "", method: "post", path: "/interviews" },
  },
  reuseRatings: {
    label: "Compute final score (reused ratings)",
    from: [A.SHORTLISTED],
    to: [A.PASSED, A.DID_NOT_PASS],
    toColumn: C.EVALUATED,
    kind: "page", // the review sheet, with its own confirm
    page: "/admin/screening/:vacancyId/:applicationId",
    api: "POST /admin/applications/:id/evaluation/reuse",
    route: { module: "evaluations", router: "evaluationsRouter", mount: "", method: "post", path: "/applications/:id/evaluation/reuse" },
  },
  evaluate: {
    label: "Evaluate",
    from: [A.INTERVIEW_CONFIRMED],
    to: [A.PASSED, A.DID_NOT_PASS],
    toColumn: C.EVALUATED,
    kind: "page",
    page: "/admin/interviews/:vacancyId/:applicationId",
    api: "POST /admin/applications/:id/evaluation",
    route: { module: "evaluations", router: "evaluationsRouter", mount: "", method: "post", path: "/applications/:id/evaluation" },
  },
  notify: {
    label: "Notify and endorse",
    from: [A.PASSED, A.FOR_ENDORSEMENT],
    to: [A.ENDORSED], // then final_interview_scheduled in the same transaction (decision 39-3)
    toColumn: C.ENDORSED,
    kind: "dialog",
    api: "POST /admin/vacancies/:id/notify",
    route: { module: "ranking", router: "adminRankingRouter", mount: "/vacancies", method: "post", path: "/:id/notify" },
  },
  deploy: {
    label: "Mark as deployed",
    from: [A.FOR_ORIENTATION, A.FOR_HIRING],
    to: [A.HIRED],
    toColumn: C.DEPLOYED,
    kind: "dialog", // may fill the vacancy and run the close-out for everyone else
    api: "PATCH /admin/endorsement-items/:id/outcome",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "patch", path: "/endorsement-items/:id/outcome" },
  },
  notHired: {
    label: "Not hired",
    from: WITH_CLIENT_OPEN,
    to: [A.NOT_HIRED],
    toColumn: C.CLOSED,
    kind: "dialog",
    api: "PATCH /admin/endorsement-items/:id/outcome",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "patch", path: "/endorsement-items/:id/outcome" },
  },
  removeFromEndorsement: {
    label: "Remove from endorsement",
    from: [A.FINAL_INTERVIEW_SCHEDULED],
    to: [A.ARCHIVED],
    toColumn: C.CLOSED,
    kind: "dialog",
    api: "POST /admin/endorsement-items/:id/remove",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "post", path: "/endorsement-items/:id/remove" },
  },
  trainingFailed: {
    label: "Training failed",
    from: [A.FOR_TRAINING],
    to: [A.TRAINING_FAILED],
    toColumn: C.CLOSED,
    kind: "dialog",
    api: "POST /admin/endorsement-items/:id/training-failed",
    route: { module: "endorsements", router: "endorsementsRouter", mount: "", method: "post", path: "/endorsement-items/:id/training-failed" },
  },
  drop: {
    label: "Drop application",
    from: [A.SHORTLISTED],
    to: [A.DROPPED],
    toColumn: C.CLOSED,
    kind: "dialog",
    api: "POST /admin/applications/:id/drop",
    route: { module: "screening", router: "screeningRouter", mount: "", method: "post", path: "/applications/:id/drop" },
  },
  noShow: {
    label: "Mark no-show",
    from: [A.INTERVIEW_CONFIRMED, A.INTERVIEW_SCHEDULED],
    to: [A.DROPPED],
    toColumn: C.CLOSED,
    kind: "dialog",
    api: "POST /admin/interviews/:id/no-show",
    route: { module: "interviews", router: "adminInterviewsRouter", mount: "", method: "post", path: "/interviews/:id/no-show" },
  },
});

const ACTIONS = Object.entries(BOARD_ACTIONS).map(([id, action]) => ({ id, ...action }));

/** Why a move is refused (shown, and read out by the screen reader). */
export const REASONS = Object.freeze({
  deployed: "Deployed is final.",
  notShortlisted: "This application is closed: it did not reach the shortlist.",
  closed: "This application is closed.",
  toApplied: "Cards return to Applied only through the automatic shortlist or a new resume's matching.",
  shortlistAutomatic: "The shortlist is automatic: VERA shortlists the top 2 × slots by matching score.",
  onlyShortlisted: "Only shortlisted applicants move on. The shortlist is automatic.",
  backward: "Stages only move forward.",
  appliedToClosed: "Waiting applicants leave only through the shortlist or the vacancy close-out.",
  passedToClosed: "Passed applicants move to standby only when the vacancy fills or is archived.",
  scheduleFinalFirst: "Schedule the final interview first (Endorsement Management).",
  oldAwaiting: "Old row: it moves only at the vacancy close-out.",
  oldInterview: "Old unconfirmed interview: mark a no-show.",
  verifyFirst: "Verify the resume and documents first (Resume Screening).",
  ratingsOnFile: "This applicant has ratings on file: drag to Evaluated to compute the final score from them.",
  interviewFirst: "Schedule and hold the interview first.",
  noInterview: "This interview is no longer open. Refresh the page.",
  noItem: "This applicant has no endorsement on file. Refresh the page.",
  chooseZone: "Drop the card on one of the Closed actions.",
});

const NOTIFY_VACANCY = [V.OPEN, V.CLOSED, V.ENDORSING];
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
  if (card.status === A.BELOW_THRESHOLD || card.status === A.PRESCREEN_FAILED) return REASONS.notShortlisted;
  if (column === C.CLOSED || column === null) return REASONS.closed;
  return null;
}

/** The card-level guard of an allowed action: the refusal text, or null. Mirrors the API, which stays the real check. */
function guardOf(action, card, { vacancy, now }) {
  // the endorsement-item routes (/advance, /outcome, /remove, /training-failed) need the card's item; nothing else does
  if (action.route.module === "endorsements" && !card.itemId) return REASONS.noItem;
  switch (action.id) {
    case "scheduleInterview":
      if (card.nextStep === "schedule_interview") return null;
      return card.nextStep === "reuse_ratings" ? REASONS.ratingsOnFile : REASONS.verifyFirst;
    case "reuseRatings":
      if (card.nextStep === "reuse_ratings") return null;
      return card.nextStep === "schedule_interview" ? REASONS.interviewFirst : REASONS.verifyFirst;
    case "evaluate":
      return card.interview ? evaluateState(card.interview, now).reason : REASONS.noInterview;
    case "noShow":
      return card.interview ? noShowState(card.interview, now).reason : REASONS.noInterview;
    case "notify":
      return vacancy && !NOTIFY_VACANCY.includes(vacancy.status)
        ? `This vacancy is ${vacancy.status}; its applicants can no longer be notified.`
        : null;
    default: // Drop and the endorsement-item steps: the server checks the status under its locks
      return null;
  }
}

const refused = (reason) => ({ type: "refused", reason });
const allowed = (action, card, context) => {
  const reason = guardOf(action, card, context);
  return reason ? refused(reason) : { type: action.kind, action };
};

/**
 * What dropping `card` on `target` does: { type: "simple" | "dialog" | "page", action } or { type: "refused", reason }
 * or { type: "none" } (its own column). `target` = a column id, or `closed:<actionId>` for a Closed drop zone.
 * @param {{ status: string, nextStep?: string|null, interview?: object|null, itemId?: string|null }} card
 * @param {string} target
 * @param {{ vacancy?: { status: string }, now?: Date }} [context]
 */
export function resolveMove(card, target, { vacancy, now = new Date() } = {}) {
  const context = { vacancy, now };
  const from = boardColumnOf(card.status);
  const [toColumn, zone] = String(target).split(":");
  if (toColumn === from && !zone) return { type: "none" };
  const locked = lockedReason(card);
  if (locked) return refused(locked);
  if (toColumn === C.APPLIED) return refused(REASONS.toApplied);
  if (from === C.APPLIED) {
    if (toColumn === C.CLOSED) return refused(REASONS.appliedToClosed);
    return refused(toColumn === C.SHORTLISTED ? REASONS.shortlistAutomatic : REASONS.onlyShortlisted);
  }

  if (toColumn === C.CLOSED) {
    const closing = closingActionsFor(card);
    if (closing.length === 0) return refused(REASONS.passedToClosed); // Evaluated (Deployed is locked above)
    const action = zone ? closing.find((a) => a.id === zone) : closing.length === 1 ? closing[0] : null;
    if (!action) return refused(REASONS.chooseZone);
    return allowed(action, card, context);
  }

  if (ORDER.indexOf(toColumn) < ORDER.indexOf(from)) return refused(REASONS.backward);
  const action = actionsFor(card).find((a) => a.toColumn === toColumn);
  if (action) return allowed(action, card, context);

  // no action into that column: explain the old rows, else name the next step
  if (card.status === A.PASSED_AWAITING_CONFIRMATION) return refused(REASONS.oldAwaiting);
  if (card.status === A.INTERVIEW_SCHEDULED) return refused(REASONS.oldInterview);
  if (card.status === A.ENDORSED) return refused(REASONS.scheduleFinalFirst);
  const next = actionsFor(card).filter((a) => a.toColumn !== C.CLOSED);
  return refused(next.length > 0 ? `One stage at a time. Next: ${next.map((a) => a.label).join(" or ")}.` : REASONS.closed);
}

/**
 * The "Move to…" choices: every action of the card that is allowed now, with its result. Phones list only these
 * (p15); `reason` explains an empty list.
 */
export function moveTargets(card, context = {}) {
  const locked = lockedReason(card);
  if (locked) return { targets: [], reason: locked };
  const results = actionsFor(card).map((action) => ({ action, target: targetOf(action), result: resolveMove(card, targetOf(action), context) }));
  const targets = results.filter((r) => r.result.type !== "refused");
  if (targets.length > 0) return { targets, reason: null };
  // no choice: the first guard that refused, else why the next stage is refused (e.g. the automatic shortlist)
  const next = ORDER[ORDER.indexOf(boardColumnOf(card.status)) + 1];
  return { targets, reason: results.find((r) => r.result.type === "refused")?.result.reason ?? resolveMove(card, next, context).reason };
}

/** The API path of an action for a card (":id" = the endorsement item, interview, application or vacancy). */
export function apiPath(action, card, vacancyId) {
  const [, path] = action.api.split(" ");
  const id = {
    endorsements: card.itemId,
    interviews: card.interview?.interviewId,
    evaluations: card.applicationId,
    screening: card.applicationId,
    ranking: vacancyId,
  }[action.route.module];
  return path.replace(":id", id);
}

/** The existing web page of a page action, for a card. */
export function pagePath(action, card, vacancyId) {
  return action.page.replace(":vacancyId", vacancyId).replace(":applicationId", card.applicationId);
}
