// Competency score sheet (decision 56, p11; A16 internal, A22 stored WSM-01 section scores, 2 dp): the source version
// rule (owner, audit M8), labels from the ratings, reused ratings, stored scores only, the WSM-01 identity of the shown
// section scores, the PDF (pdf-lib, WinAnsi via safeText, photo), and staff-only access.
// Item 92: the PDF = the sheet, then the application's own resume (PDF pages, an image page; a DOCX as a second
// download; anything unreadable → the sheet alone, X-Resume: missing); the endorsement packet is gone (404).
// Every resume here is made up (built with pdf-lib or a few bytes); no real resume is read.
import { existsSync, readFileSync } from "node:fs";

import { PDFDocument, PDFName, PDFString, StandardFonts } from "pdf-lib";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/storage.js", async (importOriginal) => ({ ...(await importOriginal()), downloadFile: vi.fn() }));

const { COMPETENCY_SECTIONS, interviewScore } = await import("@vera/shared");
const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { downloadFile } = await import("../src/lib/storage.js");
const { AppError, connectionProblem } = await import("../src/lib/errors.js");
const { logger } = await import("../src/lib/logger.js");
const { averageRating, getScoreSheet, resumeFileName, scoreSheetFileName, sheetNumber } = await import(
  "../src/modules/score-sheet/score-sheet.service.js"
);
const { appendResume, applicantFacts, buildScoreSheet, experienceLine, formatScore, safeText, sectionHeading, sectionSummary } =
  await import("../src/modules/score-sheet/scoreSheetPdf.js");
const { app } = await import("../src/app.js");

const APP = "c1c1c1c1-0000-4000-8000-000000000001";
const SOURCE = "a0a0a0a0-0000-4000-8000-000000000000";
const UNKNOWN = "c1c1c1c1-0000-4000-8000-000000000099";

// The worked example (ALGORITHM.md §6): A 5,4,4 · B 4,4,4,4,5,4,3,4,4 · C 4,4,4; weights 30 / 30 / 40.
const WORKED = { A: [5, 4, 4], B: [4, 4, 4, 4, 5, 4, 3, 4, 4], C: [4, 4, 4] };
const RENAMED = "Oral Communication (wording at the interview)"; // the rating's label, not the item's current name
const ratingRows = (ratings = WORKED) =>
  COMPETENCY_SECTIONS.flatMap((s) =>
    s.items.map((name, i) => ({
      competencyId: `${s.code}${i}`,
      sectionCode: s.code,
      sectionName: s.name,
      label: s.code === "A" && i === 0 ? RENAMED : name,
      rating: String(ratings[s.code][i]),
    })),
  );
/** findVacancySectionWeights rows for weights like { A: 30, B: 30, C: 40 }. */
const weightRows = (w) => ["A", "B", "C"].map((code) => ({ sectionCode: code, sectionName: "x", weight: w[code], items: [] }));

const JOBS = [
  { jobTitle: "Cashier", employer: "ClayGo Retail", startMonth: "2023-01", endMonth: null, reasonForLeaving: "still_employed", reasonDetail: null },
  { jobTitle: "Sales Clerk", employer: "Lola Ising Bakery", startMonth: "2021-06", endMonth: "2022-12", reasonForLeaving: "end_of_contract", reasonDetail: "Seasonal" },
];
const PROFILE = { firstName: "Juan", middleName: "Santos", lastName: "Peña", suffix: null, contactNumber: "09175550142" };
const version = (versionNumber, createdAt, employment = JOBS, profile = PROFILE) => ({
  versionNumber,
  createdAt,
  snapshot: { profile, employment, gapNotes: [] },
});
// v1 and v2 before the first interview (Dec 2), v3 an edit after it.
const VERSIONS = [
  version(1, "2026-11-20T01:00:00.000Z"),
  version(2, "2026-12-01T01:00:00.000Z"),
  version(3, "2026-12-03T01:00:00.000Z", [{ ...JOBS[0], employer: "EDITED AFTER THE INTERVIEW" }], { ...PROFILE, contactNumber: "09990000000" }),
];

const ROW = {
  applicationId: APP,
  applicantId: "p1",
  vacancyId: "v1",
  status: "did_not_pass",
  email: "juan@vera.test",
  photoPath: null,
  jobTitle: "Cashier",
  companyName: "Kabayan Mart",
  evaluatedApplicationId: APP,
  matchingScore: "71.13",
  interviewScore: "77.50",
  finalScore: "74.32",
  passingScore: "75.00",
  passed: false,
  sectionScores: { A: 83.33, B: 75, C: 75 },
  sourceApplicationId: APP,
  evaluatedAt: "2026-12-04T03:00:00.000Z",
  matchedSkills: ["Cash handling", "POS system operation"],
  firstInterviewAt: "2026-12-02T01:00:00.000Z",
  sourceJobTitle: "Cashier",
  sourceCompanyName: "Kabayan Mart",
  resumePath: null, // item 92: application.resume_id's file (none here; the resume tests set one)
  resumeMimeType: null,
};

let role;
let row;
let versions;
let ratings;
let interview;
let weights;

