import type { DocBlock, DocTab } from '../types/doc';
import { getTabAncestors, getTabSubtreeIds } from './reorderEngine';
import {
  createEmptyBlockMeta,
  createId,
  getDescendantTaskIndices,
  getEffectiveTaskChecked,
  getParentTaskIndex,
  todayIsoDate,
} from './taskHierarchy';
import { recordTabEditHistory } from './versionHistory';

export const ARCHIVE_TAB_ID = 'tab_archive';
export const COMPLETED_TASKS_TAB_ID = 'tab_archive_completed';
const ARCHIVE_TAB_ORDER = 9000000000000;
const COMPLETED_TASKS_TAB_ORDER = -9000000000000;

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
 * Ensures the workspace contains a root-level Archive note (collapsed by default).
 */
export function ensureArchiveTab(
  tabs: DocTab[],
  referenceIso: string = todayIsoDate(),
): DocTab[] {
  if (tabs.some((t) => t.id === ARCHIVE_TAB_ID)) {
    return tabs;
  }

  const archiveTab: DocTab = {
    id: ARCHIVE_TAB_ID,
    parentId: null,
    title: 'Archive',
    order: ARCHIVE_TAB_ORDER,
    collapsed: true,
    meta: { tags: [], links: [] },
    blocks: [
      {
        id: createId('blk'),
        type: 'paragraph',
        text: 'Finished notes and completed tasks live here out of the way. Open any archived note or Completed Tasks to restore items in one click.',
        indent: 0,
      },
    ],
    createdAt: referenceIso,
    updatedAt: referenceIso,
  };

  return [...tabs, archiveTab];
}

/**
 * Ensures `Archive -> Completed Tasks` exists for timestamped batches of archived completed tasks.
 */
