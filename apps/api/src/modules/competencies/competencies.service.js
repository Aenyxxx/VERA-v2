// Decision 54 (p10; A14 HR and admin; A23; A32): the editable Competency Profile.
// - Sections A, B, C are fixed; each keeps 1–20 active items; delete = deactivate (ratings keep the item and their
//   own wording, competency_rating.competency_label); an item never moves to another section; a removed item's name
//   is never reused (competency_name_key is unique ignoring case over every item).
// - One save = one transaction under the exclusive profile lock (no other row lock: DATABASE_SCHEMA §8), a stale
//   page → 409, and one audit_log row per change (area competency_profile).
// - Changes apply to new evaluations only (A23): a saved rating keeps its wording, and reuse scores the source
//   interview's own items (WSM-03).
import { createHash } from "node:crypto";

import { AUDIT_ACTION, AUDIT_AREA } from "@vera/shared";

import { withTransaction } from "../../db/tx.js";
import { conflict, validationError } from "../../lib/errors.js";

import {
  deactivateItems,
  insertAuditRows,
  insertItems,
  listAllItems,
  listAuditLog,
  listProfile,
  lockProfile,
  renameItems,
  setDefaultWeights,
  setSortOrders,
} from "./competencies.repository.js";

const LOG_PAGE_SIZE = 20;
const sha256 = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const hundredths = (value) => Math.round(Number(value) * 100);

/**
 * The evaluation form's token (decision 54): sha-256 of the active items' (id, section, name), sorted by id.
 * Any add, remove or rename changes it; a reorder alone does not. The evaluate POST must send it back.
 * @param {{ sectionCode: string, items: { competencyId: string, competencyName: string }[] }[]} rubric listRubric()
 */
export function profileVersion(rubric) {
  const items = rubric
    .flatMap((section) => section.items.map((item) => [item.competencyId, section.sectionCode, item.competencyName]))
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return sha256(items);
}

/** The p10 page's token: the whole profile as shown (weights, items, order). A save sent from an older page → 409. */
function pageVersion(profile) {
  return sha256(profile.map((s) => [s.sectionCode, hundredths(s.defaultWeight), s.items.map((i) => [i.competencyId, i.name])]));
}

/** GET /api/admin/competency-profile */
export async function getProfile() {
  const sections = await listProfile();
  return { sections, version: pageVersion(sections) };
}

/** GET /api/admin/competency-profile/log?page= (newest first, 20 per page). */
export async function getLog({ page }) {
  const { rows, total } = await listAuditLog({ area: AUDIT_AREA.COMPETENCY_PROFILE, limit: LOG_PAGE_SIZE, offset: (page - 1) * LOG_PAGE_SIZE });
  return { data: rows, meta: { page, pageSize: LOG_PAGE_SIZE, total } };
}

/**
 * What the save changes, and its edit-log rows, from the profile read under the lock and the page sent.
 * Positions are 1-based within the section (the edit log shows "A2").
 */
