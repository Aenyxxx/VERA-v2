import { notFound } from "../../lib/errors.js";

import { listBarangays, listCities, listProvinces } from "./geo.data.js";

// Reference data that changes once a quarter at most: the browser may keep it for a day.
const cacheable = (res) => res.set("Cache-Control", "private, max-age=86400");

// GET /api/geo/provinces
export function provinces(req, res) {
  cacheable(res).json({ data: listProvinces().map(({ code, name }) => ({ code, name })) });
}

// GET /api/geo/provinces/:code/cities
export function cities(req, res) {
  const rows = listCities(req.valid.params.code);
  if (!rows) throw notFound("Province not found.");
  cacheable(res).json({ data: rows });
}

// GET /api/geo/cities/:code/barangays
export function barangays(req, res) {
  const rows = listBarangays(req.valid.params.code);
  if (!rows) throw notFound("City or municipality not found.");
  cacheable(res).json({ data: rows });
}
