import type {
  BridgedTabSummary,
  CollatedTask,
  DocBlock,
  DocTab,
  InheritedTag,
  TaskHubConfig,
} from '../types/doc';
import { getArchivedTabIds } from './archiveEngine';
import { getTabAncestors, getTabSubtreeIds } from './reorderEngine';
import {
  createEmptyBlockMeta,
  getEffectiveTaskChecked,
  getHeadingLevel,
  getParentTaskIndex,
  getTaskHierarchyInfo,
  normalizeTag,
  todayIsoDate,
} from './taskHierarchy';

/**
 * Computes inherited tags for any specific block inside a tab, preserving provenance
 * across ancestor tabs, enclosing H1/H2/H3 headings, and enclosing parent tasks.
 */
export function getInheritedTagsForBlock(
  tabs: DocTab[],
  tab: DocTab,
  blockIndex: number,
): InheritedTag[] {
  const inherited: InheritedTag[] = [];
  const seen = new Set<string>();

  const pushTag = (
    tag: string,
    source: InheritedTag['source'],
    sourceLabel: string,
  ) => {
    if (!tag || seen.has(tag)) return;
    seen.add(tag);
    inherited.push({ tag, source, sourceLabel });
  };

  const ancestors = getTabAncestors(tabs, tab.id);
  for (const anc of ancestors) {
    for (const tag of anc.meta.tags) {
      pushTag(tag, 'tab', anc.title || 'Untitled Tab');
    }
  }

  const targetBlock = tab.blocks[blockIndex];
  const targetHeadingLevel = targetBlock
    ? getHeadingLevel(targetBlock.type)
    : null;
  const activeHeadings: Partial<Record<1 | 2 | 3, DocBlock>> = {};

  for (let i = 0; i < blockIndex; i += 1) {
    const blk = tab.blocks[i];
    const level = getHeadingLevel(blk.type);
    if (level !== null) {
      activeHeadings[level] = blk;
      if (level === 1) {
        delete activeHeadings[2];
        delete activeHeadings[3];
      } else if (level === 2) {
        delete activeHeadings[3];
      }
    }
  }

  const headingLevels: (1 | 2 | 3)[] = [1, 2, 3];
  for (const level of headingLevels) {
    if (targetHeadingLevel !== null && level >= targetHeadingLevel) continue;
    const hBlock = activeHeadings[level];
    if (hBlock?.meta?.tags?.length) {
      const label = hBlock.text.trim() || `H${level}`;
      for (const tag of hBlock.meta.tags) {
        pushTag(tag, 'heading', label);
      }
    }
  }

  if (targetBlock?.type === 'task') {
    const parentChain: DocBlock[] = [];
    let pIdx = getParentTaskIndex(tab.blocks, blockIndex);
    while (pIdx !== -1) {
      parentChain.unshift(tab.blocks[pIdx]);
      pIdx = getParentTaskIndex(tab.blocks, pIdx);
    }
    for (const parent of parentChain) {
      if (parent.meta?.tags?.length) {
        const label = parent.text.trim() || 'Parent task';
        for (const tag of parent.meta.tags) {
          pushTag(tag, 'parent-task', label);
        }
      }
    }
  }

  return inherited;
}

/**
 * Collates every task block across all nested tabs with:
 * - Effective completion & recurrence wake-up
 * - Full cascading tag inheritance
 * - Automatic cross-tab bridging & weighted salience
 */
