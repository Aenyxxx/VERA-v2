// Decision 58 (Q35): the board's move table is an ALLOWLIST of existing HR actions, not a mirror of the status machine.
// Checked against the real code: every action names a route that exists in apps/api (its router file and mount in
// routes.js); every (status → status) it allows is allowed by apps/api/src/domain/statusMachine.js (imported
// read-only); every status-machine move from an endorsement stage that it does not offer is listed below, so any change
// to MOVES there fails here and needs a review; plus each refusal reason.
// Item 85 (owner): the board is the endorsement page's only view; FORWARD only (every status × every target: an
// allowed move always goes to a later column) and every allowed move opens a confirmation (no Undo window).
import { readFileSync } from "node:fs";
import path from "node:path";

import { APPLICATION_STATUS as A, BOARD_COLUMN as C, BOARD_COLUMNS, boardColumnOf } from "@vera/shared";
import { describe, expect, it } from "vitest";

import { ALLOWED, canTransition } from "../../../../api/src/domain/statusMachine.js";

import {
  actionsFor,
  allowedTargets,
  BOARD_ACTIONS,
  closingActionsFor,
  confirmQuestion,
  confirmSentence,
  lockedReason,
  moveTargets,
  NO_MOVE_BACK,
  REASONS,
  resolveMove,
  targetLabel,
  targetOf,
} from "./moves";

const API_SRC = path.join(import.meta.dirname, "../../../../api/src");
const read = (file) => readFileSync(file, "utf8");
const ACTIONS = Object.entries(BOARD_ACTIONS).map(([id, action]) => ({ id, ...action }));
const ORDER = BOARD_COLUMNS.map((c) => c.id);

/** A card as the API sends it on this board: endorsed (it has its endorsement item). */
const ready = (status, extra = {}) => ({ applicationId: "a1", applicantName: "Ana Reyes", status, itemId: "item1", ...extra });
const move = (status, target, extra) => resolveMove(ready(status, extra), target);
const TARGETS = [...BOARD_COLUMNS.map((c) => c.id), ...ACTIONS.filter((a) => a.toColumn === C.CLOSED).map(targetOf)];
/** The statuses whose cards can move on this board (Endorsed / Final interview … For orientation). */
const MOVABLE = [A.ENDORSED, A.FINAL_INTERVIEW_SCHEDULED, A.FOR_TRAINING, A.FOR_REQUIREMENTS, A.FOR_ORIENTATION, A.FOR_HIRING];

// The status-machine moves from an endorsement stage that the board never offers: the final interview time (the card's
// Details → Schedule final interview), the fill close-out (standby) and account deactivation (archived; Remove at the
// final interview is the one archived move the board offers).
const NOT_ON_THE_BOARD = [
  "endorsed→final_interview_scheduled", "endorsed→standby", "endorsed→archived",
  "final_interview_scheduled→standby",
  "for_training→standby", "for_training→archived",
  "for_requirements→standby", "for_requirements→archived",
  "for_orientation→standby", "for_orientation→archived",
  "for_hiring→standby", "for_hiring→archived",
].sort();

describe("the allowlist against the real code", () => {
  const routesJs = read(path.join(API_SRC, "routes.js"));

  it.each(ACTIONS)("$id: its route exists in apps/api and is mounted where `api` says", (action) => {
    const { module, router, mount, method, path: routePath } = action.route;
    const file = read(path.join(API_SRC, `modules/${module}/${module}.routes.js`));
    expect(file).toMatch(new RegExp(`${router}\\.${method}\\(\\s*"${routePath.replace(/[/:.-]/g, "\\$&")}"`));
    expect(routesJs).toContain(mount ? `admin.use("${mount}", ${router});` : `admin.use(${router});`);
    expect(routesJs).toContain('routes.use("/admin", admin);');
    expect(action.api).toBe(`${method.toUpperCase()} /admin${mount}${routePath}`);
  });

  it("item 85: only the endorsement-item actions are left (the earlier stages' actions are gone)", () => {
    expect(ACTIONS.map((a) => a.id)).toEqual(["proceed", "trainingPassed", "forOrientation", "deploy", "notHired", "removeFromEndorsement", "trainingFailed"]);
    for (const action of ACTIONS) expect(action.route.module).toBe("endorsements");
    for (const action of ACTIONS) for (const from of action.from) expect(MOVABLE).toContain(from);
  });

  it("no allowed pair is forbidden by the status machine", () => {
    for (const action of ACTIONS) {
      for (const from of action.from) for (const to of action.to) expect(canTransition(from, to), `${action.id}: ${from}→${to}`).toBe(true);
    }
  });

  it("every status-machine move from an endorsement stage the allowlist does not offer is listed (a change to MOVES fails here)", () => {
    const offered = new Set(ACTIONS.flatMap((a) => a.from.flatMap((from) => a.to.map((to) => `${from}→${to}`))));
    const notOffered = MOVABLE.flatMap((from) => ALLOWED[from].map((to) => `${from}→${to}`))
      .filter((pair) => !offered.has(pair))
      .sort();
    expect(notOffered).toEqual(NOT_ON_THE_BOARD);
    // the later stages have no moves at all: Deployed is final, Closed is closed
    for (const status of [A.HIRED, ...BOARD_COLUMNS.find((c) => c.id === C.CLOSED).statuses]) expect(ALLOWED[status]).toEqual([]);
  });

  it("item 85: every status × every target: an allowed drop is a confirmation, FORWARD only, and allowed by the status machine", () => {
    for (const status of Object.values(A)) {
      for (const target of TARGETS) {
        const result = move(status, target);
        expect(["confirm", "refused", "none"]).toContain(result.type);
        if (result.type !== "confirm") continue;
        const [toColumn] = target.split(":");
        expect(ORDER.indexOf(toColumn), `${status} → ${target}`).toBeGreaterThan(ORDER.indexOf(boardColumnOf(status)));
        for (const to of result.action.to) {
          expect(canTransition(status, to), `${status} → ${target}`).toBe(true);
          expect(NOT_ON_THE_BOARD).not.toContain(`${status}→${to}`);
        }
      }
    }
  });

  it("item 85: every drop on an earlier column is refused as backward, even where the status machine would allow it", () => {
    for (const status of MOVABLE) {
      const from = ORDER.indexOf(boardColumnOf(status));
      for (const column of ORDER.slice(0, from)) expect(move(status, column), `${status} → ${column}`).toEqual({ type: "refused", reason: REASONS.backward });
    }
    expect(canTransition(A.SHORTLISTED, A.WAITING_POOL)).toBe(true); // the status machine's own backward move (the refresh)
    expect(move(A.FOR_ORIENTATION, C.ENDORSED)).toEqual({ type: "refused", reason: REASONS.backward });
  });
});

