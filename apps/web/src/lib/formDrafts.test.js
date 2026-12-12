// Item 72: form drafts in sessionStorage — key format, format version, bad values deleted, sign-out clears them all.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearAllDrafts,
  DRAFT_FORMS,
  DRAFT_VERSION,
  draftEpoch,
  draftKey,
  readDraft,
  removeDraft,
  writeDraft,
} from "./formDrafts";

/** One real key per form, for a user. */
const everyFormKey = (userId) => [
  draftKey(userId, DRAFT_FORMS.vacancy, "new"),
  draftKey(userId, DRAFT_FORMS.vacancy, "v1"),
  draftKey(userId, DRAFT_FORMS.company, "new"),
  draftKey(userId, DRAFT_FORMS.company, "c1"),
  draftKey(userId, DRAFT_FORMS.emailTemplate, "application_submitted"),
  draftKey(userId, DRAFT_FORMS.emailFooter, "email_footer"),
  draftKey(userId, DRAFT_FORMS.setup, "profile"),
];

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("item 72: form drafts", () => {
  it("keys are per user, form and record", () => {
    expect(draftKey("u1", DRAFT_FORMS.vacancy, "new")).toBe("vera:draft:u1:vacancy:new");
    expect(draftKey("u1", DRAFT_FORMS.emailTemplate, "interview_scheduled")).toBe("vera:draft:u1:email-template:interview_scheduled");
    expect(DRAFT_VERSION).toBe(1);
  });

  it("writes { v: 1, data } and reads the data back", () => {
    const key = draftKey("u1", DRAFT_FORMS.company, "new");
    expect(writeDraft(key, { companyName: "Kabayan Mart" })).toBe(true);
    expect(JSON.parse(sessionStorage.getItem(key))).toEqual({ v: 1, data: { companyName: "Kabayan Mart" } });
    expect(readDraft(key)).toEqual({ companyName: "Kabayan Mart" });
    expect(localStorage.length).toBe(0); // never localStorage
  });

  it("no draft → null", () => {
    expect(readDraft(draftKey("u1", DRAFT_FORMS.company, "new"))).toBeNull();
  });

  it.each([
    ["bad JSON", "{not json"],
    ["another format version", JSON.stringify({ v: 2, data: { companyName: "X" } })],
    ["no version", JSON.stringify({ data: { companyName: "X" } })],
    ["no data", JSON.stringify({ v: 1 })],
    ["null data", JSON.stringify({ v: 1, data: null })],
    ["not an object", JSON.stringify("text")],
  ])("%s → deleted silently, null", (_label, raw) => {
    const key = draftKey("u1", DRAFT_FORMS.company, "new");
    sessionStorage.setItem(key, raw);
    expect(readDraft(key)).toBeNull();
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it("removeDraft removes only that key", () => {
    const [a, b] = everyFormKey("u1");
    writeDraft(a, { x: 1 });
    writeDraft(b, { x: 2 });
    removeDraft(a);
    expect(sessionStorage.getItem(a)).toBeNull();
    expect(readDraft(b)).toEqual({ x: 2 });
  });

  it("a full storage does not throw and leaves no older draft behind", () => {
    const key = draftKey("u1", DRAFT_FORMS.setup, "profile");
    writeDraft(key, { step: "older" });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(writeDraft(key, { step: "newer" })).toBe(false);
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it("a blocked storage: reads give null, nothing throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    expect(readDraft(draftKey("u1", DRAFT_FORMS.company, "new"))).toBeNull();
    expect(() => clearAllDrafts()).not.toThrow();
  });

  it("clearAllDrafts removes every form's draft of every user and nothing else", () => {
    const keys = [...everyFormKey("u1"), ...everyFormKey("u2")];
    keys.forEach((key, i) => writeDraft(key, { i }));
    sessionStorage.setItem("sb-session", "token");
    localStorage.setItem("vera.remember", "true");

    clearAllDrafts();

    keys.forEach((key) => expect(sessionStorage.getItem(key)).toBeNull());
    expect(sessionStorage.getItem("sb-session")).toBe("token");
    expect(localStorage.getItem("vera.remember")).toBe("true");
  });

  it("a write started before a sign-out is dropped; a write after it is kept", () => {
    const key = draftKey("u1", DRAFT_FORMS.vacancy, "new");
    const before = draftEpoch();
    clearAllDrafts();
    expect(writeDraft(key, { jobTitle: "Cashier" }, before)).toBe(false);
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(writeDraft(key, { jobTitle: "Cashier" }, draftEpoch())).toBe(true);
    expect(readDraft(key)).toEqual({ jobTitle: "Cashier" });
  });
});
