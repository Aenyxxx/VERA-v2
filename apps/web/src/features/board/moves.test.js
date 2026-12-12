// Decision 58 (Q35): the board's move table is an ALLOWLIST of existing HR actions, not a mirror of the status machine.
// Checked against the real code: every action names a route that exists in apps/api (its router file and mount in
// routes.js) and a page that exists in app/routes.jsx; every (status → status) it allows is allowed by
// apps/api/src/domain/statusMachine.js (imported read-only); every status-machine move it does not offer is listed
// below as system-only, so any change to MOVES fails here and needs a review; plus each refusal reason and guard.
import { readFileSync } from "node:fs";
import path from "node:path";

import { APPLICATION_STATUS as A, BOARD_COLUMN as C, BOARD_COLUMNS, boardColumnOf, INTERVIEW_STATUS as I } from "@vera/shared";
import { describe, expect, it } from "vitest";

import { ALLOWED, canTransition } from "../../../../api/src/domain/statusMachine.js";

import { actionsFor, apiPath, BOARD_ACTIONS, closingActionsFor, lockedReason, moveTargets, pagePath, REASONS, resolveMove, targetOf, UNDO_MS } from "./moves";

const API_SRC = path.join(import.meta.dirname, "../../../../api/src");
const WEB_SRC = path.join(import.meta.dirname, "../..");
const read = (file) => readFileSync(file, "utf8");
const ACTIONS = Object.entries(BOARD_ACTIONS).map(([id, action]) => ({ id, ...action }));
const NOW = new Date("2026-12-06T04:00:00.000Z");
const PAST = "2026-12-06T01:00:00.000Z";
const FUTURE = "2026-12-07T01:00:00.000Z";
const OPEN = { status: "open" };

/** Statuses whose card carries an endorsement item (as the API sends them: only after Notify). */
const HAS_ITEM = [A.ENDORSED, A.FINAL_INTERVIEW_SCHEDULED, A.FOR_TRAINING, A.FOR_REQUIREMENTS, A.FOR_ORIENTATION, A.FOR_HIRING, A.HIRED, A.NOT_HIRED, A.TRAINING_FAILED];

/** A card that passes every guard of its status (verified, interview started, endorsement item only where one exists). */
function ready(status, extra = {}) {
  return {
    applicationId: "a1",
    status,
    nextStep: status === A.SHORTLISTED ? "schedule_interview" : null,
    interview: [A.INTERVIEW_CONFIRMED, A.INTERVIEW_SCHEDULED].includes(status)
      ? { interviewId: "i1", status: status === A.INTERVIEW_CONFIRMED ? I.CONFIRMED : I.PENDING_CONFIRMATION, scheduledAt: PAST, confirmDueAt: PAST }
      : null,
    itemId: HAS_ITEM.includes(status) ? "item1" : null,
    ...extra,
  };
}
const move = (status, target, extra, vacancy = OPEN) => resolveMove(ready(status, extra), target, { vacancy, now: NOW });
const TARGETS = [...BOARD_COLUMNS.map((c) => c.id), ...ACTIONS.filter((a) => a.toColumn === C.CLOSED).map(targetOf)];

// The status-machine moves the board never offers (Q35): the automatic shortlist and its refresh, a recompute below
// the threshold (decision 44), the close-out (not_selected / standby), account deactivation (archived), reschedule
// approval and the final interview time (their own pages), and the old confirmation rows.
const SYSTEM_ONLY = [
  "waiting_pool→shortlisted", "waiting_pool→not_selected", "waiting_pool→archived", "waiting_pool→below_threshold",
  "shortlisted→waiting_pool", "shortlisted→below_threshold", "shortlisted→not_selected", "shortlisted→archived",
  "interview_scheduled→interview_confirmed", "interview_scheduled→not_selected", "interview_scheduled→archived",
  "interview_confirmed→not_selected", "interview_confirmed→archived",
  "passed→standby", "passed→archived",
  "passed_awaiting_confirmation→standby", "passed_awaiting_confirmation→archived",
  "for_endorsement→standby", "for_endorsement→archived",
  "endorsed→final_interview_scheduled", "endorsed→standby", "endorsed→archived",
  "final_interview_scheduled→standby",
  "for_training→standby", "for_training→archived",
  "for_requirements→standby", "for_requirements→archived",
  "for_orientation→standby", "for_orientation→archived",
  "for_hiring→standby", "for_hiring→archived",
].sort();

