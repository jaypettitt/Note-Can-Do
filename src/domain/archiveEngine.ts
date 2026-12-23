import type { DocBlock, DocTab } from '../types/doc';
import { getTabAncestors, getTabSubtreeIds } from './reorderEngine';
import {
  createId,
  getDescendantTaskIndices,
  getEffectiveTaskChecked,
  getParentTaskIndex,
  todayIsoDate,
} from './taskHierarchy';
import {
  recordTabEditHistoryWithOverflow,
  type ColdRevisionSnapshot,
} from './versionHistory';

export const ARCHIVE_TAB_ID = 'tab_archive';
export const COMPLETED_TASKS_TAB_ID = 'tab_archive_completed';
const ARCHIVE_TAB_ORDER = 9000000000000;

export function isArchiveTab(tab: DocTab): boolean {
  return tab.id === ARCHIVE_TAB_ID;
}

export function isCompletedTasksTab(tab: DocTab): boolean {
  return tab.id === COMPLETED_TASKS_TAB_ID;
}

/**
 * Returns the set of all note IDs living inside the Archive branch (including Archive itself).
 */
export function getArchivedTabIds(tabs: DocTab[]): Set<string> {
  if (!tabs.some((t) => t.id === ARCHIVE_TAB_ID)) {
    return new Set<string>();
  }
  return getTabSubtreeIds(tabs, ARCHIVE_TAB_ID);
}

/**
 * Returns true if `tabId` is the Archive note itself or nested anywhere beneath it.
 */
export function isTabInArchive(tabs: DocTab[], tabId: string): boolean {
  return getArchivedTabIds(tabs).has(tabId);
}

export interface TabDeletionSummary {
  tabId: string;
  tabTitle: string;
  subTabCount: number;
  subTabTitles: string[];
  taskCount: number;
  isRootDoc: boolean;
  isArchive: boolean;
  isAlreadyArchived: boolean;
}

/**
 * Summarizes the exact cascade impact of deleting `tabId` (including all nested sub-notes and tasks).
 */
export function getTabDeletionSummary(
  tabs: DocTab[],
  tabId: string,
): TabDeletionSummary | null {
  const target = tabs.find((t) => t.id === tabId);
  if (!target) return null;

  const subtreeIds = getTabSubtreeIds(tabs, tabId);
  const subTabs = tabs.filter((t) => t.id !== tabId && subtreeIds.has(t.id));
  const affectedTabs = tabs.filter((t) => subtreeIds.has(t.id));

  let taskCount = 0;
  for (const t of affectedTabs) {
    for (const blk of t.blocks) {
      if (blk.type === 'task' && blk.text.trim()) {
        taskCount += 1;
      }
    }
  }

  return {
    tabId,
    tabTitle: target.title || 'Untitled',
    subTabCount: subTabs.length,
    subTabTitles: subTabs.map((t) => t.title || 'Untitled'),
    taskCount,
    isRootDoc: Boolean(target.isRootDoc),
    isArchive: target.id === ARCHIVE_TAB_ID,
    isAlreadyArchived: isTabInArchive(tabs, tabId),
  };
}

/**
 * Ensures the workspace contains a root-level Trash container (collapsed by default).
 * Uses `ARCHIVE_TAB_ID` for seamless backwards compatibility with existing saved workspaces.
 */
export function ensureArchiveTab(
  tabs: DocTab[],
  referenceIso: string = todayIsoDate(),
): DocTab[] {
  const existing = tabs.find((t) => t.id === ARCHIVE_TAB_ID);
  if (existing) {
    if (existing.title === 'Archive') {
      return tabs.map((t) =>
        t.id === ARCHIVE_TAB_ID ? { ...t, title: 'Trash' } : t,
      );
    }
    return tabs;
  }

  const trashTab: DocTab = {
    id: ARCHIVE_TAB_ID,
    parentId: null,
    title: 'Trash',
    order: ARCHIVE_TAB_ORDER,
    collapsed: true,
    meta: { tags: [], links: [] },
    blocks: [
      {
        id: createId('blk'),
        type: 'paragraph',
        text: 'Deleted notes stay here indefinitely so nothing is lost. Restore any note in one click, or delete permanently from here.',
        indent: 0,
      },
    ],
    createdAt: referenceIso,
    updatedAt: referenceIso,
  };

  return [...tabs, trashTab];
}

/**
 * Moves a note (along with its nested sub-notes) into the Archive branch,
 * recording its original parent and timestamp so Restore returns it right where it belonged.
 */