export function collateAllTasks(
  tabs: DocTab[],
  referenceIso: string = todayIsoDate(),
): CollatedTask[] {
  const results: CollatedTask[] = [];
  const archivedTabIds = getArchivedTabIds(tabs);

  const tabDirectTags = new Map<string, Set<string>>();
  for (const tab of tabs) {
    tabDirectTags.set(tab.id, new Set(tab.meta.tags));
  }

  for (const tab of tabs) {
    const ancestors = getTabAncestors(tabs, tab.id);
    const ancestorIds = new Set(ancestors.map((a) => a.id));
    const tabPath = ancestors.map((a) => a.title || 'Untitled Tab');

    let currentHeading: string | null = null;

    tab.blocks.forEach((block, index) => {
      if (getHeadingLevel(block.type) !== null) {
        if (block.text.trim()) {
          currentHeading = block.text.trim();
        }
        return;
      }

      if (block.type !== 'task' || !block.text.trim()) return;

      const hierarchy = getTaskHierarchyInfo(tab.blocks, index, referenceIso);
      const { checked, isSleepingRepeat } = getEffectiveTaskChecked(
        block,
        referenceIso,
      );

      const parentTaskChain: string[] = [];
      let parentIdx = getParentTaskIndex(tab.blocks, index);
      while (parentIdx !== -1) {
        const parentText = tab.blocks[parentIdx].text.trim();
        if (parentText) parentTaskChain.unshift(parentText);
        parentIdx = getParentTaskIndex(tab.blocks, parentIdx);
      }

      const meta = block.meta ?? createEmptyBlockMeta();
      const directTags = meta.tags ?? [];
      const rawInherited = getInheritedTagsForBlock(tabs, tab, index);
      const directSet = new Set(directTags);
      const inheritedTags = rawInherited.filter((item) => !directSet.has(item.tag));

      const effectiveTags = Array.from(
        new Set([...directTags, ...inheritedTags.map((i) => i.tag)]),
      );

      const intentionalTaskTags = new Set([
        ...directTags,
        ...inheritedTags
          .filter((i) => i.source === 'heading' || i.source === 'parent-task')
          .map((i) => i.tag),
      ]);

      const bridgedTabs: BridgedTabSummary[] = [];
      if (!archivedTabIds.has(tab.id)) {
        for (const otherTab of tabs) {
          if (archivedTabIds.has(otherTab.id)) continue;
          if (otherTab.id === tab.id || ancestorIds.has(otherTab.id)) continue;
          if (otherTab.parentId === tab.id) continue;
          const otherTags = tabDirectTags.get(otherTab.id);
          if (!otherTags || otherTags.size === 0) continue;

          const shared: string[] = [];
          for (const tag of intentionalTaskTags) {
            if (otherTags.has(tag)) shared.push(tag);
          }
          if (shared.length > 0) {
            bridgedTabs.push({
              tabId: otherTab.id,
              tabTitle: otherTab.title || 'Untitled Tab',
              sharedTags: shared,
            });
          }
        }
      }

      const headingOrParentCount = inheritedTags.filter(
        (i) => i.source === 'heading' || i.source === 'parent-task',
      ).length;
      const tabInheritedCount = inheritedTags.filter(
        (i) => i.source === 'tab',
      ).length;

      const salienceWeight =
        bridgedTabs.length * 3 +
        directTags.length * 2 +
        headingOrParentCount * 1 +
        tabInheritedCount * 0.5;

      results.push({
        blockId: block.id,
        tabId: tab.id,
        tabTitle: tab.title || 'Untitled Tab',
        tabPath,
        isFromQuickTab: Boolean(tab.isQuickTab),
        headingContext: currentHeading,
        parentTaskChain,
        text: block.text.trim(),
        checked,
        indent: block.indent,
        isLeaf: hierarchy.isLeaf,
        isActionable: hierarchy.isActionable,
        childDone: hierarchy.childDone,
        childTotal: hierarchy.childTotal,
        pinned: Boolean(meta.pinned),
        repeat: meta.repeat,
        nextEligibleDate: meta.nextEligibleDate,
        isSleepingRepeat,
        directTags,
        inheritedTags,
        effectiveTags,
        bridgedTabs,
        salienceWeight,
        dueDate: meta.dueDate || undefined,
        links: meta.links ?? [],
      });
    });
  }

  return results;
}

/**
 * Returns tasks written in OTHER tabs whose tags automatically bridge into `targetTabId`.
 */
export function getRelatedTasksForTab(
  allTasks: CollatedTask[],
  targetTabId: string,
): CollatedTask[] {
  return allTasks.filter(
    (task) =>
      task.tabId !== targetTabId &&
      task.bridgedTabs.some((bridge) => bridge.tabId === targetTabId),
  );
}

/**
 * Pure selector for an embedded Task Hub block placed inside `hostTabId`.
 * Compiles tasks from:
 * - 'branch': `hostTabId` and all descendant sub-tabs
 * - 'children': strictly descendant sub-tabs of `hostTabId` (great for a root Home doc where Today tasks sit above the hub)
 * - 'workspace': every tab in the workspace
 * Optionally also includes cross-tab bridged tasks whose tags match any tab in the scoped subtree.
 */
