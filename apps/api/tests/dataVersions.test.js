// Decision 44 (A1, A26, A27): data versions and the recompute before the interview — domain/dataVersions.js.
// prepareVersion / prepareEdit run before the transaction (svc /match there, rule 7); lockForVersion and commitVersion
// run inside it. A fake transaction client records every statement in order.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/svcClient.js", () => ({ matchResume: vi.fn(), extractResume: vi.fn() }));

const { pool } = await import("../src/db/pool.js");
const { matchResume } = await import("../src/lib/svcClient.js");
const { commitVersion, lockForVersion, prepareEdit, prepareVersion, PENDING_OFFER_EDIT, STALE_VERSION } = await import(
  "../src/domain/dataVersions.js"
);
const { changedAfterInterviewSql, newResumeToVerifySql } = await import("../src/modules/data-versions/data-versions.repository.js");

const USER = "11111111-1111-4111-8111-111111111111";
const APPLICANT = "a1";
const SECTIONS = { header: "JUAN DELA CRUZ", skills: "Cash handling, POS system", experience: "Cashier - Kabayan Mart\nMarch 2022 - June 2025" };
const PROFILE = { firstName: "Juan", lastName: "Dela Cruz", contactNumber: "0917-123-4567", educationLevel: "senior_high" };

let state;
let calls;
let client;

function fresh() {
  return {
    version: {
      dataVersionId: "v1", applicantId: APPLICANT, versionNumber: 1, kind: "upload", resumeId: "r1",
      snapshot: { profile: PROFILE, skills: null, employment: [], gapNotes: [], resume: { resumeId: "r1", fileName: "Juan.pdf" }, matchBasis: { skills: "resume", experience: "resume" } },
      matchSections: SECTIONS, changedFields: [],
    },
    currentId: "v1",
    resume: { resumeId: "r1", fileName: "Juan.pdf", sections: SECTIONS, ocr: null },
    profile: PROFILE,
    application: {
      applicationId: "app1", vacancyId: "vac1", status: "waiting_pool", applicantType: "experienced", jobTitle: "Cashier",
      requiredSkills: "Cash handling", experienceRequirement: "Cashier experience", matchingThreshold: 40, weights: { skills: 0.5, experience: 0.5 },
    },
    pendingOffer: false, // a pending rematch offer or job invitation (resumes.repository → hasPendingOffer)
    lockedApp: { applicationId: "app1", status: "waiting_pool", applicantType: "experienced", vacancyId: "vac1", applicantId: APPLICANT, verificationStartedAt: null, userId: USER },
  };
}

function route(sql) {
  const s = sql.replace(/\s+/g, " ").trim();
  if (s.includes("join public.applicant_data_version v on v.data_version_id = a.current_data_version_id")) return { rows: state.version ? [state.version] : [] };
  if (s.includes('x.ocr_confidence as "ocr"')) return { rows: [state.resume] };
  if (s.includes("a.status = any($2::public.application_status[])") && s.includes("m.weights")) return { rows: state.application ? [state.application] : [] };
  if (s.startsWith("select current_data_version_id")) return { rows: [{ dataVersionId: state.currentId }] };
  if (s.includes("from public.pool_invitation pi") && s.endsWith("limit 1")) return { rows: state.pendingOffer ? [{ "?column?": 1 }] : [] };
  if (s.startsWith('select first_name as "firstName"')) return { rows: [state.profile] };
  if (s.startsWith("insert into public.applicant_data_version")) return { rows: [{ dataVersionId: "v2", createdAt: "2026-12-03T04:00:00Z" }] };
  if (s.includes("application_cap") && s.endsWith("for update")) return { rows: [{ status: "open", applicationCount: 3, applicationCap: 10 }] };
  if (s.includes("for update of a")) return { rows: state.lockedApp ? [state.lockedApp] : [] };
  if (s.includes("shortlist_per_group")) return { rows: [{ quota: 4, jobTitle: "Cashier" }] };
  if (s.includes('as "occupied"')) return { rows: [{ occupied: 0 }] };
  if (s.includes("current_setting('vera.actor_id'")) return { rows: [{ actor: USER }] };
  return { rows: [], rowCount: 1 };
}