describe("the allowlist against the real code", () => {
  const routesJs = read(path.join(API_SRC, "routes.js"));
  const webRoutes = read(path.join(WEB_SRC, "app/routes.jsx"));

  it.each(ACTIONS)("$id: its route exists in apps/api and is mounted where `api` says", (action) => {
    const { module, router, mount, method, path: routePath } = action.route;
    const file = read(path.join(API_SRC, `modules/${module}/${module}.routes.js`));
    expect(file).toMatch(new RegExp(`${router}\\.${method}\\(\\s*"${routePath.replace(/[/:.-]/g, "\\$&")}"`));
    expect(routesJs).toContain(mount ? `admin.use("${mount}", ${router});` : `admin.use(${router});`);
    expect(routesJs).toContain('routes.use("/admin", admin);');
    expect(action.api).toBe(`${method.toUpperCase()} /admin${mount}${routePath}`);
  });

  it("every page action opens a page that exists in app/routes.jsx", () => {
    const pages = ACTIONS.filter((a) => a.kind === "page");
    expect(pages.map((a) => a.id)).toEqual(["scheduleInterview", "reuseRatings", "evaluate"]);
    for (const action of pages) expect(webRoutes).toContain(`path: "${action.page}"`);
    expect(webRoutes).toContain('path: "/admin/board"'); // decision 71: now the redirect to the board's page
    expect(webRoutes).toContain('path: "/admin/endorsements"');
  });

  it("no allowed pair is forbidden by the status machine", () => {
    for (const action of ACTIONS) {
      for (const from of action.from) for (const to of action.to) expect(canTransition(from, to), `${action.id}: ${from}→${to}`).toBe(true);
    }
  });

  it("every status-machine move the allowlist does not offer is system-only (exact list: a change to MOVES fails here)", () => {
    const offered = new Set(ACTIONS.flatMap((a) => a.from.flatMap((from) => a.to.map((to) => `${from}→${to}`))));
    offered.add("passed→endorsed"); // Notify: endorsed then final_interview_scheduled in one transaction
    const notOffered = Object.entries(ALLOWED)
      .flatMap(([from, tos]) => tos.map((to) => `${from}→${to}`))
      .filter((pair) => !offered.has(pair))
      .sort();
    expect(notOffered).toEqual(SYSTEM_ONLY);
  });

  it("no drop anywhere produces a system-only move or a move the status machine forbids (every status × every target)", () => {
    for (const status of Object.values(A)) {
      for (const target of TARGETS) {
        const result = move(status, target);
        expect(["simple", "dialog", "page", "refused", "none"]).toContain(result.type);
        if (["simple", "dialog", "page"].includes(result.type)) {
          for (const to of result.action.to) {
            expect(canTransition(status, to), `${status} → ${target}`).toBe(true);
            expect(SYSTEM_ONLY).not.toContain(`${status}→${to}`);
          }
        }
      }
    }
  });

  it("only the three one-step client stages are simple (Undo window); everything else opens a dialog or a page", () => {
    expect(ACTIONS.filter((a) => a.kind === "simple").map((a) => a.id)).toEqual(["proceed", "trainingPassed", "forOrientation"]);
    for (const a of ACTIONS.filter((x) => x.kind === "simple")) expect(a.api).toBe("POST /admin/endorsement-items/:id/advance");
    expect(ACTIONS.filter((a) => a.kind === "dialog").map((a) => a.id).sort()).toEqual(
      ["deploy", "drop", "noShow", "notHired", "notify", "removeFromEndorsement", "trainingFailed"].sort(),
    );
    expect(UNDO_MS).toBe(6000);
  });
});

