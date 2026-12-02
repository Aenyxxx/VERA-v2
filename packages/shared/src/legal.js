// Legal texts shown to applicants (decisions 42 and 49; mockups p1 and p3). Each has a version and the sha-256 hash of
// its canonical text (legalText): both are stored with the applicant's consent (consent_record), so the evidence says
// exactly which text was shown. Changing a text = a new version AND a new hash (apps/api/tests/legal.test.js checks the
// hashes). Applicants never see the client company here either (CLAUDE.md rule 4).

/** consent_record.kind (SQL enum consent_kind, migration 20261205000000_v2_applicant_consent.sql). */
export const CONSENT_KIND = Object.freeze({
  PRIVACY_NOTICE: "privacy_notice",
  TERMS: "terms",
  TALENT_POOL: "talent_pool",
  PROFILE_DECLARATION: "profile_declaration",
});

/** Data Privacy Notice v1.0 (mockup p1, verbatim; RA 10173). */
export const PRIVACY_NOTICE = Object.freeze({
  version: "1.0",
  updated: "Nov 2026",
  sections: Object.freeze([
    {
      title: "1. Information we collect",
      body: "Your name, contact details, photo, resume, education, skills, work history and the reason you left each job, supporting documents, and your interview results.",
    },
    {
      title: "2. How we use it",
      body: "To read your resume, match you to job vacancies, schedule interviews, evaluate your application, and endorse you to our client companies.",
    },
    {
      title: "3. Who can see it",
      body: "Authorized HR staff. If you are endorsed, the client company receives your endorsement form. Clients cannot browse your profile.",
    },
    {
      title: "4. How long we keep it",
      body: "While your application is active and while you stay in the talent pool. You can ask us to delete your data.",
    },
    {
      title: "5. Your rights",
      body: "You may access, correct, object to, or request deletion of your data by contacting our Data Protection Officer.",
    },
  ]),
  hash: "6457e036a47627e5ca36e434c6bd2c20e64746008e3f5bc2029ca63ccbaea44b",
});

/** Terms and Conditions v1.0 (drafted from VERA's existing rules, Dec 2, 2026; the owner reviews the wording). */
export const TERMS = Object.freeze({
  version: "1.0",
  updated: "Dec 2026",
  sections: Object.freeze([
    {
      title: "1. Your account",
      body: "One account per person. Keep your password private. The information you give must be true and complete.",
    },
    {
      title: "2. Applying",
      body: "VERA uses your saved profile and your one current resume. You can have one ongoing application at a time, and you cannot change an application after you submit it.",
    },
    {
      title: "3. Employers",
      body: "VERA does not show you the client company. The agency endorses you, and the employer makes the final hiring decision.",
    },
    {
      title: "4. Messages",
      body: "VERA sends automated emails and notices about your applications. Do not reply to the emails.",
    },
    {
      title: "5. Closing",
      body: "The agency may close an application or deactivate an account that gives false information or misuses VERA.",
    },
  ]),
  hash: "57d5c829738dd16c72f61bbdb22271979ef153792e5b7d3060e9739cfa93504c",
});

/** The applicant's declaration before a profile save or an application (mockup p3; decision 49). */
export const DECLARATION = Object.freeze({
  version: "1.0",
  text: "I hereby declare that all the information I have provided is true, complete and correct to the best of my knowledge. I understand that any false or misleading statement may be a ground for disqualification from the application, or for ending my employment. I authorize Confiable Manpower Solutions Inc. to verify the information and documents I submit.",
  hash: "5b116e6b082d344c829857fea0006b521061d86bf07168652303bc9d0e3f9995",
});

/** The canonical text that is hashed: the sections ("title\nbody", blank line between) or the declaration text. */
export function legalText(doc) {
  return doc.sections ? doc.sections.map((s) => `${s.title}\n${s.body}`).join("\n\n") : doc.text;
}
