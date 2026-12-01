// Email outbox worker (decision 55 core). notify() queues applicant notices as email_status 'pending'; this worker
// sends them over Gmail SMTP. Each email is its own short transaction (owner, Dec 2, 2026):
//   begin → lock ONE pending row (for update of n skip locked) → send → mark it → commit
// so a later failure or rollback can never re-send an email that was already delivered, and no connection is held
// across many SMTP calls. Up to 20 emails per run, one run every 15 s, only when JOBS_ENABLED=true and SMTP is set.
// Logs never hold addresses, names or text: only counts, notification ids and short error codes (rule 9).
import { createMailer, missingSmtpKeys, renderEmail } from "../lib/mailer.js";

export const BATCH_SIZE = 20;
export const MAX_ATTEMPTS = 3;
export const MAX_AGE_MS = 24 * 60 * 60 * 1000; // owner: older pending rows are not sent ("expired before sending")
export const INTERVAL_MS = 15_000;

// The oldest pending row not yet tried in this run ($1). The template is left-joined: no active template → not sent.
export const NEXT_PENDING_SQL = `
  select n.notification_id, n.title, n.message, n.link_path, n.email_attempts, n.created_at,
         u.email, a.first_name, t.subject, t.body
    from public.notification n
    join public.user_account u on u.user_account_id = n.user_account_id
    left join public.applicant a on a.user_account_id = n.user_account_id
    left join public.email_template t on t.template_key = n.notification_type and t.is_active
   where n.email_status = 'pending'
     and not (n.notification_id = any($1::uuid[]))
   order by n.created_at
   limit 1
   for update of n skip locked`;

/** A short, PII-free error for email_error: the nodemailer code and SMTP reply code only, never the message. */
export function shortError(error) {
  return [error?.code, error?.responseCode].filter(Boolean).join(" ").slice(0, 40) || "SEND_FAILED";
}

async function mark(client, id, fields) {
  const sets = Object.keys(fields).map((column, i) => `${column} = $${i + 2}`);
  await client.query(`update public.notification set ${sets.join(", ")} where notification_id = $1`, [id, ...Object.values(fields)]);
}

/**
 * Sends at most one email in its own transaction. Returns "sent" | "retry" | "failed" | "expired" | "skipped",
 * null when nothing is pending, or "error" when the database step failed (that row's transaction is rolled back).
 */
export async function processOne({ pool, mailer, origin, now, tried, logger }) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(NEXT_PENDING_SQL, [tried]);
    const row = rows[0];
    if (!row) {
      await client.query("COMMIT");
      return null;
    }
    tried.push(row.notification_id);

    let outcome;
    if (!row.subject) {
      await mark(client, row.notification_id, { email_status: "not_required" }); // template removed or inactive
      outcome = "skipped";
    } else if (now.getTime() - new Date(row.created_at).getTime() > MAX_AGE_MS) {
      await mark(client, row.notification_id, { email_status: "failed", email_error: "expired before sending" });
      outcome = "expired";
    } else {
      const attempts = row.email_attempts + 1;
      try {
        const email = renderEmail(
          { subject: row.subject, body: row.body },
          { title: row.title, message: row.message, firstName: row.first_name, link: `${origin}${row.link_path ?? "/applicant"}` },
        );
        await mailer.send({ to: row.email, ...email });
        await mark(client, row.notification_id, { email_status: "sent", email_sent_at: now, email_attempts: attempts, email_error: null });
        outcome = "sent";
      } catch (error) {
        const status = attempts >= MAX_ATTEMPTS ? "failed" : "pending";
        await mark(client, row.notification_id, { email_status: status, email_attempts: attempts, email_error: shortError(error) });
        logger?.warn({ notificationId: row.notification_id, code: shortError(error), attempts }, "email not sent");
        outcome = status === "failed" ? "failed" : "retry";
      }
    }
    await client.query("COMMIT");
    return outcome;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    logger?.error({ code: error?.code }, "email worker: database error");
    return "error";
  } finally {
    client.release();
  }
}

/** One run: up to BATCH_SIZE emails, each in its own transaction; stops early when nothing is pending or on a DB error. */
export async function runEmailBatch({ pool, mailer, origin, now = new Date(), logger }) {
  const counts = { sent: 0, retry: 0, failed: 0, expired: 0, skipped: 0, error: 0 };
  const tried = [];
  for (let i = 0; i < BATCH_SIZE; i += 1) {
    const outcome = await processOne({ pool, mailer, origin, now, tried, logger });
    if (outcome === null) break;
    counts[outcome] += 1;
    if (outcome === "error") break;
  }
  return counts;
}

/**
 * Starts the worker: off (null) unless JOBS_ENABLED is true and every SMTP key is set (the warning names the missing
 * keys, never values). Runs never overlap. Returns { stop, tick } for tests and shutdown.
 */
export function startEmailWorker({ env, pool, logger, mailer = null, setIntervalFn = setInterval, clearIntervalFn = clearInterval }) {
  if (!env.JOBS_ENABLED) return null;
  const missing = missingSmtpKeys(env);
  if (missing.length > 0) {
    logger.warn({ missing }, "email worker is off: SMTP settings are missing");
    return null;
  }
  const sender = mailer ?? createMailer(env);
  let running = false;

  async function tick() {
    if (running) return;
    running = true;
    try {
      const counts = await runEmailBatch({ pool, mailer: sender, origin: env.WEB_ORIGIN, logger });
      if (Object.values(counts).some((n) => n > 0)) logger.info(counts, "email worker run");
    } finally {
      running = false;
    }
  }

  const timer = setIntervalFn(tick, INTERVAL_MS);
  timer?.unref?.();
  logger.info("email worker started");
  return { tick, stop: () => clearIntervalFn(timer) };
}