describe("allowed moves", () => {
  it.each([
    [A.FINAL_INTERVIEW_SCHEDULED, C.TRAINING, "proceed", "simple"],
    [A.FOR_TRAINING, C.REQUIREMENTS, "trainingPassed", "simple"],
    [A.FOR_REQUIREMENTS, C.ORIENTATION, "forOrientation", "simple"],
    [A.SHORTLISTED, C.INTERVIEW, "scheduleInterview", "page"],
    [A.INTERVIEW_CONFIRMED, C.EVALUATED, "evaluate", "page"],
    [A.PASSED, C.ENDORSED, "notify", "dialog"],
    [A.FOR_ENDORSEMENT, C.ENDORSED, "notify", "dialog"],
    [A.FOR_ORIENTATION, C.DEPLOYED, "deploy", "dialog"],
    [A.FOR_HIRING, C.DEPLOYED, "deploy", "dialog"],
    [A.SHORTLISTED, "closed:drop", "drop", "dialog"],
    [A.INTERVIEW_CONFIRMED, "closed:noShow", "noShow", "dialog"],
    [A.INTERVIEW_SCHEDULED, "closed:noShow", "noShow", "dialog"],
    [A.ENDORSED, "closed:notHired", "notHired", "dialog"],
    [A.FINAL_INTERVIEW_SCHEDULED, "closed:notHired", "notHired", "dialog"],
    [A.FINAL_INTERVIEW_SCHEDULED, "closed:removeFromEndorsement", "removeFromEndorsement", "dialog"],
    [A.FOR_TRAINING, "closed:trainingFailed", "trainingFailed", "dialog"],
    [A.FOR_TRAINING, "closed:notHired", "notHired", "dialog"],
    [A.FOR_REQUIREMENTS, "closed:notHired", "notHired", "dialog"],
    [A.FOR_ORIENTATION, "closed:notHired", "notHired", "dialog"],
  ])("%s → %s = %s (%s)", (status, target, id, type) => {
    const result = move(status, target);
    expect(result).toEqual({ type, action: expect.objectContaining({ id }) });
  });

  it("reused ratings: Shortlisted → Evaluated opens the review sheet only when ratings are on file", () => {
    expect(move(A.SHORTLISTED, C.EVALUATED, { nextStep: "reuse_ratings" })).toEqual({ type: "page", action: expect.objectContaining({ id: "reuseRatings" }) });
  });

  it("a Closed column drop with one closing action uses it; with two it asks for a zone", () => {
    expect(move(A.SHORTLISTED, C.CLOSED).action.id).toBe("drop");
    expect(move(A.FINAL_INTERVIEW_SCHEDULED, C.CLOSED)).toEqual({ type: "refused", reason: REASONS.chooseZone });
  });

  it("closing actions per card (the drop zones shown while it is dragged)", () => {
    const ids = (status) => closingActionsFor(ready(status)).map((a) => a.id);
    expect(ids(A.SHORTLISTED)).toEqual(["drop"]);
    expect(ids(A.INTERVIEW_CONFIRMED)).toEqual(["noShow"]);
    expect(ids(A.FINAL_INTERVIEW_SCHEDULED)).toEqual(["notHired", "removeFromEndorsement"]);
    expect(ids(A.FOR_TRAINING)).toEqual(["notHired", "trainingFailed"]);
    expect(ids(A.PASSED)).toEqual([]);
    expect(ids(A.WAITING_POOL)).toEqual([]);
  });

  it("the API path and page path of a card", () => {
    const card = ready(A.FINAL_INTERVIEW_SCHEDULED, { applicationId: "app9", itemId: "item9", interview: { interviewId: "int9" } });
    expect(apiPath(BOARD_ACTIONS.proceed, card, "vac9")).toBe("/admin/endorsement-items/item9/advance");
    expect(apiPath(BOARD_ACTIONS.noShow, card, "vac9")).toBe("/admin/interviews/int9/no-show");
    expect(apiPath(BOARD_ACTIONS.drop, card, "vac9")).toBe("/admin/applications/app9/drop");
    expect(apiPath(BOARD_ACTIONS.notify, card, "vac9")).toBe("/admin/vacancies/vac9/notify");
    expect(pagePath(BOARD_ACTIONS.scheduleInterview, card, "vac9")).toBe("/admin/screening/vac9/app9/schedule");
    expect(pagePath(BOARD_ACTIONS.reuseRatings, card, "vac9")).toBe("/admin/screening/vac9/app9");
    expect(pagePath(BOARD_ACTIONS.evaluate, card, "vac9")).toBe("/admin/interviews/vac9/app9");
  });
});

