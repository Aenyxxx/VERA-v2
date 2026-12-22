// Item 90 (owner Q3, Dec 22, 2026): @vera/shared jobsChangedFromFile. Filling a field the extraction left blank is not
// an edit of the work history (the matching keeps the file's own experience text); every other change is. The strict
// jobContentChanged (My Profile, edit versions) is unchanged.
import { jobContentChanged, jobsChangedFromFile, matchSectionsFor } from "@vera/shared";
import { describe, expect, it } from "vitest";

// a job as jobsFromResume gives it from a 1.6.0 extraction: "" = left blank by the svc, null end = "Present"
const FILE = [
  { jobTitle: "", employer: "ClayGo", startMonth: "", endMonth: "", reasonForLeaving: null, reasonDetail: null, duties: "486 hours" },
  { jobTitle: "Cashier", employer: "", startMonth: "2020-01", endMonth: "2023-12", reasonForLeaving: null, reasonDetail: null, duties: null },
  { jobTitle: "Barista", employer: "Kape Co.", startMonth: "2024-03", endMonth: null, reasonForLeaving: "still_employed", reasonDetail: null, duties: "Made drinks" },
];
const filled = (index, overrides) => FILE.map((job, i) => (i === index ? { ...job, ...overrides } : job));

describe("jobsChangedFromFile", () => {
  it("the file's jobs as read → no edit", () => {
    expect(jobsChangedFromFile(FILE, FILE)).toBe(false);
  });

  it.each([
    ["a blank title", filled(0, { jobTitle: "Store Operations Intern" })],
    ["a blank start month", filled(0, { startMonth: "2024-06" })],
    ["a blank end month", filled(0, { endMonth: "2024-08" })],
    ["'I still work here' for a blank end", filled(0, { endMonth: null, reasonForLeaving: "still_employed" })],
    ["a blank employer", filled(1, { employer: "Kabayan Mart" })],
    ["a reason for leaving", filled(1, { reasonForLeaving: "end_of_contract", reasonDetail: "Seasonal" })],
  ])("filling %s alone → no edit", (_label, reviewed) => {
    expect(jobsChangedFromFile(FILE, reviewed)).toBe(false);
  });

  it("every blank filled together, in another order → no edit", () => {
    const reviewed = [
      FILE[2],
      { ...FILE[1], employer: "Kabayan Mart" },
      { ...FILE[0], jobTitle: "Store Operations Intern", startMonth: "2024-06", endMonth: "2024-08" },
    ];
    expect(jobsChangedFromFile(FILE, reviewed)).toBe(false);
  });

  it.each([
    ["a title VERA read changed", filled(1, { jobTitle: "Head Cashier" })],
    ["an employer VERA read cleared", filled(2, { employer: "" })],
    ["a start month VERA read changed", filled(1, { startMonth: "2020-02" })],
    ["a current job given an end month", filled(2, { endMonth: "2026-11", reasonForLeaving: "other" })],
    ["a previous job marked current", filled(1, { endMonth: null })],
    ["empty duties filled (new matching content)", filled(1, { duties: "Handled cash" })],
    ["duties changed", filled(2, { duties: "Made coffee" })],
    ["a job added", [...FILE, FILE[1]]],
    ["a job removed", FILE.slice(1)],
  ])("%s → an edit", (_label, reviewed) => {
    expect(jobsChangedFromFile(FILE, reviewed)).toBe(true);
  });

  it("a blank filled plus one real edit → the whole list is an edit", () => {
    expect(jobsChangedFromFile(FILE, filled(0, { startMonth: "2024-06" }).map((job, i) => (i === 1 ? { ...job, jobTitle: "Bagger" } : job))))
      .toBe(true);
  });

  it("each reviewed job stands for one file job only: two blank titles cannot both claim the same reviewed job", () => {
    const file = [{ ...FILE[0] }, { ...FILE[0], employer: "Kabayan Mart" }];
    expect(jobsChangedFromFile(file, [{ ...file[1], jobTitle: "Bagger" }, { ...file[0], jobTitle: "Intern" }])).toBe(false);
    expect(jobsChangedFromFile(file, [{ ...file[0], jobTitle: "Intern" }, { ...file[0], jobTitle: "Bagger" }])).toBe(true);
  });

  it("a pairing a first-come search would miss is found (augmenting paths)", () => {
    // file A fits reviewed 0 and 1; file B fits reviewed 0 only: A must give way to B
    const a = { ...FILE[0], employer: "" };
    const b = { ...FILE[0], employer: "ClayGo" };
    const reviewed = [{ ...b, jobTitle: "X" }, { ...a, employer: "SM", jobTitle: "Y" }];
    expect(jobsChangedFromFile([a, b], reviewed)).toBe(false);
  });

  it.each([20, 30])("%i near-identical blank jobs with one mismatch: an edit, decided well under a second", (n) => {
    const file = Array.from({ length: n }, () => ({ ...FILE[0], jobTitle: "", startMonth: "", endMonth: "" }));
    const reviewed = file.map((job, i) => ({ ...job, jobTitle: `Job ${i}`, startMonth: "2020-01", endMonth: "2020-12" }));
    reviewed[n - 1] = { ...reviewed[n - 1], duties: "changed" };
    let start = performance.now();
    expect(jobsChangedFromFile(file, reviewed)).toBe(true);
    expect(performance.now() - start).toBeLessThan(1000);
    start = performance.now();
    expect(jobsChangedFromFile(file, reviewed.map((job) => ({ ...job, duties: FILE[0].duties })))).toBe(false);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("only blanks filled → the matching text stays the file's own, byte for byte (MAT-01)", () => {
    const resumeSections = { skills: "Cash handling", experience: "Cashier\nJan 2020 - Dec 2023\n- Handled cash" };
    const reviewed = filled(1, { employer: "Kabayan Mart" });
    const { sections, matchBasis } = matchSectionsFor({
      resumeSections, workHistoryEdited: jobsChangedFromFile(FILE, reviewed), jobs: reviewed,
    });
    expect(JSON.stringify(sections)).toBe(JSON.stringify(resumeSections));
    expect(matchBasis).toEqual({ skills: "resume", experience: "resume" });
  });

  it("the strict jobContentChanged (My Profile, edit versions) still counts a filled blank as a change", () => {
    expect(jobContentChanged(FILE, filled(1, { employer: "Kabayan Mart" }))).toBe(true);
    expect(jobContentChanged(FILE, FILE)).toBe(false);
  });
});
