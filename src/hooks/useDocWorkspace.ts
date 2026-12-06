import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BLANK_WORKSPACE, SAMPLE_WORKSPACE } from '../data/sampleWorkspace';
import { importMarkdownAsTab } from '../domain/portability';
import { pickNewTabColor } from '../domain/tabColors';
import {
  archiveCompletedTasksInTab,
  archiveTabInWorkspace,
  collateAllTasks,
  collectAllWorkspaceTags,
  createDefaultTaskHubConfig,
  createEmptyBlockMeta,
  createId,
  deleteTagFromWorkspace,
  getTabSubtreeIds,
  moveTaskBlockBetweenTabs,
  normalizeTag,
  recordTabEditHistory,
  renameTagInWorkspace,
  reorderDocBlocks,
  reorderTabTree,
  resetChecklistSubtree,
  restoreArchivedSection,
  restoreArchivedTaskBlock,
  restoreTabFromArchive,
  restoreTabToVersion,
  saveManualCheckpointOnTab,
  todayIsoDate,
  toggleTaskWithCascade,
  type DropPosition,
} from '../domain/taskEngine';
import {
  defaultStorageAdapter,
  type StorageAdapter,
} from '../storage/storageAdapter';
import type {
  BlockMetadata,
  DocBlock,
  DocTab,
  TabMetadata,
  TaskHubConfig,
  WorkspaceData,
} from '../types/doc';

const MAX_UNDO_SNAPSHOTS = 25;

function applyNoteEdit(
  tab: DocTab,
  nextTitle: string,
  nextBlocks: DocBlock[],
  nowDate: string,
  historyOptions?: { forceCheckpoint?: boolean; label?: string },
): DocTab {
  const nextHistory = recordTabEditHistory(
    tab,
    nextTitle,
    nextBlocks,
    historyOptions,
  );
  return {
    ...tab,
    title: nextTitle,
    blocks: nextBlocks,
    meta:
      nextHistory && nextHistory !== tab.meta.history
        ? { ...tab.meta, history: nextHistory }
        : tab.meta,
    updatedAt: nowDate,
  };
}

