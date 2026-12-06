import { useState, type DragEvent } from 'react';
import { getActiveDrag, setActiveDrag } from '../../domain/dragState';
import { getTabSubtreeIds, type DropPosition } from '../../domain/taskEngine';
import type { DocTab } from '../../types/doc';

export interface SidebarDropIndicator {
  targetTabId: string;
  position: DropPosition;
  kind: 'tab' | 'block';
}

/**
 * Shared drag-and-drop state and handlers for sidebar prototypes so every
 * variant gets identical note reordering and block-to-note drop behavior.
 */
export function useSidebarDragDrop({
  tabs,
  onReorderTabs,
  onMoveBlockToTab,
}: {
  tabs: DocTab[];
  onReorderTabs: (
    draggedTabId: string,
    targetTabId: string,
    position: DropPosition,
  ) => void;
  onMoveBlockToTab: (
    sourceTabId: string,
    blockId: string,
    destTabId: string,
  ) => void;
}) {
  const [draggingTabId, setDraggingTabId] = useState<string | null>(null);
  const [dropIndicator, setDropIndicator] =
    useState<SidebarDropIndicator | null>(null);

  const handleTabDragStart = (e: DragEvent<HTMLDivElement>, tabId: string) => {
    setDraggingTabId(tabId);
    setActiveDrag({ kind: 'tab', tabId });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', `tab:${tabId}`);
  };

  const handleTabDragEnd = () => {
    setDraggingTabId(null);
    setDropIndicator(null);
    setActiveDrag(null);
  };

  const handleTabDragOver = (
    e: DragEvent<HTMLDivElement>,
    targetTab: DocTab,
  ) => {
    const active = getActiveDrag();
    if (!active) return;

    if (active.kind === 'tab') {
      if (active.tabId === targetTab.id) return;
      const subtree = getTabSubtreeIds(tabs, active.tabId);
      if (subtree.has(targetTab.id)) return;

      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';

      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
      const position: DropPosition =
        ratio < 0.28 ? 'before' : ratio > 0.72 ? 'after' : 'inside';

      setDropIndicator((cur) =>
        cur &&
        cur.kind === 'tab' &&
        cur.targetTabId === targetTab.id &&
        cur.position === position
          ? cur
          : { kind: 'tab', targetTabId: targetTab.id, position },
      );
      return;
    }

    if (active.kind === 'block') {
      if (active.tabId === targetTab.id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setDropIndicator((cur) =>
        cur && cur.kind === 'block' && cur.targetTabId === targetTab.id
          ? cur
          : { kind: 'block', targetTabId: targetTab.id, position: 'inside' },
      );
    }
  };

  const handleTabDragLeave = (
    e: DragEvent<HTMLDivElement>,
    targetTabId: string,
  ) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDropIndicator((cur) =>
        cur?.targetTabId === targetTabId ? null : cur,
      );
    }
  };

  const handleTabDrop = (e: DragEvent<HTMLDivElement>, targetTab: DocTab) => {
    const active = getActiveDrag();
    if (!active) return;

    e.preventDefault();
    e.stopPropagation();

    if (active.kind === 'tab') {
      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
      const position: DropPosition =
        ratio < 0.28 ? 'before' : ratio > 0.72 ? 'after' : 'inside';
      onReorderTabs(active.tabId, targetTab.id, position);
    } else if (active.kind === 'block' && active.tabId !== targetTab.id) {
      onMoveBlockToTab(active.tabId, active.blockId, targetTab.id);
    }

    setDraggingTabId(null);
    setDropIndicator(null);
    setActiveDrag(null);
  };

  return {
    draggingTabId,
    dropIndicator,
    handleTabDragStart,
    handleTabDragEnd,
    handleTabDragOver,
    handleTabDragLeave,
    handleTabDrop,
  };
}
