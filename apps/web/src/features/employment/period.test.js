// Item 90 (Stop 2b): the period a job card shows. A review card (Setup, Replace resume) with a month VERA could not
// read says so in words; it never shows an empty line, "…", "Invalid", "NaN", "undefined" or a bare dash.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DATES_NOT_FOUND, periodText, reviewPeriodText } from "./period";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-12T04:00:00Z")); // this month: Dec 2026 (Manila)
});
afterEach(() => vi.useRealTimers());

describe("reviewPeriodText", () => {
  it.each([
    ["no start, no end", { startMonth: "", endMonth: "" }],
    ["no start, an end", { startMonth: "", endMonth: "2024-08" }],
    ["no start, current", { startMonth: "", endMonth: null }],
    ["a start, no end", { startMonth: "2023-06", endMonth: "" }],
  ])("%s: 'Dates not found. Please add them.'", (_, job) => {
    expect(DATES_NOT_FOUND).toBe("Dates not found. Please add them.");
    expect(reviewPeriodText(job)).toBe(DATES_NOT_FOUND);
    expect(reviewPeriodText(job)).not.toMatch(/Invalid|NaN|undefined|…|^\s*[–-]\s*$/);
  });

  it("what the review showed before for the same jobs (periodText): an empty line, or a start and '…'", () => {
    expect(periodText({ startMonth: "", endMonth: "" })).toBe("");
    expect(periodText({ startMonth: "2023-06", endMonth: "" })).toBe("Jun 2023 – …");
  });

  it("read months show as before: a range with its length, a current job, a future month as read (Confirm flags it)", () => {
    expect(reviewPeriodText({ startMonth: "2021-03", endMonth: "2024-06" })).toBe("Mar 2021 – Jun 2024 (3 yrs 4 mos)");
    expect(reviewPeriodText({ startMonth: "2024-03", endMonth: null })).toBe("Mar 2024 – Present (2 yrs 10 mos)");
    expect(reviewPeriodText({ startMonth: "2045-01", endMonth: null })).toBe("Jan 2045 – Present");
  });
});
