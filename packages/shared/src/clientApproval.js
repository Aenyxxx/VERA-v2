// Decision 59: a client company approves a vacancy before HR publishes it (SQL enum client_approval_status on
// job_vacancy; append-only history in vacancy_approval_event, migration 20261206016000). The client sees one page,
// "Approve job vacancies"; HR still publishes after the approval, and pool matching starts on publish as before.

/** job_vacancy.client_approval_status (same order as the SQL enum). */
export const CLIENT_APPROVAL_STATUS = Object.freeze({
  NOT_SENT: "not_sent", // no approval request open: never sent, or taken back (owner: renamed from #22's not_required)
  PENDING: "pending",
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes_requested",
});

/** vacancy_approval_event.action (CHECK vacancy_approval_event_action_check). */
export const APPROVAL_EVENT_ACTION = Object.freeze({
  SENT: "sent",
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes_requested",
  WITHDRAWN: "withdrawn",
});

/** vacancy_approval_event.withdraw_reason, only on a withdrawn event (CHECK vacancy_approval_event_reason_check). */
export const WITHDRAW_REASON = Object.freeze({
  EDITED: "edited", // HR changed a field the client approves (a counted column or the deployment cities)
  ARCHIVED: "archived", // HR archived the draft
  FLAG_OFF: "flag_off", // HR turned the company's requires_client_approval off
});

/** A take-back applies only to a DRAFT in one of these states; any other state writes nothing. */
export const WITHDRAWABLE_APPROVAL_STATUSES = Object.freeze([CLIENT_APPROVAL_STATUS.PENDING, CLIENT_APPROVAL_STATUS.APPROVED]);

/** The client's comment: required 5–1000 for Request changes; optional (≤ 1000, blank = none) on Approve. */
export const CLIENT_COMMENT_LIMITS = Object.freeze({ min: 5, max: 1000 });

/** Publish guard message (owner wording): the company requires approval and the vacancy is not approved. */
export const WAITING_FOR_CLIENT_APPROVAL = "Waiting for client approval.";

/**
 * The publish guard (PRD FR-VAC-03), pure: null = may publish; otherwise the 409 message. Used by the API's publish
 * action and by seed:demo. Reopen of a closed vacancy is never guarded (it was published before).
 */
export function publishBlockReason({ requiresClientApproval, clientApprovalStatus }) {
  return requiresClientApproval && clientApprovalStatus !== CLIENT_APPROVAL_STATUS.APPROVED ? WAITING_FOR_CLIENT_APPROVAL : null;
}

/** HR's badge for the approval state (vacancy list, detail, form). */
export const CLIENT_APPROVAL_LABELS = Object.freeze({
  [CLIENT_APPROVAL_STATUS.NOT_SENT]: { label: "Not sent to the client", tone: "neutral" },
  [CLIENT_APPROVAL_STATUS.PENDING]: { label: "Waiting for the client", tone: "warning" },
  [CLIENT_APPROVAL_STATUS.APPROVED]: { label: "Approved by the client", tone: "success" },
  [CLIENT_APPROVAL_STATUS.CHANGES_REQUESTED]: { label: "Changes requested", tone: "error" },
});

/** The client's own wording (mockup): the three tabs and the list badge. */
export const CLIENT_TABS = Object.freeze([
  { status: CLIENT_APPROVAL_STATUS.PENDING, tab: "Needs approval", badge: "Waiting for you", tone: "warning" },
  { status: CLIENT_APPROVAL_STATUS.APPROVED, tab: "Approved", badge: "Approved", tone: "success" },
  { status: CLIENT_APPROVAL_STATUS.CHANGES_REQUESTED, tab: "Sent back", badge: "Sent back", tone: "neutral" },
]);

/** HR's approval history lines. */
export const APPROVAL_EVENT_LABELS = Object.freeze({
  [APPROVAL_EVENT_ACTION.SENT]: "Sent to the client",
  [APPROVAL_EVENT_ACTION.APPROVED]: "Approved by the client",
  [APPROVAL_EVENT_ACTION.CHANGES_REQUESTED]: "Changes requested",
  [APPROVAL_EVENT_ACTION.WITHDRAWN]: "Taken back",
});

export const WITHDRAW_REASON_LABELS = Object.freeze({
  [WITHDRAW_REASON.EDITED]: "edited",
  [WITHDRAW_REASON.ARCHIVED]: "archived",
  [WITHDRAW_REASON.FLAG_OFF]: "client approval turned off",
});
