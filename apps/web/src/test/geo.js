// Decision 46: a small PSGC set for web tests (same codes as apps/api/tests/fixtures/psgc). `geoResponse(path)` answers
// the /geo/* GET paths the address dropdowns call, or undefined for any other path.
export const GEO = {
  provinces: [
    { code: "0301400000", name: "Bulacan" },
    { code: "1300000000", name: "Metro Manila" },
    { code: "0305400000", name: "Pampanga" },
  ],
  cities: {
    "0301400000": [
      { code: "0301402000", name: "City of Baliwag" },
      { code: "0301410000", name: "City of Malolos" },
    ],
    "1300000000": [{ code: "1381300000", name: "Quezon City" }],
    "0305400000": [{ code: "0330100000", name: "Angeles City" }],
  },
  barangays: {
    "0301402000": [
      { code: "0301402001", name: "Bagong Nayon" },
      { code: "0301402002", name: "Sabang" },
    ],
    "0301410000": [
      { code: "0301410001", name: "Anilao" },
      { code: "0301410002", name: "Atlag" },
    ],
    "1381300000": [{ code: "1381300002", name: "Commonwealth" }],
    "0330100000": [{ code: "0330100001", name: "Balibago" }],
  },
};

export function geoResponse(path) {
  if (path === "/geo/provinces") return GEO.provinces;
  const cities = path.match(/^\/geo\/provinces\/(\d{10})\/cities$/);
  if (cities) return GEO.cities[cities[1]] ?? [];
  const barangays = path.match(/^\/geo\/cities\/(\d{10})\/barangays$/);
  if (barangays) return GEO.barangays[barangays[1]] ?? [];
  return undefined;
}