export function archiveTabInWorkspace(
  tabs: DocTab[],
  tabId: string,
  referenceIso: string = todayIsoDate(),
  nowTimestamp: string = new Date().toISOString(),
): DocTab[] {
  const target = tabs.find((t) => t.id === tabId);
  if (
    !target ||
    target.isRootDoc ||
    target.id === ARCHIVE_TAB_ID ||
    target.id === COMPLETED_TASKS_TAB_ID
  ) {
    return tabs;
  }

  const parentAncestors = target.parentId
    ? getTabAncestors(tabs, target.parentId)
    : [];
  const archivedFromPath =
    parentAncestors.length > 0
      ? parentAncestors.map((a) => a.title || 'Untitled').join(' → ')
      : 'Top level';

  const withArchive = ensureArchiveTab(tabs, referenceIso);
  // Place newest archived note at the top of archived notes (below Completed Tasks)
  const existingArchivedOrders = withArchive
    .filter(
      (t) =>
        t.parentId === ARCHIVE_TAB_ID &&
        t.id !== tabId &&
        t.id !== COMPLETED_TASKS_TAB_ID,
    )
    .map((t) => t.order);
  const nextOrder =
    existingArchivedOrders.length > 0
      ? Math.min(...existingArchivedOrders) - 1
      : 0;

  return withArchive.map((t) =>
    t.id === tabId
      ? {
          ...t,
          parentId: ARCHIVE_TAB_ID,
          order: nextOrder,
          meta: {
            ...t.meta,
            archivedAt: nowTimestamp,
            archivedFromParentId: target.parentId,
            archivedFromPath,
          },
          updatedAt: referenceIso,
        }
      : t,
  );
}

/**
 * Restores an archived note back under its original parent note (if that parent still exists
 * and is not itself archived), falling back cleanly to Home (root note) otherwise.
 */
export function restoreTabFromArchive(
  tabs: DocTab[],
  tabId: string,
  referenceIso: string = todayIsoDate(),
): DocTab[] {
  const target = tabs.find((t) => t.id === tabId);
  if (
    !target ||
    target.id === ARCHIVE_TAB_ID ||
    target.id === COMPLETED_TASKS_TAB_ID
  ) {
    return tabs;
  }

  const archivedIds = getArchivedTabIds(tabs);
  const targetSubtree = getTabSubtreeIds(tabs, tabId);
  const savedParentId = target.meta.archivedFromParentId;
  const savedParent =
    savedParentId &&
    !archivedIds.has(savedParentId) &&
    !targetSubtree.has(savedParentId)
      ? tabs.find((t) => t.id === savedParentId)
      : undefined;

  const rootDoc = tabs.find((t) => t.isRootDoc);
  const destParentId = savedParent
    ? savedParent.id
    : savedParentId === null
      ? null
      : (rootDoc?.id ?? null);

  const siblings = tabs.filter(
    (t) =>
      t.parentId === destParentId &&
      t.id !== tabId &&
      t.id !== ARCHIVE_TAB_ID,
  );
  const maxOrder = siblings.reduce((m, s) => Math.max(m, s.order), -1);

  return tabs.map((t) => {
    if (t.id === tabId) {
      const nextMeta = { ...t.meta };
      delete nextMeta.archivedAt;
      delete nextMeta.archivedFromParentId;
      delete nextMeta.archivedFromPath;
      return {
        ...t,
        parentId: destParentId,
        order: maxOrder + 1,
        meta: nextMeta,
        updatedAt: referenceIso,
      };
    }
    if (destParentId && t.id === destParentId) {
      return { ...t, collapsed: false };
    }
    return t;
  });
}

/**
 * Determines which task block indices in `blocks` can be safely archived:
 * - Completed (effectiveChecked === true)
 * - Not a repeating task (repeating tasks sleep & wake up automatically)
 * - No unchecked or repeating descendants beneath it
 */
function getArchivableTaskRootIndices(
  blocks: DocBlock[],
  referenceIso: string = todayIsoDate(),
): { rootIndices: number[]; allIndexSet: Set<number> } {
  const isBlockSafelyArchivable = (idx: number): boolean => {
    const blk = blocks[idx];
    if (!blk || blk.type !== 'task' || !blk.text.trim()) return false;
    if (blk.meta?.repeat) return false;
    if (!getEffectiveTaskChecked(blk, referenceIso).checked) return false;

    const descendants = getDescendantTaskIndices(blocks, idx);
    for (const dIdx of descendants) {
      const desc = blocks[dIdx];
      if (desc.meta?.repeat) return false;
      if (!getEffectiveTaskChecked(desc, referenceIso).checked) return false;
    }
    return true;
  };

  const candidateSet = new Set<number>();
  for (let i = 0; i < blocks.length; i += 1) {
    if (isBlockSafelyArchivable(i)) {
      candidateSet.add(i);
    }
  }

  const rootIndices: number[] = [];
  const allIndexSet = new Set<number>();

  for (const idx of candidateSet) {
    const parentIdx = getParentTaskIndex(blocks, idx);
    if (parentIdx !== -1 && candidateSet.has(parentIdx)) {
      continue;
    }
    rootIndices.push(idx);
    allIndexSet.add(idx);
    for (const dIdx of getDescendantTaskIndices(blocks, idx)) {
      allIndexSet.add(dIdx);
    }
  }

  return { rootIndices, allIndexSet };
}

