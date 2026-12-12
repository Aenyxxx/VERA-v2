// audit_log (decision 54, migration 20261206014000): who changed a shared setting, when, and what.
// The table's area check allows the five areas below; decision 54 writes competency_profile only (55's templates tab
// will write email_template). One row per change; every row of one save shares the transaction's now().

export const AUDIT_AREA = Object.freeze({
  COMPETENCY_PROFILE: "competency_profile",
  SYSTEM_SETTING: "system_setting",
  REAPPLY_RULE: "reapply_rule",
  EMAIL_TEMPLATE: "email_template",
  SKILLS_BANK: "skills_bank",
});

/** Competency Profile changes (p10 edit log). before / after values: docs/V2_PANEL_CHANGES.md decision 54. */
export const AUDIT_ACTION = Object.freeze({
  ITEM_ADDED: "item_added", // entity = competency_id; after { section, position, name }
  ITEM_RENAMED: "item_renamed", // entity = competency_id; before / after { section, position, name }
  ITEM_REMOVED: "item_removed", // entity = competency_id; before { section, position, name }
  ITEMS_REORDERED: "items_reordered", // entity = section code; before / after { order: [names] }
  DEFAULT_WEIGHTS_CHANGED: "default_weights_changed", // no entity; before / after { A, B, C }
  // Decision 55 remainder (area email_template; entity = the template key = the notification type):
  TEMPLATE_UPDATED: "template_updated", // before / after { subject, body }
  TEMPLATE_RESET: "template_reset", // before / after { subject, body } (after = DEFAULT_EMAIL_TEMPLATE)
  TEMPLATE_TURNED_ON: "template_turned_on", // before / after { isActive }
  TEMPLATE_TURNED_OFF: "template_turned_off", // before / after { isActive }
  // Item 65 (area email_template; entity "email_footer"; before = the footer in use until then, the default if none saved):
  FOOTER_UPDATED: "footer_updated", // before / after { footer }
  FOOTER_RESET: "footer_reset", // before / after { footer } (after = EMAIL_FOOTER; the system_setting row is deleted)
});
