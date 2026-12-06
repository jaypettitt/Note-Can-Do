import type { DocBlock, DocTab } from '../types/doc';
import {
  createId,
  getDescendantTaskIndices,
  reconcileAncestors,
  todayIsoDate,
} from './taskHierarchy';

export type DropPosition = 'before' | 'inside' | 'after';

/**
 * Builds the full breadcrumb chain of tabs from root down to `tabId`.
 */
export function getTabAncestors(tabs: DocTab[], tabId: string): DocTab[] {
  const byId = new Map(tabs.map((t) => [t.id, t]));
  const chain: DocTab[] = [];
  let cursor = byId.get(tabId);
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    chain.unshift(cursor);
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
  }
  return chain;
}

/**
 * Returns all descendant tab IDs (including `tabId` itself).
 */
export function getTabSubtreeIds(tabs: DocTab[], rootTabId: string): Set<string> {
  const result = new Set<string>([rootTabId]);
  let added = true;
  while (added) {
    added = false;
    for (const tab of tabs) {
      if (tab.parentId && result.has(tab.parentId) && !result.has(tab.id)) {
        result.add(tab.id);
        added = true;
      }
    }
  }
  return result;
}

/**
 * Moves a block (and if it is a parent task, all of its nested subtasks) from one tab into another.
 */
export function moveTaskBlockBetweenTabs(
  tabs: DocTab[],
  sourceTabId: string,
  blockId: string,
  destTabId: string,
): DocTab[] {
  if (sourceTabId === destTabId) return tabs;
  const sourceTab = tabs.find((t) => t.id === sourceTabId);
  if (!sourceTab) return tabs;
  const blkIndex = sourceTab.blocks.findIndex((b) => b.id === blockId);
  if (blkIndex === -1) return tabs;

  const sourceBlock = sourceTab.blocks[blkIndex];
  const descendantIndices =
    sourceBlock.type === 'task'
      ? getDescendantTaskIndices(sourceTab.blocks, blkIndex)
      : [];
  const movingIndexSet = new Set<number>([blkIndex, ...descendantIndices]);
  const baseIndent = sourceBlock.indent;

  const movedBlocks: DocBlock[] = sourceTab.blocks
    .filter((_, idx) => movingIndexSet.has(idx))
    .map((blk) => ({
      ...blk,
      indent: Math.max(0, Math.min(4, blk.indent - baseIndent)),
    }));

  const now = todayIsoDate();

  return tabs.map((tab) => {
    if (tab.id === sourceTabId) {
      const remaining = tab.blocks.filter((_, idx) => !movingIndexSet.has(idx));
      const safeBlocks: DocBlock[] =
        remaining.length > 0
          ? remaining
          : [{ id: createId('blk'), type: 'paragraph', text: '', indent: 0 }];
      return { ...tab, blocks: safeBlocks, updatedAt: now };
    }
    if (tab.id === destTabId) {
      return {
        ...tab,
        blocks: [...tab.blocks, ...movedBlocks],
        updatedAt: now,
      };
    }
    return tab;
  });
}

/**
 * Reorders or re-nests a sidebar tab inside the workspace tree.
 * - Guards against dropping a tab onto itself or inside any of its own descendants.
 * - Re-normalizes sibling `order` values cleanly and expands the target when nesting `'inside'`.
 */
export function reorderTabTree(
  tabs: DocTab[],
  draggedTabId: string,
  targetTabId: string,
  position: DropPosition,
): DocTab[] {
  if (draggedTabId === targetTabId) return tabs;
  if (draggedTabId === 'tab_archive' || draggedTabId === 'tab_archive_completed') return tabs;
  const dragged = tabs.find((t) => t.id === draggedTabId);
  const target = tabs.find((t) => t.id === targetTabId);
  if (!dragged || !target) return tabs;

  // Prevent dropping a tab onto or inside any of its own descendants
  const draggedSubtree = getTabSubtreeIds(tabs, draggedTabId);
  if (draggedSubtree.has(targetTabId)) return tabs;

  const newParentId = position === 'inside' ? targetTabId : target.parentId;
  const siblings = tabs
    .filter((t) => t.parentId === newParentId && t.id !== draggedTabId)
    .sort((a, b) => a.order - b.order);

  let insertIndex = siblings.length;
  if (position !== 'inside') {
    const targetIdx = siblings.findIndex((t) => t.id === targetTabId);
    if (targetIdx === -1) return tabs;
    insertIndex = position === 'before' ? targetIdx : targetIdx + 1;
  }

  const nextSiblingIds = siblings.map((t) => t.id);
  nextSiblingIds.splice(insertIndex, 0, draggedTabId);

  const orderMap = new Map<string, number>();
  nextSiblingIds.forEach((id, idx) => orderMap.set(id, idx));

  const now = todayIsoDate();
  return tabs.map((tab) => {
    if (tab.id === draggedTabId) {
      return {
        ...tab,
        parentId: newParentId,
        order: orderMap.get(tab.id) ?? tab.order,
        updatedAt: now,
      };
    }
    const nextOrder = orderMap.get(tab.id);
    const shouldExpand = position === 'inside' && tab.id === targetTabId;
    if (nextOrder !== undefined || shouldExpand) {
      return {
        ...tab,
        order: nextOrder ?? tab.order,
        collapsed: shouldExpand ? false : tab.collapsed,
      };
    }
    return tab;
  });
}

