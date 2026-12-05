// Shared test helpers: a signed-in user for supertest requests, with db and Supabase mocked by the test file.
export const USER_ID = "11111111-1111-1111-1111-111111111111";

export function account(overrides = {}) {
  return {
    userId: USER_ID,
    email: "applicant@vera.test",
    role: "applicant",
    fullName: null,
    accountStatus: "active",
    ...overrides,
  };
}

/** Route pool.query by SQL text: user_account → account, applicant exists → hasProfile, draft → draft. */
export function fakeQueries({ account: acc = account(), hasProfile = false, draft = null, extra } = {}) {
  return async (sql, params) => {
    if (sql.includes("from public.user_account")) return { rows: acc ? [acc] : [] };
    if (sql.includes("from public.applicant")) return { rows: [{ hasProfile }] };
    if (sql.includes("from public.resume_draft")) return { rows: draft ? [draft] : [] };
    if (extra) return extra(sql, params);
    return { rows: [] };
  };
}

// Decision 44: every confirmed save also reads and writes the applicant's data version (domain/dataVersions.js).
export const VERSION_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddd01";
export const NEW_VERSION_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddd02";

/**
 * Answers the data-version SQL (prepareEdit / lockForVersion / commitVersion) and findApplicantId; undefined for any
 * other SQL so the test's own routing handles it. Use it on pool and the transaction client alike.
 */
export function versionQueries({ applicantId = "a1", sections = { skills: "Cash handling", experience: "Cashier" }, snapshot, versionNumber = 1 } = {}) {
  const version = {
    dataVersionId: VERSION_ID,
    applicantId,
    versionNumber,
    kind: "upload",
    resumeId: "r1",
    snapshot: snapshot ?? {
      profile: {},
      skills: null,
      employment: [],
      gapNotes: [],
      resume: { resumeId: "r1", fileName: "resume.pdf" },
      matchBasis: { skills: "resume", experience: "resume" },
    },
    matchSections: sections,
    changedFields: [],
  };
  return (sql) => {
    if (sql.includes('select applicant_id as "applicantId" from public.applicant where user_account_id')) return { rows: applicantId ? [{ applicantId }] : [] };
    if (sql.includes("join public.applicant_data_version v on v.data_version_id = a.current_data_version_id")) return { rows: [version] };
    if (sql.includes("select current_data_version_id")) return { rows: [{ dataVersionId: VERSION_ID }] };
    if (sql.includes('x.ocr_confidence as "ocr"')) return { rows: [{ resumeId: "r1", fileName: "resume.pdf", sections, ocr: null }] };
    if (sql.includes("insert into public.applicant_data_version")) return { rows: [{ dataVersionId: NEW_VERSION_ID, createdAt: "2026-12-03T04:00:00Z" }] };
    if (sql.includes("set current_data_version_id")) return { rows: [], rowCount: 1 };
    return undefined;
  };
}

/** True for the statements of the version plumbing, so a test can check its own statements in order. */
export function isVersionStatement(sql) {
  const s = sql.replace(/\s+/g, " ").trim();
  return (
    s === "select 1 from public.applicant where applicant_id = $1 for update" ||
    /current_data_version_id|applicant_data_version|x\.ocr_confidence as "ocr"/.test(s) ||
    /public\.applicant_skill|public\.unmapped_skill_term/.test(s) || // decision 50 Part B: built with the version
    /from public\.pool_invitation pi .* limit 1$/.test(s) || // audit M2(a): the pending-offer re-check in lockForVersion
    /^select first_name as "firstName".* from public\.applicant where applicant_id = \$1$/.test(s) ||
    /^select job_title as "jobTitle".* order by sort_order, start_month desc$/.test(s) ||
    /^select to_char\(gap_start.* from public\.employment_gap_note where applicant_id = \$1 order by gap_start$/.test(s)
  );
}
