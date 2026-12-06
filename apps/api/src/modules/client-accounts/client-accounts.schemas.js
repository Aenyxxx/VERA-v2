import { PASSWORD_HINT, PASSWORD_PATTERN } from "@vera/shared";
import { z } from "zod";

export { accountStatusSchema, updateStaffSchema as updateClientAccountSchema } from "../users/users.schemas.js";

export const clientAccountIdParams = z.object({ id: z.uuid("Client account not found.") });

export const listClientAccountsQuery = z.object({ companyId: z.uuid("Unknown company").optional() });

// Decision 59 (decision 22 rules): company, full name, email, password (FR-AUTH-02). The role is always client.
// strict(): any other key (e.g. role) → 400.
export const createClientAccountSchema = z.strictObject({
  companyId: z.uuid("Choose the company."),
  email: z.string().trim().toLowerCase().min(1, "Enter the email address.").max(254).email("Enter a valid email address."),
  fullName: z.string().trim().min(1, "Enter the full name.").max(120),
  password: z.string().regex(PASSWORD_PATTERN, PASSWORD_HINT).max(72),
});