export function ensureCompletedTasksTab(
  tabs: DocTab[],
  referenceIso: string = todayIsoDate(),
): DocTab[] {
  const withArchive = ensureArchiveTab(tabs, referenceIso);
  if (withArchive.some((t) => t.id === COMPLETED_TASKS_TAB_ID)) {
    return withArchive;
  }

  const completedTab: DocTab = {
    id: COMPLETED_TASKS_TAB_ID,
    parentId: ARCHIVE_TAB_ID,
    title: 'Completed Tasks',
    order: COMPLETED_TASKS_TAB_ORDER,
    collapsed: false,
    meta: { tags: [], links: [] },
    blocks: [
      {
        id: createId('blk'),
        type: 'paragraph',
        text: 'Archived one-off tasks appear newest first below. Restore an entire batch or hover any individual task to send it back to its original note.',
        indent: 0,
      },
    ],
    createdAt: referenceIso,
    updatedAt: referenceIso,
  };

  return [...withArchive, completedTab];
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
 * Moves all completed non-repeating tasks (and their completed subtasks) from `sourceTabId`
 * into `Archive -> Completed Tasks` (newest at the top) under a dated source heading,
 * and automatically saves a version history checkpoint on the source note first.
 */
export function archiveCompletedTasksInTab(
  tabs: DocTab[],
  sourceTabId: string,
  referenceIso: string = todayIsoDate(),
  nowTimestamp: string = new Date().toISOString(),
): { tabs: DocTab[]; archivedCount: number } {
  if (isTabInArchive(tabs, sourceTabId)) {
    return { tabs, archivedCount: 0 };
  }
  const sourceTab = tabs.find((t) => t.id === sourceTabId);
  if (!sourceTab) {
    return { tabs, archivedCount: 0 };
  }

  const { rootIndices, allIndexSet } = getArchivableTaskRootIndices(
    sourceTab.blocks,
    referenceIso,
  );
  if (allIndexSet.size === 0) {
    return { tabs, archivedCount: 0 };
  }

  const sourceTitle = sourceTab.title || 'Untitled';

  // Build moved blocks preserving relative indentation & stamping origin metadata for 1-click restore
  const movedBlocks: DocBlock[] = [];
  for (const rootIdx of rootIndices) {
    const rootBlock = sourceTab.blocks[rootIdx];
    const baseIndent = rootBlock.indent;
    const subtreeIndices = [
      rootIdx,
      ...getDescendantTaskIndices(sourceTab.blocks, rootIdx),
    ];
    for (const idx of subtreeIndices) {
      const blk = sourceTab.blocks[idx];
      movedBlocks.push({
        ...blk,
        indent: Math.max(0, Math.min(4, blk.indent - baseIndent)),
        meta: {
          ...(blk.meta ?? createEmptyBlockMeta()),
          archivedAt: nowTimestamp,
          archivedFromTabId: sourceTab.id,
          archivedFromTabTitle: sourceTitle,
        },
      });
    }
  }

  const headingLabel = `${sourceTitle} · ${referenceIso}`;
  const withCompleted = ensureCompletedTasksTab(tabs, referenceIso);

  const nextTabs = withCompleted.map((tab) => {
    if (tab.id === sourceTabId) {
      const remaining = tab.blocks.filter((_, idx) => !allIndexSet.has(idx));
      const safeBlocks: DocBlock[] =
        remaining.length > 0
          ? remaining
          : [{ id: createId('blk'), type: 'paragraph', text: '', indent: 0 }];

      const nextHistory = recordTabEditHistory(tab, tab.title, safeBlocks, {
        forceCheckpoint: true,
        label: `Before archiving ${allIndexSet.size} completed ${allIndexSet.size === 1 ? 'task' : 'tasks'}`,
        nowIso: nowTimestamp,
      });

      return {
        ...tab,
        blocks: safeBlocks,
        meta: {
          ...tab.meta,
          history: nextHistory,
        },
        updatedAt: referenceIso,
      };
    }

    if (tab.id === COMPLETED_TASKS_TAB_ID) {
      const existingHeadingIdx = tab.blocks.findIndex(
        (b) => b.type === 'heading2' && b.text === headingLabel,
      );

      if (existingHeadingIdx !== -1) {
        // Insert newest archived tasks right beneath today's heading for this source note
        return {
          ...tab,
          blocks: [
            ...tab.blocks.slice(0, existingHeadingIdx + 1),
            ...movedBlocks,
            ...tab.blocks.slice(existingHeadingIdx + 1),
          ],
          updatedAt: referenceIso,
        };
      }

      const sectionHeading: DocBlock = {
        id: createId('blk'),
        type: 'heading2',
        text: headingLabel,
        indent: 0,
        meta: {
          ...createEmptyBlockMeta(),
          archivedAt: nowTimestamp,
          archivedFromTabId: sourceTab.id,
          archivedFromTabTitle: sourceTitle,
        },
      };

      // Insert newest batch right at the top (after any leading intro paragraph)
      const insertAt =
        tab.blocks.length > 0 && tab.blocks[0].type === 'paragraph' ? 1 : 0;

      return {
        ...tab,
        blocks: [
          ...tab.blocks.slice(0, insertAt),
          sectionHeading,
          ...movedBlocks,
          ...tab.blocks.slice(insertAt),
        ],
        updatedAt: referenceIso,
      };
    }

    return tab;
  });

  return {
    tabs: nextTabs,
    archivedCount: allIndexSet.size,
  };
}

function stripArchiveMetaFromBlock(block: DocBlock): DocBlock {
  if (!block.meta) return block;
  const nextMeta = { ...block.meta };
  delete nextMeta.archivedAt;
  delete nextMeta.archivedFromTabId;
  delete nextMeta.archivedFromTabTitle;
  return { ...block, meta: nextMeta };
}

function resolveRestoreDestinationTabId(
  tabs: DocTab[],
  originTabId?: string,
): string | null {
  const archivedIds = getArchivedTabIds(tabs);
  if (
    originTabId &&
    !archivedIds.has(originTabId) &&
    tabs.some((t) => t.id === originTabId)
  ) {
    return originTabId;
  }
  const rootDoc = tabs.find((t) => t.isRootDoc);
  if (rootDoc) return rootDoc.id;
  const firstActive = tabs.find((t) => !archivedIds.has(t.id));
  return firstActive?.id ?? null;
}

function pruneEmptyArchiveSectionHeadings(blocks: DocBlock[]): DocBlock[] {
  const result: DocBlock[] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const blk = blocks[i];
    if (blk.type === 'heading2' && blk.meta?.archivedFromTabId) {
      const next = blocks[i + 1];
      if (!next || next.type === 'heading1' || next.type === 'heading2') {
        continue;
      }
    }
    result.push(blk);
  }
  return result.length > 0
    ? result
    : [{ id: createId('blk'), type: 'paragraph', text: '', indent: 0 }];
}

/**
 * Restores a single archived task (and any nested subtasks) from `Completed Tasks`
 * or `Archive` straight back to its original note (falling back to Home if deleted).
 */
