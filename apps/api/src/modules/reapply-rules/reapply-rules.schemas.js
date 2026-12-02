// Decision 52 (p9; A3): a reapply rule = wait (1–120 months or years) · applies to · counts from · early reapply.
import { REAPPLY_COUNTS_FROM, REAPPLY_SCOPE, REAPPLY_WAIT_MAX, REAPPLY_WAIT_UNIT } from "@vera/shared";
import { z } from "zod";

export const reapplyRuleSchema = z.object({
  waitValue: z
    .number("Enter the wait")
    .int("Use a whole number")
    .min(1, "At least 1")
    .max(REAPPLY_WAIT_MAX, `At most ${REAPPLY_WAIT_MAX}`),
  waitUnit: z.enum(Object.values(REAPPLY_WAIT_UNIT), "Choose months or years"),
  appliesTo: z.enum(Object.values(REAPPLY_SCOPE), "Choose which results count"),
  countsFrom: z.enum(Object.values(REAPPLY_COUNTS_FROM), "Choose where the wait counts from"),
  allowEarly: z.boolean("Choose whether early reapply is allowed"),
});

export const companyParams = z.object({ companyId: z.uuid("Company not found") });
