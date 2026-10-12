import { closestCenter, closestCorners, type ClientRect, type KeyboardCoordinateGetter } from "@dnd-kit/core";
import { keyboardCoordinates } from "./keyboardCoordinates";
import type { Column } from "./kanban";

const rect = (left: number, top: number, width: number, height: number): ClientRect => ({ left, top, width, height, right: left + width, bottom: top + height });
const columns: Column[] = [
  { id: "backlog", title: "Backlog", cardIds: ["a", "b"] },
  { id: "empty", title: "Empty", cardIds: [] },
  { id: "progress", title: "Progress", cardIds: ["c", "d"] },
];
const fixture = (over = "a") => {
  // Measurements from the failing 1280px browser layout: tall column wrappers
  // compete with shorter card rectangles, letting distance skip the empty lane.
  const droppableRects = new Map([
    ["backlog", rect(24, 387, 180, 888)], ["a", rect(41, 476, 146, 244)],
    ["b", rect(41, 732, 146, 244)], ["empty", rect(228, 387, 180, 888)],
    ["progress", rect(432, 387, 180, 888)], ["c", rect(449, 476, 146, 220)],
    ["d", rect(449, 708, 146, 220)],
  ]);
  const droppableContainers = new Map([...droppableRects].map(([id, bounds]) => [id, {
    id, key: id, disabled: false, node: { current: null }, data: { current: {} }, rect: { current: bounds },
  }]));
  const context = {
    active: { id: "a" }, over: { id: over }, collisionRect: droppableRects.get(over)!, droppableRects, droppableContainers,
  } as unknown as Parameters<KeyboardCoordinateGetter>[1]["context"];
  return { args: { active: "a", currentCoordinates: { x: 41, y: 476 }, context }, droppableContainers, droppableRects };
};
const key = (code: string) => new KeyboardEvent("keydown", { code, cancelable: true });

it("targets the adjacent empty column that stock rectangle distance skips", () => {
  const { args, droppableContainers, droppableRects } = fixture();
  // DragOverlay is the collision rectangle; its preview is shorter/wider than
  // the source card in the captured browser geometry.
  args.context.collisionRect = rect(41, 476, 260, 114);
  const containers = [...droppableContainers.values()];
  const stockCandidates = containers.filter((entry) => droppableRects.get(entry.id)!.left > 41);
  const collisions = { active: args.context.active!, collisionRect: args.context.collisionRect!, droppableRects, droppableContainers: stockCandidates, pointerCoordinates: null };
  expect(closestCorners(collisions)[0].id).toBe("c");
  const coordinates = keyboardCoordinates(key("ArrowRight"), args, columns)!;
  expect(coordinates).toEqual({ x: 188, y: 774 });
  const keyboardCandidates = containers.filter((entry) => entry.id !== "backlog" && entry.id !== "progress");
  expect(closestCenter({ ...collisions, collisionRect: rect(coordinates.x, coordinates.y, 260, 114), droppableContainers: keyboardCandidates })[0].id).toBe("empty");
});

it("moves left and right from an empty target to the nearest measured row", () => {
  const { args } = fixture("empty");
  args.context.collisionRect = rect(245, 709, 146, 244);
  expect(keyboardCoordinates(key("ArrowLeft"), args, columns)).toEqual({ x: 41, y: 732 });
  expect(keyboardCoordinates(key("ArrowRight"), args, columns)).toEqual({ x: 449, y: 696 });
});

it("moves up/down within the current target column and aligns unequal card centers", () => {
  const { args } = fixture("c");
  expect(keyboardCoordinates(key("ArrowDown"), args, columns)).toEqual({ x: 449, y: 708 });
  args.context.over = { id: "d" } as never;
  args.context.collisionRect = rect(449, 708, 146, 244);
  expect(keyboardCoordinates(key("ArrowUp"), args, columns)).toEqual({ x: 449, y: 464 });
});

it.each(["ArrowLeft", "ArrowUp"])("%s at the first card/column does not wrap", (code) => {
  expect(keyboardCoordinates(key(code), fixture().args, columns)).toBeUndefined();
});

it.each(["ArrowRight", "ArrowDown"])("%s at the last card/column does not wrap", (code) => {
  expect(keyboardCoordinates(key(code), fixture("d").args, columns)).toBeUndefined();
});

it.each(["ArrowUp", "ArrowDown"])("%s in an empty column leaves its target unchanged", (code) => {
  expect(keyboardCoordinates(key(code), fixture("empty").args, columns)).toBeUndefined();
});

it("ignores a disabled destination and missing measurements", () => {
  const { args, droppableContainers, droppableRects } = fixture();
  droppableContainers.get("empty")!.disabled = true;
  expect(keyboardCoordinates(key("ArrowRight"), args, columns)).toBeUndefined();
  droppableContainers.get("empty")!.disabled = false;
  droppableRects.delete("empty");
  expect(keyboardCoordinates(key("ArrowRight"), args, columns)).toBeUndefined();
});

it("ignores unrelated keys and unavailable drag geometry", () => {
  const { args } = fixture();
  const event = key("Space");
  expect(keyboardCoordinates(event, args, columns)).toBeUndefined();
  expect(event.defaultPrevented).toBe(false);
  args.context.collisionRect = null;
  expect(keyboardCoordinates(key("ArrowRight"), args, columns)).toBeUndefined();
});