export function useDocWorkspace(adapter: StorageAdapter = defaultStorageAdapter) {
  const [data, setData] = useState<WorkspaceData>(SAMPLE_WORKSPACE);
  const [loaded, setLoaded] = useState(false);
  const [undoCount, setUndoCount] = useState(0);
  const skipNextSave = useRef(true);
  const dataRef = useRef<WorkspaceData>(data);
  const undoStackRef = useRef<WorkspaceData[]>([]);

  dataRef.current = data;

  const pushUndoSnapshot = useCallback((snapshot: WorkspaceData) => {
    const stack = undoStackRef.current;
    stack.push(snapshot);
    if (stack.length > MAX_UNDO_SNAPSHOTS) {
      stack.splice(0, stack.length - MAX_UNDO_SNAPSHOTS);
    }
    setUndoCount(stack.length);
  }, []);

  const applyUndoableUpdate = useCallback(
    (updater: (prev: WorkspaceData) => WorkspaceData): boolean => {
      const prev = dataRef.current;
      const next = updater(prev);
      if (next === prev) return false;
      pushUndoSnapshot(prev);
      dataRef.current = next;
      setData(next);
      return true;
    },
    [pushUndoSnapshot],
  );

  const undo = useCallback((): boolean => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return false;
    const previous = stack.pop()!;
    setUndoCount(stack.length);
    dataRef.current = previous;
    setData(previous);
    return true;
  }, []);

  useEffect(() => {
    let active = true;
    adapter.load().then((stored) => {
      if (!active) return;
      if (stored && stored.tabs.length > 0) {
        dataRef.current = stored;
        setData(stored);
      }
      setLoaded(true);
      skipNextSave.current = false;
    });
    return () => {
      active = false;
    };
  }, [adapter]);

  useEffect(() => {
    if (!loaded || skipNextSave.current) return;
    const timer = window.setTimeout(() => {
      void adapter.save(dataRef.current);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [adapter, data, loaded]);

  useEffect(() => {
    if (!loaded) return;
    const flushLocalSave = () => {
      if (!skipNextSave.current) {
        void adapter.save(dataRef.current);
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushLocalSave();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', flushLocalSave);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', flushLocalSave);
    };
  }, [adapter, loaded]);

  const collatedTasks = useMemo(() => collateAllTasks(data.tabs), [data.tabs]);

  const allTags = useMemo(
    () => collectAllWorkspaceTags(data.tabs, data.tags),
    [data.tabs, data.tags],
  );

  const addTab = useCallback((parentId: string | null = null, title = ''): DocTab => {
    const now = todayIsoDate();
    const baseTab: DocTab = {
      id: createId('tab'),
      parentId,
      title,
      order: Date.now(),
      collapsed: false,
      meta: { tags: [], links: [] },
      blocks: [
        {
          id: createId('blk'),
          type: 'paragraph',
          text: '',
          indent: 0,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    setData((prev) => {
      const autoColor = pickNewTabColor(prev.tabs, parentId);
      const newTab: DocTab = autoColor
        ? { ...baseTab, meta: { ...baseTab.meta, color: autoColor } }
        : baseTab;
      return {
        ...prev,
        tabs: prev.tabs
          .map((t) => (t.id === parentId ? { ...t, collapsed: false } : t))
          .concat(newTab),
      };
    });

    return baseTab;
  }, []);

  const updateTabTitle = useCallback((tabId: string, title: string) => {
    const now = todayIsoDate();
    setData((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) =>
        tab.id === tabId ? applyNoteEdit(tab, title, tab.blocks, now) : tab,
      ),
    }));
  }, []);

  const toggleTabCollapsed = useCallback((tabId: string) => {
    setData((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) =>
        tab.id === tabId ? { ...tab, collapsed: !tab.collapsed } : tab,
      ),
    }));
  }, []);

  const updateTabMeta = useCallback(
    (tabId: string, patch: Partial<TabMetadata>) => {
      const now = todayIsoDate();
      setData((prev) => {
        const addedTags = patch.tags ?? [];
        const mergedVocab = Array.from(new Set([...prev.tags, ...addedTags]));
        return {
          ...prev,
          tags: mergedVocab,
          tabs: prev.tabs.map((tab) =>
            tab.id === tabId
              ? { ...tab, meta: { ...tab.meta, ...patch }, updatedAt: now }
              : tab,
          ),
        };
      });
    },
    [],
  );

  const deleteTab = useCallback(
    (tabId: string) => {
      applyUndoableUpdate((prev) => {
        const target = prev.tabs.find((t) => t.id === tabId);
        if (!target || target.isRootDoc) return prev;
        const subtree = getTabSubtreeIds(prev.tabs, tabId);
        const remaining = prev.tabs.filter((t) => !subtree.has(t.id));
        return {
          ...prev,
          tabs: remaining.length > 0 ? remaining : BLANK_WORKSPACE.tabs,
        };
      });
    },
    [applyUndoableUpdate],
  );

  const archiveTab = useCallback(
    (tabId: string): boolean =>
      applyUndoableUpdate((prev) => {
        const nextTabs = archiveTabInWorkspace(prev.tabs, tabId);
        if (nextTabs === prev.tabs) return prev;
        return { ...prev, tabs: nextTabs };
      }),
    [applyUndoableUpdate],
  );

  const restoreArchivedTab = useCallback(
    (tabId: string): boolean =>
      applyUndoableUpdate((prev) => {
        const nextTabs = restoreTabFromArchive(prev.tabs, tabId);
        if (nextTabs === prev.tabs) return prev;
        return { ...prev, tabs: nextTabs };
      }),
    [applyUndoableUpdate],
  );

  const archiveCompletedTasks = useCallback(
    (tabId: string): number => {
      const prev = dataRef.current;
      const result = archiveCompletedTasksInTab(prev.tabs, tabId);
      if (result.archivedCount === 0) return 0;
      pushUndoSnapshot(prev);
      const next: WorkspaceData = { ...prev, tabs: result.tabs };
      dataRef.current = next;
      setData(next);
      return result.archivedCount;
    },
    [pushUndoSnapshot],
  );

  const restoreArchivedTask = useCallback(
    (
      sourceArchiveTabId: string,
      blockId: string,
    ): { restoredCount: number; destinationTitle: string } => {
      const prev = dataRef.current;
      const result = restoreArchivedTaskBlock(
        prev.tabs,
        sourceArchiveTabId,
        blockId,
      );
      if (result.restoredCount === 0) {
        return { restoredCount: 0, destinationTitle: '' };
      }
      pushUndoSnapshot(prev);
      const next: WorkspaceData = { ...prev, tabs: result.tabs };
      dataRef.current = next;
      setData(next);
      return {
        restoredCount: result.restoredCount,
        destinationTitle: result.destinationTitle,
      };
    },
    [pushUndoSnapshot],
  );

  const restoreArchivedTaskSection = useCallback(
    (
      sourceArchiveTabId: string,
      headingBlockId: string,
    ): { restoredCount: number; destinationTitle: string } => {
      const prev = dataRef.current;
      const result = restoreArchivedSection(
        prev.tabs,
        sourceArchiveTabId,
        headingBlockId,
      );
      if (result.restoredCount === 0) {
        return { restoredCount: 0, destinationTitle: '' };
      }
      pushUndoSnapshot(prev);
      const next: WorkspaceData = { ...prev, tabs: result.tabs };
      dataRef.current = next;
      setData(next);
      return {
        restoredCount: result.restoredCount,
        destinationTitle: result.destinationTitle,
      };
    },
    [pushUndoSnapshot],
  );

  const saveNoteCheckpoint = useCallback((tabId: string, label?: string) => {
    setData((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) =>
        tab.id === tabId ? saveManualCheckpointOnTab(tab, label) : tab,
      ),
    }));
  }, []);

  const restoreNoteVersion = useCallback(
    (tabId: string, versionId: string): boolean =>
      applyUndoableUpdate((prev) => {
        let changed = false;
        const nextTabs = prev.tabs.map((tab) => {
          if (tab.id !== tabId) return tab;
          const restored = restoreTabToVersion(tab, versionId);
          if (restored !== tab) changed = true;
          return restored;
        });
        if (!changed) return prev;
        return { ...prev, tabs: nextTabs };
      }),
    [applyUndoableUpdate],
  );

  const reorderTabs = useCallback(
    (draggedTabId: string, targetTabId: string, position: DropPosition) => {
      applyUndoableUpdate((prev) => {
        const nextTabs = reorderTabTree(
          prev.tabs,
          draggedTabId,
          targetTabId,
          position,
        );
        if (nextTabs === prev.tabs) return prev;
        return { ...prev, tabs: nextTabs };
      });
    },
    [applyUndoableUpdate],
  );

  const reorderBlocks = useCallback(
    (
      tabId: string,
      draggedBlockId: string,
      targetBlockId: string,
      position: DropPosition,
    ) => {
      const now = todayIsoDate();
      setData((prev) => ({
        ...prev,
        tabs: prev.tabs.map((tab) => {
          if (tab.id !== tabId) return tab;
          const nextBlocks = reorderDocBlocks(
            tab.blocks,
            draggedBlockId,
            targetBlockId,
            position,
            now,
          );
          return applyNoteEdit(tab, tab.title, nextBlocks, now);
        }),
      }));
    },
    [],
  );

  const updateTabBlocks = useCallback(
    (tabId: string, updater: (blocks: DocBlock[]) => DocBlock[]) => {
      const now = todayIsoDate();
      setData((prev) => ({
        ...prev,
        tabs: prev.tabs.map((tab) => {
          if (tab.id !== tabId) return tab;
          const nextBlocks = updater(tab.blocks);
          return applyNoteEdit(tab, tab.title, nextBlocks, now);
        }),
      }));
    },
    [],
  );

  const insertTaskHubBlock = useCallback(
    (tabId: string, afterBlockId?: string | null) => {
      const now = todayIsoDate();
      setData((prev) => ({
        ...prev,
        tabs: prev.tabs.map((tab) => {
          if (tab.id !== tabId) return tab;
          const hubBlock: DocBlock = {
            id: createId('blk_hub'),
            type: 'task-hub',
            text: tab.title ? `${tab.title} — Next Steps` : 'Task Hub',
            indent: 0,
            hubConfig: createDefaultTaskHubConfig({
              scope: tab.isRootDoc ? 'children' : 'branch',
              includeBridged: !tab.isRootDoc,
            }),
          };

          if (afterBlockId) {
            const idx = tab.blocks.findIndex((b) => b.id === afterBlockId);
            if (idx >= 0) {
              const nextBlocks = [
                ...tab.blocks.slice(0, idx + 1),
                hubBlock,
                ...tab.blocks.slice(idx + 1),
              ];
              return applyNoteEdit(tab, tab.title, nextBlocks, now);
            }
          }

          return applyNoteEdit(tab, tab.title, [...tab.blocks, hubBlock], now);
        }),
      }));
    },
    [],
  );

  const updateTaskHubConfig = useCallback(
    (tabId: string, blockId: string, patch: Partial<TaskHubConfig>) => {
      const now = todayIsoDate();
      setData((prev) => ({
        ...prev,
        tabs: prev.tabs.map((tab) => {
          if (tab.id !== tabId) return tab;
          const nextBlocks = tab.blocks.map((blk) =>
            blk.id === blockId
              ? {
                  ...blk,
                  hubConfig: {
                    ...(blk.hubConfig ?? createDefaultTaskHubConfig()),
                    ...patch,
                  },
                }
              : blk,
          );
          return applyNoteEdit(tab, tab.title, nextBlocks, now);
        }),
      }));
    },
    [],
  );

  const toggleTask = useCallback((tabId: string, blockId: string) => {
    const now = todayIsoDate();
    setData((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) => {
        if (tab.id !== tabId) return tab;
        const nextBlocks = toggleTaskWithCascade(tab.blocks, blockId, now);
        return applyNoteEdit(tab, tab.title, nextBlocks, now);
      }),
    }));
  }, []);

  const resetChecklist = useCallback((tabId: string, parentBlockId: string) => {
    const now = todayIsoDate();
    setData((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) => {
        if (tab.id !== tabId) return tab;
        const nextBlocks = resetChecklistSubtree(tab.blocks, parentBlockId);
        return applyNoteEdit(tab, tab.title, nextBlocks, now, {
          forceCheckpoint: true,
          label: 'Before resetting checklist',
        });
      }),
    }));
  }, []);

  const updateBlockMeta = useCallback(
    (tabId: string, blockId: string, patch: Partial<BlockMetadata>) => {
      const now = todayIsoDate();
      setData((prev) => {
        const addedTags = patch.tags ?? [];
        const mergedVocab = Array.from(new Set([...prev.tags, ...addedTags]));
        return {
          ...prev,
          tags: mergedVocab,
          tabs: prev.tabs.map((tab) => {
            if (tab.id !== tabId) return tab;
            const nextBlocks = tab.blocks.map((blk) =>
              blk.id === blockId
                ? {
                    ...blk,
                    meta: { ...(blk.meta ?? createEmptyBlockMeta()), ...patch },
                  }
                : blk,
            );
            return applyNoteEdit(tab, tab.title, nextBlocks, now);
          }),
        };
      });
    },
    [],
  );

  const togglePinTask = useCallback((tabId: string, blockId: string) => {
    const now = todayIsoDate();
    setData((prev) => ({
      ...prev,
      tabs: prev.tabs.map((tab) => {
        if (tab.id !== tabId) return tab;
        const nextBlocks = tab.blocks.map((blk) => {
          if (blk.id !== blockId) return blk;
          const currentMeta = blk.meta ?? createEmptyBlockMeta();
          return {
            ...blk,
            meta: { ...currentMeta, pinned: !currentMeta.pinned },
          };
        });
        return applyNoteEdit(tab, tab.title, nextBlocks, now);
      }),
    }));
  }, []);

  const moveTaskToTab = useCallback(
    (sourceTabId: string, blockId: string, destTabId: string) => {
      applyUndoableUpdate((prev) => {
        const nextTabs = moveTaskBlockBetweenTabs(
          prev.tabs,
          sourceTabId,
          blockId,
          destTabId,
        );
        if (nextTabs === prev.tabs) return prev;
        return { ...prev, tabs: nextTabs };
      });
    },
    [applyUndoableUpdate],
  );

  const addTagOption = useCallback((rawTag: string): string => {
    const cleaned = normalizeTag(rawTag);
    if (!cleaned) return '';
    setData((prev) => {
      if (prev.tags.includes(cleaned)) return prev;
      return { ...prev, tags: [...prev.tags, cleaned] };
    });
    return cleaned;
  }, []);

  const renameTag = useCallback(
    (oldTag: string, rawNewTag: string) => {
      applyUndoableUpdate((prev) => renameTagInWorkspace(prev, oldTag, rawNewTag));
    },
    [applyUndoableUpdate],
  );

  const deleteTag = useCallback(
    (tagToDelete: string) => {
      applyUndoableUpdate((prev) => deleteTagFromWorkspace(prev, tagToDelete));
    },
    [applyUndoableUpdate],
  );

  const importMarkdownTab = useCallback(
    (markdown: string, filename: string): DocTab => {
      const prev = dataRef.current;
      const rootTab = prev.tabs.find((t) => t.isRootDoc);
      let createdTab = importMarkdownAsTab(markdown, filename, prev.tabs.length);
      if (rootTab) {
        createdTab = { ...createdTab, parentId: rootTab.id };
      }
      const importedTags = collectAllWorkspaceTags([createdTab], prev.tags);
      const next: WorkspaceData = {
        ...prev,
        tags: importedTags,
        tabs: [...prev.tabs, createdTab],
      };
      dataRef.current = next;
      setData(next);
      return createdTab;
    },
    [],
  );

  const restoreWorkspaceJson = useCallback((nextData: WorkspaceData) => {
    dataRef.current = nextData;
    setData(nextData);
  }, []);

  const resetToSample = useCallback(() => {
    applyUndoableUpdate(() => SAMPLE_WORKSPACE);
  }, [applyUndoableUpdate]);

  const clearToBlank = useCallback(() => {
    applyUndoableUpdate(() => BLANK_WORKSPACE);
  }, [applyUndoableUpdate]);

  return {
    data,
    loaded,
    allTags,
    collatedTasks,
    canUndo: undoCount > 0,
    undo,
    addTab,
    updateTabTitle,
    toggleTabCollapsed,
    updateTabMeta,
    deleteTab,
    archiveTab,
    restoreArchivedTab,
    archiveCompletedTasks,
    restoreArchivedTask,
    restoreArchivedTaskSection,
    saveNoteCheckpoint,
    restoreNoteVersion,
    reorderTabs,
    updateTabBlocks,
    reorderBlocks,
    insertTaskHubBlock,
    updateTaskHubConfig,
    toggleTask,
    resetChecklist,
    updateBlockMeta,
    togglePinTask,
    moveTaskToTab,
    addTagOption,
    renameTag,
    deleteTag,
    importMarkdownTab,
    restoreWorkspaceJson,
    resetToSample,
    clearToBlank,
  };
}