describe("refused moves and their reasons", () => {
  const refused = (reason) => ({ type: "refused", reason });

  it("the same column does nothing", () => {
    expect(move(A.SHORTLISTED, C.SHORTLISTED)).toEqual({ type: "none" });
    expect(move(A.ENDORSED, C.ENDORSED)).toEqual({ type: "none" });
  });

  it("locked cards: Deployed, not shortlisted, Closed (no handle, no Move to)", () => {
    expect(move(A.HIRED, C.CLOSED)).toEqual(refused(REASONS.deployed));
    expect(move(A.BELOW_THRESHOLD, C.SHORTLISTED)).toEqual(refused(REASONS.notShortlisted));
    expect(move(A.PRESCREEN_FAILED, C.SHORTLISTED)).toEqual(refused(REASONS.notShortlisted));
    for (const status of BOARD_COLUMNS.find((c) => c.id === C.CLOSED).statuses) {
      expect(move(status, C.SHORTLISTED)).toEqual(refused(REASONS.closed));
      expect(lockedReason(ready(status))).toBe(REASONS.closed);
    }
    for (const status of [A.WAITING_POOL, A.SHORTLISTED, A.PASSED, A.FOR_ORIENTATION]) expect(lockedReason(ready(status))).toBeNull();
  });

  it("the automatic shortlist: nothing goes to Applied, Applied → Shortlisted / later / Closed refused", () => {
    expect(move(A.WAITING_POOL, C.SHORTLISTED)).toEqual(refused(REASONS.shortlistAutomatic));
    expect(REASONS.shortlistAutomatic).toBe("The shortlist is automatic: VERA shortlists the top 2 × slots by matching score.");
    expect(move(A.WAITING_POOL, C.INTERVIEW)).toEqual(refused(REASONS.onlyShortlisted));
    expect(move(A.WAITING_POOL, "closed:drop")).toEqual(refused(REASONS.appliedToClosed));
    for (const status of [A.SHORTLISTED, A.INTERVIEW_CONFIRMED, A.PASSED, A.FOR_TRAINING]) expect(move(status, C.APPLIED)).toEqual(refused(REASONS.toApplied));
  });

  it("backward and skipping ahead", () => {
    expect(move(A.FOR_TRAINING, C.ENDORSED)).toEqual(refused(REASONS.backward));
    expect(move(A.PASSED, C.INTERVIEW)).toEqual(refused(REASONS.backward));
    expect(move(A.SHORTLISTED, C.ENDORSED)).toEqual(refused("One stage at a time. Next: Schedule interview or Compute final score (reused ratings)."));
    expect(move(A.FINAL_INTERVIEW_SCHEDULED, C.REQUIREMENTS)).toEqual(refused("One stage at a time. Next: Proceed."));
    expect(move(A.FOR_TRAINING, C.DEPLOYED)).toEqual(refused("One stage at a time. Next: Training passed."));
    expect(move(A.PASSED, C.DEPLOYED)).toEqual(refused("One stage at a time. Next: Notify and endorse."));
  });

  it("Evaluated → Closed, and the old rows", () => {
    expect(move(A.PASSED, "closed:notHired")).toEqual(refused(REASONS.passedToClosed));
    expect(move(A.FOR_ENDORSEMENT, C.CLOSED)).toEqual(refused(REASONS.passedToClosed));
    expect(move(A.PASSED_AWAITING_CONFIRMATION, C.ENDORSED)).toEqual(refused(REASONS.oldAwaiting));
    expect(move(A.INTERVIEW_SCHEDULED, C.EVALUATED)).toEqual(refused(REASONS.oldInterview));
    expect(move(A.ENDORSED, C.TRAINING)).toEqual(refused(REASONS.scheduleFinalFirst));
    expect(move(A.ENDORSED, C.ORIENTATION)).toEqual(refused(REASONS.scheduleFinalFirst));
  });

  it("a zone of another card's action is refused", () => {
    expect(move(A.SHORTLISTED, "closed:notHired")).toEqual(refused(REASONS.chooseZone));
  });

  it("guards: verification and ratings on file (Shortlisted)", () => {
    expect(move(A.SHORTLISTED, C.INTERVIEW, { nextStep: null })).toEqual(refused(REASONS.verifyFirst));
    expect(move(A.SHORTLISTED, C.INTERVIEW, { nextStep: "reuse_ratings" })).toEqual(refused(REASONS.ratingsOnFile));
    expect(move(A.SHORTLISTED, C.EVALUATED, { nextStep: null })).toEqual(refused(REASONS.verifyFirst));
    expect(move(A.SHORTLISTED, C.EVALUATED, { nextStep: "schedule_interview" })).toEqual(refused(REASONS.interviewFirst));
  });

  it("guards: the interview time (Evaluate, Mark no-show) and a closed attempt", () => {
    const future = { interview: { interviewId: "i1", status: I.CONFIRMED, scheduledAt: FUTURE, confirmDueAt: FUTURE } };
    expect(move(A.INTERVIEW_CONFIRMED, C.EVALUATED, future)).toEqual(refused("Available after the interview time"));
    expect(move(A.INTERVIEW_CONFIRMED, "closed:noShow", future)).toEqual(refused("Available after the interview time"));
    const requested = { interview: { interviewId: "i1", status: I.RESCHEDULE_REQUESTED, scheduledAt: PAST, confirmDueAt: PAST } };
    expect(move(A.INTERVIEW_CONFIRMED, C.EVALUATED, requested)).toEqual(refused("Answer the reschedule request first"));
    expect(move(A.INTERVIEW_CONFIRMED, C.EVALUATED, { interview: null })).toEqual(refused(REASONS.noInterview));
  });

  it("guards: Notify only while the vacancy is open, closed or endorsing (the server's text)", () => {
    for (const status of ["open", "closed", "endorsing"]) expect(move(A.PASSED, C.ENDORSED, {}, { status }).type).toBe("dialog");
    expect(move(A.PASSED, C.ENDORSED, {}, { status: "filled" })).toEqual(refused("This vacancy is filled; its applicants can no longer be notified."));
  });

  it("guards: the endorsement-item actions need the item; Drop, No-show, Notify and the pages never do", () => {
    expect(move(A.FINAL_INTERVIEW_SCHEDULED, C.TRAINING, { itemId: null })).toEqual(refused(REASONS.noItem));
    expect(move(A.FOR_ORIENTATION, C.DEPLOYED, { itemId: null })).toEqual(refused(REASONS.noItem));
    expect(move(A.FOR_TRAINING, "closed:trainingFailed", { itemId: null })).toEqual(refused(REASONS.noItem));
    expect(move(A.FINAL_INTERVIEW_SCHEDULED, "closed:removeFromEndorsement", { itemId: null })).toEqual(refused(REASONS.noItem));
    // the bug the batch-2 run found: a shortlisted card has no item, and Drop must still be allowed
    expect(move(A.SHORTLISTED, "closed:drop", { itemId: null })).toEqual({ type: "dialog", action: expect.objectContaining({ id: "drop" }) });
    expect(move(A.INTERVIEW_CONFIRMED, "closed:noShow", { itemId: null }).type).toBe("dialog");
    expect(move(A.PASSED, C.ENDORSED, { itemId: null }).type).toBe("dialog");
    expect(move(A.SHORTLISTED, C.INTERVIEW, { itemId: null }).type).toBe("page");
    for (const action of ACTIONS) {
      const needsItem = action.route.module === "endorsements";
      for (const status of action.from) {
        const result = move(status, targetOf(action), { itemId: null });
        expect(result.type === "refused" && result.reason === REASONS.noItem, `${action.id} from ${status}`).toBe(needsItem);
      }
    }
  });
});

