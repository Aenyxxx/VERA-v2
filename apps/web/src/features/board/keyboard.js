import { KeyboardCode } from "@dnd-kit/core";

const STEP = {
  [KeyboardCode.Right]: 1,
  [KeyboardCode.Down]: 1,
  [KeyboardCode.Left]: -1,
  [KeyboardCode.Up]: -1,
};

/**
 * Decision 58: keyboard dragging jumps from stage to stage instead of moving pixel by pixel. Right / Down = the next
 * drop target (columns left to right; the Closed drop zones top to bottom), Left / Up = the previous one. The dragged
 * card is centred on that target, so the collision detection (closestCenter) picks exactly it. Space / Enter pick up and
 * drop, Escape cancels (dnd-kit's KeyboardSensor defaults).
 * @type {import("@dnd-kit/core").KeyboardCoordinateGetter}
 */
export function stageCoordinates(event, { currentCoordinates, context }) {
  const step = STEP[event.code];
  if (!step) return undefined;
  const { collisionRect, droppableRects, droppableContainers, over } = context;
  if (!collisionRect) return undefined;
  event.preventDefault();

  const targets = droppableContainers
    .getEnabled()
    .map((container) => ({ id: container.id, rect: droppableRects.get(container.id) }))
    .filter((target) => target.rect)
    .sort((a, b) => a.rect.left - b.rect.left || a.rect.top - b.rect.top);
  if (targets.length === 0) return undefined;

  const centerX = collisionRect.left + collisionRect.width / 2;
  const centerY = collisionRect.top + collisionRect.height / 2;
  let index = over ? targets.findIndex((target) => target.id === over.id) : -1;
  if (index === -1) index = targets.findIndex((t) => centerX >= t.rect.left && centerX <= t.rect.left + t.rect.width);
  const next = targets[Math.min(Math.max(index + step, 0), targets.length - 1)];
  return {
    x: currentCoordinates.x + (next.rect.left + next.rect.width / 2 - centerX),
    y: currentCoordinates.y + (next.rect.top + next.rect.height / 2 - centerY),
  };
}
