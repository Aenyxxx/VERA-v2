import { getApplicantPhotoUrl, getOwnPhotoUrl, removePhoto, savePhoto } from "./photos.service.js";

// PUT /api/applicant/profile/photo (multipart `photo`, checked by uploadImage)
export async function upload(req, res) {
  res.json({ data: await savePhoto({ userId: req.auth.userId, file: req.file, image: req.image }) });
}

// DELETE /api/applicant/profile/photo
export async function remove(req, res) {
  res.json({ data: await removePhoto(req.auth.userId) });
}

// GET /api/applicant/profile/photo/url
export async function ownUrl(req, res) {
  res.json({ data: await getOwnPhotoUrl(req.auth.userId) });
}

// GET /api/admin/applicants/:applicantId/photo/url
export async function applicantUrl(req, res) {
  res.json({ data: await getApplicantPhotoUrl(req.valid.params.applicantId) });
}
