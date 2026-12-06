import type {
  BlockMetadata,
  DocBlock,
  RepeatRule,
  TaskHubConfig,
} from '../types/doc';

export function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function todayIsoDate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-_]/g, '');
}

export function createEmptyBlockMeta(): BlockMetadata {
  return {
    tags: [],
    dueDate: undefined,
    pinned: false,
    repeat: undefined,
    nextEligibleDate: undefined,
    links: [],
  };
}

export function createDefaultTaskHubConfig(
  overrides: Partial<TaskHubConfig> = {},
): TaskHubConfig {
  return {
    scope: 'branch',
    includeBridged: true,
    peripheryOnly: true,
    tags: [],
    tagMatchMode: 'any',
    includeCompleted: false,
    onlyWithDueDate: false,
    sortMode: 'salience',
    limit: 8,
    ...overrides,
  };
}

export function getHeadingLevel(type: DocBlock['type']): 1 | 2 | 3 | null {
  if (type === 'heading1') return 1;
  if (type === 'heading2') return 2;
  if (type === 'heading3') return 3;
  return null;
}

/**
 * Computes the next YYYY-MM-DD date a repeating task should re-open after being completed on `fromIso`.
 */
export function computeNextEligibleDate(
  rule: RepeatRule,
  fromIso: string = todayIsoDate(),
): string {
  const base = new Date(`${fromIso}T00:00:00`);
  if (Number.isNaN(base.getTime())) return fromIso;

  switch (rule.kind) {
    case 'daily':
      base.setDate(base.getDate() + 1);
      break;
    case 'weekly':
      base.setDate(base.getDate() + 7);
      break;
    case 'monthly':
      base.setMonth(base.getMonth() + 1);
      break;
    case 'every_n_days':
      base.setDate(base.getDate() + Math.max(1, rule.intervalDays || 3));
      break;
  }
  return todayIsoDate(base);
}

/**
 * Resolves effective completion state for a task block on `referenceIso` (today):
 * - A normal task simply reflects `block.checked`.
 * - A repeating task marked completed automatically wakes back up (returns `checked = false`)
 *   once `referenceIso >= nextEligibleDate`.
 */
export function getEffectiveTaskChecked(
  block: DocBlock,
  referenceIso: string = todayIsoDate(),
): { checked: boolean; isSleepingRepeat: boolean } {
  if (!block.checked) {
    return { checked: false, isSleepingRepeat: false };
  }
  const repeat = block.meta?.repeat;
  const nextDate = block.meta?.nextEligibleDate;
  if (repeat && nextDate) {
    if (referenceIso >= nextDate) {
      return { checked: false, isSleepingRepeat: false };
    }
    return { checked: true, isSleepingRepeat: true };
  }
  return { checked: true, isSleepingRepeat: false };
}

/**
 * Returns indices of all descendant task blocks directly nested under blocks[parentIndex].
 */
export function getDescendantTaskIndices(
  blocks: DocBlock[],
  parentIndex: number,
): number[] {
  const parent = blocks[parentIndex];
  if (!parent || parent.type !== 'task') return [];

  const descendants: number[] = [];
  for (let i = parentIndex + 1; i < blocks.length; i += 1) {
    const candidate = blocks[i];
    if (getHeadingLevel(candidate.type) !== null) {
      break;
    }
    if (candidate.type === 'task') {
      if (candidate.indent > parent.indent) {
        descendants.push(i);
      } else {
        break;
      }
    } else if (candidate.indent <= parent.indent && candidate.text.trim() !== '') {
      break;
    }
  }
  return descendants;
}

/**
 * Returns the immediate parent task index for blocks[childIndex], or -1 if top-level.
 */
export function getParentTaskIndex(
  blocks: DocBlock[],
  childIndex: number,
): number {
  const child = blocks[childIndex];
  if (!child || child.type !== 'task' || child.indent === 0) return -1;

  for (let i = childIndex - 1; i >= 0; i -= 1) {
    const candidate = blocks[i];
    if (getHeadingLevel(candidate.type) !== null) {
      return -1;
    }
    if (candidate.type === 'task' && candidate.indent < child.indent) {
      return i;
    }
  }
  return -1;
}

/**
 * Returns direct child indices (immediate children only) of blocks[parentIndex].
 */
export function getDirectChildTaskIndices(
  blocks: DocBlock[],
  parentIndex: number,
): number[] {
  const descendants = getDescendantTaskIndices(blocks, parentIndex);
  return descendants.filter(
    (idx) => getParentTaskIndex(blocks, idx) === parentIndex,
  );
}

/**
 * Computes hierarchy status for a task block:
 * - isLeaf: true when it has zero nested child tasks
 * - isActionable: true when it has zero remaining open (unchecked) descendants
 *   (so once all subtasks are ticked, the parent itself surfaces as the next actionable step)
 */
