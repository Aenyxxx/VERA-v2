// Item 72: unsaved form drafts, kept in sessionStorage (this tab only; gone when the tab closes), one per signed-in
// user and record: vera:draft:<userId>:<form>:<recordId>. The stored value is { v: DRAFT_VERSION, data }; anything else
// is deleted silently. Forms store only their field values: never passwords, files or tokens.
// Every sign-out path calls clearAllDrafts() (AuthProvider signOut and SIGNED_OUT, apiClient's 401).

export const DRAFT_PREFIX = "vera:draft:";
export const DRAFT_VERSION = 1;
/** How long a form must stay unchanged before its draft is written. */
export const DRAFT_DELAY_MS = 500;

/** The forms that keep a draft (the <form> part of the key). */
export const DRAFT_FORMS = {
  vacancy: "vacancy",
  company: "company",
  emailTemplate: "email-template",
  emailFooter: "email-footer",
  setup: "setup",
};

// Bumped by clearAllDrafts(): a form opened before a sign-out can never write again (a delayed write that fires while
// the sign-out request runs is dropped).
let epoch = 0;
export const draftEpoch = () => epoch;

export const draftKey = (userId, form, recordId) => `${DRAFT_PREFIX}${userId}:${form}:${recordId}`;

export function removeDraft(key) {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // storage blocked: nothing was kept
  }
}

/** The stored draft's data, or null. Bad JSON, another format version or no data → the key is deleted. */
export function readDraft(key) {
  let raw;
  try {
    raw = sessionStorage.getItem(key);
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const stored = JSON.parse(raw);
    if (stored?.v === DRAFT_VERSION && stored.data !== undefined && stored.data !== null) return stored.data;
  } catch {
    // bad JSON: deleted below
  }
  removeDraft(key);
  return null;
}

/** Stores `data` unless a sign-out happened since `since` (an epoch). A full or blocked storage removes the key. */
export function writeDraft(key, data, since = epoch) {
  if (since !== epoch) return false;
  try {
    sessionStorage.setItem(key, JSON.stringify({ v: DRAFT_VERSION, data }));
    return true;
  } catch {
    removeDraft(key); // an older draft must not come back instead
    return false;
  }
}

/** Every draft in this tab (any user) is removed. Called on every sign-out path. */
export function clearAllDrafts() {
  epoch += 1;
  try {
    const keys = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(DRAFT_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => sessionStorage.removeItem(key));
  } catch {
    // storage blocked: nothing was kept
  }
}
