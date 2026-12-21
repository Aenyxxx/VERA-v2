// Decision 58: every live-region message of a keyboard or pointer drag, exactly (the page only ever shows the latest
// one, so Board.test.jsx checks the ones that stay on screen and this file checks them all). Item 85: every allowed
// drop opens a confirmation (no Undo window); an earlier stage is refused.
import { APPLICATION_STATUS as A } from "@vera/shared";
import { describe, expect, it } from "vitest";

import { boardAnnouncements, describeResult, SCREEN_READER_INSTRUCTIONS } from "./announcements";
import { BOARD_ACTIONS, REASONS } from "./moves";

const ANA = { applicationId: "a1", applicantName: "Ana Reyes", status: A.FINAL_INTERVIEW_SCHEDULED, itemId: "item1" };
const HANA = { ...ANA, applicantName: "Hana Uy", status: A.FOR_TRAINING };
const active = (card) => ({ data: { current: { card } } });
const over = (id) => ({ id });
const say = boardAnnouncements();

describe("board announcements", () => {
  it("pick-up names the card and its stage", () => {
    expect(say.onDragStart({ active: active(ANA) })).toBe("Picked up Ana Reyes from Endorsed / Final interview.");
  });

  it("over a target: what a drop would do (stage step, dialog, backward, skip, same stage, nothing)", () => {
    expect(say.onDragOver({ active: active(ANA), over: over("training") })).toBe("Ana Reyes is over For training: Proceed, opens a confirmation.");
    expect(say.onDragOver({ active: active(ANA), over: over("closed:notHired") })).toBe("Ana Reyes is over Closed: Not hired: Not hired, opens a confirmation.");
    expect(say.onDragOver({ active: active(HANA), over: over("endorsed") })).toBe(`Hana Uy is over Endorsed / Final interview: ${REASONS.backward}.`);
    expect(say.onDragOver({ active: active(ANA), over: over("requirements") })).toBe("Ana Reyes is over For requirements: One stage at a time. Next: Proceed..");
    expect(say.onDragOver({ active: active(ANA), over: over("endorsed") })).toBe("Ana Reyes is over Endorsed / Final interview: the same stage.");
    expect(say.onDragOver({ active: active(ANA), over: null })).toBe("Ana Reyes is not over a stage.");
  });

  it("drop, outside drop and cancel", () => {
    expect(say.onDragEnd({ active: active(ANA), over: over("training") })).toBe("Dropped on For training. Proceed, opens a confirmation.");
    expect(say.onDragEnd({ active: active(HANA), over: over("endorsed") })).toBe(`Dropped on Endorsed / Final interview. ${REASONS.backward}.`);
    expect(say.onDragEnd({ active: active(ANA), over: null })).toBe("Ana Reyes was dropped outside the stages.");
    expect(say.onDragCancel({ active: active(ANA) })).toBe("Move cancelled. Ana Reyes stays in Endorsed / Final interview.");
  });

  it("describeResult and the handle instructions", () => {
    expect(describeResult(null)).toBe("the same stage");
    expect(describeResult({ type: "none" })).toBe("the same stage");
    expect(describeResult({ type: "refused", reason: REASONS.backward })).toBe(REASONS.backward);
    expect(describeResult({ type: "confirm", action: { ...BOARD_ACTIONS.deploy } })).toBe("Mark as deployed, opens a confirmation");
    expect(describeResult({ type: "confirm", action: { ...BOARD_ACTIONS.proceed } })).toBe("Proceed, opens a confirmation");
    expect(SCREEN_READER_INSTRUCTIONS.draggable).toBe(
      "To move a card, press Space or Enter. Use the arrow keys to choose a later stage, then press Space or Enter to drop it, or Escape to cancel. The Move to button lists the same choices.",
    );
  });
});
