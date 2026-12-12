// Item 72: useFormDraft (one form's draft for the signed-in user: delayed writes, no write while "Restore draft?" waits,
// null removes, clear on submit, nothing after unmount or a sign-out) and the DraftBanner.
import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DRAFT_BANNER_TEXT, DraftBanner } from "@/components/shared/DraftBanner";
import { clearAllDrafts, DRAFT_DELAY_MS, DRAFT_FORMS, draftKey, readDraft, writeDraft } from "@/lib/formDrafts";

import { AuthContext } from "./authContext";
import { sameValues, useFormDraft } from "./useFormDraft";

const KEY = draftKey("u1", DRAFT_FORMS.company, "new");

function renderDraft({ userId = "u1", form = DRAFT_FORMS.company, recordId = "new" } = {}) {
  const wrapper = ({ children }) => (
    <AuthContext.Provider value={userId ? { session: { user: { id: userId } }, loading: false } : null}>{children}</AuthContext.Provider>
  );
  return renderHook(() => useFormDraft(form, recordId), { wrapper });
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("item 72: useFormDraft", () => {
  it("writes once, DRAFT_DELAY_MS after the last change, with the data read at that moment", () => {
    const { result } = renderDraft();
    let name = "A";
    const getData = vi.fn(() => ({ companyName: name }));
    act(() => result.current.save(getData));
    act(() => vi.advanceTimersByTime(DRAFT_DELAY_MS - 1));
    act(() => result.current.save(getData));
    name = "AB";
    act(() => vi.advanceTimersByTime(DRAFT_DELAY_MS - 1));
    expect(sessionStorage.getItem(KEY)).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(getData).toHaveBeenCalledOnce();
    expect(JSON.parse(sessionStorage.getItem(KEY))).toEqual({ v: 1, data: { companyName: "AB" } });
    expect(DRAFT_DELAY_MS).toBe(500);
  });

  it("a stored draft is offered (saved) and nothing overwrites it until Restore / Discard", () => {
    writeDraft(KEY, { companyName: "Older" });
    const { result } = renderDraft();
    expect(result.current.saved).toEqual({ companyName: "Older" });

    act(() => result.current.save(() => ({ companyName: "Newer" })));
    act(() => vi.advanceTimersByTime(DRAFT_DELAY_MS * 2));
    expect(readDraft(KEY)).toEqual({ companyName: "Older" });

    let restored;
    act(() => {
      restored = result.current.restore();
    });
    expect(restored).toEqual({ companyName: "Older" });
    expect(result.current.saved).toBeNull();
    expect(readDraft(KEY)).toEqual({ companyName: "Older" }); // kept until the next write
    act(() => result.current.save(() => ({ companyName: "Newer" })));
    act(() => vi.advanceTimersByTime(DRAFT_DELAY_MS));
    expect(readDraft(KEY)).toEqual({ companyName: "Newer" });
  });

  it("Discard removes it and closes the offer", () => {
    writeDraft(KEY, { companyName: "Older" });
    const { result } = renderDraft();
    act(() => result.current.discard());
    expect(result.current.saved).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("getData() null (back to the saved values) removes the draft", () => {
    const { result } = renderDraft();
    act(() => result.current.save(() => ({ companyName: "A" })));
    act(() => vi.advanceTimersByTime(DRAFT_DELAY_MS));
    expect(readDraft(KEY)).toEqual({ companyName: "A" });
    act(() => result.current.save(() => null));
    act(() => vi.advanceTimersByTime(DRAFT_DELAY_MS));
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("clear() (a successful submit) removes it and cancels a pending write", () => {
    writeDraft(KEY, { companyName: "A" });
    const { result } = renderDraft();
    act(() => result.current.restore());
    act(() => result.current.save(() => ({ companyName: "AB" })));
    act(() => result.current.clear());
    act(() => vi.advanceTimersByTime(DRAFT_DELAY_MS * 2));
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("unmounting cancels a pending write", () => {
    const { result, unmount } = renderDraft();
    act(() => result.current.save(() => ({ companyName: "A" })));
    unmount();
    act(() => vi.advanceTimersByTime(DRAFT_DELAY_MS * 2));
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("a form open during a sign-out never writes again (its pending write is dropped)", () => {
    const { result } = renderDraft();
    act(() => result.current.save(() => ({ companyName: "A" })));
    clearAllDrafts();
    act(() => vi.advanceTimersByTime(DRAFT_DELAY_MS));
    expect(sessionStorage.getItem(KEY)).toBeNull();
    act(() => result.current.save(() => ({ companyName: "AB" })));
    act(() => vi.advanceTimersByTime(DRAFT_DELAY_MS));
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("another user's draft is never read and stays as it was", () => {
    const other = draftKey("u2", DRAFT_FORMS.company, "new");
    writeDraft(other, { companyName: "Theirs" });
    const { result } = renderDraft({ userId: "u1" });
    expect(result.current.saved).toBeNull();
    act(() => result.current.save(() => ({ companyName: "Mine" })));
    act(() => vi.advanceTimersByTime(DRAFT_DELAY_MS));
    expect(readDraft(other)).toEqual({ companyName: "Theirs" });
    expect(readDraft(KEY)).toEqual({ companyName: "Mine" });
  });

  it("the key is per record: another record's draft is not offered", () => {
    writeDraft(draftKey("u1", DRAFT_FORMS.company, "c1"), { companyName: "Edit" });
    const { result } = renderDraft({ recordId: "c2" });
    expect(result.current.saved).toBeNull();
  });

  it("bad JSON or another version is deleted and not offered", () => {
    sessionStorage.setItem(KEY, JSON.stringify({ v: 2, data: { companyName: "X" } }));
    const { result } = renderDraft();
    expect(result.current.saved).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("no signed-in user: nothing is read or written", () => {
    writeDraft(KEY, { companyName: "Older" });
    const { result } = renderDraft({ userId: null });
    expect(result.current.saved).toBeNull();
    act(() => result.current.save(() => ({ companyName: "Newer" })));
    act(() => vi.advanceTimersByTime(DRAFT_DELAY_MS));
    expect(readDraft(KEY)).toEqual({ companyName: "Older" });
    expect(sessionStorage.length).toBe(1);
  });
});

describe("item 72: sameValues", () => {
  it("compares plain form values whatever the key order", () => {
    expect(sameValues({ a: "1", b: { c: ["x"] } }, { b: { c: ["x"] }, a: "1" })).toBe(true);
    expect(sameValues({ a: "1" }, { a: 1 })).toBe(false);
    expect(sameValues({ a: ["x", "y"] }, { a: ["y", "x"] })).toBe(false);
    expect(sameValues({ a: "" }, { a: "", b: "" })).toBe(false);
    expect(sameValues([], {})).toBe(false);
    expect(sameValues(null, {})).toBe(false);
  });
});

describe("item 72: DraftBanner", () => {
  it("asks Restore draft? with the text; Restore and Discard call their handlers; 44 px buttons", async () => {
    vi.useRealTimers();
    const onRestore = vi.fn();
    const onDiscard = vi.fn();
    const user = userEvent.setup();
    render(<DraftBanner onRestore={onRestore} onDiscard={onDiscard} />);
    const region = screen.getByRole("region", { name: "Restore draft?" });
    expect(region).toHaveTextContent(DRAFT_BANNER_TEXT);
    expect(DRAFT_BANNER_TEXT).toBe("You have changes on this form that were not saved. Restore them, or discard them and keep what is saved.");
    await user.click(screen.getByRole("button", { name: "Restore" }));
    expect(onRestore).toHaveBeenCalledOnce();
    expect(onDiscard).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(onDiscard).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Restore" })).toHaveClass("h-11");
  });
});
