import type { DocBlock, DocTab, TabVersionEntry } from '../types/doc';
import { createId } from './taskHierarchy';

export const MAX_VERSION_HISTORY = 25;
export const AUTO_CHECKPOINT_INTERVAL_MS = 15 * 60 * 1000;
export const MAX_HISTORY_BYTES = 120_000;

function cloneBlock(block: DocBlock): DocBlock {
  return JSON.parse(JSON.stringify(block)) as DocBlock;
}

function blocksEqual(a: DocBlock, b: DocBlock): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Computes a compact reverse-delta entry that transforms `(currTitle, currBlocks)`
 * backward into `(prevTitle, prevBlocks)`. Returns `null` if both states are identical.
 */
export function createReverseDeltaEntry(
  prevTitle: string,
  prevBlocks: DocBlock[],
  currTitle: string,
  currBlocks: DocBlock[],
  options?: { label?: string; manual?: boolean; timestamp?: string },
): TabVersionEntry | null {
  const currById = new Map<string, DocBlock>(
    currBlocks.map((b) => [b.id, b]),
  );
  const prevOrder = prevBlocks.map((b) => b.id);
  const prevBlocksMap: Record<string, DocBlock> = {};

  let anyDiff = prevTitle !== currTitle;
  if (prevOrder.length !== currBlocks.length) {
    anyDiff = true;
  } else {
    for (let i = 0; i < prevOrder.length; i += 1) {
      if (prevOrder[i] !== currBlocks[i].id) {
        anyDiff = true;
        break;
      }
    }
  }

  for (const prevBlk of prevBlocks) {
    const currBlk = currById.get(prevBlk.id);
    if (!currBlk || !blocksEqual(prevBlk, currBlk)) {
      prevBlocksMap[prevBlk.id] = cloneBlock(prevBlk);
      anyDiff = true;
    }
  }

  if (!anyDiff && !options?.manual) {
    return null;
  }

  const entry: TabVersionEntry = {
    id: createId('ver'),
    timestamp: options?.timestamp ?? new Date().toISOString(),
    prevOrder,
    prevBlocks: prevBlocksMap,
  };

  if (options?.label?.trim()) {
    entry.label = options.label.trim().slice(0, 120);
  }
  if (options?.manual) {
    entry.manual = true;
  }
  if (prevTitle !== currTitle) {
    entry.prevTitle = prevTitle;
  }

  return entry;
}

/**
 * Keeps the newest reverse-delta entry anchored to its exact historical snapshot
 * as subsequent edits mutate the live note without creating a brand-new checkpoint yet.
 */
export function keepLatestDeltaAnchored(
  history: TabVersionEntry[] | undefined,
  prevTitle: string,
  prevBlocks: DocBlock[],
  currTitle: string,
  currBlocks: DocBlock[],
): TabVersionEntry[] | undefined {
  if (!history || history.length === 0) return history;

  const latest = history[0];
  const prevOrderSet = new Set(latest.prevOrder);
  const currById = new Map<string, DocBlock>(
    currBlocks.map((b) => [b.id, b]),
  );

  let changed = false;
  let nextPrevTitle = latest.prevTitle;
  if (nextPrevTitle === undefined && prevTitle !== currTitle) {
    nextPrevTitle = prevTitle;
    changed = true;
  }

  let nextPrevBlocks = latest.prevBlocks;
  for (const prevBlk of prevBlocks) {
    if (!prevOrderSet.has(prevBlk.id)) continue;
    if (Object.prototype.hasOwnProperty.call(nextPrevBlocks, prevBlk.id)) {
      continue;
    }
    const currBlk = currById.get(prevBlk.id);
    if (!currBlk || !blocksEqual(prevBlk, currBlk)) {
      if (nextPrevBlocks === latest.prevBlocks) {
        nextPrevBlocks = { ...latest.prevBlocks };
      }
      nextPrevBlocks[prevBlk.id] = cloneBlock(prevBlk);
      changed = true;
    }
  }

  if (!changed) return history;

  const updatedLatest: TabVersionEntry = {
    ...latest,
    ...(nextPrevTitle !== undefined ? { prevTitle: nextPrevTitle } : {}),
    prevBlocks: nextPrevBlocks,
  };
  return [updatedLatest, ...history.slice(1)];
}

/**
 * Trims history to stay strictly within both entry count and serialized byte ceilings,
 * dropping oldest automatic checkpoints first while keeping recent history intact.
 */
export function pruneVersionHistory(
  history: TabVersionEntry[],
  maxEntries: number = MAX_VERSION_HISTORY,
  maxBytes: number = MAX_HISTORY_BYTES,
): TabVersionEntry[] {
  const trimmed = [...history];

  // Because reverse-deltas chain backward from index 0, pruning MUST always trim from the tail
  // so every surviving entry reconstructs cleanly with zero broken links.
  while (trimmed.length > maxEntries) {
    trimmed.pop();
  }

  while (trimmed.length > 1 && JSON.stringify(trimmed).length > maxBytes) {
    trimmed.pop();
  }

  return trimmed;
}

