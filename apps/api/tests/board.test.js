// Decision 58: Application board API (GET /api/admin/board; HR and admin, read-only). The two queries are checked as text
// with their parameters (no phone, address or status reasons, only $n values), then the service through HTTP with the
// pool mocked: the default vacancy, the client and city filters, the grouping of every status into its column, each
// badge rule, the exact card fields, roles and the 400 / 404s. Decision 74: the card's account fields (email, status,
// HR's reason, last update, current application) for the features moved from Applicant Management.
import { APPLICATION_STATUS as A, BOARD_COLUMNS, INTERVIEW_STATUS as I } from "@vera/shared";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/storage.js", async (importOriginal) => ({ ...(await importOriginal()), signedUrls: vi.fn() }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { signedUrls } = await import("../src/lib/storage.js");
const { app } = await import("../src/app.js");

const KABAYAN = "66666666-6666-4666-8666-666666666601";
const CLAYGO = "66666666-6666-4666-8666-666666666602";
const V_OPEN_OLD = "77777777-7777-4777-8777-777777777701";
const V_CLOSED_NEW = "77777777-7777-4777-8777-777777777702";
const V_OPEN_CLAYGO = "77777777-7777-4777-8777-777777777703";
const V_FILLED = "77777777-7777-4777-8777-777777777704";
const BALIWAG = "0301402000"; // in the API tests' PSGC fixture (tests/setup.js)
const MALOLOS = "0301410000";
const norm = (sql) => sql.replace(/\s+/g, " ").trim();
// Decision 74: the cards query's $2 (BLOCKS_APPLYING_STATUSES: ongoing and hired), for the applicant's current application.
const ONGOING_AND_HIRED = [
  "waiting_pool", "shortlisted", "interview_scheduled", "interview_confirmed",
  "passed", "passed_awaiting_confirmation", "for_endorsement", "endorsed",
  "final_interview_scheduled", "for_hiring", "for_training", "for_requirements", "for_orientation", "hired",
];

const vacancy = (vacancyId, status, companyId, extra = {}) => ({
  vacancyId,
  jobTitle: "Cashier",
  companyId,
  companyName: companyId === KABAYAN ? "Kabayan Mart" : "ClayGo",
  status,
  slotsNeeded: 3,
  hiredCount: 0,
  ...extra,
});
// As the SQL returns them: newest first (posted_at desc). The newest one is closed, so "newest open" is the 2nd.
const VACANCIES = [
  vacancy(V_CLOSED_NEW, "closed", KABAYAN),
  vacancy(V_OPEN_CLAYGO, "open", CLAYGO),
  vacancy(V_OPEN_OLD, "open", KABAYAN, { hiredCount: 1 }),
  vacancy(V_FILLED, "filled", CLAYGO),
];

let n = 0;
/** One card row as listBoardCards returns it (every column of the SELECT). */
function cardRow(status, extra = {}) {
  n += 1;
  return {
    applicationId: `88888888-8888-4888-8888-${String(n).padStart(12, "0")}`,
    applicantId: `55555555-5555-4555-8555-${String(n).padStart(12, "0")}`,
    applicantType: "experienced",
    status,
    appliedAt: "2026-12-01T01:00:00.000Z",
    lastUpdate: "2026-12-02T03:00:00.000Z",
    applicantName: `Applicant ${n}`,
    photoPath: null,
    cityCode: BALIWAG,
    email: `applicant${n}@vera.test`,
    accountStatus: "active",
    deactivationReason: null,
    currentStatus: null,
    currentJobTitle: null,
    matchingScore: 70,
    finalScore: null,
    resumeStatus: "pending",
    documentStatuses: [],
    pendingRequests: 0,
    ratingsOnFile: false,
    changedAfterInterview: false,
    newResumeToVerify: false,
    interviewId: null,
    interviewStatus: null,
    interviewAt: null,
    interviewConfirmDueAt: null,
    itemId: null,
    itemOutcome: null,
    ...extra,
  };
}

let role;
let vacancies;
let cards;
let queries;

beforeEach(() => {
  vi.clearAllMocks();
  n = 0;
  role = "hr";
  vacancies = VACANCIES;
  cards = [];
  queries = [];
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  signedUrls.mockImplementation(async (bucket, paths) => new Map(paths.map((p) => [p, `https://storage.test/${bucket}/${p}`])));
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.user_account\n") && sql.includes("where user_account_id = $1")) return { rows: [account({ role })] };
    queries.push({ sql: norm(sql), params });
    if (sql.includes("from public.job_vacancy v")) return { rows: vacancies };
    if (sql.includes("from public.application a")) return { rows: cards };
    return { rows: [] };
  });
});