/** The SQL routed by text; findSheetVersion is answered from `versions` with the real rule's filter and order. */
function queries(sql, params) {
  if (sql.includes("from public.user_account\n") && sql.includes("where user_account_id = $1")) return { rows: [account({ role })] };
  if (sql.includes('as "evaluatedApplicationId"')) return { rows: params[0] === APP && row ? [row] : [] };
  if (sql.includes("from public.applicant_data_version")) {
    const mine = versions.filter(() => params[0] === "p1");
    if (sql.includes("created_at <= $2::timestamptz")) {
      const before = mine.filter((v) => new Date(v.createdAt) <= new Date(params[1]));
      return { rows: before.length ? [before.at(-1)] : [] };
    }
    return { rows: mine.length ? [mine[0]] : [] };
  }
  if (sql.includes('as "label"')) return { rows: params[0] === row.sourceApplicationId ? ratings : [] };
  if (sql.includes("public.job_section_weight")) return { rows: params[0] === "v1" ? weightRows(weights) : [] };
  if (sql.includes('as "interviewerName"')) return { rows: interview && params[0] === row.sourceApplicationId ? [interview] : [] };
  if (sql.includes('zip_code as "zipCode"')) return { rows: [{ ...PROFILE, lastName: "Live" }] };
  if (sql.includes("from public.employment_history")) return { rows: [{ ...JOBS[0], employer: "Live employer" }] };
  if (sql.includes("from public.employment_gap_note")) return { rows: [] };
  return { rows: [] };
}

const sqlTexts = () => pool.query.mock.calls.map(([q]) => q);
const get = (path) => request(app).get(path).set("Authorization", "Bearer t");
const getBytes = (path) =>
  get(path)
    .buffer(true)
    .parse((r, cb) => {
      const chunks = [];
      r.on("data", (c) => chunks.push(c));
      r.on("end", () => cb(null, Buffer.concat(chunks)));
    });

/** Images drawn on page 1 (the photo). */
async function imageCount(bytes) {
  const xObjects = (await PDFDocument.load(bytes)).getPage(0).node.Resources().get(PDFName.of("XObject"));
  return xObjects ? xObjects.keys().length : 0;
}
const PNG_PHOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

beforeEach(() => {
  vi.clearAllMocks();
  role = "hr";
  row = { ...ROW };
  versions = VERSIONS;
  ratings = ratingRows();
  weights = { A: 30, B: 30, C: 40 };
  interview = { scheduledAt: "2026-12-04T02:00:00.000Z", interviewerName: "Ana Reyes" };
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql, params) => queries(sql, params));
});

describe("GET /api/admin/applications/:id/score-sheet (decision 56; A16: staff only)", () => {
  it("HR gets the whole sheet from the stored rows", async () => {
    const res = await get(`/api/admin/applications/${APP}/score-sheet`);
    expect(res.status).toBe(200);
    const sheet = res.body.data;
    expect(sheet).toMatchObject({
      applicationId: APP,
      applicantId: "p1",
      vacancyId: "v1",
      agencyName: "Confiable Manpower Solutions Inc.",
      title: "Competency Score Sheet",
      sheetNumber: "CS-C1C1C1C1",
      applicant: {
        fullName: "Juan Santos Peña",
        position: "Cashier",
        client: "Kabayan Mart",
        mobile: "09175550142",
        email: "juan@vera.test",
        hasPhoto: false,
      },
      interview: { scheduledAt: "2026-12-04T02:00:00.000Z", interviewerName: "Ana Reyes" },
      matchedSkills: ["Cash handling", "POS system operation"],
      scores: { matching: 71.13, interview: 77.5, final: 74.32, passingScore: 75, passed: false },
      reused: null,
      signatures: ["Interviewer signature", "Date"],
    });
    expect(Number.isNaN(Date.parse(sheet.printedAt))).toBe(false);
    expect(sheet.workExperience).toEqual({
      jobs: [
        { company: "ClayGo Retail", position: "Cashier", startMonth: "2023-01", endMonth: null, period: "Jan 2023 to Present", reason: "Still employed here", reasonDetail: null },
        { company: "Lola Ising Bakery", position: "Sales Clerk", startMonth: "2021-06", endMonth: "2022-12", period: "Jun 2021 to Dec 2022", reason: "End of contract", reasonDetail: "Seasonal" },
      ],
      // Jun 2021 – Dec 2022 and Jan 2023 – Dec 2026 (the cutoff month) touch: 67 months, counted once
      totalMonths: 67,
      total: "5 yrs 7 mos",
      asOfMonth: "2026-12",
    });
    // the photo path never leaves the server (the page uses the staff photo route)
    expect(JSON.stringify(sheet)).not.toContain("photoPath");
  });

  it("the admin gets it too", async () => {
    role = "admin";
    expect((await get(`/api/admin/applications/${APP}/score-sheet`)).status).toBe(200);
  });

  // Item 92: also a client token (owner, Dec 24: HR and admin only) and the Word resume route.
  it.each([
    ["applicant", "score-sheet"],
    ["applicant", "score-sheet.pdf"],
    ["applicant", "score-sheet/resume"],
    ["client", "score-sheet"],
    ["client", "score-sheet.pdf"],
    ["client", "score-sheet/resume"],
  ])("an %s gets 403 on %s and nothing is read", async (who, path) => {
    role = who;
    row = { ...ROW, resumePath: "p1/resume.pdf", resumeMimeType: "application/pdf" };
    const res = await get(`/api/admin/applications/${APP}/${path}`);
    expect(res.status).toBe(403);
    expect(sqlTexts().some((q) => q.includes('as "evaluatedApplicationId"'))).toBe(false);
    expect(downloadFile).not.toHaveBeenCalled();
  });

  it.each([["score-sheet"], ["score-sheet.pdf"], ["score-sheet/resume"]])("409 on %s when the application has no evaluation yet", async (path) => {
    row = { ...ROW, evaluatedApplicationId: null, matchingScore: null, interviewScore: null, finalScore: null, sourceApplicationId: null };
    const res = await get(`/api/admin/applications/${APP}/${path}`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("This application has no evaluation yet.");
  });

  it("404 for an unknown application, 400 for a malformed id", async () => {
    const unknown = await get(`/api/admin/applications/${UNKNOWN}/score-sheet`);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.message).toBe("Application not found.");
    expect((await get("/api/admin/applications/not-a-uuid/score-sheet")).status).toBe(400);
    expect((await get("/api/admin/applications/not-a-uuid/score-sheet.pdf")).status).toBe(400);
    expect((await get("/api/admin/applications/not-a-uuid/score-sheet/resume")).status).toBe(400);
    expect((await get(`/api/admin/applications/${UNKNOWN}/score-sheet/resume`)).status).toBe(404);
  });
});