describe("allowed moves", () => {
  it.each([
    [A.FINAL_INTERVIEW_SCHEDULED, C.TRAINING, "proceed"],
    [A.FOR_TRAINING, C.REQUIREMENTS, "trainingPassed"],
    [A.FOR_REQUIREMENTS, C.ORIENTATION, "forOrientation"],
    [A.FOR_ORIENTATION, C.DEPLOYED, "deploy"],
    [A.FOR_HIRING, C.DEPLOYED, "deploy"],
    [A.ENDORSED, "closed:notHired", "notHired"],
    [A.FINAL_INTERVIEW_SCHEDULED, "closed:notHired", "notHired"],
    [A.FINAL_INTERVIEW_SCHEDULED, "closed:removeFromEndorsement", "removeFromEndorsement"],
    [A.FOR_TRAINING, "closed:trainingFailed", "trainingFailed"],
    [A.FOR_TRAINING, "closed:notHired", "notHired"],
    [A.FOR_REQUIREMENTS, "closed:notHired", "notHired"],
    [A.FOR_ORIENTATION, "closed:notHired", "notHired"],
    [A.FOR_HIRING, "closed:notHired", "notHired"],
  ])("%s → %s = %s (a confirmation)", (status, target, id) => {
    expect(move(status, target)).toEqual({ type: "confirm", action: expect.objectContaining({ id }) });
  });

  it("a Closed column drop with one closing action uses it; with two it asks for a zone", () => {
    expect(move(A.FOR_REQUIREMENTS, C.CLOSED).action.id).toBe("notHired");
    expect(move(A.FINAL_INTERVIEW_SCHEDULED, C.CLOSED)).toEqual({ type: "refused", reason: REASONS.chooseZone });
  });

  it("closing actions per card (the drop zones shown while it is dragged)", () => {
    const ids = (status) => closingActionsFor(ready(status)).map((a) => a.id);
    expect(ids(A.ENDORSED)).toEqual(["notHired"]);
    expect(ids(A.FINAL_INTERVIEW_SCHEDULED)).toEqual(["notHired", "removeFromEndorsement"]);
    expect(ids(A.FOR_TRAINING)).toEqual(["notHired", "trainingFailed"]);
    expect(ids(A.FOR_ORIENTATION)).toEqual(["notHired"]);
    expect(ids(A.HIRED)).toEqual([]);
  });

  it("item 85: the confirmation sentence names the applicant, both stages and that it cannot go back", () => {
    const ana = ready(A.FINAL_INTERVIEW_SCHEDULED);
    expect(NO_MOVE_BACK).toBe("This can't be moved back on the board.");
    expect(confirmQuestion(ana, C.TRAINING)).toBe("Move Ana Reyes from Endorsed / Final interview to For training?");
    expect(confirmSentence(ana, C.TRAINING)).toBe("Move Ana Reyes from Endorsed / Final interview to For training? This can't be moved back on the board.");
    expect(confirmSentence(ready(A.FOR_TRAINING), "closed:trainingFailed")).toBe(
      "Move Ana Reyes from For training to Closed: Training failed? This can't be moved back on the board.",
    );
    expect(confirmSentence(ready(A.FOR_HIRING), C.DEPLOYED)).toBe("Move Ana Reyes from For orientation to Deployed? This can't be moved back on the board.");
    expect(targetLabel("closed:removeFromEndorsement")).toBe("Closed: Remove from endorsement");
  });
});

