// GET / PATCH /api/applicant/profile (FR-PROF-05; TC-15) and the applicant name in /api/me.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID, versionQueries } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
// Decision 49 Part B: the edit runs in a transaction (update + declaration); its client uses the same fake queries.
vi.mock("../src/db/tx.js", async () => {
  const { pool } = await import("../src/db/pool.js");
  return { withTransaction: vi.fn(async (_actor, fn) => fn({ query: (...args) => pool.query(...args), tx: true })) };
});

const { pool } = await import("../src/db/pool.js");
const { withTransaction } = await import("../src/db/tx.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const { app } = await import("../src/app.js");

const STORED = {
  applicantId: "a1",
  firstName: "Juan",
  middleName: null,
  lastName: "Dela Cruz",
  suffix: null,
  contactNumber: "0917-123-4567",
  birthdate: "2002-07-10",
  gender: "male",
  heightCm: 172.7,
  addressLine: "Blk 5 Lot 3",
  city: "City of Baliwag",
  province: "Bulacan",
  educationLevel: "senior_high",
  // decision 46: the PSGC codes, the barangay name and the ZIP
  provinceCode: "0301400000",
  cityCode: "0301402000",
  barangayCode: "0301402002",
  barangay: "Sabang",
  zipCode: "3006",
  email: "applicant@vera.test",
};

const EDIT = {
  firstName: "Juan",
  middleName: "",
  lastName: "Dela Cruz",
  suffix: "",
  contactNumber: "0917-123-4567",
  birthdate: "2002-07-10",
  gender: "male",
  heightCm: 172.7,
  addressLine: "45 Mabini St.",
  provinceCode: "0301400000", // decision 46: Bulacan → City of Malolos → Atlag (tests/fixtures/psgc)
  cityCode: "0301410000",
  barangayCode: "0301410002",
  zipCode: "3000",
  educationLevel: "senior_high",
};

let profileRow;
let updates;
let consents;

beforeEach(() => {
  vi.clearAllMocks();
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  profileRow = STORED;
  updates = [];
  consents = [];
  pool.query.mockImplementation(async (sql, params) => {
    if (sql.includes("from public.user_account") && !sql.includes("join")) return { rows: [account()] };
    const version = versionQueries({ applicantId: profileRow ? "a1" : null })(sql); // decision 44
    if (version) return version;
    if (sql.includes("update public.applicant")) {
      updates.push({ sql, params });
      return { rowCount: profileRow ? 1 : 0, rows: [] };
    }
    if (sql.includes("insert into public.consent_record")) {
      consents.push({ sql, params });
      return { rows: [] };
    }
    if (sql.includes("join public.user_account")) return { rows: profileRow ? [profileRow] : [] };
    if (sql.includes("exists")) return { rows: [{ hasProfile: Boolean(profileRow) }] };
    if (sql.includes("concat_ws")) return { rows: profileRow ? [{ name: "Juan Dela Cruz" }] : [] };
    return { rows: [] };
  });
});

const get = () => request(app).get("/api/applicant/profile").set("Authorization", "Bearer t");
// Decision 49 Part B: every save carries the applicant's declaration.
const patch = (body) =>
  request(app).patch("/api/applicant/profile").set("Authorization", "Bearer t").send({ declarationAccepted: true, ...body });

describe("GET /api/applicant/profile", () => {
  it("returns the profile with the account email", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(STORED);
  });

  it("is 404 before the profile is confirmed", async () => {
    profileRow = null;
    expect((await get()).status).toBe(404);
  });
});

