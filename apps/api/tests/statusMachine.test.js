// Application state machine (docs/APP_FLOW.md §5.1, CLAUDE.md rule 1).
import { APPLICATION_OUTCOME, APPLICATION_STATUS as A, WITH_CLIENT_STATUSES } from "@vera/shared";
import { describe, expect, it, vi } from "vitest";

import {
  ALLOWED,
  assertInitial,
  assertTransition,
  canTransition,
  INITIAL_STATUSES,
  transition,
} from "../src/domain/statusMachine.js";

describe("statusMachine", () => {
  it("starts every application with prescreen and matching (BR-20): only the three apply-time statuses", () => {
    expect([...INITIAL_STATUSES]).toEqual([A.PRESCREEN_FAILED, A.BELOW_THRESHOLD, A.WAITING_POOL]);
    for (const s of [A.PASSED, A.DID_NOT_PASS, A.SHORTLISTED, A.HIRED]) {
      expect(() => assertInitial(s)).toThrow(expect.objectContaining({ status: 409, code: "BUSINESS_RULE" }));
    }
  });

  it("an accepted rematch offer (source rematch, BR-23) starts at for_endorsement, and only there", () => {
    expect(assertInitial(A.FOR_ENDORSEMENT, "rematch")).toBe(undefined);
    for (const s of [...INITIAL_STATUSES, A.PASSED, A.ENDORSED, A.SHORTLISTED]) {
      expect(() => assertInitial(s, "rematch")).toThrow(expect.objectContaining({ status: 409, code: "BUSINESS_RULE" }));
    }
    // a direct application can never start at for_endorsement
    expect(() => assertInitial(A.FOR_ENDORSEMENT)).toThrow(expect.objectContaining({ status: 409 }));
    expect(() => assertInitial(A.FOR_ENDORSEMENT, "direct")).toThrow(expect.objectContaining({ status: 409 }));
    expect(assertInitial(A.WAITING_POOL, "direct")).toBe(undefined);
  });

  it("has the shortlist moves: waiting_pool → shortlisted and shortlisted → waiting_pool (displaced)", () => {
    expect(canTransition(A.WAITING_POOL, A.SHORTLISTED)).toBe(true);
    expect(canTransition(A.SHORTLISTED, A.WAITING_POOL)).toBe(true);
  });

  it("follows the documented pipeline", () => {
    expect(canTransition(A.SHORTLISTED, A.INTERVIEW_CONFIRMED)).toBe(true); // decision 37: HR schedules, set at once
    expect(canTransition(A.INTERVIEW_CONFIRMED, A.PASSED)).toBe(true);
    expect(canTransition(A.PASSED, A.ENDORSED)).toBe(true); // decision 39-3: Notify endorses at once
    expect(canTransition(A.PASSED, A.FOR_ENDORSEMENT)).toBe(false); // no longer a Notify step
    expect(canTransition(A.FOR_ENDORSEMENT, A.ENDORSED)).toBe(true); // an accepted rematch offer, through Notify
    expect(canTransition(A.ENDORSED, A.FINAL_INTERVIEW_SCHEDULED)).toBe(true); // decision 14 (same Notify transaction)
    // decision 37C: the fixed client-outcome order, Deployed = hired
    expect(canTransition(A.FINAL_INTERVIEW_SCHEDULED, A.FOR_TRAINING)).toBe(true);
    expect(canTransition(A.FOR_TRAINING, A.FOR_REQUIREMENTS)).toBe(true);
    expect(canTransition(A.FOR_REQUIREMENTS, A.FOR_ORIENTATION)).toBe(true);
    expect(canTransition(A.FOR_ORIENTATION, A.HIRED)).toBe(true);
    expect(canTransition(A.FOR_TRAINING, A.TRAINING_FAILED)).toBe(true);
  });

  it("decision 37C: one stage at a time, training failed only at for_training, not hired at every stage, nothing after Deployed", () => {
    // decision 39-3: HR Remove at the final interview → archived (neutral)
    expect(ALLOWED[A.FINAL_INTERVIEW_SCHEDULED]).toEqual([A.FOR_TRAINING, A.NOT_HIRED, A.STANDBY, A.ARCHIVED]);
    // decision 39-4: every ongoing status may also → archived (account deactivated)
    expect(ALLOWED[A.FOR_TRAINING]).toEqual([A.FOR_REQUIREMENTS, A.TRAINING_FAILED, A.NOT_HIRED, A.STANDBY, A.ARCHIVED]);
    expect(ALLOWED[A.FOR_REQUIREMENTS]).toEqual([A.FOR_ORIENTATION, A.NOT_HIRED, A.STANDBY, A.ARCHIVED]);
    expect(ALLOWED[A.FOR_ORIENTATION]).toEqual([A.HIRED, A.NOT_HIRED, A.STANDBY, A.ARCHIVED]);
    expect(Object.values(A).filter((s) => canTransition(s, A.TRAINING_FAILED))).toEqual([A.FOR_TRAINING]);
    expect(Object.values(A).filter((s) => canTransition(s, A.HIRED)).sort()).toEqual([A.FOR_HIRING, A.FOR_ORIENTATION].sort());
    // no skipping
    for (const [from, to] of [
      [A.FINAL_INTERVIEW_SCHEDULED, A.FOR_REQUIREMENTS],
      [A.FINAL_INTERVIEW_SCHEDULED, A.HIRED],
      [A.FOR_TRAINING, A.FOR_ORIENTATION],
      [A.FOR_TRAINING, A.HIRED],
      [A.FOR_REQUIREMENTS, A.HIRED],
      [A.FINAL_INTERVIEW_SCHEDULED, A.FOR_HIRING], // for_hiring is never entered again (old rows only)
    ]) {
      expect(canTransition(from, to)).toBe(false);
    }
    for (const s of Object.values(A)) expect(canTransition(s, A.FOR_HIRING)).toBe(false);
    expect(ALLOWED[A.HIRED]).toEqual([]);
  });

  it("decision 37: no applicant confirmation; interview_scheduled is never entered again (old rows only)", () => {
    expect(ALLOWED[A.SHORTLISTED]).toEqual([A.WAITING_POOL, A.BELOW_THRESHOLD, A.DROPPED, A.INTERVIEW_CONFIRMED, A.PASSED, A.DID_NOT_PASS, A.NOT_SELECTED, A.ARCHIVED]);
    expect(ALLOWED[A.INTERVIEW_CONFIRMED]).toEqual([A.DROPPED, A.PASSED, A.DID_NOT_PASS, A.NOT_SELECTED, A.ARCHIVED]);
    // old rows: an approved reschedule sets them (→ interview_confirmed); no-show and close-out still work
    expect(ALLOWED[A.INTERVIEW_SCHEDULED]).toEqual([A.INTERVIEW_CONFIRMED, A.DROPPED, A.NOT_SELECTED, A.ARCHIVED]);
    for (const s of Object.values(A)) expect(canTransition(s, A.INTERVIEW_SCHEDULED)).toBe(false);
  });

  it("decisions 14/15 + 37C: not hired at every step with the client; an old for_hiring row keeps its exits; no skipping", () => {
    expect(canTransition(A.ENDORSED, A.HIRED)).toBe(false);
    expect(canTransition(A.FINAL_INTERVIEW_SCHEDULED, A.HIRED)).toBe(false);
    expect(canTransition(A.ENDORSED, A.FOR_HIRING)).toBe(false);
    expect(canTransition(A.ENDORSED, A.FOR_TRAINING)).toBe(false);
    for (const s of WITH_CLIENT_STATUSES) expect(canTransition(s, A.NOT_HIRED)).toBe(true);
    expect(Object.values(A).filter((s) => canTransition(s, A.NOT_HIRED)).sort()).toEqual([...WITH_CLIENT_STATUSES].sort());
    expect(ALLOWED[A.FOR_HIRING]).toEqual([A.HIRED, A.NOT_HIRED, A.STANDBY, A.ARCHIVED]);
    // decision 32: Create endorsement goes through endorsed (two history rows); the shortcut stays refused
    expect(canTransition(A.FOR_ENDORSEMENT, A.FINAL_INTERVIEW_SCHEDULED)).toBe(false);
    expect(ALLOWED[A.FOR_ENDORSEMENT]).toEqual([A.ENDORSED, A.STANDBY, A.ARCHIVED]);
    expect(() => assertTransition(A.ENDORSED, A.HIRED)).toThrow(expect.objectContaining({ status: 409, code: "BUSINESS_RULE" }));
  });

  it("decision 37B / 39-3: no applicant confirmation; Notify endorses passed at once; no move into for_endorsement", () => {
    expect(ALLOWED[A.PASSED]).toEqual([A.ENDORSED, A.STANDBY, A.ARCHIVED]);
    for (const s of Object.values(A)) expect(canTransition(s, A.PASSED_AWAITING_CONFIRMATION)).toBe(false);
    // old rows: only the close-out (and, decision 39-4, a deactivation) moves them; no confirm or decline any more
    expect(ALLOWED[A.PASSED_AWAITING_CONFIRMATION]).toEqual([A.STANDBY, A.ARCHIVED]);
    // for_endorsement is entered only by an accepted rematch offer (assertInitial), never by a move
    expect(Object.values(A).filter((s) => canTransition(s, A.FOR_ENDORSEMENT))).toEqual([]);
  });

  it("decision 39-4: archived (neutral) is reachable from exactly the ongoing statuses; hired (Deployed) and every final status are not", () => {
    // Remove at the final interview (39-3), older for_endorsement removals (37B) and the account deactivation (39-4)
    expect(Object.values(A).filter((s) => canTransition(s, A.ARCHIVED)).sort()).toEqual([...APPLICATION_OUTCOME.ONGOING].sort());
    expect(canTransition(A.HIRED, A.ARCHIVED)).toBe(false);
    for (const s of [...APPLICATION_OUTCOME.FAILED, ...APPLICATION_OUTCOME.NEUTRAL]) expect(canTransition(s, A.ARCHIVED)).toBe(false);
    expect(APPLICATION_OUTCOME.NEUTRAL).toContain(A.ARCHIVED); // neutral: no company block (BR-19)
  });

  it("rejects moves that are not documented", () => {
    expect(canTransition(A.WAITING_POOL, A.INTERVIEW_SCHEDULED)).toBe(false);
    expect(canTransition(A.PRESCREEN_FAILED, A.WAITING_POOL)).toBe(false);
    expect(canTransition(A.BELOW_THRESHOLD, A.SHORTLISTED)).toBe(false);
    expect(() => assertTransition(A.HIRED, A.WAITING_POOL)).toThrow(
      expect.objectContaining({ status: 409, code: "BUSINESS_RULE" }),
    );
  });

  it("never terminates: one ongoing application per applicant leaves nothing to terminate (BR-17)", () => {
    for (const s of Object.values(A)) expect(canTransition(s, A.TERMINATED)).toBe(false);
    expect(Object.keys(ALLOWED)).toHaveLength(Object.values(A).length);
  });

  it("closes out a filled or archived vacancy (BR-22): waiting, shortlisted, interview → not_selected; passed → standby", () => {
    for (const s of [A.WAITING_POOL, A.SHORTLISTED, A.INTERVIEW_SCHEDULED, A.INTERVIEW_CONFIRMED]) {
      expect(canTransition(s, A.NOT_SELECTED)).toBe(true);
    }
    expect(canTransition(A.PASSED, A.STANDBY)).toBe(true);
    expect(canTransition(A.PASSED, A.NOT_SELECTED)).toBe(false);
  });

  it("close-out also moves passed applicants who were notified or confirmed to standby; endorsed only at fill (S15/S16, decided Oct 10)", () => {
    expect(canTransition(A.PASSED_AWAITING_CONFIRMATION, A.STANDBY)).toBe(true);
    expect(canTransition(A.FOR_ENDORSEMENT, A.STANDBY)).toBe(true);
    // the client's final interview or decline (Phase 2); standby only when the vacancy fills first (S16; archive refuses)
    expect(ALLOWED[A.ENDORSED]).toEqual([A.FINAL_INTERVIEW_SCHEDULED, A.NOT_HIRED, A.STANDBY, A.ARCHIVED]); // 39-4
    expect(ALLOWED[A.PASSED_AWAITING_CONFIRMATION]).toEqual([A.STANDBY, A.ARCHIVED]); // old rows only (decision 37B; 39-4)
    expect(ALLOWED[A.FOR_ENDORSEMENT]).toEqual([A.ENDORSED, A.STANDBY, A.ARCHIVED]);
  });

  it("final statuses never move again, hired (Deployed) included (decision 37C)", () => {
    for (const s of [...APPLICATION_OUTCOME.FAILED, ...APPLICATION_OUTCOME.NEUTRAL, ...APPLICATION_OUTCOME.HIRED]) expect(ALLOWED[s]).toEqual([]);
  });

  it("transition updates only when the status is still the one read", async () => {
    const client = { query: vi.fn().mockResolvedValue({ rowCount: 1 }) };
    await transition(client, { applicationId: "app-1", status: A.WAITING_POOL }, A.SHORTLISTED, "shortlist refresh");
    const [sql, params] = client.query.mock.calls[0];
    expect(sql).toMatch(/where application_id = \$1 and status = \$2/);
    expect(params).toEqual(["app-1", A.WAITING_POOL, A.SHORTLISTED, "shortlist refresh"]);
  });

  it("transition reports a stale read as 409 CONFLICT", async () => {
    const client = { query: vi.fn().mockResolvedValue({ rowCount: 0 }) };
    await expect(
      transition(client, { applicationId: "app-1", status: A.WAITING_POOL }, A.SHORTLISTED),
    ).rejects.toMatchObject({ status: 409, code: "CONFLICT" });
  });

  it("transition never writes an illegal move", async () => {
    const client = { query: vi.fn() };
    await expect(transition(client, { applicationId: "a", status: A.HIRED }, A.SHORTLISTED)).rejects.toMatchObject({
      code: "BUSINESS_RULE",
    });
    expect(client.query).not.toHaveBeenCalled();
  });
});

describe("decision 44 (A1): a recompute before the interview", () => {
  it("waiting_pool and shortlisted may go below the threshold; nothing after the interview may", () => {
    expect(canTransition(A.WAITING_POOL, A.BELOW_THRESHOLD)).toBe(true);
    expect(canTransition(A.SHORTLISTED, A.BELOW_THRESHOLD)).toBe(true);
    for (const from of [A.INTERVIEW_CONFIRMED, A.INTERVIEW_SCHEDULED, A.PASSED, A.BELOW_THRESHOLD]) {
      expect(canTransition(from, A.BELOW_THRESHOLD)).toBe(false);
    }
  });
});
