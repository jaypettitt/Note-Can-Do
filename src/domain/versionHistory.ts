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

export interface ColdRevisionSnapshot {
  id: string;
  tabId: string;
  timestamp: string;
  label?: string;
  manual?: boolean;
  title: string;
  blocks: DocBlock[];
  changedBlockCount: number;
}

/**
 * Reconstructs every stored historical version from an arbitrary live state and
 * reverse-delta array (newest to oldest).
 */
function reconstructVersionsFromState(
  liveTitle: string,
  liveBlocks: DocBlock[],
  history: TabVersionEntry[],
): ReconstructedVersion[] {
  if (history.length === 0) return [];

  const versions: ReconstructedVersion[] = [];
  let cursorTitle = liveTitle;
  let cursorBlocks = liveBlocks;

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
 * Trims hot history to stay within both entry count and serialized byte ceilings,
 * reconstructing any dropped tail entries into self-contained `ColdRevisionSnapshot`s
 * BEFORE pruning so older revisions can be persisted to cold storage without loss.
 */
export function pruneVersionHistoryWithOverflow(
  tabId: string,
  liveTitle: string,
  liveBlocks: DocBlock[],
  history: TabVersionEntry[],
  maxEntries: number = MAX_VERSION_HISTORY,
  maxBytes: number = MAX_HISTORY_BYTES,
): { history: TabVersionEntry[]; overflowed: ColdRevisionSnapshot[] } {
  const trimmed = [...history];

  while (trimmed.length > maxEntries) {
    trimmed.pop();
  }

  while (trimmed.length > 1 && JSON.stringify(trimmed).length > maxBytes) {
    trimmed.pop();
  }

  if (trimmed.length === history.length) {
    return { history: trimmed, overflowed: [] };
  }

  // Reconstruct the full chain BEFORE dropping so every spilled entry is a complete,
  // independently verifiable snapshot with zero broken delta dependencies.
  const fullReconstructed = reconstructVersionsFromState(
    liveTitle,
    liveBlocks,
    history,
  );
  const overflowed: ColdRevisionSnapshot[] = fullReconstructed
    .slice(trimmed.length)
    .map((ver) => ({
      id: ver.entry.id,
      tabId,
      timestamp: ver.entry.timestamp,
      ...(ver.entry.label ? { label: ver.entry.label } : {}),
      ...(ver.entry.manual ? { manual: true } : {}),
      title: ver.title,
      blocks: ver.blocks.map((b) => cloneBlock(b)),
      changedBlockCount: ver.changedBlockCount,
    }));

  return { history: trimmed, overflowed };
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
 * or updates the latest delta anchor, returning both the updated hot history and any
 * overflowed cold snapshots ready for non-purging IndexedDB storage.
 */
export function recordTabEditHistoryWithOverflow(
  prevTab: DocTab,
  nextTitle: string,
  nextBlocks: DocBlock[],
  options?: {
    forceCheckpoint?: boolean;
    label?: string;
    manual?: boolean;
    nowIso?: string;
    maxEntries?: number;
    maxBytes?: number;
  },
): {
  history: TabVersionEntry[] | undefined;
  overflowed: ColdRevisionSnapshot[];
} {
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
    if (!entry) return { history: existing, overflowed: [] };
    return pruneVersionHistoryWithOverflow(
      prevTab.id,
      nextTitle,
      nextBlocks,
      [entry, ...(existing ?? [])],
      options?.maxEntries,
      options?.maxBytes,
    );
  }

  return {
    history: keepLatestDeltaAnchored(
      existing,
      prevTab.title,
      prevTab.blocks,
      nextTitle,
      nextBlocks,
    ),
    overflowed: [],
  };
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
  return recordTabEditHistoryWithOverflow(prevTab, nextTitle, nextBlocks, options)
    .history;
}

/**
 * Captures an explicit manual checkpoint on `tab` and returns any overflowed cold snapshots.
 */
export function saveManualCheckpointWithOverflow(
  tab: DocTab,
  label?: string,
  nowIso: string = new Date().toISOString(),
  maxEntries: number = MAX_VERSION_HISTORY,
  maxBytes: number = MAX_HISTORY_BYTES,
): { tab: DocTab; overflowed: ColdRevisionSnapshot[] } {
  const entry: TabVersionEntry = {
    id: createId('ver'),
    timestamp: nowIso,
    label: label?.trim() ? label.trim().slice(0, 120) : 'Saved checkpoint',
    manual: true,
    prevOrder: tab.blocks.map((b) => b.id),
    prevBlocks: {},
  };

  const { history: nextHistory, overflowed } = pruneVersionHistoryWithOverflow(
    tab.id,
    tab.title,
    tab.blocks,
    [entry, ...(tab.meta.history ?? [])],
    maxEntries,
    maxBytes,
  );

  return {
    tab: {
      ...tab,
      meta: {
        ...tab.meta,
        history: nextHistory,
      },
    },
    overflowed,
  };
}

/**
 * Captures an explicit manual checkpoint on `tab` (even if no edits occurred since last edit).
 */
export function saveManualCheckpointOnTab(
  tab: DocTab,
  label?: string,
  nowIso: string = new Date().toISOString(),
): DocTab {
  return saveManualCheckpointWithOverflow(tab, label, nowIso).tab;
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
  return reconstructVersionsFromState(
    tab.title,
    tab.blocks,
    tab.meta.history ?? [],
  );
}

/**
 * Restores `tab` to an explicit historical snapshot (works identically for both
 * inline hot revisions and archived cold revisions), first saving the live state
 * as a reverse-delta checkpoint so restoring is always reversible.
 */
export function restoreTabToSnapshot(
  tab: DocTab,
  snapshot: { title: string; blocks: DocBlock[]; timestamp: string },
  nowIso: string = new Date().toISOString(),
): { tab: DocTab; overflowed: ColdRevisionSnapshot[] } {
  const formattedDate = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(snapshot.timestamp));

  const clonedBlocks = snapshot.blocks.map((b) => cloneBlock(b));
  const { history: nextHistory, overflowed } = recordTabEditHistoryWithOverflow(
    tab,
    snapshot.title,
    clonedBlocks,
    {
      forceCheckpoint: true,
      label: `Before restoring ${formattedDate}`,
      nowIso,
    },
  );

  return {
    tab: {
      ...tab,
      title: snapshot.title,
      blocks: clonedBlocks,
      meta: {
        ...tab.meta,
        history: nextHistory,
      },
      updatedAt: nowIso.slice(0, 10),
    },
    overflowed,
  };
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

  return restoreTabToSnapshot(
    tab,
    {
      title: target.title,
      blocks: target.blocks,
      timestamp: target.entry.timestamp,
    },
    nowIso,
  ).tab;
}

