import { ACCOUNT_STATUS, ROLES } from "@vera/shared";

import { pool } from "../../db/pool.js";
import { findTalentPoolOptIn } from "../consents/consents.repository.js";

import { findApplicantName, hasApplicantProfile } from "./me.repository.js";

// GET /api/me — what the web needs for the role redirect (FR-AUTH-01, APP_FLOW §2.2) and the header name.
// Decision 42 / A8: applicants also get talentPoolOptIn (the My Profile toggle); staff get null.
export async function getMe(req, res) {
  const { userId, email, role, fullName } = req.auth;
  const hasProfile = await hasApplicantProfile(userId);
  const applicant = role === ROLES.APPLICANT;
  const applicantName = applicant && hasProfile ? await findApplicantName(userId) : null;
  const talentPoolOptIn = applicant ? await findTalentPoolOptIn(pool, userId) : null;

  res.json({
    data: { userId, email, role, fullName: applicantName ?? fullName, accountStatus: ACCOUNT_STATUS.ACTIVE, hasProfile, talentPoolOptIn },
  });
}
