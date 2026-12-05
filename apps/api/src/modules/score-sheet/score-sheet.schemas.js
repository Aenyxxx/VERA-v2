import { z } from "zod";

export const applicationParams = z.object({ id: z.uuid("Application not found") });
