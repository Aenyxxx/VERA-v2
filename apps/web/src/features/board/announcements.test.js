// Decision 58: every live-region message of a keyboard or pointer drag, exactly (the page only ever shows the latest
// one, so Board.test.jsx checks the ones that stay on screen and this file checks them all).
import { APPLICATION_STATUS as A } from "@vera/shared";
import { describe, expect, it } from "vitest";

import { boardAnnouncements, describeResult, SCREEN_READER_INSTRUCTIONS } from "./announcements";
import { BOARD_ACTIONS, REASONS } from "./moves";

const ANA = { applicationId: "a1", applicantName: "Ana Reyes", status: A.FINAL_INTERVIEW_SCHEDULED, itemId: "item1", interview: null, nextStep: null };
const active = (card) => ({ data: { current: { card } } });
const over = (id) => ({ id });
const say = boardAnnouncements(() => ({ vacancy: { status: "open" }, now: new Date("2026-12-06T04:00:00Z") }));

describe("board announcements", () => {
  it("pick-up names the card and its stage", () => {
    expect(say.onDragStart({ active: active(ANA) })).toBe("Picked up Ana Reyes from Endorsed / Final interview.");
  });

  it("over a target: what a drop would do (simple, dialog, refused, same stage, nothing)", () => {
    expect(say.onDragOver({ active: active(ANA), over: over("training") })).toBe("Ana Reyes is over For training: Proceed, you can undo for 6 seconds.");
    expect(say.onDragOver({ active: active(ANA), over: over("closed:notHired") })).toBe("Ana Reyes is over Closed: Not hired: Not hired, opens a confirmation.");
    expect(say.onDragOver({ active: active(ANA), over: over("evaluated") })).toBe(`Ana Reyes is over Evaluated: ${REASONS.backward}.`);
    expect(say.onDragOver({ active: active(ANA), over: over("endorsed") })).toBe("Ana Reyes is over Endorsed / Final interview: the same stage.");
    expect(say.onDragOver({ active: active(ANA), over: null })).toBe("Ana Reyes is not over a stage.");
  });

  it("a page move says so", () => {
    const ben = { ...ANA, applicantName: "Ben Cruz", status: A.SHORTLISTED, itemId: null, nextStep: "schedule_interview" };
    expect(say.onDragOver({ active: active(ben), over: over("interview") })).toBe("Ben Cruz is over Initial interview: Schedule interview, opens its page.");
  });

  it("drop, outside drop and cancel", () => {
    expect(say.onDragEnd({ active: active(ANA), over: over("training") })).toBe("Dropped on For training. Proceed, you can undo for 6 seconds.");
    expect(say.onDragEnd({ active: active(ANA), over: over("applied") })).toBe(`Dropped on Applied. ${REASONS.toApplied}.`);
    expect(say.onDragEnd({ active: active(ANA), over: null })).toBe("Ana Reyes was dropped outside the stages.");
    expect(say.onDragCancel({ active: active(ANA) })).toBe("Move cancelled. Ana Reyes stays in Endorsed / Final interview.");
  });

  it("describeResult and the handle instructions", () => {
    expect(describeResult(null)).toBe("the same stage");
    expect(describeResult({ type: "dialog", action: { ...BOARD_ACTIONS.deploy } })).toBe("Mark as deployed, opens a confirmation");
    expect(SCREEN_READER_INSTRUCTIONS.draggable).toBe(
      "To move a card, press Space or Enter. Use the arrow keys to choose a stage, then press Space or Enter to drop it, or Escape to cancel. The Move to button lists the same choices.",
    );
  });
});
