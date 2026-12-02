// Decision 46: PSGC dropdown data, mounted at /geo for any signed-in role (applicant forms now; vacancy cities later, 47).
import { Router } from "express";
import { z } from "zod";

import { validate } from "../../middleware/validate.js";

import { barangays, cities, provinces } from "./geo.controller.js";

const codeParams = z.object({ code: z.string().regex(/^[0-9]{10}$/, "A PSGC code has 10 digits") });

export const geoRouter = Router();

geoRouter.get("/provinces", provinces);
geoRouter.get("/provinces/:code/cities", validate({ params: codeParams }), cities);
geoRouter.get("/cities/:code/barangays", validate({ params: codeParams }), barangays);