describe("the source version (owner, audit M8)", () => {
  it("the latest version at or before the FIRST interview: an edit after it is ignored", async () => {
    const sheet = await getScoreSheet(APP, new Date("2026-12-06T02:00:00Z"));
    expect(sheet.version).toEqual({
      versionNumber: 2,
      recordedAt: "2026-12-01T01:00:00.000Z",
      cutoffAt: ROW.firstInterviewAt,
      cutoffKind: "interview",
      afterCutoff: false,
      label: "Data version 2 · the latest at or before the first interview (Dec 2, 2026)",
    });
    expect(sheet.workExperience.jobs.map((j) => j.company)).toEqual(["ClayGo Retail", "Lola Ising Bakery"]);
    expect(sheet.applicant.mobile).toBe("09175550142"); // v3's new mobile is after the interview
    // the cutoff sent to the query is the first interview's created_at, and the query is the "at or before" one
    const versionSql = sqlTexts().find((q) => q.includes("created_at <= $2::timestamptz"));
    expect(versionSql).toContain("order by version_number desc");
    const call = pool.query.mock.calls.find(([q]) => q === versionSql);
    expect(call[1]).toEqual(["p1", ROW.firstInterviewAt]);
    // the first interview = min(interview_schedule.created_at) of THIS application
    expect(sqlTexts().find((q) => q.includes('as "evaluatedApplicationId"'))).toContain(
      "(select min(s.created_at) from public.interview_schedule s\n              where s.application_id = a.application_id)",
    );
  });

  it("reused ratings (no interview of its own): the latest version at or before the evaluation", async () => {
    row = { ...ROW, firstInterviewAt: null, evaluatedAt: "2026-12-03T05:00:00.000Z", sourceApplicationId: SOURCE };
    const sheet = await getScoreSheet(APP);
    expect(sheet.version).toMatchObject({
      versionNumber: 3,
      cutoffAt: "2026-12-03T05:00:00.000Z",
      cutoffKind: "evaluation",
      afterCutoff: false,
      label: "Data version 3 · the latest at or before the evaluation (Dec 3, 2026)",
    });
    expect(sheet.workExperience.jobs[0].company).toBe("EDITED AFTER THE INTERVIEW");
  });

  it("no version that old (a pre-44 v1 newer than the interview): v1, labelled 'recorded after the interview'", async () => {
    versions = [version(1, "2026-12-05T01:00:00.000Z"), version(2, "2026-12-05T02:00:00.000Z")];
    const sheet = await getScoreSheet(APP);
    expect(sheet.version).toMatchObject({
      versionNumber: 1,
      recordedAt: "2026-12-05T01:00:00.000Z",
      cutoffKind: "interview",
      afterCutoff: true,
      label: "Version 1 (recorded after the interview)",
    });
    const earliest = sqlTexts().filter((q) => q.includes("from public.applicant_data_version")).at(-1);
    expect(earliest).toContain("order by version_number\n");
    expect(earliest).not.toContain("created_at <=");
    // the same rule with reused ratings says "after the evaluation"
    row = { ...ROW, firstInterviewAt: null, evaluatedAt: "2026-12-04T00:00:00.000Z" };
    expect((await getScoreSheet(APP)).version.label).toBe("Version 1 (recorded after the evaluation)");
  });

  it("no version at all: the live rows, labelled 'Current data (no data version on file)'", async () => {
    versions = [];
    const sheet = await getScoreSheet(APP);
    expect(sheet.version).toMatchObject({ versionNumber: null, afterCutoff: false, label: "Current data (no data version on file)" });
    expect(sheet.applicant.fullName).toBe("Juan Santos Live");
    expect(sheet.workExperience.jobs.map((j) => j.company)).toEqual(["Live employer"]);
  });
});

