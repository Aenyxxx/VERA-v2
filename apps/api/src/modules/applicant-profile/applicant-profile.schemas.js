import { EDUCATION_LEVELS, GENDER } from "@vera/shared";
import { z } from "zod";

import { declarationAccepted } from "../consents/consents.schemas.js";
import { reviewJobsSchema } from "../employment/employment.schemas.js";
import { skillsSchema } from "../extracted/extracted.schemas.js";
import { findBarangayName, findCity, findProvince } from "../geo/geo.data.js";

const required = (label, max = 100) => z.string().trim().min(1, `Enter your ${label}`).max(max);
const PSGC_CODE = /^[0-9]{10}$/;
const psgcCode = (message) => z.string(message).regex(PSGC_CODE, message);
const optional = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);

// The profile card, used by confirm (FR-PROF-04) and edit (FR-PROF-05). Email is not part of it: it is the login.
// Mirrored in apps/web/src/features/profile/schemas.js.
// v2 (decision 42, owner Dec 2, 2026): the contact number is required on every new save, like the mobile number at
// sign-up (same 7–20 character format). Older rows without one still load; the next save asks for it.
// v2 decision 46: the address is house no. / street + PSGC province, city / municipality and barangay codes + a 4-digit
// ZIP; older rows without codes still load, and the next save (or apply, A9) asks for them.
const profileFields = z.object({
  firstName: required("first name"),
  middleName: optional(100),
  lastName: required("last name"),
  suffix: optional(10),
  contactNumber: z
    .string("Enter your contact number")
    .trim()
    .min(1, "Enter your contact number")
    .pipe(z.string().regex(/^[0-9+()\-\s]{7,20}$/, "Enter a valid contact number")), // one message: missing OR malformed
  birthdate: z.iso
    .date("Enter your birthday")
    .refine((value) => new Date(`${value}T00:00:00`) < new Date(), "Your birthday must be in the past"),
  gender: z.enum(Object.values(GENDER), "Select your gender"),
  heightCm: z.number().min(100, "Height must be 100–250 cm").max(250, "Height must be 100–250 cm").nullish(),
  addressLine: required("house number and street", 200),
  // Decision 46: PSGC codes chosen from the dropdowns; the names (province, city, barangay) are written from them.
  provinceCode: psgcCode("Choose your province"),
  cityCode: psgcCode("Choose your city or municipality"),
  barangayCode: psgcCode("Choose your barangay"),
  zipCode: z.string("Enter your 4-digit ZIP code").trim().regex(/^[0-9]{4}$/, "Enter your 4-digit ZIP code"),
  educationLevel: z.enum(EDUCATION_LEVELS, "Select your highest education level"),
});

/** Decision 46: the codes must exist and nest (province → city / municipality → barangay). */
function checkAddress(p, ctx) {
  // A missing or malformed code already has its own message from the field rule.
  if (![p.provinceCode, p.cityCode, p.barangayCode].every((code) => PSGC_CODE.test(code ?? ""))) return;
  if (!findProvince(p.provinceCode)) {
    ctx.addIssue({ code: "custom", path: ["provinceCode"], message: "Choose your province" });
    return;
  }
  if (findCity(p.cityCode)?.provinceCode !== p.provinceCode) {
    ctx.addIssue({ code: "custom", path: ["cityCode"], message: "Choose your city or municipality" });
    return;
  }
  if (!findBarangayName(p.cityCode, p.barangayCode)) {
    ctx.addIssue({ code: "custom", path: ["barangayCode"], message: "Choose your barangay" });
  }
}

/** Names come from the reference data, never from the client (a sent city / province is dropped by the schema). */
const withAddressNames = (p) => ({
  ...p,
  province: findProvince(p.provinceCode).name,
  city: findCity(p.cityCode).name,
  barangay: findBarangayName(p.cityCode, p.barangayCode),
});

export const profileSchema = profileFields.superRefine(checkAddress).transform(withAddressNames);

// Decision 49 Part B: confirm and edit also need the applicant's declaration (stored as a consent_record).
export const profileBodySchema = profileFields.extend({ declarationAccepted }).superRefine(checkAddress).transform(withAddressNames);

// Decision 44: confirm also takes the skills the applicant reviewed at Setup (absent = the resume's own phrases).
// Decision 66: and the jobs reviewed at Setup (absent = the resume's own jobs, as read).
export const confirmBodySchema = profileFields
  .extend({ declarationAccepted, skills: skillsSchema.optional(), jobs: reviewJobsSchema.optional() })
  .superRefine(checkAddress)
  .transform(withAddressNames);
