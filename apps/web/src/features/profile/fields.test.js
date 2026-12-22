// Item 88: the review's field names and the "Some fields are invalid" entries: what an error path names, the browser's
// check of the reviewed jobs and skills (the API's rules, nothing stricter), and the server's 400 entries that follow
// the job they were about.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { toReviewForm } from "@/features/employment/schemas";

import { checkReview, issueTarget, reviewIssues } from "./fields";

const JOB = (jobTitle, startMonth = "2020-01", endMonth = "2023-12") => ({ jobTitle, employer: "Kabayan Mart", startMonth, endMonth, reasonForLeaving: null, reasonDetail: null, duties: null });
const labels = (issues) => issues.map((issue) => issue.label);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-12T04:00:00Z")); // this month: Dec 2026 (Manila)
});
afterEach(() => vi.useRealTimers());

describe("issueTarget", () => {
  it.each([
    ["zipCode", { kind: "profile", name: "zipCode" }],
    ["jobs.1.startMonth", { kind: "job", index: 1, field: "startMonth" }],
    ["jobs.0.somethingElse", { kind: "job", index: 0, field: null }],
    ["jobs", { kind: "jobs" }],
    ["skills.3", { kind: "skill", index: 3 }],
    ["declarationAccepted", null],
  ])("%s → %j", (path, target) => {
    expect(issueTarget(path)).toEqual(target);
  });
});

describe("checkReview and reviewIssues", () => {
  it("one list in page order (Skills, then Work history), labels only: 'Skill 1', 'Work history 2: Start month'; all blocking", () => {
    const issues = reviewIssues({ jobs: [JOB("Cashier"), JOB("Bagger", "")], skills: ["Go", "Cash handling"] });
    expect(labels(issues)).toEqual(["Skill 1", "Work history 2: Start month"]);
    expect(issues.every((issue) => issue.blocking)).toBe(true);
    expect(JSON.stringify(issues)).not.toMatch(/"Go"|Bagger/); // never the values
  });

  it("nothing the API accepts is flagged: duplicate skills (the API drops them), an empty employer, no reason; the limits are the API's", () => {
    expect(checkReview({ skills: ["Cash handling", "cash handling", " POS system "], jobs: [{ ...JOB("Cashier"), employer: "" }] })).toEqual([]);
    expect(checkReview({ skills: ["a,b", "x".repeat(101)] })).toEqual([{ kind: "skill", index: 0 }, { kind: "skill", index: 1 }]);
    expect(checkReview({ skills: Array.from({ length: 51 }, (_, i) => `Skill ${i}`) })).toEqual([{ kind: "skills" }]);
    expect(checkReview({ jobs: Array.from({ length: 31 }, (_, i) => JOB(`Job ${i}`)) })).toEqual([{ kind: "jobs" }]);
    expect(checkReview({ jobs: [JOB(""), JOB("Helper", "2027-01", null)] })).toEqual([
      { kind: "job", index: 0, field: "jobTitle" },
      { kind: "job", index: 1, field: "startMonth" },
    ]);
  });

  it("a server entry follows its job to its current place, and goes once that job is edited or removed", () => {
    const [a, b, c] = [JOB("Cashier"), JOB("Bagger"), JOB("Helper")];
    const sent = { jobs: [a, b, c], skills: [] };
    const details = [{ path: "jobs.2.duties", message: "Use at most 2000 characters" }];
    expect(labels(reviewIssues({ details, sent, jobs: [a, b, c], skills: [] }))).toEqual(["Work history 3: Duties"]);
    expect(labels(reviewIssues({ details, sent, jobs: [b, c], skills: [] }))).toEqual(["Work history 2: Duties"]); // a removed
    expect(reviewIssues({ details, sent, jobs: [b, { ...c, duties: "Short" }], skills: [] })).toEqual([]); // c edited
    expect(reviewIssues({ details, sent, jobs: [a, b], skills: [] })).toEqual([]); // c removed
    expect(reviewIssues({ details, sent, jobs: [a, b, c], skills: [] })[0].blocking).toBe(false);
  });

  it("item 90: blank fields VERA left (title, start, end) and a future month are named; a blank end is never a current job", () => {
    const blank = { jobTitle: "", employer: "ClayGo", startMonth: "", endMonth: "", reasonForLeaving: null, reasonDetail: null, duties: "486 hours" };
    expect(toReviewForm(blank)).toMatchObject({ current: false, endMonth: "", startMonth: "" });
    expect(toReviewForm({ ...blank, endMonth: null })).toMatchObject({ current: true });
    expect(labels(reviewIssues({ jobs: [blank, JOB("Bagger", "2045-01", null)] }))).toEqual([
      "Work history 1: Job title", "Work history 1: Start month", "Work history 1: End month", "Work history 2: Start month",
    ]);
    // filled in, the same job passes the browser's check (the API takes it the same way)
    expect(checkReview({ jobs: [{ ...blank, jobTitle: "Store Operations Intern", startMonth: "2024-06", endMonth: "2024-08" }] })).toEqual([]);
  });

  it("a skills entry from the server stays while the chips are the ones sent; the browser and the server naming the same field give one entry", () => {
    const skills = ["Cash handling"];
    const sent = { jobs: [JOB("Bagger", "")], skills };
    const details = [{ path: "skills", message: "List at most 50 skills." }, { path: "jobs.0.startMonth", message: "Enter the start month" }];
    expect(labels(reviewIssues({ details, sent, jobs: sent.jobs, skills }))).toEqual(["Skills", "Work history 1: Start month"]);
    expect(labels(reviewIssues({ details, sent, jobs: sent.jobs, skills: [...skills, "Inventory"] }))).toEqual(["Work history 1: Start month"]);
  });
});