describe("ratings and scores (A22: stored, 2 dp; decision 54 labels)", () => {
  it("each item shows the wording it was rated under (competency_label), grouped by section, with the weight and Avg", async () => {
    const sheet = await getScoreSheet(APP);
    expect(sheet.sections.map((s) => [s.sectionCode, s.items.length, s.weight, s.average, s.score])).toEqual([
      ["A", 3, 30, 4.3, 83.33],
      ["B", 9, 30, 4, 75],
      ["C", 3, 40, 4, 75],
    ]);
    expect(sheet.sections[0].items[0]).toEqual({ competencyId: "A0", label: RENAMED, rating: 5 });
    expect(sheet.sections[0].items[0].label).not.toBe(COMPETENCY_SECTIONS[0].items[0]);
    expect(sqlTexts().find((q) => q.includes('as "label"'))).toContain('r.competency_label as "label"');
  });

  it("the scores are the stored ones, never recomputed: all-5 ratings still show the stored 83.33 / 75.00 / 75.00 and 77.50", async () => {
    ratings = ratingRows({ A: [5, 5, 5], B: [5, 5, 5, 5, 5, 5, 5, 5, 5], C: [5, 5, 5] });
    const sheet = await getScoreSheet(APP);
    expect(sheet.sections.map((s) => s.score)).toEqual([83.33, 75, 75]);
    expect(sheet.sections.map((s) => s.average)).toEqual([5, 5, 5]); // Avg is only the shown ratings' mean
    expect(sheet.scores).toEqual({ matching: 71.13, interview: 77.5, final: 74.32, passingScore: 75, passed: false });
    expect(sheet.sections.map(sectionSummary)).toEqual(["Avg 5.0 · 83.33%", "Avg 5.0 · 75.00%", "Avg 5.0 · 75.00%"]);
  });

  it("reused ratings: the original interview's rows, its interview, and the note", async () => {
    row = { ...ROW, applicationId: APP, sourceApplicationId: SOURCE, firstInterviewAt: null, sourceJobTitle: "Cashier", sourceCompanyName: "Kabayan Mart", jobTitle: "Store Crew", companyName: "ClayGo" };
    const sheet = await getScoreSheet(APP);
    expect(sheet.reused).toEqual({
      sourceApplicationId: SOURCE,
      jobTitle: "Cashier",
      companyName: "Kabayan Mart",
      note: "Ratings reused from the Cashier (Kabayan Mart) interview of Dec 4, 2026 (WSM-03); interview score weighted for this vacancy.",
    });
    const labelCall = pool.query.mock.calls.find(([q]) => q.includes('as "label"'));
    expect(labelCall[1]).toEqual([SOURCE]);
    const interviewCall = pool.query.mock.calls.find(([q]) => q.includes('as "interviewerName"'));
    expect(interviewCall[1]).toEqual([SOURCE, "completed"]);
    expect(sheet.sections.flatMap((s) => s.items)).toHaveLength(15);
    expect(applicantFacts(sheet)[3]).toEqual(["Initial interview", "Dec 4, 2026 · 10:00 AM (reused ratings)"]);
  });

  it.each([
    ["the worked example (Cashier)", { A: 30, B: 30, C: 40 }, { A: 83.33, B: 75, C: 75 }, 77.5],
    ["Juan, Cashier", { A: 30, B: 30, C: 40 }, { A: 83.33, B: 83.33, C: 75 }, 80],
    ["Juan, Store Crew", { A: 20, B: 80, C: 0 }, { A: 83.33, B: 83.33, C: 75 }, 83.33],
    ["the reuse example (Store Crew)", { A: 20, B: 80, C: 0 }, { A: 83.33, B: 75, C: 75 }, 76.67],
  ])("WSM-01 identity, %s: the shown weights and section scores give exactly the stored interview score", async (_, vacancyWeights, scores, stored) => {
    expect(interviewScore(vacancyWeights, scores)).toBe(stored);
    // and the sheet shows exactly those weights, section scores and the stored interview score
    row = { ...ROW, sectionScores: scores, interviewScore: String(stored) };
    weights = vacancyWeights;
    const sheet = await getScoreSheet(APP);
    const shownWeights = Object.fromEntries(sheet.sections.map((s) => [s.sectionCode, s.weight]));
    const shownScores = Object.fromEntries(sheet.sections.map((s) => [s.sectionCode, s.score]));
    expect(interviewScore(shownWeights, shownScores)).toBe(sheet.scores.interview);
    expect(shownWeights).toEqual(vacancyWeights);
    expect(shownScores).toEqual(scores);
    expect(formatScore(sheet.scores.interview)).toBe(stored.toFixed(2));
  });

  it("Avg is 1 dp, half-up in whole tenths; scores print with 2 dp", () => {
    expect(averageRating([5, 4, 4])).toBe(4.3); // 4.333…
    expect(averageRating([4, 4, 5, 4])).toBe(4.3); // 4.25 → half-up
    expect(averageRating([4, 4, 4, 4, 5, 4, 3, 4, 4])).toBe(4);
    expect(averageRating([5, 5, 4])).toBe(4.7); // 4.666…
    expect([formatScore(77.5), formatScore(80), formatScore(74.32), formatScore(null)]).toEqual(["77.50", "80.00", "74.32", "—"]);
    expect(sectionHeading({ sectionCode: "A", sectionName: "Communication and Interpersonal Skills", weight: 30 })).toBe(
      "A. Communication and Interpersonal Skills (weight 30%)",
    );
  });

  it("sheet number and file name", () => {
    expect(sheetNumber("c1c1c1c1-0000-4000-8000-000000000001")).toBe("CS-C1C1C1C1");
    expect(scoreSheetFileName({ lastName: "Dela Cruz", firstName: "Juan", position: "Cashier / POS" })).toBe("Dela-Cruz_Juan_Cashier--POS_ScoreSheet.pdf");
    expect(scoreSheetFileName({ lastName: "Peña", firstName: "Ana", position: "Cashier" })).toBe("Pena_Ana_Cashier_ScoreSheet.pdf");
  });
});

