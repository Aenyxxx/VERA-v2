import { ACCOUNT_STATUS, ROLES } from "@vera/shared";

import { pool } from "../../db/pool.js";
import { findTalentPoolOptIn } from "../consents/consents.repository.js";

import { findApplicantName, findClientCompany, hasApplicantProfile } from "./me.repository.js";

// GET /api/me — what the web needs for the role redirect (FR-AUTH-01, APP_FLOW §2.2) and the header name.
// Decision 42 / A8: applicants also get talentPoolOptIn (the My Profile toggle); staff get null.
// Decision 59: a client gets its company ({ companyId, companyName }: the header shows the company name); everyone
// else gets null.
export async function getMe(req, res) {
  const { userId, email, role, fullName } = req.auth;
  const hasProfile = await hasApplicantProfile(userId);
  const applicant = role === ROLES.APPLICANT;
  const applicantName = applicant && hasProfile ? await findApplicantName(userId) : null;
  const talentPoolOptIn = applicant ? await findTalentPoolOptIn(pool, userId) : null;
  const company = role === ROLES.CLIENT ? await findClientCompany(userId) : null;

  res.json({
    data: {
      userId,
      email,
      role,
      fullName: applicantName ?? fullName,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
      hasProfile,
      talentPoolOptIn,
      company,
    },
  });
}
