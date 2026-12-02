import { z } from "zod";

export const applicantParams = z.object({ applicantId: z.uuid("Applicant not found") });

// Decision 52: HR's early reapply for one client, with the reason (5–500 characters).
export const earlyReapplySchema = z.object({
  companyId: z.uuid("Choose a client"),
  reason: z
    .string("Write the reason")
    .trim()
    .min(5, "Write the reason (at least 5 characters)")
    .max(500, "At most 500 characters"),
});