const statements = () => calls.map((c) => c.sql);
const find = (prefix) => calls.find((c) => c.sql.startsWith(prefix));
const index = (test) => calls.findIndex((c) => test(c.sql));

/** The caller's transaction: locks first, its own write in between, the version last. */
async function save(plan) {
  await lockForVersion(client, plan);
  await client.query("update public.applicant set contact_number = $2 where applicant_id = $1", [APPLICANT, "0918-000-0000"]);
  return commitVersion(client, plan, { actorId: USER });
}

beforeEach(() => {
  vi.clearAllMocks();
  state = fresh();
  calls = [];
  pool.query.mockImplementation(async (sql) => route(sql));
  client = {
    query: vi.fn(async (sql, params) => {
      calls.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
      return route(sql);
    }),
  };
  matchResume.mockResolvedValue({ matchScore: 72.456, scores: { skills: 80, experience: 64.9 }, matchedSkills: [], missingSkills: [], modelName: "all-MiniLM-L6-v2" });
});

describe("versions", () => {
  it("v1 at confirm: upload, no changed fields, the resume's own phrases as skills, no locks before the applicant exists", async () => {
    state.version = null;
    const plan = await prepareVersion(null, { kind: "upload", resumeSections: SECTIONS });
    await lockForVersion(client, plan);
    expect(calls).toHaveLength(0);
    const result = await commitVersion(client, plan, { actorId: USER, applicantId: APPLICANT });
    expect(result).toEqual({ dataVersionId: "v2", versionNumber: 1, changedFields: [], recomputed: false });
    const insert = find("insert into public.applicant_data_version");
    const [applicantId, versionNumber, kind, resumeId, snapshot, matchSections, changed, createdBy] = insert.params;
    expect([applicantId, versionNumber, kind, resumeId, changed, createdBy]).toEqual([APPLICANT, 1, "upload", "r1", "[]", USER]);
    expect(JSON.parse(snapshot)).toMatchObject({ profile: PROFILE, skills: ["Cash handling", "POS system"], resume: { resumeId: "r1", fileName: "Juan.pdf" } });
    expect(JSON.parse(matchSections)).toEqual(SECTIONS);
    expect(find("update public.applicant set current_data_version_id").params).toEqual([APPLICANT, "v2"]);
  });

  it("a profile-only edit: v2 (edit) with the changed field, the same matching input, no svc call, no vacancy lock", async () => {
    state.profile = { ...PROFILE, contactNumber: "0918-000-0000" };
    const plan = await prepareEdit(APPLICANT);
    expect(plan.recompute).toBeNull();
    const result = await save(plan);
    expect(matchResume).not.toHaveBeenCalled();
    expect(result).toMatchObject({ versionNumber: 2, changedFields: ["contactNumber"], recomputed: false });
    expect(find("insert into public.applicant_data_version").params[2]).toBe("edit");
    expect(statements().some((s) => s.includes("application_cap"))).toBe(false);
    expect(statements()[0]).toBe("select 1 from public.applicant where applicant_id = $1 for update");
  });

  it("a v1 from the backfill (skills null) and an edit keeping the same chips: skills are not a change", async () => {
    const plan = await prepareEdit(APPLICANT, { skills: ["Cash handling", "POS system"] });
    expect(plan.recompute).toBeNull();
    expect((await save(plan)).changedFields).toEqual([]);
  });

  it("a save from another tab since the plan → 409, nothing written", async () => {
    const plan = await prepareEdit(APPLICANT);
    state.currentId = "v9";
    await expect(save(plan)).rejects.toMatchObject({ status: 409, message: STALE_VERSION });
    expect(statements().some((s) => s.startsWith("insert into public.applicant_data_version"))).toBe(false);
  });
});