describe("GET /api/admin/applications/:id/score-sheet.pdf (pdf-lib, never stored)", () => {
  it("HR gets the PDF as an attachment, never cached", async () => {
    const res = await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["content-disposition"]).toBe('attachment; filename="Pena_Juan_Cashier_ScoreSheet.pdf"');
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["access-control-expose-headers"]).toBe("Content-Disposition, X-Resume"); // item 92: + X-Resume
    expect(res.headers["x-resume"]).toBe("missing"); // item 92: this row has no resume file
    expect(Buffer.from(res.body).subarray(0, 5).toString()).toBe("%PDF-");
    expect((await PDFDocument.load(res.body)).getPageCount()).toBe(1); // 15 items + 2 jobs fit one A4 page
    expect(downloadFile).not.toHaveBeenCalled(); // no photo, no resume: nothing downloaded
  });

  it("decision 48: the photo is downloaded from photos and drawn; a failed download still gives the sheet", async () => {
    row = { ...ROW, photoPath: "p1/photo.png" };
    downloadFile.mockResolvedValue(PNG_PHOTO);
    const withPhoto = await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(withPhoto.status).toBe(200);
    expect(downloadFile).toHaveBeenCalledWith("photos", "p1/photo.png");
    expect(await imageCount(withPhoto.body)).toBe(1);

    downloadFile.mockRejectedValue(new Error("storage down"));
    const without = await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(without.status).toBe(200);
    expect(await imageCount(without.body)).toBe(0);
  });

  it("WinAnsi: 'Peña' prints as it is; a character outside WinAnsi becomes '?' (the packet's safeText); both build", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    expect(safeText(font, "Peña")).toBe("Peña");
    expect(safeText(font, "Nguyễn")).toBe("Nguy?n");
    const base = await getScoreSheet(APP);
    for (const name of ["Juan Peña", "Nguyễn Văn An"]) {
      const bytes = await buildScoreSheet({ ...base, applicant: { ...base.applicant, fullName: name } });
      expect(Buffer.from(bytes).subarray(0, 5).toString()).toBe("%PDF-");
    }
  });

  it("a long sheet (20 items per section, 30 jobs) continues on new pages", async () => {
    const base = await getScoreSheet(APP);
    const items = Array.from({ length: 20 }, (_, i) => ({ competencyId: `x${i}`, label: `Item ${i + 1}`, rating: (i % 5) + 1 }));
    const jobs = Array.from({ length: 30 }, (_, i) => ({ ...base.workExperience.jobs[1], company: `Company ${i + 1}` }));
    const bytes = await buildScoreSheet({
      ...base,
      sections: base.sections.map((s) => ({ ...s, items })),
      workExperience: { ...base.workExperience, jobs },
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(1);
  });

  it("the PDF helpers print the stored lines", async () => {
    const sheet = await getScoreSheet(APP);
    expect(applicantFacts(sheet)).toEqual([
      ["Applicant", "Juan Santos Peña"],
      ["Position applied", "Cashier"],
      ["Client", "Kabayan Mart"],
      ["Initial interview", "Dec 4, 2026 · 10:00 AM"],
      ["Interviewer", "Ana Reyes"],
      ["Mobile / Email", "09175550142 / juan@vera.test"],
      ["Data version", "Data version 2 · the latest at or before the first interview (Dec 2, 2026)"],
    ]);
    expect(experienceLine(sheet)).toBe("Total experience: 5 yrs 7 mos (as of Dec 2026) · Matched skills: Cash handling, POS system operation");
    expect(sheet.sections.map(sectionSummary)).toEqual(["Avg 4.3 · 83.33%", "Avg 4.0 · 75.00%", "Avg 4.0 · 75.00%"]);
  });
});

describe("never applicant-facing (A16)", () => {
  const source = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

  // Item 92: packet.js and packet.service.js are deleted (no longer in the list; checked gone below); the client area
  // is checked too (owner, Dec 24: HR and admin only).
  it("the notices, the emails, the applicant area and the client area never use the score sheet", () => {
    for (const path of ["domain/notify.js", "lib/mailer.js", "jobs/emailWorker.js"]) {
      // no import of the module and no call of its functions (a comment may mention the sheet)
      expect(source(path)).not.toMatch(/modules\/score-sheet|score-sheet\.|buildScoreSheet|getScoreSheet|scoreSheetRouter/);
    }
    const routes = source("routes.js");
    expect(routes).toContain("admin.use(scoreSheetRouter);");
    expect(routes.match(/scoreSheetRouter/g)).toHaveLength(2); // the import and the admin mount only
    const applicantArea = routes.slice(routes.indexOf("const applicant = Router();"), routes.indexOf('routes.use("/applicant", applicant);'));
    expect(applicantArea).not.toContain("scoreSheet");
    const clientArea = routes.slice(routes.indexOf("const clientArea = Router();"), routes.indexOf('routes.use("/client", clientArea);'));
    expect(clientArea).toContain("clientArea.use(");
    expect(clientArea).not.toContain("scoreSheet");
  });

  it("item 92: the endorsement packet's files are gone", () => {
    for (const path of ["modules/endorsements/packet.js", "modules/endorsements/packet.service.js"]) {
      expect(existsSync(new URL(`../src/${path}`, import.meta.url))).toBe(false);
    }
    expect(source("modules/endorsements/endorsements.routes.js")).not.toMatch(/\.get\([^)]*packet/);
  });
});

