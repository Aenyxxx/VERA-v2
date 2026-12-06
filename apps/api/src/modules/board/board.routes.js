// Decision 58: Application board, mounted at /admin/board (HR and admin; applicants 403). Read-only: every move on the
// board calls an existing route (apps/web/src/features/board/moves.js), and the server decides through transition().
import { Router } from "express";

import { validate } from "../../middleware/validate.js";

import { show } from "./board.controller.js";
import { boardQuery } from "./board.schemas.js";

export const boardRouter = Router();

boardRouter.get("/", validate({ query: boardQuery }), show);
