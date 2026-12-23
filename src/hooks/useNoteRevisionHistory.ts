import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildNoteHistoryExportJson,
  reconstructTabVersions,
} from '../domain/taskEngine';
import {
  getHistoryRetentionMode,
  loadColdRevisionsForTab,
  setHistoryRetentionMode,
  type ColdRevisionRecord,
  type HistoryRetentionMode,
} from '../storage/coldHistoryStore';
import type { DocBlock, DocTab } from '../types/doc';

export type { HistoryRetentionMode };

export interface TimelineRevision {
  id: string;
  tier: 'hot' | 'cold';
  timestamp: string;
  label?: string;
  manual: boolean;
  title: string;
  blocks: DocBlock[];
  changedBlockCount: number;
}

/**
 * Combines hot in-note delta revisions with cold IndexedDB spillover revisions
 * and manages the local revision retention preference so VersionHistoryDrawer
 * stays storage-agnostic.
 */
export function useNoteRevisionHistory(tab: DocTab | null) {
  const [coldRevisions, setColdRevisions] = useState<ColdRevisionRecord[]>([]);
  const [retentionMode, setRetentionModeState] = useState<HistoryRetentionMode>(
    () => getHistoryRetentionMode(),
  );

  const hotVersions = useMemo<TimelineRevision[]>(
    () =>
      tab
        ? reconstructTabVersions(tab).map((v) => ({
            id: v.entry.id,
            tier: 'hot',
            timestamp: v.entry.timestamp,
            label: v.entry.label,
            manual: Boolean(v.entry.manual),
            title: v.title,
            blocks: v.blocks,
            changedBlockCount: v.changedBlockCount,
          }))
        : [],
    [tab],
  );

  useEffect(() => {
    if (!tab) {
      setColdRevisions([]);
      return;
    }
    let cancelled = false;
    void loadColdRevisionsForTab(tab.id).then((records) => {
      if (!cancelled) {
        setColdRevisions(records);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [tab?.id, tab?.meta.history]);

  const coldVersions = useMemo<TimelineRevision[]>(() => {
    const hotIds = new Set(hotVersions.map((v) => v.id));
    return coldRevisions
      .filter((c) => !hotIds.has(c.id))
      .map((c) => ({
        id: c.id,
        tier: 'cold',
        timestamp: c.timestamp,
        label: c.label,
        manual: Boolean(c.manual),
        title: c.title,
        blocks: c.blocks,
        changedBlockCount: c.changedBlockCount,
      }));
  }, [hotVersions, coldRevisions]);

  const allVersions = useMemo(
    () => [...hotVersions, ...coldVersions],
    [hotVersions, coldVersions],
  );

  const setRetentionMode = useCallback((nextMode: HistoryRetentionMode) => {
    setRetentionModeState(nextMode);
    setHistoryRetentionMode(nextMode);
  }, []);

  const buildExportJson = useCallback(() => {
    if (!tab) return null;
    return buildNoteHistoryExportJson(tab, coldRevisions);
  }, [tab, coldRevisions]);

  return {
    hotVersions,
    coldVersions,
    allVersions,
    retentionMode,
    setRetentionMode,
    buildExportJson,
  };
}
