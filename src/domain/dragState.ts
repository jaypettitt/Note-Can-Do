export type ActiveDragPayload =
  | { kind: 'tab'; tabId: string }
  | { kind: 'block'; tabId: string; blockId: string; blockType: string };

let currentDrag: ActiveDragPayload | null = null;

export function setActiveDrag(payload: ActiveDragPayload | null): void {
  currentDrag = payload;
}

export function getActiveDrag(): ActiveDragPayload | null {
  return currentDrag;
}
