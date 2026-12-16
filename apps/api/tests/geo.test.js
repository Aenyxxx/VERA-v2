// Decision 46: PSGC dropdown data (provinces → cities / municipalities → barangays) for any signed-in role, cached;
// and matchAddress, which turns the resume reader's names into codes to pre-select the dropdowns. Runs on the small
// fixture in tests/fixtures/psgc (tests/setup.js); psgc-data.test.js checks the real committed files.
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { account, USER_ID } from "./helpers.js";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { pool } = await import("../src/db/pool.js");
const { supabaseAdmin } = await import("../src/lib/supabaseAdmin.js");
const geo = await import("../src/modules/geo/geo.data.js");
const { app } = await import("../src/app.js");

let role;
beforeEach(() => {
  vi.clearAllMocks();
  role = "applicant";
  supabaseAdmin.auth.getUser.mockResolvedValue({ data: { user: { id: USER_ID } }, error: null });
  pool.query.mockImplementation(async (sql) => (sql.includes("from public.user_account") ? { rows: [account({ role })] } : { rows: [] }));
});

const get = (path, token = "Bearer t") => request(app).get(path).set("Authorization", token);

describe("GET /api/geo/* (decision 46)", () => {
  it("provinces: code + name, sorted, including Metro Manila (A10); cacheable for a day", async () => {
    const res = await get("/api/geo/provinces");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, max-age=86400");
    expect(res.body.data).toEqual([
      { code: "0401000000", name: "Batangas" },
      { code: "0301400000", name: "Bulacan" },
      { code: "1300000000", name: "Metro Manila" },
      { code: "0304900000", name: "Nueva Ecija" },
      { code: "0305400000", name: "Pampanga" },
    ]);
  });

  it("cities of a province only (nesting), with an independent city under its geographic province", async () => {
    const res = await get("/api/geo/provinces/0305400000/cities");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([
      { code: "0330100000", name: "Angeles City" },
      { code: "0305416000", name: "City of San Fernando" },
    ]);
    expect((await get("/api/geo/provinces/1300000000/cities")).body.data.map((c) => c.name)).toEqual(["City of Manila", "Quezon City"]);
  });

  it("barangays of a city only (nesting)", async () => {
    const res = await get("/api/geo/cities/0301410000/barangays");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, max-age=86400");
    expect(res.body.data).toEqual([
      { code: "0301410001", name: "Anilao" },
      { code: "0301410002", name: "Atlag" },
    ]);
  });

  it("a malformed code → 400; a well-formed unknown code → 404", async () => {
    expect((await get("/api/geo/provinces/bulacan/cities")).status).toBe(400);
    expect((await get("/api/geo/cities/12345/barangays")).status).toBe(400);
    expect((await get("/api/geo/provinces/0999900000/cities")).status).toBe(404);
    expect((await get("/api/geo/cities/0999900000/barangays")).status).toBe(404);
  });

  it.each(["applicant", "hr", "admin"])("%s may read it", async (r) => {
    role = r;
    expect((await get("/api/geo/provinces")).status).toBe(200);
  });

  it("needs a signed-in user", async () => {
    expect((await request(app).get("/api/geo/provinces")).status).toBe(401);
  });
});

describe("geo data (decision 46)", () => {
  it("is loaded once and kept in memory", () => {
    const first = geo.listProvinces();
    expect(geo.listProvinces()).toBe(first); // the same array: no second read
    expect(geo.findCity("0330100000")).toEqual({ code: "0330100000", name: "Angeles City", provinceCode: "0305400000" });
    expect(geo.findBarangayName("1380600000", "1380601001")).toBe("Barangay 1 (Tondo I)");
    expect(geo.findBarangayName("1381300000", "1380601001")).toBeNull(); // not in that city
  });

  it.each([
    ["Bulacan", "Malolos", { provinceCode: "0301400000", cityCode: "0301410000" }], // "City of Malolos"
    ["Province of Bulacan", "City of Malolos", { provinceCode: "0301400000", cityCode: "0301410000" }],
    ["BULACAN", "malolos city", { provinceCode: "0301400000", cityCode: "0301410000" }],
    ["NCR", "Quezon City", { provinceCode: "1300000000", cityCode: "1381300000" }],
    ["National Capital Region", "Manila", { provinceCode: "1300000000", cityCode: "1380600000" }],
    ["Metro Manila", "", { provinceCode: "1300000000", cityCode: null }],
    ["", "Angeles City", { provinceCode: "0305400000", cityCode: "0330100000" }], // unique nationwide
    ["", "San Jose", { provinceCode: null, cityCode: null }], // two San Joses: no guess
    ["Bulacan", "Baliuag", { provinceCode: "0301400000", cityCode: null }], // PSGC spells it Baliwag
    ["Nowhere", "Atlantis", { provinceCode: null, cityCode: null }],
    [null, undefined, { provinceCode: null, cityCode: null }],
  ])("matchAddress(%j, %j)", (province, city, expected) => {
    expect(geo.matchAddress(province, city)).toEqual(expected);
  });

  // Item 83: the resume reader's barangay name → its code inside the matched city (pre-selects the dropdown).
  it.each([
    ["0305416000", "Dolores", "0305416001"],
    ["0305416000", "DOLORES", "0305416001"], // case and accents do not matter (normalizePlace)
    ["0301402000", "Sabang", "0301402002"], // City of Baliwag has two barangays: the named one
    ["1380600000", "1", "1380601001"], // "Brgy. 1" → "Barangay 1 (Tondo I)"
    ["1380600000", "Barangay 1", "1380601001"],
    ["0301402000", "Dolores", null], // not in that city
    ["0301402000", "", null],
    [null, "Dolores", null], // no city matched: no guess
    ["9999999999", "Dolores", null], // unknown city
  ])("matchBarangay(%j, %j)", (cityCode, name, expected) => {
    expect(geo.matchBarangay(cityCode, name)).toBe(expected);
  });
});
