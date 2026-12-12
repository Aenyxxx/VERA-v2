import { useCallback, useContext, useEffect, useRef, useState } from "react";

import { DRAFT_DELAY_MS, draftEpoch, draftKey, readDraft, removeDraft, writeDraft } from "@/lib/formDrafts";

import { AuthContext } from "./authContext";

/** Plain form values (strings, numbers, booleans, arrays, objects) equal, whatever the key order. */
export function sameValues(a, b) {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) if (!sameValues(a[key], b[key])) return false;
  return true;
}

/**
 * Item 72: one form's unsaved draft in sessionStorage (lib/formDrafts.js), for the signed-in user only (no session = no
 * draft). `saved` = the draft found when the form opened: while it is shown ("Restore draft?") nothing is written, so
 * the old draft is never overwritten before the user answers. Restore only hands the data back to the form; every save
 * still goes through the form's own confirm and the server's checks.
 * - restore() → the data; closes the banner (the stored copy stays until the next write or clear).
 * - discard() → removes it and closes the banner.
 * - save(getData) → after DRAFT_DELAY_MS without another call, stores getData(); null = back to the saved values, removed.
 * - clear() → removes it now (a successful submit); a pending write is cancelled. Unmounting cancels it too.
 */
export function useFormDraft(form, recordId) {
  const userId = useContext(AuthContext)?.session?.user.id ?? null;
  const key = userId ? draftKey(userId, form, recordId) : null;
  const [saved, setSaved] = useState(() => (key ? readDraft(key) : null));
  const asking = useRef(saved !== null);
  const epoch = useRef(draftEpoch());
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const save = useCallback(
    (getData) => {
      if (!key || asking.current) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        const data = getData();
        if (data === null || data === undefined) removeDraft(key);
        else writeDraft(key, data, epoch.current);
      }, DRAFT_DELAY_MS);
    },
    [key],
  );

  const restore = useCallback(() => {
    asking.current = false;
    setSaved(null);
    return saved;
  }, [saved]);

  const discard = useCallback(() => {
    asking.current = false;
    if (key) removeDraft(key);
    setSaved(null);
  }, [key]);

  const clear = useCallback(() => {
    clearTimeout(timer.current);
    asking.current = false;
    if (key) removeDraft(key);
    setSaved(null);
  }, [key]);

  return { saved, restore, discard, save, clear };
}