/**
 * Reorders or re-nests a block (and any nested subtasks if it is a parent task) within a document.
 * - `'inside'` nests a dragged task as a child of a target task.
 * - `'before'` / `'after'` places the dragged block before/after the target (keeping the target's
 *   subtasks intact when dropping `'after'` a parent task, and matching sibling task indent).
 */
export function reorderDocBlocks(
  blocks: DocBlock[],
  draggedBlockId: string,
  targetBlockId: string,
  position: DropPosition,
  referenceIso: string = todayIsoDate(),
): DocBlock[] {
  if (draggedBlockId === targetBlockId) return blocks;
  const dragIdx = blocks.findIndex((b) => b.id === draggedBlockId);
  const targetIdx = blocks.findIndex((b) => b.id === targetBlockId);
  if (dragIdx === -1 || targetIdx === -1) return blocks;

  const dragged = blocks[dragIdx];
  const target = blocks[targetIdx];

  const draggedDescendants =
    dragged.type === 'task' ? getDescendantTaskIndices(blocks, dragIdx) : [];
  const movingIndexSet = new Set<number>([dragIdx, ...draggedDescendants]);

  // Cannot drop a parent task onto one of its own nested subtasks
  if (movingIndexSet.has(targetIdx)) return blocks;

  const targetDescendants =
    target.type === 'task' ? getDescendantTaskIndices(blocks, targetIdx) : [];
  const lastTargetDescIdx =
    targetDescendants.length > 0
      ? targetDescendants[targetDescendants.length - 1]
      : targetIdx;

  // Determine the new base indent for the moved block
  let newBaseIndent = dragged.indent;
  if (dragged.type === 'task') {
    if (position === 'inside' && target.type === 'task') {
      newBaseIndent = Math.min(4, target.indent + 1);
    } else if (target.type === 'task') {
      newBaseIndent = target.indent;
    } else {
      newBaseIndent = 0;
    }
  } else if (dragged.type === 'bullet' || dragged.type === 'numbered') {
    if (target.type === dragged.type) {
      newBaseIndent = target.indent;
    } else {
      newBaseIndent = 0;
    }
  }

  const indentDelta = newBaseIndent - dragged.indent;
  const movedBlocks: DocBlock[] = blocks
    .filter((_, idx) => movingIndexSet.has(idx))
    .map((blk) => ({
      ...blk,
      indent:
        blk.type === 'task' || blk.type === 'bullet' || blk.type === 'numbered'
          ? Math.max(0, Math.min(4, blk.indent + indentDelta))
          : blk.indent,
    }));

  // Pick anchor block in the remaining array so insertion index stays exact
  const anchorOriginalIdx =
    position === 'before' ? targetIdx : lastTargetDescIdx;
  const anchorBlockId = blocks[anchorOriginalIdx].id;

  const remaining = blocks.filter((_, idx) => !movingIndexSet.has(idx));
  const anchorRemainingIdx = remaining.findIndex((b) => b.id === anchorBlockId);
  if (anchorRemainingIdx === -1) return blocks;

  const insertAt =
    position === 'before' ? anchorRemainingIdx : anchorRemainingIdx + 1;

  const next = [
    ...remaining.slice(0, insertAt),
    ...movedBlocks,
    ...remaining.slice(insertAt),
  ];

  return dragged.type === 'task'
    ? reconcileAncestors(next, insertAt, referenceIso)
    : next;
}
