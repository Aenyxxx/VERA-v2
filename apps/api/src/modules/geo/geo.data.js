// Decision 46: PSGC reference data (PSA, whole Philippines; A10) for the address dropdowns and the profile check.
// Built by scripts/build-psgc.mjs into apps/api/data/psgc/ (committed JSON, never in the database) and loaded once, on
// first use, into memory. Province codes: real PSGC provinces, plus the synthetic 1300000000 "Metro Manila" (NCR) and
// "Special Geographic Area (BARMM)"; HUCs and other independent cities sit under their GEOGRAPHIC province
// (scripts/psgc-independent-cities.json, VERA's mapping), not under a PSGC parent.
import { readFileSync } from "node:fs";
import path from "node:path";

const DEFAULT_DIR = path.join(import.meta.dirname, "../../../data/psgc");

let dataDir = DEFAULT_DIR;
let cache = null;

/** Tests point the loader at a small fixture folder; production always uses apps/api/data/psgc. */
export function useGeoDataDir(dir = DEFAULT_DIR) {
  dataDir = dir;
  cache = null;
}

const readJson = (file) => JSON.parse(readFileSync(path.join(dataDir, file), "utf8"));

function load() {
  if (cache) return cache;
  const provinces = readJson("provinces.json");
  const cities = readJson("cities.json");
  const barangays = readJson("barangays.json");

  const citiesByProvince = new Map(provinces.map((p) => [p.code, []]));
  for (const city of cities) citiesByProvince.get(city.provinceCode)?.push({ code: city.code, name: city.name });

  const barangaysByCity = new Map();
  for (const [cityCode, rows] of Object.entries(barangays)) {
    barangaysByCity.set(cityCode, new Map(rows.map(([code, name]) => [code, name])));
  }

  cache = {
    provinces,
    provinceByCode: new Map(provinces.map((p) => [p.code, p])),
    cityByCode: new Map(cities.map((c) => [c.code, c])),
    cities,
    citiesByProvince,
    barangaysByCity,
  };
  return cache;
}

export const listProvinces = () => load().provinces;
export const findProvince = (code) => load().provinceByCode.get(code) ?? null;
export const findCity = (code) => load().cityByCode.get(code) ?? null;

/** The province's cities / municipalities, or null for an unknown province. */
export function listCities(provinceCode) {
  return load().citiesByProvince.get(provinceCode) ?? null;
}

/** The city's barangays as [{ code, name }], or null for an unknown city. */
export function listBarangays(cityCode) {
  if (!findCity(cityCode)) return null;
  const rows = load().barangaysByCity.get(cityCode);
  return rows ? [...rows].map(([code, name]) => ({ code, name })) : [];
}

export const findBarangayName = (cityCode, barangayCode) => load().barangaysByCity.get(cityCode)?.get(barangayCode) ?? null;

/** Lower case, no accents, no "City of" / "City" / "Province of", no brackets or punctuation. */
export function normalizePlace(name) {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\b(city|municipality|province) of\b/g, " ")
    .replace(/\b(city|province)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const METRO_MANILA_ALIASES = new Set(["ncr", "national capital region", "metro manila"]);

/**
 * The resume reader's province / city names → codes, to pre-select the dropdowns (never scored; the applicant checks
 * them). Province first, then the city inside it; without a province match, a city name that is unique nationwide.
 * @returns {{ provinceCode: string|null, cityCode: string|null }}
 */
export function matchAddress(provinceName, cityName) {
  const { provinces, cities } = load();
  const provinceKey = normalizePlace(provinceName);
  const cityKey = normalizePlace(cityName);

  const province = METRO_MANILA_ALIASES.has(provinceKey)
    ? provinces.find((p) => normalizePlace(p.name) === "metro manila")
    : provinceKey && provinces.find((p) => normalizePlace(p.name) === provinceKey);

  if (province) {
    const city = cityKey ? cities.find((c) => c.provinceCode === province.code && normalizePlace(c.name) === cityKey) : null;
    return { provinceCode: province.code, cityCode: city?.code ?? null };
  }
  const found = cityKey ? cities.filter((c) => normalizePlace(c.name) === cityKey) : [];
  return found.length === 1 ? { provinceCode: found[0].provinceCode, cityCode: found[0].code } : { provinceCode: null, cityCode: null };
}

/**
 * Item 83: the resume reader's barangay name → its code inside the matched city, to pre-select the barangay dropdown
 * (never scored; the applicant checks it). The name may be written with or without "Barangay" ("Brgy. 1" → PSGC
 * "Barangay 1 (Tondo I)"). Only one barangay of that city may match; otherwise null (no guess).
 * @returns {string|null}
 */
export function matchBarangay(cityCode, barangayName) {
  const rows = cityCode ? load().barangaysByCity.get(cityCode) : null;
  const key = normalizePlace(barangayName);
  if (!rows || !key) return null;
  const wanted = new Set([key, `barangay ${key}`]);
  const found = [...rows].filter(([, name]) => wanted.has(normalizePlace(name)));
  return found.length === 1 ? found[0][0] : null;
}
