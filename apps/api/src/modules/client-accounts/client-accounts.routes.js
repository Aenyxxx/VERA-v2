// Decision 59: client accounts in User Management. Mounted inside the admin area (HR and admin, A14-style: the
// owner's "HR and admin create a client account"); the staff routes (/api/admin/users) stay admin only.
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { create, list, status, update } from "./client-accounts.controller.js";
import {
  accountStatusSchema,
  clientAccountIdParams,
  createClientAccountSchema,
  listClientAccountsQuery,
  updateClientAccountSchema,
} from "./client-accounts.schemas.js";

export const clientAccountsRouter = Router();

clientAccountsRouter.get("/", validate({ query: listClientAccountsQuery }), list);
clientAccountsRouter.post("/", validate({ body: createClientAccountSchema }), create);
clientAccountsRouter.patch("/:id", validate({ params: clientAccountIdParams, body: updateClientAccountSchema }), update);
clientAccountsRouter.patch("/:id/status", validate({ params: clientAccountIdParams, body: accountStatusSchema }), status);
