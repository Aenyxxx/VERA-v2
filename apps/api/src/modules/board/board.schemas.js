// Decision 58: the board query. All optional: without a vacancy the service picks the default one (board.service.js).
// A bad value → 400 VALIDATION_ERROR (zod).
import { z } from "zod";

export const boardQuery = z.object({
  vacancyId: z.uuid("Vacancy not found").optional(),
  companyId: z.uuid("Unknown client").optional(),
  cityCode: z
    .string()
    .regex(/^\d{10}$/, "Unknown city or municipality")
    .optional(),
});