// ---------------------------------------------------------------- item 92: the resume after the sheet

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
// Decision 48 fixtures reused: a real 1 × 1 PNG; a JPEG header (pdf-lib embeds JPEG bytes as they are, reading only
// the frame header). The DOCX is a few made-up bytes (the API never opens it).
const JPG_RESUME = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x90, 0x01, 0x90, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
const DOCX_RESUME = Buffer.from("PK\u0003\u0004 made-up word/document.xml");
const LETTER = [612, 792];

/** A made-up resume PDF of `pages` pages (size `size`), built with pdf-lib. */
async function resumePdf(pages, size = [300, 400]) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage(size).drawText(`Made-up resume page ${i + 1}`, { x: 20, y: 200, size: 12 });
  return Buffer.from(await doc.save());
}

/**
 * A made-up "password-protected" PDF: pdf-lib 1.17.1 cannot encrypt, so the trailer gets a Standard security handler
 * /Encrypt dictionary (what PDF readers and pdf-lib's own isEncrypted check read); the page itself is plain text.
 */
async function encryptedPdf() {
  const doc = await PDFDocument.create();
  doc.addPage([300, 400]).drawText("Made-up resume", { x: 20, y: 200, size: 12 });
  const encrypt = doc.context.obj({ Filter: "Standard", V: 1, R: 2, O: PDFString.of("o".repeat(32)), U: PDFString.of("u".repeat(32)), P: -44 });
  doc.context.trailerInfo.Encrypt = doc.context.register(encrypt);
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

const pageCount = async (bytes) => (await PDFDocument.load(bytes)).getPageCount();
const pageSize = async (bytes, index) => {
  const { width, height } = (await PDFDocument.load(bytes)).getPage(index).getSize();
  return [Math.round(width * 100) / 100, Math.round(height * 100) / 100];
};
/** The image XObjects drawn on one page. */
async function pageImages(bytes, index) {
  const xObjects = (await PDFDocument.load(bytes)).getPage(index).node.Resources().get(PDFName.of("XObject"));
  return xObjects ? xObjects.keys().length : 0;
}
/** The resume row: application.resume_id's file and type. */
const withResume = (resumePath, resumeMimeType) => ({ ...ROW, resumePath, resumeMimeType });
/** downloadFile answers the resume from `resumes` (a value or an Error to throw); photos are never asked here. */
function resumeIn(storage) {
  downloadFile.mockImplementation(async (bucket) => {
    if (bucket !== "resumes") throw new Error(`unexpected bucket ${bucket}`);
    if (storage instanceof Error) throw storage;
    return storage;
  });
}

describe("item 92: GET /score-sheet.pdf = the sheet, then the application's own resume", () => {
  let warn;
  beforeEach(() => {
    warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
  });

  it.each([[3], [10]])("a %i-page PDF resume: pages = 1 sheet page + every resume page, X-Resume: added", async (pages) => {
    row = withResume("p1/resume-v2.pdf", "application/pdf");
    resumeIn(await resumePdf(pages));
    const started = Date.now();
    const res = await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(res.status).toBe(200);
    expect(res.headers["x-resume"]).toBe("added");
    expect(res.headers["content-disposition"]).toBe('attachment; filename="Pena_Juan_Cashier_ScoreSheet.pdf"');
    expect(await pageCount(res.body)).toBe(1 + pages);
    expect(await pageSize(res.body, 0)).toEqual([595.28, 841.89]); // the sheet: A4
    expect(downloadFile).toHaveBeenCalledWith("resumes", "p1/resume-v2.pdf");
    expect(Date.now() - started).toBeLessThan(10_000); // a 10-page join takes well under a second here
    expect(warn).not.toHaveBeenCalled();
  });

  it("the resume is application.resume_id's file (the one the stored matching score was computed from), never the current one", async () => {
    row = withResume("p1/resume-v2.pdf", "application/pdf");
    resumeIn(await resumePdf(1));
    await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    const sheetSql = sqlTexts().find((q) => q.includes('as "evaluatedApplicationId"'));
    expect(sheetSql).toContain("left join public.resume r on r.resume_id = a.resume_id");
    expect(sheetSql).toContain('r.file_path as "resumePath", r.mime_type as "resumeMimeType"');
    expect(sheetSql).not.toContain("is_current");
  });

  it("a Letter-size resume keeps its own page size after the A4 sheet", async () => {
    row = withResume("p1/resume.pdf", "application/pdf");
    resumeIn(await resumePdf(2, LETTER));
    const res = await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(await pageCount(res.body)).toBe(3);
    expect(await pageSize(res.body, 0)).toEqual([595.28, 841.89]);
    expect(await pageSize(res.body, 1)).toEqual(LETTER);
    expect(await pageSize(res.body, 2)).toEqual(LETTER);
  });

  it.each([
    ["PNG", PNG_PHOTO, "image/png", "p1/resume.png"],
    ["JPG", JPG_RESUME, "image/jpeg", "p1/resume.jpg"],
  ])("a %s resume: one A4 image page after the sheet (placed as stored), X-Resume: added", async (_, bytes, mime, path) => {
    row = withResume(path, mime);
    resumeIn(bytes);
    const res = await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(res.status).toBe(200);
    expect(res.headers["x-resume"]).toBe("added");
    expect(await pageCount(res.body)).toBe(2);
    expect(await pageImages(res.body, 0)).toBe(0); // no photo on this sheet
    expect(await pageImages(res.body, 1)).toBe(1);
    expect(await pageSize(res.body, 1)).toEqual([595.28, 841.89]);
  });

  it("a Word (DOCX) resume: the sheet alone, X-Resume: word, and the file is not downloaded for the PDF", async () => {
    row = withResume("p1/resume.docx", DOCX_MIME);
    resumeIn(DOCX_RESUME);
    const res = await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(res.status).toBe(200);
    expect(res.headers["x-resume"]).toBe("word");
    expect(await pageCount(res.body)).toBe(1);
    expect(downloadFile).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("an encrypted (password-protected) PDF resume is never copied: the sheet alone, X-Resume: missing", async () => {
    row = withResume("p1/resume.pdf", "application/pdf");
    const locked = await encryptedPdf();
    await expect(PDFDocument.load(locked)).rejects.toThrow(/encrypted/); // the fixture really reads as encrypted
    resumeIn(locked);
    const res = await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(res.status).toBe(200);
    expect(res.headers["x-resume"]).toBe("missing");
    expect(await pageCount(res.body)).toBe(1);
    expect(warn).toHaveBeenCalledWith({ applicationId: APP, reason: "encrypted", errorClass: null }, "score sheet: resume left out");
  });

  it.each([
    ["no resume on the application", null, null, null, "no_file", null],
    ["the file is missing in storage", "p1/gone.pdf", "application/pdf", new AppError(500, "INTERNAL", "The file could not be saved. Please try again."), "download_failed", "AppError"],
    ["the PDF bytes cannot be read", "p1/broken.pdf", "application/pdf", Buffer.from("%PDF-1.7 made-up broken file"), "unreadable", "TypeError"],
    // pdf-lib's PNG reader throws a plain string: the log says "string", never the text
    ["the image bytes cannot be read", "p1/broken.png", "image/png", Buffer.from("not an image"), "unreadable", "string"],
    ["another stored type (WebP)", "p1/resume.webp", "image/webp", Buffer.from("RIFF made-up WEBP"), "unsupported_type", null],
    ["another stored type (old Word .doc)", "p1/resume.doc", "application/msword", Buffer.from("made-up doc"), "unsupported_type", null],
  ])("%s: 200, the sheet alone, X-Resume: missing (never a 500)", async (_, path, mime, storage, reason, errorClass) => {
    row = withResume(path, mime);
    if (storage) resumeIn(storage);
    const res = await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["x-resume"]).toBe("missing");
    expect(await pageCount(res.body)).toBe(1);
    if (reason === "unsupported_type" || reason === "no_file") expect(downloadFile).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith({ applicationId: APP, reason, errorClass }, "score sheet: resume left out");
  });

  it("the log carries the id, the reason and the error class only: never a name, a file name, a path or bytes", async () => {
    const error = vi.spyOn(logger, "error").mockImplementation(() => {});
    row = withResume("p1/Juan-Pena-resume.pdf", "application/pdf");
    resumeIn(Buffer.from("%PDF-1.7 made-up broken file"));
    await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(Object.keys(warn.mock.calls[0][0]).sort()).toEqual(["applicationId", "errorClass", "reason"]);
    const logged = JSON.stringify([...warn.mock.calls, ...error.mock.calls]);
    for (const text of ["Juan", "Pena", "Peña", "p1/", ".pdf", "made-up", "juan@vera.test"]) expect(logged).not.toContain(text);
  });

  it("storage cannot be reached (503): the download fails with the CONNECTION message (item 87), no half file", async () => {
    row = withResume("p1/resume.pdf", "application/pdf");
    resumeIn(connectionProblem());
    const res = await get(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("CONNECTION");
  });

  // Item 92 (owner addition 5): the board's Printable pages menu lists the batch items the endorsement page returns,
  // i.e. the applications still with the client or deployed. The sheet has no status rule (only "has an evaluation"),
  // and every endorsed application was evaluated, so none of them can get a 409.
  it.each([
    "endorsed",
    "final_interview_scheduled",
    "for_hiring",
    "for_training",
    "for_requirements",
    "for_orientation",
    "hired",
  ])("an endorsed application at %s gets its PDF (no status rule, no 409)", async (status) => {
    row = { ...withResume("p1/resume.pdf", "application/pdf"), status };
    resumeIn(await resumePdf(1));
    const res = await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(res.status).toBe(200);
    expect(res.headers["x-resume"]).toBe("added");
  });

  // Replaces packet.test.js "decision 54: a source with no rating in a section → 409, no resume downloaded".
  it("a ratings source with no rating in a section → 409 (never a partial sheet); nothing is downloaded", async () => {
    row = withResume("p1/resume.pdf", "application/pdf");
    ratings = ratingRows().filter((r) => r.sectionCode !== "C");
    resumeIn(await resumePdf(1));
    const res = await get(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe("The evaluation does not have a rating in every Competency Profile section.");
    expect(downloadFile).not.toHaveBeenCalled();
  });

  // Replaces packet.test.js "decision 48: unreadable photo bytes never block the packet (built without a photo)".
  it("unreadable photo bytes never block the PDF: built without the photo, the resume still added", async () => {
    row = { ...withResume("p1/resume.pdf", "application/pdf"), photoPath: "p1/photo.png" };
    const resume = await resumePdf(1);
    downloadFile.mockImplementation(async (bucket) => (bucket === "photos" ? Buffer.from("not an image") : resume));
    const res = await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(res.status).toBe(200);
    expect(await pageImages(res.body, 0)).toBe(0);
    expect(await pageCount(res.body)).toBe(2);
    expect(res.headers["x-resume"]).toBe("added");
  });

  it("the admin gets the joined PDF too", async () => {
    role = "admin";
    row = withResume("p1/resume.pdf", "application/pdf");
    resumeIn(await resumePdf(2));
    const res = await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    expect(res.status).toBe(200);
    expect(await pageCount(res.body)).toBe(3);
  });

  it("the JSON page never returns the resume's path or type", async () => {
    row = withResume("p1/resume-v2.pdf", "application/pdf");
    const res = await get(`/api/admin/applications/${APP}/score-sheet`);
    expect(res.status).toBe(200);
    const body = JSON.stringify(res.body.data);
    for (const text of ["resumePath", "resumeMimeType", "p1/resume-v2.pdf"]) expect(body).not.toContain(text);
    expect(downloadFile).not.toHaveBeenCalled();
  });

  it("rule 1: downloading writes nothing (no insert, update or delete; no status change)", async () => {
    row = withResume("p1/resume.pdf", "application/pdf");
    resumeIn(await resumePdf(1));
    await getBytes(`/api/admin/applications/${APP}/score-sheet.pdf`);
    await getBytes(`/api/admin/applications/${APP}/score-sheet/resume`);
    expect(sqlTexts().length).toBeGreaterThan(0);
    for (const q of sqlTexts()) expect(q).not.toMatch(/^\s*(insert|update|delete|begin)\b|vera\.actor_id/i);
  });

  it("appendResume: an unreadable file gives back the sheet's own bytes unchanged (never part of a resume)", async () => {
    const sheet = await buildScoreSheet(await getScoreSheet(APP));
    const result = await appendResume(sheet, { bytes: Buffer.from("%PDF-1.7 made-up broken file"), type: "pdf" });
    expect(result).toEqual({ bytes: sheet, added: false, reason: "unreadable", errorClass: "TypeError" });
    expect(result.bytes).toBe(sheet);
  });
});

describe("item 92: GET /score-sheet/resume (the Word resume's second download)", () => {
  beforeEach(() => {
    vi.spyOn(logger, "warn").mockImplementation(() => {});
  });

  it("HR gets the DOCX itself as an attachment, named after the sheet, never cached", async () => {
    row = withResume("p1/resume.docx", DOCX_MIME);
    resumeIn(DOCX_RESUME);
    const res = await getBytes(`/api/admin/applications/${APP}/score-sheet/resume`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe(DOCX_MIME);
    expect(res.headers["content-disposition"]).toBe('attachment; filename="Pena_Juan_Cashier_Resume.docx"');
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["access-control-expose-headers"]).toBe("Content-Disposition");
    expect(Buffer.from(res.body).equals(DOCX_RESUME)).toBe(true);
    expect(downloadFile).toHaveBeenCalledWith("resumes", "p1/resume.docx");
  });

  it("the admin gets it too; any of the 4 resume types is served with its own type and extension", async () => {
    role = "admin";
    row = withResume("p1/resume.pdf", "application/pdf");
    const pdf = await resumePdf(1);
    resumeIn(pdf);
    const res = await getBytes(`/api/admin/applications/${APP}/score-sheet/resume`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["content-disposition"]).toBe('attachment; filename="Pena_Juan_Cashier_Resume.pdf"');
    expect(Buffer.from(res.body).equals(pdf)).toBe(true);
  });

  it("no resume or a file missing in storage → 404 with a readable message; another type → 409; storage down → 503", async () => {
    row = withResume(null, null);
    let res = await get(`/api/admin/applications/${APP}/score-sheet/resume`);
    expect([res.status, res.body.error.message]).toEqual([404, "The resume file could not be found."]);

    row = withResume("p1/gone.docx", DOCX_MIME);
    resumeIn(new AppError(500, "INTERNAL", "The file could not be saved. Please try again."));
    res = await get(`/api/admin/applications/${APP}/score-sheet/resume`);
    expect([res.status, res.body.error.message]).toEqual([404, "The resume file could not be found."]);

    row = withResume("p1/resume.webp", "image/webp");
    res = await get(`/api/admin/applications/${APP}/score-sheet/resume`);
    expect([res.status, res.body.error.message]).toEqual([409, "This resume file type cannot be downloaded."]);

    row = withResume("p1/resume.docx", DOCX_MIME);
    resumeIn(connectionProblem());
    res = await get(`/api/admin/applications/${APP}/score-sheet/resume`);
    expect([res.status, res.body.error.code]).toEqual([503, "CONNECTION"]);
  });

  it("file names: letters, digits, '-' and '_' only, then the extension", () => {
    const name = resumeFileName({ lastName: "Dela Cruz", firstName: "Ña'ma", position: "Cashier / POS" }, "docx");
    expect(name).toBe("Dela-Cruz_Nama_Cashier--POS_Resume.docx");
    expect(name.replace(/\.docx$/, "")).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(scoreSheetFileName({ lastName: "Peña", firstName: "Ana", position: "Cashier" }).replace(/\.pdf$/, "")).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});

describe("item 92: the endorsement packet is gone", () => {
  it("GET /api/admin/applications/:id/packet → 404 (and the older route by endorsement item), nothing read or downloaded", async () => {
    const res = await get(`/api/admin/applications/${APP}/packet`);
    expect(res.status).toBe(404);
    expect((await get(`/api/admin/endorsement-items/${APP}/packet`)).status).toBe(404);
    expect(sqlTexts().some((q) => q.includes('as "evaluatedApplicationId"') || q.includes("public.resume r"))).toBe(false);
    expect(downloadFile).not.toHaveBeenCalled();
  });
});
