// Decision 55 remainder (A14 HR and admin): Settings → Email log. Which applicant emails were queued, sent, failed or
// expired; filters, server paging, and a CSV export of the filtered rows (no email address, no message, no company).
import { toCsv } from "../../lib/csv.js";

import { listEmailLog, listEmailLogForCsv } from "./email-log.repository.js";

export const CSV_ROW_LIMIT = 5000;
export const CSV_HEADER = ["Created", "Sent", "Applicant", "Job", "Update", "Delivery", "Attempts", "Error"];
const DELIVERY_LABELS = { pending: "Pending", sent: "Sent", failed: "Failed", expired: "Expired" };

const filtersOf = ({ status, from, to, vacancyId, applicationId, q }) => ({ status, from, to, vacancyId, applicationId, q });

/** GET /api/admin/email-log → { data, meta: { page, pageSize, total } } */
export async function getEmailLog(query) {
  const { page, pageSize } = query;
  const { rows, total } = await listEmailLog(filtersOf(query), { limit: pageSize, offset: (page - 1) * pageSize });
  return { data: rows, meta: { page, pageSize, total } };
}

/** Today in Philippine time, for the file name. */
const manilaDay = (now) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(now);

/** GET /api/admin/email-log/export.csv → { fileName, csv } (at most CSV_ROW_LIMIT rows, newest first). */
export async function exportEmailLog(query, now = new Date()) {
  const rows = await listEmailLogForCsv(filtersOf(query), CSV_ROW_LIMIT);
  const csv = toCsv(
    CSV_HEADER,
    rows.map((r) => [r.created, r.sent, r.applicantName, r.jobTitle, r.title, DELIVERY_LABELS[r.delivery] ?? r.delivery, r.attempts, r.errorCode]),
  );
  return { fileName: `vera-email-log-${manilaDay(now)}.csv`, csv };
}