export function shouldAutoCheckpoint(
  tab: DocTab,
  nowMs: number = Date.now(),
): boolean {
  const history = tab.meta.history;
  if (!history || history.length === 0) {
    // Only auto-checkpoint once the note actually has some meaningful content
    const hasContent =
      Boolean(tab.title.trim()) ||
      tab.blocks.some((b) => b.text.trim().length > 0);
    return hasContent;
  }
  const latestMs = Date.parse(history[0].timestamp);
  if (Number.isNaN(latestMs)) return true;
  return nowMs - latestMs >= AUTO_CHECKPOINT_INTERVAL_MS;
}

/**
 * Records either a fresh reverse-delta checkpoint (when forced or past the auto interval)
 * or updates the latest delta anchor so continuous typing never breaks past reconstruction.
 */
export function recordTabEditHistory(
  prevTab: DocTab,
  nextTitle: string,
  nextBlocks: DocBlock[],
  options?: {
    forceCheckpoint?: boolean;
    label?: string;
    manual?: boolean;
    nowIso?: string;
  },
): TabVersionEntry[] | undefined {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const existing = prevTab.meta.history;

  const shouldCreateNew =
    Boolean(options?.forceCheckpoint) ||
    Boolean(options?.manual) ||
    shouldAutoCheckpoint(prevTab, nowMs);

  if (shouldCreateNew) {
    const entry = createReverseDeltaEntry(
      prevTab.title,
      prevTab.blocks,
      nextTitle,
      nextBlocks,
      {
        label: options?.label,
        manual: options?.manual,
        timestamp: nowIso,
      },
    );
    if (!entry) return existing;
    return pruneVersionHistory([entry, ...(existing ?? [])]);
  }

  return keepLatestDeltaAnchored(
    existing,
    prevTab.title,
    prevTab.blocks,
    nextTitle,
    nextBlocks,
  );
}

/**
 * Captures an explicit manual checkpoint on `tab` (even if no edits occurred since last edit).
 */
export function saveManualCheckpointOnTab(
  tab: DocTab,
  label?: string,
  nowIso: string = new Date().toISOString(),
): DocTab {
  const entry: TabVersionEntry = {
    id: createId('ver'),
    timestamp: nowIso,
    label: label?.trim() ? label.trim().slice(0, 120) : 'Saved checkpoint',
    manual: true,
    prevOrder: tab.blocks.map((b) => b.id),
    prevBlocks: {},
  };

  const nextHistory = pruneVersionHistory([entry, ...(tab.meta.history ?? [])]);
  return {
    ...tab,
    meta: {
      ...tab.meta,
      history: nextHistory,
    },
  };
}

export interface ReconstructedVersion {
  entry: TabVersionEntry;
  title: string;
  blocks: DocBlock[];
  changedBlockCount: number;
}

/**
 * Reconstructs every stored historical version of `tab` (newest to oldest)
 * by stepping backward from the live note through its reverse-delta log.
 */
export function reconstructTabVersions(tab: DocTab): ReconstructedVersion[] {
  const history = tab.meta.history ?? [];
  if (history.length === 0) return [];

  const versions: ReconstructedVersion[] = [];
  let cursorTitle = tab.title;
  let cursorBlocks = tab.blocks;

  for (const entry of history) {
    const cursorById = new Map<string, DocBlock>(
      cursorBlocks.map((b) => [b.id, b]),
    );
    const prevTitle =
      entry.prevTitle !== undefined ? entry.prevTitle : cursorTitle;
    const prevBlocks: DocBlock[] = [];
    for (const id of entry.prevOrder) {
      const restored = entry.prevBlocks[id] ?? cursorById.get(id);
      if (restored) {
        prevBlocks.push(cloneBlock(restored));
      }
    }

    const changedBlockCount =
      Object.keys(entry.prevBlocks).length +
      Math.max(0, cursorBlocks.length - entry.prevOrder.length);

    versions.push({
      entry,
      title: prevTitle,
      blocks: prevBlocks,
      changedBlockCount,
    });

    cursorTitle = prevTitle;
    cursorBlocks = prevBlocks;
  }

  return versions;
}

/**
 * Restores `tab` to the historical version identified by `versionId`, first
 * saving the current live state as a reverse-delta checkpoint so restoring is reversible.
 */
export function restoreTabToVersion(
  tab: DocTab,
  versionId: string,
  nowIso: string = new Date().toISOString(),
): DocTab {
  const versions = reconstructTabVersions(tab);
  const target = versions.find((v) => v.entry.id === versionId);
  if (!target) return tab;

  const formattedDate = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(target.entry.timestamp));

  const nextHistory = recordTabEditHistory(tab, target.title, target.blocks, {
    forceCheckpoint: true,
    label: `Before restoring ${formattedDate}`,
    nowIso,
  });

  return {
    ...tab,
    title: target.title,
    blocks: target.blocks.map((b) => cloneBlock(b)),
    meta: {
      ...tab.meta,
      history: nextHistory,
    },
    updatedAt: nowIso.slice(0, 10),
  };
}
