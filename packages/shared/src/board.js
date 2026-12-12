// Decision 58 (panel p13 / p15; A18): the Application board's columns. The API groups the cards with them and the web
// resolves the moves with them (apps/web/src/features/board/moves.js). Every application status is in exactly one
// column (apps/api/tests/shared-enums.test.js). The order is the stage order; Closed is last and collapsed.
import { APPLICATION_STATUS as A, VACANCY_STATUS as V } from "./statuses.js";

/**
 * The vacancies the board lists: published, not archived (drafts have no applications; archived vacancies are hidden
 * like on Job Vacancies). Decision 74: an applicant with no application on one of these is "Not applied to a job".
 */
export const BOARD_VACANCY_STATUSES = Object.freeze([V.OPEN, V.CLOSED, V.ENDORSING, V.FILLED]);

export const BOARD_COLUMN = Object.freeze({
  APPLIED: "applied",
  SHORTLISTED: "shortlisted",
  INTERVIEW: "interview",
  EVALUATED: "evaluated",
  ENDORSED: "endorsed",
  TRAINING: "training",
  REQUIREMENTS: "requirements",
  ORIENTATION: "orientation",
  DEPLOYED: "deployed",
  CLOSED: "closed",
});

export const BOARD_COLUMNS = Object.freeze([
  // A18 "Applied (waiting pool / not shortlisted)": the two not-shortlisted ends carry a badge and cannot move.
  { id: BOARD_COLUMN.APPLIED, label: "Applied", statuses: [A.WAITING_POOL, A.BELOW_THRESHOLD, A.PRESCREEN_FAILED] },
  { id: BOARD_COLUMN.SHORTLISTED, label: "Shortlisted", statuses: [A.SHORTLISTED] },
  { id: BOARD_COLUMN.INTERVIEW, label: "Initial interview", statuses: [A.INTERVIEW_CONFIRMED, A.INTERVIEW_SCHEDULED] }, // old rows
  // for_endorsement = an accepted rematch offer waiting for Notify; passed_awaiting_confirmation = old rows only
  { id: BOARD_COLUMN.EVALUATED, label: "Evaluated", statuses: [A.PASSED, A.FOR_ENDORSEMENT, A.PASSED_AWAITING_CONFIRMATION] },
  { id: BOARD_COLUMN.ENDORSED, label: "Endorsed / Final interview", statuses: [A.FINAL_INTERVIEW_SCHEDULED, A.ENDORSED] }, // endorsed: old rows
  { id: BOARD_COLUMN.TRAINING, label: "For training", statuses: [A.FOR_TRAINING] },
  { id: BOARD_COLUMN.REQUIREMENTS, label: "For requirements", statuses: [A.FOR_REQUIREMENTS] },
  { id: BOARD_COLUMN.ORIENTATION, label: "For orientation", statuses: [A.FOR_ORIENTATION, A.FOR_HIRING] }, // for_hiring: old rows
  { id: BOARD_COLUMN.DEPLOYED, label: "Deployed", statuses: [A.HIRED] },
  {
    id: BOARD_COLUMN.CLOSED,
    label: "Closed",
    statuses: [A.DROPPED, A.DID_NOT_PASS, A.NOT_SELECTED, A.STANDBY, A.NOT_HIRED, A.TRAINING_FAILED, A.ARCHIVED, A.TERMINATED],
  },
]);

export const BOARD_COLUMN_LABELS = Object.freeze(Object.fromEntries(BOARD_COLUMNS.map((c) => [c.id, c.label])));

const COLUMN_OF = new Map(BOARD_COLUMNS.flatMap((c) => c.statuses.map((status) => [status, c.id])));

/** The board column of an application status (null for an unknown value). */
export function boardColumnOf(status) {
  return COLUMN_OF.get(status) ?? null;
}