describe("Move to… choices (phones, and the card button)", () => {
  const ids = (status, extra, vacancy = OPEN) => moveTargets(ready(status, extra), { vacancy, now: NOW });

  it("lists only the moves allowed now, with their targets", () => {
    expect(ids(A.FINAL_INTERVIEW_SCHEDULED).targets.map((t) => [t.action.id, t.target, t.result.type])).toEqual([
      ["proceed", C.TRAINING, "simple"],
      ["notHired", "closed:notHired", "dialog"],
      ["removeFromEndorsement", "closed:removeFromEndorsement", "dialog"],
    ]);
    expect(ids(A.SHORTLISTED).targets.map((t) => t.action.id)).toEqual(["scheduleInterview", "drop"]);
    expect(ids(A.SHORTLISTED, { nextStep: "reuse_ratings" }).targets.map((t) => t.action.id)).toEqual(["reuseRatings", "drop"]);
  });

  it("no choice → the reason", () => {
    expect(ids(A.WAITING_POOL)).toEqual({ targets: [], reason: REASONS.shortlistAutomatic });
    expect(ids(A.PASSED_AWAITING_CONFIRMATION)).toEqual({ targets: [], reason: REASONS.oldAwaiting });
    expect(ids(A.PASSED, {}, { status: "filled" })).toEqual({ targets: [], reason: "This vacancy is filled; its applicants can no longer be notified." });
    expect(ids(A.HIRED)).toEqual({ targets: [], reason: REASONS.deployed });
    expect(ids(A.BELOW_THRESHOLD)).toEqual({ targets: [], reason: REASONS.notShortlisted });
    const future = { interview: { interviewId: "i1", status: I.CONFIRMED, scheduledAt: FUTURE, confirmDueAt: FUTURE } };
    expect(ids(A.INTERVIEW_CONFIRMED, future)).toEqual({ targets: [], reason: "Available after the interview time" });
  });

  it("every status's choices are a subset of its actions; every target is in the board", () => {
    for (const status of Object.values(A)) {
      const { targets } = ids(status);
      const own = actionsFor(ready(status)).map((a) => a.id);
      for (const t of targets) {
        expect(own).toContain(t.action.id);
        expect(TARGETS).toContain(t.target);
        expect(boardColumnOf(status)).not.toBe(t.target);
      }
    }
  });
});