function planChanges(current, sent, allItems) {
  const activeById = new Map(current.flatMap((s) => s.items.map((item, i) => [item.competencyId, { ...item, sectionCode: s.sectionCode, position: i + 1 }])));
  const sentIds = new Set(sent.flatMap((s) => s.items.filter((i) => i.competencyId).map((i) => i.competencyId)));

  // Every id must be an active item of the same section (the version matched, so anything else is a crafted request).
  for (const section of sent) {
    for (const item of section.items.filter((i) => i.competencyId)) {
      const known = activeById.get(item.competencyId);
      if (!known) throw validationError("Unknown item. Reload the page.");
      if (known.sectionCode !== section.sectionCode) throw validationError("An item cannot move to another section.");
    }
  }

  const removed = [...activeById.values()].filter((item) => !sentIds.has(item.competencyId));
  // Names an item may no longer take: every item that is not active after this save (removed earlier or now).
  const reserved = new Set([
    ...allItems.filter((i) => !i.isActive).map((i) => i.name.toLowerCase()),
    ...removed.map((i) => i.name.toLowerCase()),
  ]);

  const renames = [];
  const additions = [];
  const orders = [];
  const log = [];
  let sortOrder = 0;
  for (const section of sent) {
    section.items.forEach((item, i) => {
      sortOrder += 1;
      const position = i + 1;
      const known = item.competencyId ? activeById.get(item.competencyId) : null;
      const takesNewName = !known || known.name !== item.name;
      if (takesNewName && reserved.has(item.name.toLowerCase())) {
        throw conflict("A removed item already uses this name. Choose another name.");
      }
      if (!known) {
        additions.push({ sectionCode: section.sectionCode, name: item.name, sortOrder });
        log.push({ entityId: null, action: AUDIT_ACTION.ITEM_ADDED, before: null, after: { section: section.sectionCode, position, name: item.name } });
        return;
      }
      orders.push({ competencyId: known.competencyId, sortOrder });
      if (known.name !== item.name) {
        renames.push({ competencyId: known.competencyId, name: item.name });
        log.push({
          entityId: known.competencyId,
          action: AUDIT_ACTION.ITEM_RENAMED,
          before: { section: section.sectionCode, position: known.position, name: known.name },
          after: { section: section.sectionCode, position, name: item.name },
        });
      }
    });
  }
  for (const item of removed) {
    log.push({
      entityId: item.competencyId,
      action: AUDIT_ACTION.ITEM_REMOVED,
      before: { section: item.sectionCode, position: item.position, name: item.name },
      after: null,
    });
  }

  // A reorder = the kept items' relative order changed (an add or a removal alone is not a reorder).
  for (const section of sent) {
    const before = current.find((s) => s.sectionCode === section.sectionCode);
    const keptBefore = before.items.filter((i) => sentIds.has(i.competencyId)).map((i) => i.competencyId);
    const keptAfter = section.items.filter((i) => i.competencyId).map((i) => i.competencyId);
    if (keptBefore.join() !== keptAfter.join()) {
      log.push({
        entityId: section.sectionCode,
        action: AUDIT_ACTION.ITEMS_REORDERED,
        before: { order: before.items.map((i) => i.name) },
        after: { order: section.items.map((i) => i.name) },
      });
    }
  }

  const weightsBefore = Object.fromEntries(current.map((s) => [s.sectionCode, s.defaultWeight]));
  const weightsAfter = Object.fromEntries(sent.map((s) => [s.sectionCode, s.defaultWeight]));
  const weightsChanged = current.some((s) => hundredths(weightsBefore[s.sectionCode]) !== hundredths(weightsAfter[s.sectionCode]));
  if (weightsChanged) {
    log.push({ entityId: null, action: AUDIT_ACTION.DEFAULT_WEIGHTS_CHANGED, before: weightsBefore, after: weightsAfter });
  }

  return { removed, renames, additions, orders, weightsAfter: weightsChanged ? weightsAfter : null, log };
}

/**
 * PUT /api/admin/competency-profile { version, sections } (HR and admin, A14).
 * Locks: the exclusive profile lock only (DATABASE_SCHEMA §8); no vacancy, applicant or application row.
 */
export async function saveProfile(actorId, { version, sections: sent }) {
  const order = (code) => ["A", "B", "C"].indexOf(code);
  const sorted = [...sent].sort((a, b) => order(a.sectionCode) - order(b.sectionCode));

  return withTransaction(actorId, async (client) => {
    await lockProfile(client);
    const current = await listProfile(client);
    if (pageVersion(current) !== version) throw conflict("The competency profile changed. Reload the page.");
    const plan = planChanges(current, sorted, await listAllItems(client));
    if (plan.log.length === 0) return { sections: current, version, changes: 0 }; // nothing to save, nothing written

    if (plan.removed.length) await deactivateItems(client, plan.removed.map((i) => i.competencyId));
    if (plan.renames.length) await renameItems(client, plan.renames);
    if (plan.additions.length) {
      const inserted = await insertItems(client, plan.additions);
      const idByName = new Map(inserted.map((row) => [row.name.toLowerCase(), row.competencyId]));
      for (const row of plan.log) if (row.action === AUDIT_ACTION.ITEM_ADDED) row.entityId = idByName.get(row.after.name.toLowerCase());
    }
    if (plan.orders.length) await setSortOrders(client, plan.orders);
    if (plan.weightsAfter) await setDefaultWeights(client, plan.weightsAfter);
    await insertAuditRows(client, { area: AUDIT_AREA.COMPETENCY_PROFILE, actorId, rows: plan.log });

    const saved = await listProfile(client);
    return { sections: saved, version: pageVersion(saved), changes: plan.log.length };
  });
}
