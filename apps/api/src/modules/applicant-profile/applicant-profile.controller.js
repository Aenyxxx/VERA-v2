import { requestEvidence } from "../consents/consents.repository.js";

import { confirmProfile, editProfile, getProfile } from "./applicant-profile.service.js";

// The validated body minus the declaration flag (decision 49 Part B: it is stored as a consent_record, not a profile field)
// and the reviewed skills (decision 44: they go to the data version, not the applicant row) and jobs (decision 66: they
// go to the Employment history).
const profileOf = ({ declarationAccepted: _accepted, skills: _skills, jobs: _jobs, ...profile }) => profile;

// POST /api/applicant/profile/confirm
export async function confirm(req, res) {
  const result = await confirmProfile({
    userId: req.auth.userId,
    profile: profileOf(req.valid.body),
    skills: req.valid.body.skills ?? null,
    jobs: req.valid.body.jobs, // decision 66: undefined = the resume's jobs as read
    evidence: requestEvidence(req),
  });
  res.status(201).json({ data: result });
}

// GET /api/applicant/profile
export async function show(req, res) {
  res.json({ data: await getProfile(req.auth.userId) });
}

// PATCH /api/applicant/profile
export async function update(req, res) {
  res.json({ data: await editProfile({ userId: req.auth.userId, profile: profileOf(req.valid.body), evidence: requestEvidence(req) }) });
}