describe("PATCH /api/applicant/profile (TC-15)", () => {
  it("saves the edited fields and returns the profile", async () => {
    const res = await patch(EDIT);
    expect(res.status).toBe(200);
    expect(updates).toHaveLength(1);
    const [userId, , , , , , , , , addressLine, city] = updates[0].params;
    expect(userId).toBe(USER_ID);
    expect(addressLine).toBe("45 Mabini St.");
    expect(city).toBe("City of Malolos"); // decision 46: the name from the code
    expect(updates[0].params.slice(13)).toEqual(["0301400000", "0301410000", "0301410002", "Atlag", "3000"]);
    expect(updates[0].params[2]).toBeNull(); // empty middle name stored as null
  });

  it("never changes the email, even if the body contains one", async () => {
    await patch({ ...EDIT, email: "new@evil.test" });
    expect(updates[0].sql).not.toMatch(/email/);
    expect(updates[0].params).not.toContain("new@evil.test");
  });

  it("validates like the setup form", async () => {
    const res = await patch({ ...EDIT, birthdate: "2999-01-01", provinceCode: "" });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path).sort()).toEqual(["birthdate", "provinceCode"]);
    expect(updates).toHaveLength(0);
  });

  it("decision 46: an older profile saved without the PSGC address → 400 on the address fields (A9: completed on the next save)", async () => {
    const { provinceCode: _p, cityCode: _c, barangayCode: _b, zipCode: _z, ...oldStyle } = EDIT;
    const res = await patch({ ...oldStyle, city: "Malolos", province: "Bulacan" });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toEqual(expect.arrayContaining(["provinceCode", "cityCode", "barangayCode", "zipCode"]));
    expect(updates).toHaveLength(0);
  });

  it("is 404 before the profile is confirmed", async () => {
    profileRow = null;
    expect((await patch(EDIT)).status).toBe(404);
    expect(consents).toHaveLength(0); // the declaration is not stored for a failed save
  });

  it("decision 49 Part B: the update and the declaration are written in ONE transaction", async () => {
    const res = await patch(EDIT);
    expect(res.status).toBe(200);
    expect(withTransaction).toHaveBeenCalledOnce();
    expect(withTransaction).toHaveBeenCalledWith(USER_ID, expect.any(Function));
    expect(updates).toHaveLength(1);
    expect(consents).toHaveLength(1);
    expect(consents[0].params.slice(0, 6)).toEqual([
      USER_ID, "profile_declaration", true, "1.0", "5b116e6b082d344c829857fea0006b521061d86bf07168652303bc9d0e3f9995", "profile",
    ]);
  });

  it.each([
    ["without", { declarationAccepted: undefined }],
    ["with false", { declarationAccepted: false }],
  ])("decision 49 Part B: %s the declaration → 400, nothing saved", async (_label, change) => {
    const res = await patch({ ...EDIT, ...change });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toEqual(["declarationAccepted"]);
    expect(updates).toHaveLength(0);
    expect(consents).toHaveLength(0);
  });

  it("owner change (Dec 2, 2026): saving without a contact number → 400 (older profiles still load without one)", async () => {
    const res = await patch({ ...EDIT, contactNumber: "" });
    expect(res.status).toBe(400);
    expect(res.body.error.details.map((d) => d.path)).toEqual(["contactNumber"]);
    expect(updates).toHaveLength(0);
    profileRow = { ...STORED, contactNumber: null };
    const load = await get();
    expect(load.status).toBe(200);
    expect(load.body.data.contactNumber).toBeNull();
  });
});

describe("GET /api/me for an applicant", () => {
  it("uses the profile name for the header", async () => {
    const res = await request(app).get("/api/me").set("Authorization", "Bearer t");
    expect(res.body.data).toMatchObject({ fullName: "Juan Dela Cruz", hasProfile: true });
  });
});

describe("decision 44: a profile edit is a data version", () => {
  it("an edit version, written last in the same transaction, without a recompute (profile fields are not matching input)", async () => {
    const calls = [];
    const base = pool.query.getMockImplementation();
    pool.query.mockImplementation(async (sql, params) => {
      calls.push(sql.replace(/\s+/g, " ").trim());
      return base(sql, params);
    });
    const res = await patch(EDIT);
    expect(res.status).toBe(200);
    const update = calls.findIndex((s) => s.startsWith("update public.applicant set first_name"));
    const consent = calls.findIndex((s) => s.startsWith("insert into public.consent_record"));
    const version = calls.findIndex((s) => s.startsWith("insert into public.applicant_data_version"));
    expect(update).toBeGreaterThan(calls.indexOf("select 1 from public.applicant where applicant_id = $1 for update"));
    expect(version).toBeGreaterThan(consent);
    expect(calls.some((s) => s.includes("insert into public.matching_result"))).toBe(false);
  });
});
