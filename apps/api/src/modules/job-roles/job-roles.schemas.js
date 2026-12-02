// Decision 51: job roles (Settings → Job roles and skills; HR and admin, A14). Names are trimmed with inner spaces
// collapsed; unique ignoring case (unique index on lower(name)).
import { z } from "zod";

import { cleanName } from "../skills/skills.schemas.js";

export const jobRoleName = z
  .string("Enter the job role")
  .transform(cleanName)
  .pipe(z.string().min(1, "Enter the job role").max(100, "At most 100 characters"));

export const jobRoleBodySchema = z.object({ name: jobRoleName });
export const jobRoleStatusSchema = z.strictObject({ isActive: z.boolean("Choose active or inactive") });
export const jobRoleParams = z.object({ id: z.uuid("Job role not found") });
export const listJobRolesQuery = z.object({ status: z.enum(["active", "inactive", "all"]).default("all") });
