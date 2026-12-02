// Decision 52 (p9; A3): reapply rules in System Settings → Reapply rules (HR and admin, A14). The default rule
// (system_setting default_reapply_rule) applies to every client without its own rule; a new vacancy copies its client's
// effective rule (vacancies.service.js), so changing a rule here never changes an existing vacancy.
import { DEFAULT_REAPPLY_RULE } from "@vera/shared";

import { pool } from "../../db/pool.js";
import { withTransaction } from "../../db/tx.js";
import { notFound } from "../../lib/errors.js";

import {
  deleteCompanyRule,
  findCompanyRule,
  findDefaultRuleRow,
  listCompanyRules,
  saveDefaultRule,
  upsertCompanyRule,
} from "./reapply-rules.repository.js";
import { reapplyRuleSchema } from "./reapply-rules.schemas.js";

const ruleOf = ({ waitValue, waitUnit, appliesTo, countsFrom, allowEarly }) => ({ waitValue, waitUnit, appliesTo, countsFrom, allowEarly });

/** The default rule; the shared fallback if the setting row is missing or not a valid rule. */
export async function getDefaultRule(db = pool) {
  const parsed = reapplyRuleSchema.safeParse(await findDefaultRuleRow(db));
  return parsed.success ? parsed.data : { ...DEFAULT_REAPPLY_RULE };
}

/**
 * The rule a new vacancy of this client copies: { source: "company" | "default", companyName, rule }.
 * @throws 404 for an unknown company
 */
export async function getEffectiveRule(companyId, db = pool) {
  const row = await findCompanyRule(companyId, db);
  if (!row) throw notFound("Company not found.");
  if (row.hasRule) return { source: "company", companyName: row.companyName, rule: ruleOf(row) };
  return { source: "default", companyName: row.companyName, rule: await getDefaultRule(db) };
}

/** GET /api/admin/reapply-rules → { default, companies: [{ companyId, companyName, rule | null }] } */
export async function getReapplyRules() {
  const [defaultRule, rows] = await Promise.all([getDefaultRule(), listCompanyRules()]);
  return {
    default: defaultRule,
    companies: rows.map((row) => ({ companyId: row.companyId, companyName: row.companyName, rule: row.hasRule ? ruleOf(row) : null })),
  };
}

export async function setDefaultRule(rule, userId) {
  await withTransaction(userId, (client) => saveDefaultRule(client, rule, userId));
  return getDefaultRule();
}

export async function setCompanyRule(companyId, rule, userId) {
  await withTransaction(userId, async (client) => {
    if (!(await findCompanyRule(companyId, client))) throw notFound("Company not found.");
    await upsertCompanyRule(client, companyId, rule, userId);
  });
  return getEffectiveRule(companyId);
}

/** The client goes back to the default rule. */
export async function useDefaultRule(companyId, userId) {
  await withTransaction(userId, async (client) => {
    if (!(await findCompanyRule(companyId, client))) throw notFound("Company not found.");
    await deleteCompanyRule(client, companyId);
  });
  return getEffectiveRule(companyId);
}