describe("refused moves and their reasons", () => {
  const refused = (reason) => ({ type: "refused", reason });

  it("the same column does nothing", () => {
    expect(move(A.FOR_TRAINING, C.TRAINING)).toEqual({ type: "none" });
    expect(move(A.ENDORSED, C.ENDORSED)).toEqual({ type: "none" });
  });

  it("locked cards: Deployed, Closed (no handle, no Move to)", () => {
    expect(move(A.HIRED, C.CLOSED)).toEqual(refused(REASONS.deployed));
    expect(lockedReason(ready(A.HIRED))).toBe(REASONS.deployed);
    for (const status of BOARD_COLUMNS.find((c) => c.id === C.CLOSED).statuses) {
      expect(move(status, C.DEPLOYED)).toEqual(refused(REASONS.closed));
      expect(lockedReason(ready(status))).toBe(REASONS.closed);
    }
    expect(lockedReason(ready("nonsense"))).toBe(REASONS.closed);
    for (const status of MOVABLE) expect(lockedReason(ready(status))).toBeNull();
  });

  it("not allowed forward: skipping a stage, Deployed before For orientation", () => {
    expect(move(A.FINAL_INTERVIEW_SCHEDULED, C.REQUIREMENTS)).toEqual(refused("One stage at a time. Next: Proceed."));
    expect(move(A.FINAL_INTERVIEW_SCHEDULED, C.DEPLOYED)).toEqual(refused("One stage at a time. Next: Proceed."));
    expect(move(A.FOR_TRAINING, C.DEPLOYED)).toEqual(refused("One stage at a time. Next: Training passed."));
    expect(move(A.FOR_REQUIREMENTS, C.DEPLOYED)).toEqual(refused("One stage at a time. Next: For orientation."));
  });

  it("the old endorsed row: the final interview first (Details on the card)", () => {
    expect(REASONS.scheduleFinalFirst).toBe("Schedule the final interview first (Details on the card).");
    expect(move(A.ENDORSED, C.TRAINING)).toEqual(refused(REASONS.scheduleFinalFirst));
    expect(move(A.ENDORSED, C.ORIENTATION)).toEqual(refused(REASONS.scheduleFinalFirst));
  });

  it("a zone of another card's action is refused", () => {
    expect(move(A.FOR_REQUIREMENTS, "closed:trainingFailed")).toEqual(refused(REASONS.chooseZone));
    expect(move(A.ENDORSED, "closed:removeFromEndorsement")).toEqual(refused(REASONS.chooseZone));
  });

  it("every action needs the card's endorsement item", () => {
    for (const action of ACTIONS) {
      for (const status of action.from) expect(move(status, targetOf(action), { itemId: null }), `${action.id} from ${status}`).toEqual(refused(REASONS.noItem));
    }
  });
});

describe("Move to… choices and the allowed targets (phones, the card button, the dimmed columns)", () => {
  it("lists only the moves allowed now, with their targets (all forward)", () => {
    expect(moveTargets(ready(A.FINAL_INTERVIEW_SCHEDULED)).targets.map((t) => [t.action.id, t.target, t.result.type])).toEqual([
      ["proceed", C.TRAINING, "confirm"],
      ["notHired", "closed:notHired", "confirm"],
      ["removeFromEndorsement", "closed:removeFromEndorsement", "confirm"],
    ]);
    expect(moveTargets(ready(A.FOR_ORIENTATION)).targets.map((t) => t.action.id)).toEqual(["deploy", "notHired"]);
    expect(moveTargets(ready(A.ENDORSED)).targets.map((t) => t.action.id)).toEqual(["notHired"]);
  });

  it("no choice → the reason", () => {
    expect(moveTargets(ready(A.HIRED))).toEqual({ targets: [], reason: REASONS.deployed });
    expect(moveTargets(ready(A.NOT_HIRED))).toEqual({ targets: [], reason: REASONS.closed });
    expect(moveTargets(ready(A.FINAL_INTERVIEW_SCHEDULED, { itemId: null }))).toEqual({ targets: [], reason: REASONS.noItem });
  });

  it("item 85: allowedTargets = the Move to targets; every one is a later column", () => {
    expect([...allowedTargets(ready(A.FINAL_INTERVIEW_SCHEDULED))]).toEqual([C.TRAINING, "closed:notHired", "closed:removeFromEndorsement"]);
    expect([...allowedTargets(ready(A.FOR_TRAINING))]).toEqual([C.REQUIREMENTS, "closed:notHired", "closed:trainingFailed"]);
    expect([...allowedTargets(ready(A.HIRED))]).toEqual([]);
    for (const status of Object.values(A)) {
      const { targets } = moveTargets(ready(status));
      const own = actionsFor(ready(status)).map((a) => a.id);
      for (const t of targets) {
        expect(own).toContain(t.action.id);
        expect(TARGETS).toContain(t.target);
        expect(ORDER.indexOf(t.target.split(":")[0])).toBeGreaterThan(ORDER.indexOf(boardColumnOf(status)));
      }
    }
  });
});
