import { getClientLogoUrl, getLogoUrls, removeLogo, saveLogo } from "./company-logos.service.js";

// PUT /api/admin/companies/:id/logo (multipart field logo, checked by the logo upload middleware)
export async function upload(req, res) {
  res.json({
    data: await saveLogo({ userId: req.auth.userId, companyId: req.valid.params.id, file: req.file, image: req.image }),
  });
}

// DELETE /api/admin/companies/:id/logo
export async function remove(req, res) {
  res.json({ data: await removeLogo(req.auth.userId, req.valid.params.id) });
}

// GET /api/admin/companies/logos
export async function staffUrls(req, res) {
  res.json({ data: await getLogoUrls() });
}

// GET /api/client/company/logo (scoped by requireClientCompany)
export async function clientUrl(req, res) {
  res.json({ data: await getClientLogoUrl(req.clientCompany.companyId) });
}