const call = (query = "") => request(app).get(`/api/admin/board${query}`).set("Authorization", "Bearer t");
const boardOf = async (query) => {
  const res = await call(query);
  expect(res.status).toBe(200);
  return res.body.data;
};
const vacancyQuery = () => queries.find((q) => q.sql.includes("from public.job_vacancy v"));
const cardsQuery = () => queries.find((q) => q.sql.includes("from public.application a"));
const columnOf = (board, id) => board.columns.find((c) => c.id === id);

// ---------------------------------------------------------------- roles and validation

describe("GET /api/admin/board: roles and the query", () => {
  it("HR and admin get the board; an applicant gets 403; no token gets 401", async () => {
    expect((await call()).status).toBe(200);
    role = "admin";
    expect((await call()).status).toBe(200);
    role = "applicant";
    const res = await call();
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
    expect((await request(app).get("/api/admin/board")).status).toBe(401);
  });

  it.each([
    ["vacancyId=abc", "vacancyId"],
    ["companyId=abc", "companyId"],
    ["cityCode=12345", "cityCode"],
    ["cityCode=03014110000", "cityCode"],
  ])("400 VALIDATION_ERROR for %s, nothing read", async (query) => {
    const res = await call(`?${query}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(queries).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- SQL

describe("board SQL", () => {
  it("vacancies: published, not archived, newest first, as one parameter; the Deployed count with a shared constant", async () => {
    await boardOf();
    const q = vacancyQuery();
    expect(q.params).toEqual([["open", "closed", "endorsing", "filled"]]);
    expect(q.sql).toContain("where v.status = any($1::public.vacancy_status[])");
    expect(q.sql).toContain("order by v.posted_at desc nulls last, v.job_vacancy_id desc");
    expect(q.sql).toContain("h.status = 'hired'");
  });

  it("cards: the vacancy and the ongoing-or-hired set as parameters, every application of it, matching score first; no phone, address or status reasons", async () => {
    await boardOf();
    const q = cardsQuery();
    expect(q.params).toEqual([V_OPEN_CLAYGO, ONGOING_AND_HIRED]);
    expect(q.sql).toContain("where a.job_vacancy_id = $1 order by m.matching_score desc nulls last, a.applied_at, a.application_id");
    expect(q.sql).toContain("s.status in ('pending_confirmation', 'confirmed', 'reschedule_requested')");
    expect(q.sql).toContain("q.status = 'pending'");
    expect(q.sql).toContain("order by (i.outcome = 'pending') desc");
    // decision 74: the email and HR's deactivation reason are on a card (staff only); never these
    for (const word of ["contact_number", "status_reason", "remarks", "address", "barangay", "message", "body", "company"]) {
      expect(q.sql).not.toContain(word);
    }
  });

  it("decision 74: the account (email, status, HR's reason) from user_account, the last update, and the current application on any vacancy", async () => {
    await boardOf();
    const { sql } = cardsQuery();
    expect(sql).toContain("join public.user_account u on u.user_account_id = p.user_account_id");
    expect(sql).toContain('u.email, u.account_status as "accountStatus", u.deactivation_reason as "deactivationReason"');
    expect(sql).toContain('a.applicant_id as "applicantId"');
    expect(sql).toContain('a.updated_at as "lastUpdate"');
    expect(sql).toContain(
      "left join lateral ( select ca.status, cv.job_title from public.application ca join public.job_vacancy cv on cv.job_vacancy_id = ca.job_vacancy_id where ca.applicant_id = a.applicant_id and ca.status = any($2::public.application_status[]) order by ca.updated_at desc, ca.application_id desc limit 1) cur on true",
    );
    expect(sql).toContain('cur.status as "currentStatus", cur.job_title as "currentJobTitle"');
  });
});

// ---------------------------------------------------------------- vacancy choice and filters

describe("the vacancy shown", () => {
  it("default = the newest OPEN vacancy (a newer closed one is skipped); options and clients listed", async () => {
    const board = await boardOf();
    expect(board.vacancy).toEqual({
      vacancyId: V_OPEN_CLAYGO,
      jobTitle: "Cashier",
      companyId: CLAYGO,
      companyName: "ClayGo",
      status: "open",
      slotsNeeded: 3,
      hiredCount: 0,
    });
    expect(cardsQuery().params).toEqual([V_OPEN_CLAYGO, ONGOING_AND_HIRED]);
    expect(board.vacancies.map((v) => v.vacancyId)).toEqual([V_CLOSED_NEW, V_OPEN_CLAYGO, V_OPEN_OLD, V_FILLED]);
    expect(Object.keys(board.vacancies[0]).sort()).toEqual(["companyId", "companyName", "jobTitle", "status", "vacancyId"]);
    expect(board.clients).toEqual([
      { companyId: CLAYGO, companyName: "ClayGo" },
      { companyId: KABAYAN, companyName: "Kabayan Mart" },
    ]);
  });

  it("with a client: only its vacancies are offered and the default is its newest open one; clients stay complete", async () => {
    const board = await boardOf(`?companyId=${KABAYAN}`);
    expect(board.vacancy.vacancyId).toBe(V_OPEN_OLD);
    expect(board.vacancy.hiredCount).toBe(1);
    expect(board.vacancies.map((v) => v.vacancyId)).toEqual([V_CLOSED_NEW, V_OPEN_OLD]);
    expect(board.clients).toHaveLength(2);
  });

  it("no open vacancy → the newest listed one", async () => {
    vacancies = [vacancy(V_CLOSED_NEW, "closed", KABAYAN), vacancy(V_FILLED, "filled", CLAYGO)];
    expect((await boardOf()).vacancy.vacancyId).toBe(V_CLOSED_NEW);
  });

  it("no vacancy at all → vacancy null, no columns, and the cards query is never run", async () => {
    vacancies = [];
    const board = await boardOf();
    expect(board).toEqual({ vacancy: null, vacancies: [], clients: [], cities: [], applicantCount: 0, columns: [] });
    expect(cardsQuery()).toBeUndefined();
  });

  it("a client with no listed vacancy → vacancy null", async () => {
    const board = await boardOf("?companyId=66666666-6666-4666-8666-666666666699");
    expect(board.vacancy).toBeNull();
    expect(board.vacancies).toEqual([]);
  });

  it("a chosen vacancy is shown, even one of another client than the filter", async () => {
    expect((await boardOf(`?vacancyId=${V_FILLED}`)).vacancy.vacancyId).toBe(V_FILLED);
    expect((await boardOf(`?vacancyId=${V_OPEN_CLAYGO}&companyId=${KABAYAN}`)).vacancy.vacancyId).toBe(V_OPEN_CLAYGO);
  });

  it("an unknown, draft or archived vacancy (not in the published list) → 404, no cards read", async () => {
    const res = await call("?vacancyId=77777777-7777-4777-8777-777777777799");
    expect(res.status).toBe(404);
    expect(res.body.error).toEqual({ code: "NOT_FOUND", message: "Vacancy not found." });
    expect(cardsQuery()).toBeUndefined();
  });

  it("the city filter narrows the cards and the count; the city choices come from every applicant, by PSGC name", async () => {
    cards = [cardRow(A.WAITING_POOL), cardRow(A.SHORTLISTED, { cityCode: MALOLOS }), cardRow(A.HIRED, { cityCode: null }), cardRow(A.DROPPED, { cityCode: "9999999999" })];
    const all = await boardOf();
    expect(all.applicantCount).toBe(4);
    expect(all.cities).toEqual([
      { code: "9999999999", name: "9999999999" }, // not in the PSGC data: the code is shown
      { code: BALIWAG, name: "City of Baliwag" },
      { code: MALOLOS, name: "City of Malolos" },
    ]);
    const filtered = await boardOf(`?cityCode=${MALOLOS}`);
    expect(filtered.applicantCount).toBe(1);
    expect(filtered.cities).toEqual(all.cities);
    expect(filtered.columns.flatMap((c) => c.cards).map((c) => c.status)).toEqual([A.SHORTLISTED]);
    expect(columnOf(filtered, "applied").count).toBe(0);
  });
});

// ---------------------------------------------------------------- grouping, cards, badges

describe("columns and cards", () => {
  it("every application status lands in its BOARD_COLUMNS column, in column order, with the counts", async () => {
    cards = Object.values(A).map((status) => cardRow(status));
    const board = await boardOf();
    expect(board.columns.map((c) => c.id)).toEqual(BOARD_COLUMNS.map((c) => c.id));
    for (const column of BOARD_COLUMNS) {
      const got = columnOf(board, column.id);
      expect(got.cards.map((c) => c.status).sort()).toEqual([...column.statuses].sort());
      expect(got.count).toBe(column.statuses.length);
    }
    expect(board.applicantCount).toBe(Object.values(A).length);
  });

  it("keeps the SQL order inside a column", async () => {
    cards = [cardRow(A.SHORTLISTED, { matchingScore: 90 }), cardRow(A.SHORTLISTED, { matchingScore: 60 })];
    const board = await boardOf();
    expect(columnOf(board, "shortlisted").cards.map((c) => c.matchingScore)).toEqual([90, 60]);
  });

  it("a card has exactly the board's fields: no photo path, city, phone, address or status reasons; the photo is a signed URL", async () => {
    cards = [
      cardRow(A.FINAL_INTERVIEW_SCHEDULED, {
        photoPath: "photos/a1/p.jpg",
        finalScore: 81.25,
        itemId: "99999999-9999-4999-8999-999999999901",
        itemOutcome: "pending",
      }),
    ];
    const [card] = (await boardOf()).columns.flatMap((c) => c.cards);
    expect(Object.keys(card).sort()).toEqual(
      [
        "applicantName", "applicantType", "applicationId", "appliedAt", "badges", "finalScore", "interview", "itemId", "matchingScore", "nextStep", "photoUrl", "status",
        // decision 74 (staff only)
        "accountStatus", "applicantId", "currentApplication", "deactivationReason", "email", "lastUpdate",
      ].sort(),
    );
    expect(Object.keys(card.badges).sort()).toEqual(
      ["awaitingClient", "belowThreshold", "changedAfterInterview", "docsRequested", "docsVerified", "inviteSent", "newResumeToVerify", "prescreenFailed"].sort(),
    );
    expect(card.photoUrl).toBe("https://storage.test/photos/photos/a1/p.jpg");
    expect(card).toMatchObject({ applicantName: "Applicant 1", finalScore: 81.25, matchingScore: 70, itemId: "99999999-9999-4999-8999-999999999901", interview: null, nextStep: null });
    expect(JSON.stringify(card)).not.toContain(BALIWAG);
    expect(card).toMatchObject({
      applicantId: "55555555-5555-4555-8555-000000000001",
      email: "applicant1@vera.test",
      lastUpdate: "2026-12-02T03:00:00.000Z",
      accountStatus: "active",
      deactivationReason: null,
      currentApplication: null,
    });
  });

  it("decision 74: an inactive card carries HR's reason; the current application may be on another vacancy (or this one)", async () => {
    cards = [
      cardRow(A.NOT_SELECTED, {
        accountStatus: "inactive",
        deactivationReason: "Duplicate account.",
        currentStatus: A.SHORTLISTED,
        currentJobTitle: "Store Crew", // ongoing elsewhere: the Deactivate dialog warns about that one
      }),
      cardRow(A.HIRED, { currentStatus: A.HIRED, currentJobTitle: "Cashier" }),
      cardRow(A.DROPPED, { deactivationReason: undefined }),
    ];
    const board = await boardOf();
    const [closed, dropped] = columnOf(board, "closed").cards;
    expect(closed).toMatchObject({
      status: A.NOT_SELECTED,
      accountStatus: "inactive",
      deactivationReason: "Duplicate account.",
      currentApplication: { status: A.SHORTLISTED, jobTitle: "Store Crew" },
    });
    expect(columnOf(board, "deployed").cards[0].currentApplication).toEqual({ status: A.HIRED, jobTitle: "Cashier" });
    expect(dropped).toMatchObject({ accountStatus: "active", deactivationReason: null, currentApplication: null });
  });

  it("the open interview attempt: id, status, time and old confirm-by; Invite sent only while confirmed", async () => {
    const at = "2026-12-04T02:00:00.000Z";
    cards = [
      cardRow(A.INTERVIEW_CONFIRMED, { interviewId: "i1", interviewStatus: I.CONFIRMED, interviewAt: at, interviewConfirmDueAt: at }),
      cardRow(A.INTERVIEW_CONFIRMED, { interviewId: "i2", interviewStatus: I.RESCHEDULE_REQUESTED, interviewAt: at, interviewConfirmDueAt: at }),
    ];
    const [set, requested] = columnOf(await boardOf(), "interview").cards;
    expect(set.interview).toEqual({ interviewId: "i1", status: "confirmed", scheduledAt: at, confirmDueAt: at });
    expect(set.badges.inviteSent).toBe(true);
    expect(requested.interview.status).toBe("reschedule_requested");
    expect(requested.badges.inviteSent).toBe(false);
  });

  it("Below threshold / Prescreen failed: only on their own status", async () => {
    cards = [cardRow(A.BELOW_THRESHOLD), cardRow(A.PRESCREEN_FAILED, { matchingScore: null }), cardRow(A.WAITING_POOL)];
    const [below, prescreen, waiting] = columnOf(await boardOf(), "applied").cards;
    expect([below.badges.belowThreshold, below.badges.prescreenFailed]).toEqual([true, false]);
    expect([prescreen.badges.belowThreshold, prescreen.badges.prescreenFailed, prescreen.matchingScore]).toEqual([false, true, null]);
    expect([waiting.badges.belowThreshold, waiting.badges.prescreenFailed]).toEqual([false, false]);
  });

  it("Docs verified + nextStep: shortlisted with the resume and every document verified and no pending request; ratings on file → reuse", async () => {
    const ok = { resumeStatus: "verified", documentStatuses: ["verified", "verified"] };
    cards = [
      cardRow(A.SHORTLISTED, ok),
      cardRow(A.SHORTLISTED, { ...ok, ratingsOnFile: true }),
      cardRow(A.SHORTLISTED, { ...ok, documentStatuses: ["verified", "pending"] }),
      cardRow(A.SHORTLISTED, { ...ok, resumeStatus: "pending" }),
      cardRow(A.SHORTLISTED, { ...ok, pendingRequests: 1 }),
      cardRow(A.WAITING_POOL, ok), // verified documents, not shortlisted: no badge, no step
    ];
    const board = await boardOf();
    const shortlisted = columnOf(board, "shortlisted").cards;
    expect(shortlisted.map((c) => [c.badges.docsVerified, c.nextStep])).toEqual([
      [true, "schedule_interview"],
      [true, "reuse_ratings"],
      [false, null],
      [false, null],
      [false, null],
    ]);
    const [waiting] = columnOf(board, "applied").cards;
    expect([waiting.badges.docsVerified, waiting.nextStep]).toEqual([false, null]);
  });

  it("Docs requested: a pending request on a shortlisted application only", async () => {
    cards = [cardRow(A.SHORTLISTED, { pendingRequests: 2 }), cardRow(A.SHORTLISTED), cardRow(A.DROPPED, { pendingRequests: 1 })];
    const board = await boardOf();
    expect(columnOf(board, "shortlisted").cards.map((c) => c.badges.docsRequested)).toEqual([true, false]);
    expect(columnOf(board, "closed").cards[0].badges.docsRequested).toBe(false);
  });

  it("New resume, needs verification / Changed after interview scheduled: the decision 44 flags as the SQL computes them", async () => {
    cards = [cardRow(A.SHORTLISTED, { newResumeToVerify: true }), cardRow(A.INTERVIEW_CONFIRMED, { changedAfterInterview: true })];
    const board = await boardOf();
    expect(columnOf(board, "shortlisted").cards[0].badges).toMatchObject({ newResumeToVerify: true, changedAfterInterview: false });
    expect(columnOf(board, "interview").cards[0].badges).toMatchObject({ newResumeToVerify: false, changedAfterInterview: true });
    expect(cardsQuery().sql).toContain("dv.created_at > (select min(s.created_at) from public.interview_schedule s where s.application_id = a.application_id)");
    expect(cardsQuery().sql).toContain("nr.resume_id = a.resume_id and nr.uploaded_at > a.applied_at");
  });

  it("Awaiting client: a with-client status whose endorsement item is still pending", async () => {
    cards = [
      cardRow(A.FINAL_INTERVIEW_SCHEDULED, { itemId: "x1", itemOutcome: "pending" }),
      cardRow(A.FOR_ORIENTATION, { itemId: "x2", itemOutcome: "pending" }),
      cardRow(A.HIRED, { itemId: "x3", itemOutcome: "hired" }),
      cardRow(A.NOT_HIRED, { itemId: "x4", itemOutcome: "not_hired" }),
      cardRow(A.PASSED),
    ];
    const board = await boardOf();
    expect(columnOf(board, "endorsed").cards[0].badges.awaitingClient).toBe(true);
    expect(columnOf(board, "orientation").cards[0].badges.awaitingClient).toBe(true);
    expect(columnOf(board, "deployed").cards[0].badges.awaitingClient).toBe(false);
    expect(columnOf(board, "closed").cards[0].badges.awaitingClient).toBe(false);
    expect(columnOf(board, "evaluated").cards[0]).toMatchObject({ itemId: null, badges: { awaitingClient: false } });
  });
});
