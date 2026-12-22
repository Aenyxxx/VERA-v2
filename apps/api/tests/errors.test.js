import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));

const { app } = await import("../src/app.js");
const { errorHandler } = await import("../src/middleware/errorHandler.js");
const { validate } = await import("../src/middleware/validate.js");
const { conflict } = await import("../src/lib/errors.js");
const { logger } = await import("../src/lib/logger.js");

function miniApp(...handlers) {
  const mini = express();
  mini.use(express.json());
  mini.post("/test", ...handlers);
  mini.use(errorHandler);
  return mini;
}

describe("error format", () => {
  it("unknown route → 404 NOT_FOUND", async () => {
    const res = await request(app).get("/api/nope");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: "NOT_FOUND", message: "Route GET /api/nope not found" } });
  });

  it("malformed JSON → 400 VALIDATION_ERROR", async () => {
    const res = await request(app).post("/api/me").set("Content-Type", "application/json").send("{bad");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("AppError keeps its status, code, and details", async () => {
    const res = await request(
      miniApp(() => {
        throw conflict("Already applied", { vacancyId: "v1" });
      }),
    ).post("/test");
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: { code: "CONFLICT", message: "Already applied", details: { vacancyId: "v1" } } });
  });

  it("unexpected error → 500 INTERNAL without internals", async () => {
    const res = await request(
      miniApp(async () => {
        throw new Error("secret internals");
      }),
    ).post("/test");
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: "INTERNAL", message: "Something went wrong. Please try again." } });
  });
});

// Item 87: a lost or slow network is a 503 with the owner's text, never a raw 500 (and never a 401).
describe("connection problems → 503 CONNECTION", () => {
  const PLAIN = { error: { code: "CONNECTION", message: "Connection problem. Please try again." } };
  const fail = (error) =>
    request(
      miniApp(async () => {
        throw error;
      }),
    ).post("/test");

  it.each([
    ["a dropped pg connection", Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006" })],
    ["a query timeout", new Error("Query read timeout")],
    ["a connect timeout", new Error("timeout exceeded when trying to connect")],
    ["ECONNRESET", Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" })],
    ["the pooler full (53300)", Object.assign(new Error("sorry, too many clients already"), { code: "53300" })],
    ["the pooler full (its message)", new Error("(EMAXCONN) max client connections reached, limit: 15")],
  ])("%s → 503 'Connection problem. Please try again.'", async (_label, error) => {
    const res = await fail(error);
    expect(res.status).toBe(503);
    expect(res.body).toEqual(PLAIN);
  });

  it("a write whose answer was lost (commitUnknown) → 503 'check if it was saved'", async () => {
    const res = await fail(Object.assign(new Error("Connection terminated unexpectedly"), { code: "08006", commitUnknown: true }));
    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: { code: "CONNECTION", message: "Connection problem. Please check if it was saved before trying again." },
    });
  });

  it("logged with name, code and commitUnknown only (no message, detail or SQL values)", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    await fail(Object.assign(new Error("Connection terminated unexpectedly for ana@example.com"), { code: "08006", detail: "Key (email)=(x)" }));
    expect(warn).toHaveBeenCalledWith({ name: "Error", code: "08006", commitUnknown: false }, "connection problem");
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/ana@example|Key \(email\)/);
    warn.mockRestore();
  });

  it("a browser that cancelled its own request keeps today's answer (the generic 500), not 503", async () => {
    const res = await fail(Object.assign(new Error("request aborted"), { code: "ECONNABORTED", type: "request.aborted" }));
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe("INTERNAL");
  });
});

describe("validate", () => {
  const schema = { body: z.object({ name: z.string().min(1), slots: z.coerce.number().int().positive() }) };
  const echo = (req, res) => res.json({ data: req.body });

  it("returns field details for invalid input", async () => {
    const res = await request(miniApp(validate(schema), echo)).post("/test").send({ name: "", slots: 0 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.map((d) => d.path).sort()).toEqual(["name", "slots"]);
  });

  it("replaces req.body with the parsed value", async () => {
    const res = await request(miniApp(validate(schema), echo)).post("/test").send({ name: "Cashier", slots: "2" });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ name: "Cashier", slots: 2 });
  });
});
