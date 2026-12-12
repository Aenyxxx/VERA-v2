import { getCurrentResume, getCurrentResumeUrl, parseResume, replaceResume } from "./resumes.service.js";

// POST /api/applicant/resume/parse (multipart `resume`)
export async function parse(req, res) {
  const result = await parseResume({ userId: req.auth.userId, email: req.auth.email, file: req.file, fileType: req.fileType });
  res.json({ data: result });
}

// POST /api/applicant/resume/replace (decision 16: the parsed draft is used; decision 66: { skills?, jobs? } as reviewed,
// absent = the new file as read)
export async function replace(req, res) {
  const { skills, jobs } = req.valid.body;
  res.json({ data: await replaceResume(req.auth.userId, { skills, jobs }) });
}

// GET /api/applicant/resume
export async function show(req, res) {
  res.json({ data: await getCurrentResume(req.auth.userId) });
}

// GET /api/applicant/resume/url
export async function url(req, res) {
  res.json({ data: await getCurrentResumeUrl(req.auth.userId) });
}
