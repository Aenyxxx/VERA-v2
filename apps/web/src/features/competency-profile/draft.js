// Decision 54 (p10): the page's local draft of the Competency Profile, its checks, the list of changes the confirm
// shows, and the edit-log wording. Pure functions (no React), so the rules are tested on their own; the API checks
// every rule again (competencies.service.js) and refuses a removed item's name (409), which the page cannot know.
import { ITEM_NAME_MAX } from "@vera/shared";

let nextKey = 0;
const newKey = () => `new-${++nextKey}`;

/** The draft from GET /admin/competency-profile: weights as text (form fields), every item with a stable key. */
export function toDraft(profile) {
  return profile.sections.map((s) => ({
    sectionCode: s.sectionCode,
    sectionName: s.sectionName,
    defaultWeight: String(s.defaultWeight),
    items: s.items.map((item) => ({ key: item.competencyId, competencyId: item.competencyId, name: item.name })),
  }));
}

export const blankItem = () => ({ key: newKey(), name: "" });

const clean = (name) => name.trim().replace(/\s+/g, " ");
const hundredths = (text) => Math.round(Number(text) * 100);

/** The weights total in percent (2 dp), ignoring fields that are not numbers. */
export function weightTotal(draft) {
  return draft.reduce((sum, s) => sum + (Number.isFinite(Number(s.defaultWeight)) ? hundredths(s.defaultWeight) : 0), 0) / 100;
}

/**
 * The checks before the confirm opens: { items: { [key]: message }, weights: { [code]: message }, total: message }.
 * An empty object = nothing to fix.
 */
export function draftErrors(draft) {
  const errors = { items: {}, weights: {} };
  const seen = new Map();
  for (const section of draft) {
    for (const item of section.items) {
      const name = clean(item.name);
      if (!name) errors.items[item.key] = "Enter the item's name.";
      else if (name.length > ITEM_NAME_MAX) errors.items[item.key] = `Use at most ${ITEM_NAME_MAX} characters.`;
      else if (name.startsWith("~")) errors.items[item.key] = "An item's name cannot start with ~.";
      else if (seen.has(name.toLowerCase())) errors.items[item.key] = "Each item needs its own name.";
      seen.set(name.toLowerCase(), true);
    }
    const w = section.defaultWeight.trim();
    const n = Number(w);
    if (w === "" || !Number.isFinite(n) || n < 0 || n > 100) errors.weights[section.sectionCode] = "Use 0 to 100.";
    else if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-9) errors.weights[section.sectionCode] = "Use at most 2 decimals.";
  }
  if (Object.keys(errors.weights).length === 0 && hundredths(weightTotal(draft)) !== 10000) {
    errors.total = `Default weights must total 100%; now ${weightTotal(draft)}%.`;
  }
  const empty = Object.keys(errors.items).length === 0 && Object.keys(errors.weights).length === 0 && !errors.total;
  return empty ? {} : errors;
}

/** PUT body: the page's version and the 3 sections in order (a new item has no competencyId). */
export function toPayload(draft, version) {
  return {
    version,
    sections: draft.map((s) => ({
      sectionCode: s.sectionCode,
      defaultWeight: Number(s.defaultWeight),
      items: s.items.map((item) => (item.competencyId ? { competencyId: item.competencyId, name: clean(item.name) } : { name: clean(item.name) })),
    })),
  };
}

const quote = (text) => `"${text}"`;
const pct = (n) => `${Number(n)}%`;

/**
 * What the save changes, in the words of the confirm (the same changes the API logs): renamed, added, removed
 * (saved ratings keep it), reordered sections, default weights. Positions are 1-based in the section ("A2").
 * @returns {string[]} empty when nothing changed
 */
export function profileChanges(profile, draft) {
  const lines = [];
  for (const section of draft) {
    const before = profile.sections.find((s) => s.sectionCode === section.sectionCode);
    const kept = new Set(section.items.filter((i) => i.competencyId).map((i) => i.competencyId));
    section.items.forEach((item, i) => {
      const code = `${section.sectionCode}${i + 1}`;
      const old = item.competencyId ? before.items.find((b) => b.competencyId === item.competencyId) : null;
      if (!old) lines.push(`Added ${code}: ${quote(clean(item.name))}`);
      else if (old.name !== clean(item.name)) lines.push(`Renamed ${code}: ${quote(old.name)} → ${quote(clean(item.name))}`);
    });
    before.items.forEach((item, i) => {
      if (!kept.has(item.competencyId)) lines.push(`Removed ${section.sectionCode}${i + 1}: ${quote(item.name)} (saved ratings keep it)`);
    });
    const orderBefore = before.items.filter((i) => kept.has(i.competencyId)).map((i) => i.competencyId).join();
    const orderAfter = section.items.filter((i) => i.competencyId).map((i) => i.competencyId).join();
    if (orderBefore !== orderAfter) lines.push(`Reordered section ${section.sectionCode}`);
  }
  const weights = draft
    .map((s) => [s.sectionCode, profile.sections.find((b) => b.sectionCode === s.sectionCode).defaultWeight, Number(s.defaultWeight)])
    .filter(([, before, after]) => Math.round(before * 100) !== Math.round(after * 100))
    .map(([code, before, after]) => `${code} ${pct(before)} → ${pct(after)}`);
  if (weights.length) lines.push(`Default weights: ${weights.join(", ")}`);
  return lines;
}

/** One edit-log row as { title, detail } (p10: "Renamed item A2" / "\"Listening\" to \"Active listening\""). */
export function logText(row) {
  const at = (v) => `${v.section}${v.position}`;
  switch (row.action) {
    case "item_renamed":
      return { title: `Renamed item ${at(row.after)}`, detail: `${quote(row.before.name)} to ${quote(row.after.name)}` };
    case "item_added":
      return { title: `Added item ${at(row.after)}`, detail: quote(row.after.name) };
    case "item_removed":
      return { title: `Removed item ${at(row.before)}`, detail: quote(row.before.name) };
    case "items_reordered":
      return { title: `Reordered section ${row.entityId}`, detail: row.after.order.join(" · ") };
    case "default_weights_changed": {
      const changed = ["A", "B", "C"]
        .filter((code) => Math.round(row.before[code] * 100) !== Math.round(row.after[code] * 100))
        .map((code) => `${code} ${pct(row.before[code])} to ${pct(row.after[code])}`);
      return { title: "Changed default weights", detail: changed.join(", ") };
    }
    default:
      return { title: row.action, detail: "" };
  }
}
