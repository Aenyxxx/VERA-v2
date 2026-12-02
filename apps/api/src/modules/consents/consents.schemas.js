import { z } from "zod";

// Decision 49 Part B: the applicant's declaration must be ticked (true) on profile confirm / edit and on apply.
export const DECLARATION_REQUIRED = "Confirm the declaration first.";
export const declarationAccepted = z.literal(true, DECLARATION_REQUIRED);

// PATCH /api/applicant/consents/talent-pool (decision 42, A8)
export const talentPoolSchema = z.strictObject({
  optIn: z.boolean("Choose whether to stay in the talent pool."),
});