export function restoreArchivedTaskBlock(
  tabs: DocTab[],
  sourceArchiveTabId: string,
  blockId: string,
  referenceIso: string = todayIsoDate(),
): { tabs: DocTab[]; restoredCount: number; destinationTitle: string } {
  const archiveTab = tabs.find((t) => t.id === sourceArchiveTabId);
  if (!archiveTab) {
    return { tabs, restoredCount: 0, destinationTitle: '' };
  }
  const blkIndex = archiveTab.blocks.findIndex((b) => b.id === blockId);
  if (blkIndex === -1) {
    return { tabs, restoredCount: 0, destinationTitle: '' };
  }

  const targetBlock = archiveTab.blocks[blkIndex];
  const destTabId = resolveRestoreDestinationTabId(
    tabs,
    targetBlock.meta?.archivedFromTabId,
  );
  if (!destTabId) {
    return { tabs, restoredCount: 0, destinationTitle: '' };
  }

  const descendants =
    targetBlock.type === 'task'
      ? getDescendantTaskIndices(archiveTab.blocks, blkIndex)
      : [];
  const movingSet = new Set<number>([blkIndex, ...descendants]);
  const baseIndent = targetBlock.indent;

  const restoredBlocks: DocBlock[] = archiveTab.blocks
    .filter((_, idx) => movingSet.has(idx))
    .map((blk) =>
      stripArchiveMetaFromBlock({
        ...blk,
        indent: Math.max(0, Math.min(4, blk.indent - baseIndent)),
      }),
    );

  const destTab = tabs.find((t) => t.id === destTabId);
  const destinationTitle = destTab?.title || 'Home';

  const nextTabs = tabs.map((tab) => {
    if (tab.id === sourceArchiveTabId) {
      const remaining = tab.blocks.filter((_, idx) => !movingSet.has(idx));
      return {
        ...tab,
        blocks: pruneEmptyArchiveSectionHeadings(remaining),
        updatedAt: referenceIso,
      };
    }
    if (tab.id === destTabId) {
      return {
        ...tab,
        blocks: [...tab.blocks, ...restoredBlocks],
        updatedAt: referenceIso,
      };
    }
    return tab;
  });

  return {
    tabs: nextTabs,
    restoredCount: restoredBlocks.length,
    destinationTitle,
  };
}

/**
 * Restores an entire dated archived task section (heading + all tasks beneath it)
 * from `Completed Tasks` back to its original note (falling back to Home if deleted).
 */
export function restoreArchivedSection(
  tabs: DocTab[],
  sourceArchiveTabId: string,
  headingBlockId: string,
  referenceIso: string = todayIsoDate(),
): { tabs: DocTab[]; restoredCount: number; destinationTitle: string } {
  const archiveTab = tabs.find((t) => t.id === sourceArchiveTabId);
  if (!archiveTab) {
    return { tabs, restoredCount: 0, destinationTitle: '' };
  }
  const headingIdx = archiveTab.blocks.findIndex(
    (b) => b.id === headingBlockId,
  );
  if (headingIdx === -1) {
    return { tabs, restoredCount: 0, destinationTitle: '' };
  }

  const heading = archiveTab.blocks[headingIdx];
  const sectionIndices = new Set<number>([headingIdx]);
  const taskBlocks: DocBlock[] = [];

  for (let i = headingIdx + 1; i < archiveTab.blocks.length; i += 1) {
    const blk = archiveTab.blocks[i];
    if (blk.type === 'heading1' || blk.type === 'heading2') break;
    sectionIndices.add(i);
    if (blk.type === 'task') {
      taskBlocks.push(stripArchiveMetaFromBlock(blk));
    }
  }

  if (taskBlocks.length === 0) {
    return { tabs, restoredCount: 0, destinationTitle: '' };
  }

  const originTabId =
    heading.meta?.archivedFromTabId ??
    archiveTab.blocks[headingIdx + 1]?.meta?.archivedFromTabId;
  const destTabId = resolveRestoreDestinationTabId(tabs, originTabId);
  if (!destTabId) {
    return { tabs, restoredCount: 0, destinationTitle: '' };
  }

  const destTab = tabs.find((t) => t.id === destTabId);
  const destinationTitle = destTab?.title || 'Home';

  const nextTabs = tabs.map((tab) => {
    if (tab.id === sourceArchiveTabId) {
      const remaining = tab.blocks.filter((_, idx) => !sectionIndices.has(idx));
      return {
        ...tab,
        blocks: pruneEmptyArchiveSectionHeadings(remaining),
        updatedAt: referenceIso,
      };
    }
    if (tab.id === destTabId) {
      return {
        ...tab,
        blocks: [...tab.blocks, ...taskBlocks],
        updatedAt: referenceIso,
      };
    }
    return tab;
  });

  return {
    tabs: nextTabs,
    restoredCount: taskBlocks.length,
    destinationTitle,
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
