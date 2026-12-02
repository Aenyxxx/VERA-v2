// Decision 46: the committed PSGC reference data (apps/api/data/psgc, built by scripts/build-psgc.mjs from PSA's PSGC
// 3Q 2026 datafile). Checks the real files, not the test fixture: counts, nesting, the VERA placement rules (Metro
// Manila, independent cities under their geographic province, the BARMM Special Geographic Area) and the names.
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = path.join(import.meta.dirname, "../../..");
const dir = path.join(root, "apps/api/data/psgc");
const read = (file) => JSON.parse(readFileSync(path.join(dir, file), "utf8"));
const provinces = read("provinces.json");
const cities = read("cities.json");
const barangays = read("barangays.json");
const meta = read("meta.json");
const independent = JSON.parse(readFileSync(path.join(root, "scripts/psgc-independent-cities.json"), "utf8"));

const CODE = /^[0-9]{10}$/;
const barangayRows = Object.values(barangays).flat();
const allNames = [...provinces, ...cities].map((x) => x.name).concat(barangayRows.map(([, name]) => name));

describe("PSGC data (decision 46)", () => {
  it("comes from PSA PSGC 3Q 2026 with the counts of the publication (+ Metro Manila and the SGA entry)", () => {
    expect(meta.source).toBe("PSA PSGC 3Q 2026 (published 30 Sep 2026)");
    expect(meta.counts).toEqual({ provinces: 84, cities: 1642, barangays: 42010 }); // 82 + 2 · 149 + 1,493 · 42,010
    expect(provinces).toHaveLength(84);
    expect(cities).toHaveLength(1642);
    expect(barangayRows).toHaveLength(42010);
  });

  it("codes are 10 digits and unique; names are trimmed", () => {
    const codes = [...provinces, ...cities].map((x) => x.code).concat(barangayRows.map(([code]) => code));
    expect(codes.every((code) => CODE.test(code))).toBe(true);
    expect(new Set(codes).size).toBe(codes.length);
    expect(allNames.every((name) => name === name.trim() && name.length > 0)).toBe(true);
  });

  it("nests: every city's province exists, every barangay list belongs to a city, every city has barangays", () => {
    const provinceCodes = new Set(provinces.map((p) => p.code));
    const cityCodes = new Set(cities.map((c) => c.code));
    expect(cities.filter((c) => !provinceCodes.has(c.provinceCode))).toEqual([]);
    expect(Object.keys(barangays).filter((code) => !cityCodes.has(code))).toEqual([]);
    expect(cities.filter((c) => !barangays[c.code]?.length)).toEqual([]);
  });

  it("A10: Metro Manila (1300000000) holds the 16 NCR cities and Pateros", () => {
    expect(provinces).toContainEqual({ code: "1300000000", name: "Metro Manila" });
    const ncr = cities.filter((c) => c.provinceCode === "1300000000");
    expect(ncr).toHaveLength(17);
    expect(ncr.map((c) => c.name)).toEqual(expect.arrayContaining(["City of Manila", "Quezon City", "Pateros"]));
    expect(cities.filter((c) => c.code.startsWith("13")).every((c) => c.provinceCode === "1300000000")).toBe(true);
  });

  it("independent cities sit under the geographic province of scripts/psgc-independent-cities.json (18, owner-approved)", () => {
    expect(Object.keys(independent)).toHaveLength(18);
    for (const [code, { province }] of Object.entries(independent)) {
      expect(cities.find((c) => c.code === code)?.provinceCode).toBe(province);
    }
    expect(cities.find((c) => c.name === "City of Angeles")?.provinceCode).toBe("0305400000"); // Pampanga
    expect(cities.find((c) => c.code === "1908703000")).toMatchObject({ name: "City of Cotabato", provinceCode: "1908700000" }); // PSGC parent
  });

  it("the BARMM Special Geographic Area is one province-level entry; 0990100000 (Isabela's special parent) is not a province", () => {
    expect(provinces).toContainEqual({ code: "1999900000", name: "Special Geographic Area (BARMM)" });
    expect(cities.filter((c) => c.provinceCode === "1999900000")).toHaveLength(8);
    expect(provinces.some((p) => p.code === "0990100000")).toBe(false);
    expect(cities.find((c) => c.code === "0990101000")).toMatchObject({ name: "City of Isabela", provinceCode: "1900700000" }); // Basilan
  });

  it("Manila's barangays are under the City of Manila, labelled with the district", () => {
    const manila = barangays["1380600000"];
    expect(manila).toHaveLength(897);
    expect(manila.every(([, name]) => / \([^)]+\)$/.test(name))).toBe(true);
  });

  it("the PSA footnote marker is removed: 'City of Lucena', and no name ends with a letter + '/'", () => {
    expect(cities.find((c) => c.code === "0431200000")).toEqual({ code: "0431200000", name: "City of Lucena", provinceCode: "0405600000" });
    expect(allNames.filter((name) => /[A-Za-z]\/$/.test(name))).toEqual([]);
  });

  it("lists are sorted by name (natural order: Barangay 2 before Barangay 10)", () => {
    const sorted = (list) => [...list].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base", numeric: true }));
    expect(provinces.map((p) => p.name)).toEqual(sorted(provinces.map((p) => p.name)));
    expect(barangays["1380600000"].map(([, n]) => n)).toEqual(sorted(barangays["1380600000"].map(([, n]) => n)));
  });
});
