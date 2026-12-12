// Decision 57: the report in the URL (readReport / reportSearchParams / reportQueryString) and the Philippine-time
// date presets that replace decision 40-4's Week / Month / Year selector.
import { describe, expect, it } from "vitest";

import {
  activePreset,
  ALL_TIME_FROM,
  manilaToday,
  monthLabel,
  PRESETS,
  presetRange,
  rangeLabel,
  readReport,
  reportQueryString,
  reportSearchParams,
} from "./params";

const SAT = new Date("2026-12-05T02:00:00Z"); // Saturday Dec 5, 2026, 10:00 in Manila
const read = (query, now = SAT) => readReport(new URLSearchParams(query), now);

describe("Philippine dates and presets", () => {
  it("today is the Manila calendar day, also just after midnight there (still Dec 31 in UTC)", () => {
    expect(manilaToday(SAT)).toBe("2026-12-05");
    expect(manilaToday(new Date("2026-12-31T16:30:00Z"))).toBe("2027-01-01");
  });

  it("this week = Monday → today, this month = the 1st → today, this year = Jan 1 → today", () => {
    expect(presetRange("week", SAT)).toEqual({ from: "2026-11-30", to: "2026-12-05" });
    expect(presetRange("month", SAT)).toEqual({ from: "2026-12-01", to: "2026-12-05" });
    expect(presetRange("year", SAT)).toEqual({ from: "2026-01-01", to: "2026-12-05" });
    expect(presetRange("week", new Date("2026-12-06T02:00:00Z"))).toEqual({ from: "2026-11-30", to: "2026-12-06" }); // Sunday
    expect(presetRange("week", new Date("2026-11-30T02:00:00Z"))).toEqual({ from: "2026-11-30", to: "2026-11-30" }); // Monday
  });

  it("the pressed preset is the one whose range matches; none for a custom range", () => {
    expect(activePreset({ from: "2026-12-01", to: "2026-12-05" }, SAT)).toBe("month");
    expect(activePreset({ from: "2026-11-30", to: "2026-12-05" }, SAT)).toBe("week");
    expect(activePreset({ from: "2026-11-01", to: "2026-11-30" }, SAT)).toBeNull();
  });

  it("decision 64: All time = the fixed 2025-01-01 → today (Manila), after This year; never the same range as This year", () => {
    expect(ALL_TIME_FROM).toBe("2025-01-01");
    expect(PRESETS.map((p) => p.label)).toEqual(["This week", "This month", "This year", "All time"]);
    expect(presetRange("all", SAT)).toEqual({ from: "2025-01-01", to: "2026-12-05" });
    expect(presetRange("all", new Date("2026-12-31T16:30:00Z"))).toEqual({ from: "2025-01-01", to: "2027-01-01" }); // Manila day
    expect(activePreset({ from: "2025-01-01", to: "2026-12-05" }, SAT)).toBe("all");
    expect(activePreset({ from: "2026-01-01", to: "2026-12-05" }, SAT)).toBe("year");
    expect(presetRange("all", SAT)).not.toEqual(presetRange("year", SAT));
    expect(rangeLabel(ALL_TIME_FROM, "2026-12-05")).toBe("Jan 1, 2025 to Dec 5, 2026");
  });

  it("an All time URL is kept as is (the page sends the real From and To; this month stays the default)", () => {
    expect(read("from=2025-01-01&to=2026-12-05")).toMatchObject({ from: "2025-01-01", to: "2026-12-05" });
    expect(reportQueryString(read("type=hires&from=2025-01-01&to=2026-12-05"))).toContain("from=2025-01-01&to=2026-12-05");
    expect(read("")).toMatchObject({ from: "2026-12-01", to: "2026-12-05" });
  });

  it("labels: 'Dec 2026'; one-year and two-year ranges", () => {
    expect(monthLabel("2026-12")).toBe("Dec 2026");
    expect(monthLabel("2027-01")).toBe("Jan 2027");
    expect(rangeLabel("2026-12-01", "2026-12-05")).toBe("Dec 1 to Dec 5, 2026");
    expect(rangeLabel("2025-12-28", "2026-01-02")).toBe("Dec 28, 2025 to Jan 2, 2026");
  });
});

describe("the report in the URL", () => {
  it("no params → the default report (Endorsed, this month, by job role, the default columns)", () => {
    expect(read("")).toEqual({
      type: "endorsed",
      from: "2026-12-01",
      to: "2026-12-05",
      companyId: "",
      jobRoleId: "",
      provinceCode: "",
      cityCode: "",
      groupBy: "jobRole",
      columns: ["endorsed", "prospectPool", "hired", "avgFinal"],
    });
  });

  it("valid values are kept; 'none' for job role and city; columns de-duplicated; an empty columns param = none ticked", () => {
    const id = "66666666-6666-4666-8666-666666666666";
    expect(
      read(`type=hires&from=2026-11-01&to=2026-11-30&companyId=${id}&jobRoleId=none&provinceCode=0301400000&cityCode=none&groupBy=month&columns=hired,client,hired`),
    ).toEqual({
      type: "hires",
      from: "2026-11-01",
      to: "2026-11-30",
      companyId: id,
      jobRoleId: "none",
      provinceCode: "0301400000",
      cityCode: "none",
      groupBy: "month",
      columns: ["hired", "client"],
    });
    expect(read("columns=").columns).toEqual([]);
  });

  it("unknown values fall back: bad type / group, an impossible date, from after to, bad ids and codes, unknown columns", () => {
    const report = read("type=x&groupBy=y&from=2026-02-30&to=2026-03-01&companyId=nope&jobRoleId=cashier&provinceCode=0301&cityCode=Baliuag&columns=endorsed,email");
    expect(report).toMatchObject({
      type: "endorsed",
      groupBy: "jobRole",
      from: "2026-12-01",
      to: "2026-12-05",
      companyId: "",
      jobRoleId: "",
      provinceCode: "",
      cityCode: "",
    });
    expect(report.columns).toEqual(["endorsed"]);
    expect(read("from=2026-12-05&to=2026-12-01")).toMatchObject({ from: "2026-12-01", to: "2026-12-05" });
  });

  it("URL params keep the province (the builder's city list); the API query leaves it out and drops empty filters", () => {
    const report = { ...read(""), provinceCode: "0301400000", cityCode: "0301405000" };
    expect(reportSearchParams(report).toString()).toBe(
      "type=endorsed&from=2026-12-01&to=2026-12-05&provinceCode=0301400000&cityCode=0301405000&groupBy=jobRole&columns=endorsed%2CprospectPool%2Chired%2CavgFinal",
    );
    expect(reportQueryString(report)).toBe(
      "type=endorsed&from=2026-12-01&to=2026-12-05&cityCode=0301405000&groupBy=jobRole&columns=endorsed%2CprospectPool%2Chired%2CavgFinal",
    );
    expect(reportQueryString({ ...read(""), columns: [] })).toMatch(/&columns=$/); // "none ticked" survives
  });
});
