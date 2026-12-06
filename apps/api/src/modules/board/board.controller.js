import { getBoard } from "./board.service.js";

// GET /api/admin/board
export async function show(req, res) {
  res.json({ data: await getBoard(req.valid.query) });
}
