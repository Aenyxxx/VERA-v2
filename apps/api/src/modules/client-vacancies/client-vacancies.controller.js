import { approveVacancy, getClientVacancies, getClientVacancy, requestChanges } from "./client-vacancies.service.js";

// GET /api/client/vacancies?tab=
export async function list(req, res) {
  res.json(await getClientVacancies(req.clientCompany, req.valid.query));
}

// GET /api/client/vacancies/:id
export async function show(req, res) {
  res.json({ data: await getClientVacancy(req.clientCompany, req.valid.params.id) });
}

// POST /api/client/vacancies/:id/approve
export async function approve(req, res) {
  res.json({ data: await approveVacancy(req.clientCompany, req.auth.userId, req.valid.params.id, req.valid.body) });
}

// POST /api/client/vacancies/:id/request-changes
export async function changes(req, res) {
  res.json({ data: await requestChanges(req.clientCompany, req.auth.userId, req.valid.params.id, req.valid.body) });
}