/**
 * Counts how many completed non-repeating tasks in `blocks` can be archived cleanly.
 */
export function countArchivableCompletedTasks(
  blocks: DocBlock[],
  referenceIso: string = todayIsoDate(),
): number {
  return getArchivableTaskRootIndices(blocks, referenceIso).allIndexSet.size;
}

/**
 * Clears all completed non-repeating tasks (and their completed subtasks) from `sourceTabId`
 * while recording a permanent labeled checkpoint in that note's Version History (with cold
 * spillover when needed). Open tasks and repeating tasks stay untouched in the note.
 */
export function clearCompletedTasksInTab(
  tabs: DocTab[],
  sourceTabId: string,
  referenceIso: string = todayIsoDate(),
  nowTimestamp: string = new Date().toISOString(),
): {
  tabs: DocTab[];
  clearedCount: number;
  overflowed: ColdRevisionSnapshot[];
} {
  if (isTabInArchive(tabs, sourceTabId)) {
    return { tabs, clearedCount: 0, overflowed: [] };
  }
  const sourceTab = tabs.find((t) => t.id === sourceTabId);
  if (!sourceTab) {
    return { tabs, clearedCount: 0, overflowed: [] };
  }

  const { allIndexSet } = getArchivableTaskRootIndices(
    sourceTab.blocks,
    referenceIso,
  );
  if (allIndexSet.size === 0) {
    return { tabs, clearedCount: 0, overflowed: [] };
  }

  let overflowed: ColdRevisionSnapshot[] = [];
  const nextTabs = tabs.map((tab) => {
    if (tab.id !== sourceTabId) return tab;
    const remaining = tab.blocks.filter((_, idx) => !allIndexSet.has(idx));
    const safeBlocks: DocBlock[] =
      remaining.length > 0
        ? remaining
        : [{ id: createId('blk'), type: 'paragraph', text: '', indent: 0 }];

    const recorded = recordTabEditHistoryWithOverflow(
      tab,
      tab.title,
      safeBlocks,
      {
        forceCheckpoint: true,
        manual: true,
        label: `Before clearing ${allIndexSet.size} completed ${allIndexSet.size === 1 ? 'task' : 'tasks'}`,
        nowIso: nowTimestamp,
      },
    );
    overflowed = recorded.overflowed;

    return {
      ...tab,
      blocks: safeBlocks,
      meta: {
        ...tab.meta,
        history: recorded.history,
      },
      updatedAt: referenceIso,
    };
  });

  return {
    tabs: nextTabs,
    clearedCount: allIndexSet.size,
    overflowed,
  };
}

/**
 * Globally removes `tagToDelete` from the saved vocabulary, all notes, all blocks,
 * and all embedded Task Hub tag filters.
 */
export function deleteTagFromWorkspace(
  data: { version: 2; tabs: DocTab[]; tags: string[] },
  tagToDelete: string,
  referenceIso: string = todayIsoDate(),
): { version: 2; tabs: DocTab[]; tags: string[] } {
  if (!tagToDelete) return data;

  const nextVocab = data.tags.filter((t) => t !== tagToDelete);
  const nextTabs = data.tabs.map((tab) => {
    let tabChanged = false;
    const nextTabTags = tab.meta.tags.includes(tagToDelete)
      ? ((tabChanged = true), tab.meta.tags.filter((t) => t !== tagToDelete))
      : tab.meta.tags;

    const nextBlocks = tab.blocks.map((blk) => {
      let blkChanged = false;
      let nextMeta = blk.meta;
      let nextHubConfig = blk.hubConfig;

      if (blk.meta?.tags?.includes(tagToDelete)) {
        blkChanged = true;
        nextMeta = {
          ...blk.meta,
          tags: blk.meta.tags.filter((t) => t !== tagToDelete),
        };
      }

      if (
        blk.type === 'task-hub' &&
        blk.hubConfig?.tags?.includes(tagToDelete)
      ) {
        blkChanged = true;
        nextHubConfig = {
          ...blk.hubConfig,
          tags: blk.hubConfig.tags.filter((t) => t !== tagToDelete),
        };
      }

      if (!blkChanged) return blk;
      tabChanged = true;
      return {
        ...blk,
        meta: nextMeta,
        hubConfig: nextHubConfig,
      };
    });

    if (!tabChanged) return tab;
    return {
      ...tab,
      meta: { ...tab.meta, tags: nextTabTags },
      blocks: nextBlocks,
      updatedAt: referenceIso,
    };
  });

  return {
    ...data,
    tags: nextVocab,
    tabs: nextTabs,
  };
}