/**
 * Produces a self-contained, timestamped JSON audit bundle containing the live
 * note alongside all hot and archived cold revisions (newest to oldest).
 */
export function buildNoteHistoryExportJson(
  tab: DocTab,
  coldRevisions: ColdRevisionSnapshot[] = [],
): string {
  const hotVersions = reconstructTabVersions(tab);
  const hotIds = new Set(hotVersions.map((v) => v.entry.id));
  const uniqueCold = coldRevisions.filter((c) => !hotIds.has(c.id));

  const payload = {
    format: 'note-can-do-revision-log',
    version: 1,
    exportedAt: new Date().toISOString(),
    noteId: tab.id,
    current: {
      title: tab.title,
      updatedAt: tab.updatedAt,
      blocks: tab.blocks,
    },
    revisions: [
      ...hotVersions.map((v) => ({
        id: v.entry.id,
        tier: 'hot' as const,
        timestamp: v.entry.timestamp,
        label: v.entry.label,
        manual: Boolean(v.entry.manual),
        title: v.title,
        blocks: v.blocks,
      })),
      ...uniqueCold.map((c) => ({
        id: c.id,
        tier: 'cold' as const,
        timestamp: c.timestamp,
        label: c.label,
        manual: Boolean(c.manual),
        title: c.title,
        blocks: c.blocks,
      })),
    ],
  };

  return JSON.stringify(payload, null, 2);
}