export function getTasksForEmbeddedHub(
  tabs: DocTab[],
  allTasks: CollatedTask[],
  hostTabId: string,
  config: TaskHubConfig,
  searchQuery = '',
): CollatedTask[] {
  const subtreeIds = getTabSubtreeIds(tabs, hostTabId);
  const archivedTabIds = getArchivedTabIds(tabs);
  const hostIsArchived = archivedTabIds.has(hostTabId);

  const scoped = allTasks.filter((task) => {
    // Exclude archived tabs from active Task Hubs outside the Archive branch
    if (!hostIsArchived && archivedTabIds.has(task.tabId)) {
      return false;
    }

    // 1. Scope matching
    let inScope = false;
    if (config.scope === 'workspace') {
      inScope = true;
    } else if (config.scope === 'branch') {
      inScope = subtreeIds.has(task.tabId);
    } else if (config.scope === 'children') {
      inScope = task.tabId !== hostTabId && subtreeIds.has(task.tabId);
    }

    if (!inScope && config.includeBridged && config.scope !== 'workspace') {
      const bridgedToSubtree = task.bridgedTabs.some((b) =>
        subtreeIds.has(b.tabId),
      );
      if (bridgedToSubtree) {
        inScope = true;
      }
    }

    if (!inScope) return false;

    // 2. Completion, periphery & date filters
    if (!config.includeCompleted && task.checked) return false;
    if (config.peripheryOnly && !task.isActionable) return false;
    if (config.onlyWithDueDate && !task.dueDate) return false;

    // 3. Tag filter
    if (config.tags.length > 0) {
      const matched =
        config.tagMatchMode === 'all'
          ? config.tags.every((tag) => task.effectiveTags.includes(tag))
          : config.tags.some((tag) => task.effectiveTags.includes(tag));
      if (!matched) return false;
    }

    // 4. Optional live text search
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase().replace(/^#/, '');
      const haystack = [
        task.text,
        task.tabTitle,
        ...task.tabPath,
        task.headingContext ?? '',
        ...task.effectiveTags,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  // 5. Sort: open before completed, pinned first, then selected sort mode
  return [...scoped].sort((a, b) => {
    if (a.checked !== b.checked) return a.checked ? 1 : -1;
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;

    if (config.sortMode === 'tab-order') return 0;

    if (config.sortMode === 'tag-count') {
      if (b.effectiveTags.length !== a.effectiveTags.length) {
        return b.effectiveTags.length - a.effectiveTags.length;
      }
      return b.salienceWeight - a.salienceWeight;
    }

    if (b.salienceWeight !== a.salienceWeight) {
      return b.salienceWeight - a.salienceWeight;
    }
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
      return a.dueDate.localeCompare(b.dueDate);
    }
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;
    return b.effectiveTags.length - a.effectiveTags.length;
  });
}

/**
 * Collects every tag currently used anywhere in the workspace + saved vocabulary.
 */
export function collectAllWorkspaceTags(
  tabs: DocTab[],
  savedVocabulary: string[],
): string[] {
  const set = new Set<string>(savedVocabulary);
  for (const tab of tabs) {
    for (const tag of tab.meta.tags) set.add(tag);
    for (const blk of tab.blocks) {
      for (const tag of blk.meta?.tags ?? []) set.add(tag);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/**
 * Counts where a tag is currently referenced across tabs, headings/tasks, and embedded Task Hubs.
 */
export function countTagUsages(
  tabs: DocTab[],
  tag: string,
): { tabs: number; blocks: number; hubs: number; total: number } {
  let tabCount = 0;
  let blockCount = 0;
  let hubCount = 0;

  for (const tab of tabs) {
    if (tab.meta.tags.includes(tag)) tabCount += 1;
    for (const blk of tab.blocks) {
      if (blk.meta?.tags?.includes(tag)) blockCount += 1;
      if (blk.type === 'task-hub' && blk.hubConfig?.tags?.includes(tag)) {
        hubCount += 1;
      }
    }
  }

  return {
    tabs: tabCount,
    blocks: blockCount,
    hubs: hubCount,
    total: tabCount + blockCount + hubCount,
  };
}

/**
 * Globally renames (or merges) `oldTag` into `rawNewTag` across the entire workspace:
 * - Saved tag vocabulary
 * - Tab tags
 * - Heading & task block tags
 * - Embedded Task Hub tag filters
 * Deduplicates cleanly when merging into an existing tag.
 */
export function renameTagInWorkspace(
  data: { version: 2; tabs: DocTab[]; tags: string[] },
  oldTag: string,
  rawNewTag: string,
): { version: 2; tabs: DocTab[]; tags: string[] } {
  const newTag = normalizeTag(rawNewTag);
  if (!oldTag || !newTag || oldTag === newTag) return data;

  const replaceTagList = (list: string[]): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of list) {
      const next = item === oldTag ? newTag : item;
      if (!seen.has(next)) {
        seen.add(next);
        out.push(next);
      }
    }
    return out;
  };

  const now = todayIsoDate();
  const nextVocab = replaceTagList(data.tags);
  if (!nextVocab.includes(newTag)) {
    nextVocab.push(newTag);
  }

  const nextTabs = data.tabs.map((tab) => {
    let tabChanged = false;
    const nextTabTags = tab.meta.tags.includes(oldTag)
      ? ((tabChanged = true), replaceTagList(tab.meta.tags))
      : tab.meta.tags;

    const nextBlocks = tab.blocks.map((blk) => {
      let blkChanged = false;
      let nextMeta = blk.meta;
      let nextHubConfig = blk.hubConfig;

      if (blk.meta?.tags?.includes(oldTag)) {
        blkChanged = true;
        nextMeta = { ...blk.meta, tags: replaceTagList(blk.meta.tags) };
      }

      if (blk.type === 'task-hub' && blk.hubConfig?.tags?.includes(oldTag)) {
        blkChanged = true;
        nextHubConfig = {
          ...blk.hubConfig,
          tags: replaceTagList(blk.hubConfig.tags),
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
      updatedAt: now,
    };
  });

  return {
    ...data,
    tags: nextVocab,
    tabs: nextTabs,
  };
}

/**
 * Returns ordered heading outline items for a single document tab.
 */
export function getTabHeadings(
  tab: DocTab,
): { id: string; text: string; level: 1 | 2 | 3; tags: string[] }[] {
  return tab.blocks
    .filter(
      (b) => getHeadingLevel(b.type) !== null && b.text.trim().length > 0,
    )
    .map((b) => ({
      id: b.id,
      text: b.text.trim(),
      level: getHeadingLevel(b.type)!,
      tags: b.meta?.tags ?? [],
    }));
}