describe("recompute before the interview (A1)", () => {
  it("skills changed + waiting_pool: svc BEFORE the transaction; vacancy → applicant → application locks; result replaced; version linked; shortlist refreshed", async () => {
    const plan = await prepareEdit(APPLICANT, { skills: ["Cash handling", "Inventory"] });
    expect(matchResume).toHaveBeenCalledOnce();
    expect(matchResume.mock.calls[0][0]).toEqual({
      sections: { ...SECTIONS, skills: "Cash handling, Inventory" },
      job: { skills: "Cash handling", experience: "Cashier experience" },
      weights: { skills: 0.5, experience: 0.5 }, // the application's own weights
    });
    expect(calls).toHaveLength(0); // nothing in the transaction yet

    const result = await save(plan);
    expect(result).toMatchObject({ changedFields: ["skills"], recomputed: true });
    const vacancyLock = index((s) => s.includes("application_cap") && s.endsWith("for update"));
    const applicantLock = index((s) => s === "select 1 from public.applicant where applicant_id = $1 for update");
    const applicationLock = index((s) => s.includes("for update of a"));
    expect([vacancyLock, applicantLock > vacancyLock, applicationLock > applicantLock]).toEqual([0, true, true]);

    const upsert = find("insert into public.matching_result");
    expect(upsert.sql).toMatch(/on conflict \(application_id\) do update .* computed_at = now\(\)$/);
    expect(upsert.params.slice(0, 2)).toEqual(["app1", 72.46]); // RANK-02: rounded once
    expect(find("update public.application set data_version_id").params).toEqual(["app1", "v2", null]); // an edit keeps the resume
    expect(statements().some((s) => s.includes("shortlist_per_group"))).toBe(true); // refreshShortlist
    expect(statements().some((s) => s.startsWith("update public.application set status"))).toBe(false); // above the threshold
    expect(statements().some((s) => s.startsWith("insert into public.notification"))).toBe(false); // A27: no score news
  });

  it("work history edited (job content) → experience = the job lines → recompute", async () => {
    const jobs = [{ jobTitle: "Barista", employer: "Kape Co.", startMonth: "2024-03", endMonth: null, duties: "Made drinks" }];
    const plan = await prepareEdit(APPLICANT, { jobs });
    expect(plan.matchSections.experience).toBe("Barista, Kape Co.: Made drinks");
    expect(plan.matchBasis.experience).toBe("jobs");
    expect(matchResume).toHaveBeenCalledOnce();
  });

  it("only reasons for leaving changed (same job content) → no recompute", async () => {
    const job = { jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2022-03", endMonth: "2025-06", duties: null };
    state.version.snapshot.employment = [{ ...job, reasonForLeaving: null }];
    const plan = await prepareEdit(APPLICANT, { jobs: [{ ...job, reasonForLeaving: "end_of_contract" }] });
    expect(plan.matchBasis.experience).toBe("resume");
    expect(plan.recompute).toBeNull();
    expect(matchResume).not.toHaveBeenCalled();
  });

  it("no application in waiting_pool / shortlisted (e.g. interview_confirmed, or none) → no svc call", async () => {
    state.application = null;
    const plan = await prepareEdit(APPLICANT, { skills: ["Forklift operation"] });
    expect(plan.recompute).toBeNull();
    expect(matchResume).not.toHaveBeenCalled();
  });

  it("frozen: the interview was scheduled between the svc call and the transaction → nothing changes on the application", async () => {
    const plan = await prepareEdit(APPLICANT, { skills: ["Forklift operation"] });
    state.lockedApp = { ...state.lockedApp, status: "interview_confirmed" };
    const result = await save(plan);
    expect(result.recomputed).toBe(false);
    expect(statements().some((s) => s.startsWith("insert into public.matching_result"))).toBe(false);
    expect(statements().some((s) => s.startsWith("update public.application"))).toBe(false);
    expect(find("insert into public.applicant_data_version")).toBeDefined(); // the version is still saved
  });

  it("below the threshold, not locked → below_threshold (as the system) + applicant pool + the usual notification", async () => {
    matchResume.mockResolvedValue({ matchScore: 31.2, scores: {}, modelName: "m" });
    const plan = await prepareEdit(APPLICANT, { skills: ["Forklift operation"] });
    await save(plan);
    const move = find("update public.application set status");
    expect(move.params).toEqual(["app1", "waiting_pool", "below_threshold", "Matching score 31.2 is below the threshold 40."]);
    const clearActor = index((s) => s === "select set_config('vera.actor_id', '', true)");
    expect(clearActor).toBeGreaterThan(-1);
    expect(clearActor).toBeLessThan(calls.indexOf(move));
    expect(find("insert into public.talent_pool").params).toContain("below_threshold");
    expect(find("insert into public.notification").params.slice(0, 3)).toEqual([USER, "app1", "below_threshold"]);
    expect(find("insert into public.notification").params[4]).not.toMatch(/\d/); // the message has no score (A27)
  });

  it("below the threshold, LOCKED slot (verification started) → stays shortlisted with its new score (owner; rule 3)", async () => {
    matchResume.mockResolvedValue({ matchScore: 31.2, scores: {}, modelName: "m" });
    state.lockedApp = { ...state.lockedApp, status: "shortlisted", verificationStartedAt: "2026-12-01T00:00:00Z" };
    const plan = await prepareEdit(APPLICANT, { skills: ["Forklift operation"] });
    await save(plan);
    expect(find("insert into public.matching_result").params[1]).toBe(31.2);
    expect(statements().some((s) => s.startsWith("update public.application set status"))).toBe(false);
    expect(statements().some((s) => s.includes("shortlist_per_group"))).toBe(true);
  });

  it("below the threshold, shortlisted but NOT locked → below_threshold", async () => {
    matchResume.mockResolvedValue({ matchScore: 10, scores: {}, modelName: "m" });
    state.lockedApp = { ...state.lockedApp, status: "shortlisted" };
    await save(await prepareEdit(APPLICANT, { skills: ["Forklift operation"] }));
    expect(find("update public.application set status").params.slice(1, 3)).toEqual(["shortlisted", "below_threshold"]);
  });

  it("an upload (new file) that recomputes switches the application to the new resume (owner)", async () => {
    const newSections = { ...SECTIONS, skills: "Barista skills, Latte art" };
    state.resume = { resumeId: "r2", fileName: "Juan_2026.pdf", sections: newSections, ocr: null };
    const plan = await prepareVersion(APPLICANT, { kind: "upload", resumeSections: newSections });
    expect(matchResume.mock.calls[0][0].sections).toEqual(newSections); // the new file's own text
    const result = await save(plan);
    expect(result.changedFields).toEqual(expect.arrayContaining(["skills", "resume"]));
    expect(find("update public.application set data_version_id").params).toEqual(["app1", "v2", "r2"]);
  });
});

describe("pending offer or invitation (audit M2(a), owner Dec 5, 2026)", () => {
  const job = { jobTitle: "Cashier", employer: "Kabayan Mart", startMonth: "2022-03", endMonth: "2025-06", duties: null };
  const pendingChecks = () => statements().filter((s) => s.includes("from public.pool_invitation pi"));

  beforeEach(() => {
    state.pendingOffer = true;
  });

  it("changed skills → 409 before any svc call; nothing locked or written", async () => {
    await expect(prepareEdit(APPLICANT, { skills: ["Cash handling", "Inventory"] })).rejects.toMatchObject({
      status: 409,
      message: PENDING_OFFER_EDIT,
    });
    expect(matchResume).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it("changed job content → 409", async () => {
    const jobs = [{ jobTitle: "Barista", employer: "Kape Co.", startMonth: "2024-03", endMonth: null, duties: "Made drinks" }];
    await expect(prepareEdit(APPLICANT, { jobs })).rejects.toMatchObject({ status: 409, message: PENDING_OFFER_EDIT });
    expect(matchResume).not.toHaveBeenCalled();
  });

  it("only reasons for leaving changed → allowed (the matching input is the same)", async () => {
    state.version.snapshot.employment = [{ ...job, reasonForLeaving: null }];
    const plan = await prepareEdit(APPLICANT, { jobs: [{ ...job, reasonForLeaving: "end_of_contract" }] });
    expect(plan.inputChanged).toBe(false);
    expect((await save(plan)).versionNumber).toBe(2);
    expect(pendingChecks()).toHaveLength(0);
  });

  it("a profile-only edit and a skills save with the same chips → allowed", async () => {
    state.profile = { ...PROFILE, contactNumber: "0918-000-0000" };
    expect((await save(await prepareEdit(APPLICANT))).changedFields).toEqual(["contactNumber"]);
    state.currentId = "v2";
    state.version = { ...state.version, dataVersionId: "v2" };
    const same = await prepareEdit(APPLICANT, { skills: ["Cash handling", "POS system"] });
    expect(same.inputChanged).toBe(false);
  });

  it("no pending offer → the changed skills save goes through, and the lock re-checks under the applicant lock", async () => {
    state.pendingOffer = false;
    const plan = await prepareEdit(APPLICANT, { skills: ["Cash handling", "Inventory"] });
    const result = await save(plan);
    expect(result).toMatchObject({ changedFields: ["skills"], recomputed: true });
    const applicantLock = index((s) => s === "select 1 from public.applicant where applicant_id = $1 for update");
    const recheck = index((s) => s.includes("from public.pool_invitation pi"));
    expect(recheck).toBeGreaterThan(applicantLock);
  });

  it("an offer made after the plan → 409 under the applicant lock, no version written", async () => {
    state.pendingOffer = false;
    const plan = await prepareEdit(APPLICANT, { skills: ["Cash handling", "Inventory"] });
    state.pendingOffer = true;
    await expect(save(plan)).rejects.toMatchObject({ status: 409, message: PENDING_OFFER_EDIT });
    expect(statements().some((s) => s.startsWith("insert into public.applicant_data_version"))).toBe(false);
  });

  it("a resume upload is not checked here (resumes.service keeps the decision 16 check)", async () => {
    const plan = await prepareVersion(APPLICANT, { kind: "upload", resumeSections: { ...SECTIONS, skills: "Forklift operation" } });
    expect(plan.inputChanged).toBe(true);
    expect(plan.guardPendingOffer).toBe(false);
  });
});

describe("HR flags (computed SQL)", () => {
  it("changed after interview scheduled = a version newer than the application's first interview schedule", () => {
    const sql = changedAfterInterviewSql("a").replace(/\s+/g, " ");
    expect(sql).toContain("dv.applicant_id = a.applicant_id");
    expect(sql).toContain("dv.created_at > (select min(s.created_at) from public.interview_schedule s where s.application_id = a.application_id)");
  });

  it("new resume, needs verification = the application's resume was uploaded after it applied and is still pending", () => {
    const sql = newResumeToVerifySql("a").replace(/\s+/g, " ");
    expect(sql).toContain("nr.resume_id = a.resume_id and nr.uploaded_at > a.applied_at");
    expect(sql).toContain("nr.verification_status = 'pending'");
  });
});

// ---------------------------------------------------------------- decision 50 Part B (MAT-06 inside versions)
describe("MAT-06 in data versions (decision 50 Part B)", () => {
  const BANK = {
    skills: [{ skillId: "s1", name: "Handling cash" }, { skillId: "s2", name: "POS system" }],
    aliases: [{ skillId: "s1", alias: "cash handling" }],
  };
  beforeEach(() => {
    const base = pool.query.getMockImplementation();
    const withBank = async (sql, params) => {
      if (sql.includes('s.name from public.skill s where s.is_active')) return { rows: BANK.skills };
      if (sql.includes("from public.skill_alias a")) return { rows: BANK.aliases };
      return base(sql, params);
    };
    pool.query.mockImplementation(withBank);
  });
  const bankRead = () => pool.query.mock.calls.some(([sql]) => sql.includes("public.skill s where s.is_active"));

  it("a skills save with an alias hit: the canonical name in the input → recompute (44 rules); applicant_skill rebuilt; unmapped recorded", async () => {
    const plan = await prepareEdit(APPLICANT, { skills: ["cash handling", "POS system", "Barista art"] });
    expect(plan.matchSections.skills).toBe("Handling cash, POS system, Barista art"); // alias → name; the name hit keeps its text
    expect(matchResume).toHaveBeenCalledOnce(); // the input changed and the application is waiting_pool
    await save(plan);

    const del = find("delete from public.applicant_skill");
    const ins = find("insert into public.applicant_skill");
    expect(del.params).toEqual([APPLICANT]);
    expect(ins.params).toEqual([APPLICANT, ["s1", "s2"], "v2"]); // the new version's id
    expect(calls.indexOf(ins)).toBeGreaterThan(calls.indexOf(find("insert into public.applicant_data_version")));
    const term = find("insert into public.unmapped_skill_term");
    expect(term.params).toEqual(["barista art", "Barista art", 1]); // new for this applicant → occurrences + 1
    expect(term.sql).toContain("when public.unmapped_skill_term.status = 'mapped' then 'new'");

    const snapshot = JSON.parse(find("insert into public.applicant_data_version").params[4]);
    expect(snapshot.skillMapping.mapped.map((m) => [m.text, m.via])).toEqual([["cash handling", "alias"], ["POS system", "name"]]);
    expect(snapshot.skillMapping.unmapped).toEqual([{ term: "barista art", display: "Barista art" }]);
  });

  it("a term already in the applicant's previous version: last seen moves, occurrences do not grow", async () => {
    state.version.snapshot.skillMapping = { mapped: [], unmapped: [{ term: "barista art", display: "Barista art" }] };
    await save(await prepareEdit(APPLICANT, { skills: ["Barista art"] }));
    expect(find("insert into public.unmapped_skill_term").params).toEqual(["barista art", "Barista art", 0]);
  });

  it("profile / employment saves (no skills) never read the bank, never re-map and keep applicant_skill as it is (A26)", async () => {
    state.version.snapshot.skillMapping = { mapped: [{ text: "Cash handling", skillId: "s9", name: "Cash handling", via: "name" }], unmapped: [] };
    const plan = await prepareEdit(APPLICANT); // a profile save
    expect(bankRead()).toBe(false);
    expect(plan.recompute).toBeNull();
    await save(plan);
    expect(statements().some((s) => s.includes("applicant_skill") || s.includes("unmapped_skill_term"))).toBe(false);
    // the mapping of the version that built the skills is carried in the snapshot
    expect(JSON.parse(find("insert into public.applicant_data_version").params[4]).skillMapping).toEqual(state.version.snapshot.skillMapping);
  });

  it("NAME hits only (differing by case / EXT-02 spelling) change nothing in the input: no svc call, but the skills are counted", async () => {
    const base = pool.query.getMockImplementation();
    pool.query.mockImplementation(async (sql, params) => {
      if (sql.includes('s.name from public.skill s where s.is_active')) {
        return { rows: [{ skillId: "s1", name: "CASH HANDLING" }, { skillId: "s2", name: "point of sale system" }] };
      }
      if (sql.includes("from public.skill_alias a")) return { rows: [] };
      return base(sql, params);
    });
    const plan = await prepareEdit(APPLICANT, { skills: ["Cash handling", "POS system"] }); // the resume's own chips
    expect(JSON.stringify(plan.matchSections)).toBe(JSON.stringify(SECTIONS));
    expect(plan.recompute).toBeNull();
    expect(matchResume).not.toHaveBeenCalled();
    await save(plan);
    expect(find("insert into public.applicant_skill").params[1]).toEqual(["s1", "s2"]);
    expect(statements().some((s) => s.startsWith("insert into public.unmapped_skill_term"))).toBe(false);
  });
});