export function getTaskHierarchyInfo(
  blocks: DocBlock[],
  taskIndex: number,
  referenceIso: string = todayIsoDate(),
): {
  isLeaf: boolean;
  isActionable: boolean;
  childDone: number;
  childTotal: number;
} {
  const descendants = getDescendantTaskIndices(blocks, taskIndex);
  if (descendants.length === 0) {
    return { isLeaf: true, isActionable: true, childDone: 0, childTotal: 0 };
  }
  const directChildren = getDirectChildTaskIndices(blocks, taskIndex);
  const doneCount = directChildren.filter(
    (idx) => getEffectiveTaskChecked(blocks[idx], referenceIso).checked,
  ).length;
  const openDescendants = descendants.filter(
    (idx) => !getEffectiveTaskChecked(blocks[idx], referenceIso).checked,
  ).length;
  return {
    isLeaf: false,
    isActionable: openDescendants === 0,
    childDone: doneCount,
    childTotal: directChildren.length,
  };
}

/**
 * Reconciles ancestor completion after an uncheck or structural change:
 * - Never auto-completes a parent when children are ticked (completing prerequisites
 *   doesn't mean the parent outcome itself is finished).
 * - If a child is open/unchecked under an already-completed ancestor, re-opens that ancestor.
 */
export function reconcileAncestors(
  blocks: DocBlock[],
  startIndex: number,
  referenceIso: string = todayIsoDate(),
): DocBlock[] {
  const next = blocks.map((b) => ({
    ...b,
    meta: b.meta ? { ...b.meta } : undefined,
  }));
  let cursor = getParentTaskIndex(next, startIndex);
  while (cursor !== -1) {
    const directChildren = getDirectChildTaskIndices(next, cursor);
    if (directChildren.length > 0) {
      const hasOpenChild = directChildren.some(
        (idx) => !getEffectiveTaskChecked(next[idx], referenceIso).checked,
      );
      if (hasOpenChild && next[cursor].checked) {
        next[cursor].checked = false;
        const cursorMeta = next[cursor].meta;
        if (cursorMeta?.nextEligibleDate) {
          next[cursor].meta = {
            ...cursorMeta,
            nextEligibleDate: undefined,
          };
        }
      }
    }
    cursor = getParentTaskIndex(next, cursor);
  }
  return next;
}

/**
 * Downward-only completion cascade with lightweight recurrence handling:
 * - Completing a parent marks the parent and all nested subtasks complete.
 * - Completing a child leaves its parent unchecked so the user ticks the parent when the goal itself is done.
 * - Unchecking a parent leaves already-completed subtasks intact (use Reset to clear a whole checklist).
 * - Unchecking a child re-opens any completed ancestor.
 */
export function toggleTaskWithCascade(
  blocks: DocBlock[],
  blockId: string,
  referenceIso: string = todayIsoDate(),
): DocBlock[] {
  const targetIndex = blocks.findIndex((b) => b.id === blockId);
  if (targetIndex === -1 || blocks[targetIndex].type !== 'task') return blocks;

  const next = blocks.map((b) => ({
    ...b,
    meta: b.meta ? { ...b.meta } : undefined,
  }));

  const target = next[targetIndex];
  const wasChecked = getEffectiveTaskChecked(target, referenceIso).checked;
  const newChecked = !wasChecked;

  const applyCheckState = (blk: DocBlock, checked: boolean) => {
    blk.checked = checked;
    if (blk.meta?.repeat) {
      blk.meta = {
        ...blk.meta,
        nextEligibleDate: checked
          ? computeNextEligibleDate(blk.meta.repeat, referenceIso)
          : undefined,
      };
    }
  };

  applyCheckState(target, newChecked);

  if (newChecked) {
    // Completing a parent completes all nested subtasks beneath it
    const descendants = getDescendantTaskIndices(next, targetIndex);
    for (const idx of descendants) {
      applyCheckState(next[idx], true);
    }
    return next;
  }

  // Re-opening a child re-opens any completed ancestor, while keeping sibling/child checkmarks intact
  return reconcileAncestors(next, targetIndex, referenceIso);
}

/**
 * Resets a repeatable parent checklist (unchecks the parent and all nested subtasks).
 */
export function resetChecklistSubtree(
  blocks: DocBlock[],
  parentBlockId: string,
): DocBlock[] {
  const parentIndex = blocks.findIndex((b) => b.id === parentBlockId);
  if (parentIndex === -1 || blocks[parentIndex].type !== 'task') return blocks;

  const next = blocks.map((b) => ({
    ...b,
    meta: b.meta ? { ...b.meta } : undefined,
  }));
  const indices = [parentIndex, ...getDescendantTaskIndices(next, parentIndex)];
  for (const idx of indices) {
    next[idx].checked = false;
    if (next[idx].meta?.nextEligibleDate) {
      next[idx].meta = { ...next[idx].meta!, nextEligibleDate: undefined };
    }
  }
  return reconcileAncestors(next, parentIndex);
}
