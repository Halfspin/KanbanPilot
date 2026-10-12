import type { KeyboardCoordinateGetter } from "@dnd-kit/core";
import type { Column } from "./kanban";

// Navigation follows board order; rectangle distance alone can skip empty columns.
export const keyboardCoordinates = (
  event: KeyboardEvent,
  args: Parameters<KeyboardCoordinateGetter>[1],
  columns: Column[]
) => {
  const { active, over, collisionRect, droppableRects, droppableContainers } = args.context;
  if (!active || !collisionRect || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.code)) return;
  event.preventDefault();
  const currentId = over?.id ?? active.id;
  const columnIndex = columns.findIndex((column) => column.id === currentId || column.cardIds.includes(String(currentId)));
  const column = columns[columnIndex];
  if (!column) return;
  let targetId: string | undefined;
  if (event.code === "ArrowUp" || event.code === "ArrowDown") {
    const index = column.cardIds.indexOf(String(currentId));
    if (index < 0) return;
    targetId = column.cardIds[index + (event.code === "ArrowUp" ? -1 : 1)];
  } else {
    const adjacent = columns[columnIndex + (event.code === "ArrowLeft" ? -1 : 1)];
    if (!adjacent) return;
    targetId = adjacent.id;
    let distance = Infinity;
    for (const id of adjacent.cardIds) {
      const rect = droppableRects.get(id);
      if (!rect || droppableContainers.get(id)?.disabled) continue;
      const nextDistance = Math.abs(rect.top - collisionRect.top);
      if (nextDistance < distance) {
        targetId = id;
        distance = nextDistance;
      }
    }
  }
  if (!targetId || droppableContainers.get(targetId)?.disabled) return;
  const rect = droppableRects.get(targetId);
  if (!rect) return;
  // Center both rectangles so keyboard collision detection selects the target,
  // including a tall empty column or cards with different content heights.
  return {
    x: rect.left + (rect.width - collisionRect.width) / 2,
    y: rect.top + (rect.height - collisionRect.height) / 2,
  };
};
