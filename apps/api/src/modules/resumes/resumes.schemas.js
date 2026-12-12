import { z } from "zod";

import { reviewJobsSchema } from "../employment/employment.schemas.js";
import { skillsSchema } from "../extracted/extracted.schemas.js";

// POST /api/applicant/resume/replace (decision 66): the skills and jobs reviewed after the Capture check. Each is
// optional: left out = the new file as read (no body, or {}, keeps working as before decision 66).
export const replaceBodySchema = z.strictObject({
  skills: skillsSchema.optional(),
  jobs: reviewJobsSchema.optional(),
});
