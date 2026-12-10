/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { ChevronRight, Cloud, ListChecks, Menu, Undo2, X } from 'lucide-react';
import { DeleteTabModal } from './components/DeleteTabModal';
import { DocSidebar, type EditorVariantId } from './components/DocSidebar';
import { DocumentEditor } from './components/DocumentEditor';
import { DriveSyncModal } from './components/DriveSyncModal';
import {
  MetadataInspector,
  type InspectorTarget,
} from './components/MetadataInspector';
import { PortabilityModal } from './components/PortabilityModal';
import { SearchModal } from './components/SearchModal';
import { VersionHistoryDrawer } from './components/VersionHistoryDrawer';
import { generateStressWorkspace } from './data/stressWorkspace';
import {
  ARCHIVE_TAB_ID,
  COMPLETED_TASKS_TAB_ID,
  getTabAncestors,
  getTabDeletionSummary,
  getTabSubtreeIds,
  isTabInArchive,
} from './domain/taskEngine';
import { useCloudSync } from './hooks/useCloudSync';
import { useDocWorkspace } from './hooks/useDocWorkspace';
import { en } from './i18n/en';
import { initAuth } from './storage/googleAuth';

interface UndoToastState {
  id: number;
  message: string;
  showUndo: boolean;
}

const EDITOR_VARIANT_STORAGE_KEY = 'draftline_editor_variant_v1';

function loadInitialEditorVariant(): EditorVariantId {
  try {
    const saved = window.localStorage.getItem(EDITOR_VARIANT_STORAGE_KEY);
    if (saved === 'blocks' || saved === 'folio') return saved;
  } catch {
    // Ignore storage read restrictions
  }
  return 'blocks';
}

export default function App() {
  const {
    data,
    loaded,
    allTags,
    collatedTasks,
    canUndo,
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
  } = useDocWorkspace();

  const [activeTabId, setActiveTabId] = useState<string | null>(
    data.tabs[0]?.id ?? null,
  );
  const [highlightedBlockId, setHighlightedBlockId] = useState<string | null>(
    null,
  );
  const [inspectorTarget, setInspectorTarget] =
    useState<InspectorTarget | null>(null);
  const [pendingDeleteTabId, setPendingDeleteTabId] = useState<string | null>(
    null,
  );
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const [editorVariant, setEditorVariant] = useState<EditorVariantId>(() =>
    loadInitialEditorVariant(),
  );
  const handleSelectEditorVariant = useCallback((next: EditorVariantId) => {
    setEditorVariant(next);
    try {
      window.localStorage.setItem(EDITOR_VARIANT_STORAGE_KEY, next);
    } catch {
      // Ignore storage write restrictions
    }
  }, []);
  const [portabilityOpen, setPortabilityOpen] = useState(false);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [driveUser, setDriveUser] = useState<User | null>(null);
  const [driveHasToken, setDriveHasToken] = useState(false);
  const [lastSyncedSnapshot, setLastSyncedSnapshot] = useState<string | null>(
    null,
  );
  const [lastSyncedModifiedTime, setLastSyncedModifiedTime] = useState<
    string | null
  >(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [historyTabId, setHistoryTabId] = useState<string | null>(null);
  const [pendingFocusTitleTabId, setPendingFocusTitleTabId] = useState<
    string | null
  >(null);

  const showToast = useCallback((message: string, showUndo = true) => {
    setUndoToast({ id: Date.now(), message, showUndo });
  }, []);

  useEffect(() => {
    if (!undoToast) return;
    const timer = window.setTimeout(() => {
      setUndoToast((cur) => (cur?.id === undoToast.id ? null : cur));
    }, 7000);
    return () => window.clearTimeout(timer);
  }, [undoToast]);

  const handleUndo = useCallback(() => {
    const didUndo = undo();
    if (didUndo) {
      setPendingDeleteTabId(null);
      setUndoToast({
        id: Date.now(),
        message: 'Undid last change.',
        showUndo: false,
      });
    }
  }, [undo]);

  // Global Cmd/Ctrl+K (Search) and Cmd/Ctrl+Z (Undo outside text inputs)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
        return;
      }
      const key = event.key.toLowerCase();

      if (key === 'k') {
        event.preventDefault();
        setSearchOpen((open) => !open);
        return;
      }

      if (key !== 'z') return;

      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT' ||
          activeEl.isContentEditable)
      ) {
        return;
      }

      if (!canUndo) return;
      event.preventDefault();
      handleUndo();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canUndo, handleUndo]);

  useEffect(() => {
    const unsubscribe = initAuth(
      (user) => {
        setDriveUser(user);
        setDriveHasToken(true);
      },
      (user) => {
        setDriveUser(user);
        setDriveHasToken(false);
      },
    );
    return () => unsubscribe();
  }, []);

  const cloudSync = useCloudSync({
    user: driveUser,
    data,
    loaded,
    onApplyRemoteWorkspace: (remote) => {
      restoreWorkspaceJson(remote);
      setActiveTabId((cur) =>
        cur && remote.tabs.some((t) => t.id === cur)
          ? cur
          : (remote.tabs[0]?.id ?? null),
      );
    },
  });

  // If a first-time browser link detects both local edits and existing cloud tabs, open the chooser
  useEffect(() => {
    if (cloudSync.pendingConflict) {
      setDriveModalOpen(true);
    }
  }, [cloudSync.pendingConflict]);

  const activeTab = useMemo(
    () =>
      data.tabs.find((t) => t.id === activeTabId) ?? data.tabs[0] ?? null,
    [data.tabs, activeTabId],
  );

  const deletionSummary = useMemo(
    () =>
      pendingDeleteTabId
        ? getTabDeletionSummary(data.tabs, pendingDeleteTabId)
        : null,
    [data.tabs, pendingDeleteTabId],
  );

  const breadcrumbs = useMemo(() => {
    if (!activeTab) return [];
    return getTabAncestors(data.tabs, activeTab.id).map((t) => ({
      id: t.id,
      label: t.title || en.editor.untitledTab,
    }));
  }, [activeTab, data.tabs]);

  const findFallbackTabId = (excludedIds: Set<string>): string | null => {
    const nonArchived = data.tabs.find(
      (t) =>
        !excludedIds.has(t.id) &&
        t.id !== ARCHIVE_TAB_ID &&
        !isTabInArchive(data.tabs, t.id),
    );
    if (nonArchived) return nonArchived.id;
    const anyRemaining = data.tabs.find((t) => !excludedIds.has(t.id));
    return anyRemaining?.id ?? null;
  };

  const handleSelectTab = (tabId: string) => {
    setActiveTabId(tabId);
  };

  const handleJumpToBlock = (tabId: string, blockId: string) => {
    setActiveTabId(tabId);
    setHighlightedBlockId(blockId);
  };

  const handleAddTab = (parentId: string | null) => {
    const created = addTab(parentId);
    setActiveTabId(created.id);
    setPendingFocusTitleTabId(created.id);
    setMobileSidebarOpen(false);
  };

  const handleCreateSubNoteFromLink = (
    parentTabId: string,
    rawTitle: string,
    openAfter = false,
  ) => {
    const cleaned = rawTitle.trim();
    if (!cleaned) return;
    const existingChild = data.tabs.find(
      (t) =>
        t.parentId === parentTabId &&
        t.title.trim().toLowerCase() === cleaned.toLowerCase(),
    );
    if (existingChild) {
      if (openAfter) setActiveTabId(existingChild.id);
      return;
    }
    const created = addTab(parentTabId, cleaned);
    if (openAfter) {
      setActiveTabId(created.id);
    } else {
      showToast(`Created sub-note "${cleaned}".`);
    }
  };

  const handleRequestDeleteTab = (tabId: string) => {
    const target = data.tabs.find((t) => t.id === tabId);
    if (!target || target.isRootDoc) return;
    setPendingDeleteTabId(tabId);
  };

  const handleConfirmDeleteTab = (tabId: string) => {
    const summary = getTabDeletionSummary(data.tabs, tabId);
    const removedSubtree = getTabSubtreeIds(data.tabs, tabId);
    deleteTab(tabId);
    setPendingDeleteTabId(null);

    if (activeTab && removedSubtree.has(activeTab.id)) {
      setActiveTabId(findFallbackTabId(removedSubtree));
    }
    if (inspectorTarget && removedSubtree.has(inspectorTarget.tabId)) {
      setInspectorTarget(null);
    }

    if (summary) {
      const subSuffix =
        summary.subTabCount > 0
          ? ` and ${summary.subTabCount} ${summary.subTabCount === 1 ? 'sub-note' : 'sub-notes'}`
          : '';
      showToast(`Deleted "${summary.tabTitle}"${subSuffix}.`, true);
    }
  };

  const handleArchiveTab = (tabId: string) => {
    const target = data.tabs.find((t) => t.id === tabId);
    if (
      !target ||
      target.isRootDoc ||
      target.id === ARCHIVE_TAB_ID ||
      target.id === COMPLETED_TASKS_TAB_ID
    ) {
      return;
    }

    const movedSubtree = getTabSubtreeIds(data.tabs, tabId);
    const didArchive = archiveTab(tabId);
    setPendingDeleteTabId(null);

    if (didArchive) {
      if (activeTab && movedSubtree.has(activeTab.id)) {
        setActiveTabId(findFallbackTabId(movedSubtree));
      }
      showToast(
        `Moved "${target.title || en.editor.untitledTab}" to Archive.`,
        true,
      );
    }
  };

  const handleRestoreTab = (tabId: string) => {
    const target = data.tabs.find((t) => t.id === tabId);
    if (!target) return;
    const savedOrigin = target.meta.archivedFromPath;
    const didRestore = restoreArchivedTab(tabId);
    if (didRestore) {
      showToast(
        savedOrigin
          ? `Restored "${target.title || en.editor.untitledTab}" back to ${savedOrigin}.`
          : `Restored "${target.title || en.editor.untitledTab}" from Archive.`,
        true,
      );
    }
  };

  const handleArchiveCompletedTasks = (tabId: string) => {
    const count = archiveCompletedTasks(tabId);
    if (count > 0) {
      showToast(
        `Moved ${count} completed ${count === 1 ? 'task' : 'tasks'} to Archive → Completed Tasks.`,
        true,
      );
    }
  };

  const handleRestoreArchivedTask = (
    sourceArchiveTabId: string,
    blockId: string,
  ) => {
    const res = restoreArchivedTask(sourceArchiveTabId, blockId);
    if (res.restoredCount > 0) {
      showToast(
        `Restored ${res.restoredCount === 1 ? 'task' : `${res.restoredCount} tasks`} to "${res.destinationTitle}".`,
        true,
      );
    }
  };

  const handleRestoreArchivedSection = (
    sourceArchiveTabId: string,
    headingBlockId: string,
  ) => {
    const res = restoreArchivedTaskSection(sourceArchiveTabId, headingBlockId);
    if (res.restoredCount > 0) {
      showToast(
        `Restored ${res.restoredCount} ${res.restoredCount === 1 ? 'task' : 'tasks'} to "${res.destinationTitle}".`,
        true,
      );
    }
  };

  const handleSaveNoteCheckpoint = (tabId: string, label?: string) => {
    saveNoteCheckpoint(tabId, label);
    showToast('Saved version checkpoint.', false);
  };

  const handleRestoreNoteVersion = (tabId: string, versionId: string) => {
    const didRestore = restoreNoteVersion(tabId, versionId);
    if (didRestore) {
      showToast('Restored earlier version of note.', true);
    }
  };

  const handleDeleteTag = (tag: string) => {
    deleteTag(tag);
    showToast(`Deleted tag #${tag}.`, true);
  };

  const handleImportMarkdown = (markdown: string, filename: string) => {
    const created = importMarkdownTab(markdown, filename);
    setActiveTabId(created.id);
  };

  return (
    <div className="min-h-screen flex bg-[#FFFFFF] text-[#111827]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-[#1D4ED8] focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-white"
      >
        {en.app.skipToContent}
      </a>

      <DocSidebar
        tabs={data.tabs}
        collatedTasks={collatedTasks}
        activeTabId={activeTab?.id ?? null}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onSelectTab={handleSelectTab}
        onJumpToHeading={handleJumpToBlock}
        onAddTab={handleAddTab}
        onRenameTab={updateTabTitle}
        onToggleCollapse={toggleTabCollapsed}
        onOpenTabSettings={(tabId) =>
          setInspectorTarget({ kind: 'tab', tabId })
        }
        onDeleteTab={handleRequestDeleteTab}
        onArchiveTab={handleArchiveTab}
        onRestoreTab={handleRestoreTab}
        onReorderTabs={reorderTabs}
        onMoveBlockToTab={moveTaskToTab}
        driveUserLabel={
          cloudSync.isLiveActive && driveUser
            ? `Live · ${driveUser.displayName?.split(' ')[0] || driveUser.email || 'Synced'}`
            : driveHasToken && driveUser
              ? `Drive · ${driveUser.displayName?.split(' ')[0] || driveUser.email || 'Connected'}`
              : null
        }
        onOpenSearch={() => setSearchOpen(true)}
        onOpenDriveSync={() => setDriveModalOpen(true)}
        onOpenPortability={() => setPortabilityOpen(true)}
        onResetSample={() => {
          resetToSample();
          setActiveTabId('tab_root');
          showToast('Reset workspace to sample.', true);
        }}
        onClearWorkspace={() => {
          clearToBlank();
          setActiveTabId('tab_root');
          showToast('Cleared workspace to a blank note.', true);
        }}
        editorVariant={editorVariant}
        onSelectEditorVariant={handleSelectEditorVariant}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Minimal Contextual Top Bar */}
        <header className="sticky top-0 z-20 flex h-12 items-center justify-between gap-4 border-b border-[#E5E7EB]/80 bg-[#FFFFFF]/95 backdrop-blur-sm px-4 sm:px-6">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label={en.nav.openMenu}
              className="lg:hidden flex h-9 w-9 items-center justify-center rounded-md text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827] shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>

            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-xs sm:text-sm min-w-0"
            >
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <div
                    key={crumb.id}
                    className="flex items-center gap-1.5 min-w-0"
                  >
                    {idx > 0 && (
                      <ChevronRight
                        className="h-3.5 w-3.5 text-[#9CA3AF] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    {!isLast ? (
                      <button
                        type="button"
                        onClick={() => handleSelectTab(crumb.id)}
                        className="text-[#6B7280] hover:text-[#111827] truncate whitespace-nowrap"
                      >
                        {crumb.label}
                      </button>
                    ) : (
                      <span className="font-medium text-[#111827] truncate whitespace-nowrap">
                        {crumb.label}
                      </span>
                    )}
                  </div>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDriveModalOpen(true)}
              title="Sync & storage options"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-[#FAFAFB] px-2.5 sm:px-3 py-1.5 text-xs font-medium text-[#374151] hover:border-[#D1D5DB] hover:bg-[#F3F4F6] hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
            >
              <Cloud className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" />
              <span className="hidden sm:inline">Sync</span>
            </button>

            {activeTab && (
              <button
                type="button"
                onClick={() => insertTaskHubBlock(activeTab.id)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E5E7EB] bg-[#FAFAFB] px-3 py-1.5 text-xs font-medium text-[#374151] hover:border-[#D1D5DB] hover:bg-[#F3F4F6] hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
              >
                <ListChecks className="h-3.5 w-3.5 shrink-0 text-[#4B5563]" />
                <span>{en.hub.insertButton}</span>
              </button>
            )}
          </div>
        </header>

        <main id="main-content" className="flex-1 min-w-0">
          {activeTab && (
            <DocumentEditor
              tab={activeTab}
              allTabs={data.tabs}
              allTags={allTags}
              allCollatedTasks={collatedTasks}
              highlightedBlockId={highlightedBlockId}
              autoFocusTitle={pendingFocusTitleTabId === activeTab.id}
              onTitleFocused={() => setPendingFocusTitleTabId(null)}
              onClearHighlight={() => setHighlightedBlockId(null)}
              onUpdateTitle={updateTabTitle}
              onUpdateTabMeta={updateTabMeta}
              onUpdateBlocks={updateTabBlocks}
              onReorderBlocks={reorderBlocks}
              onUpdateBlockMeta={updateBlockMeta}
              onUpdateTaskHubConfig={updateTaskHubConfig}
              onInsertTaskHub={insertTaskHubBlock}
              onAddTagOption={addTagOption}
              onToggleTask={toggleTask}
              onTogglePinTask={togglePinTask}
              onResetChecklist={resetChecklist}
              onOpenBlockMeta={(tabId, blockId) =>
                setInspectorTarget({ kind: 'block', tabId, blockId })
              }
              onOpenTabMeta={(tabId) =>
                setInspectorTarget({ kind: 'tab', tabId })
              }
              onOpenVersionHistory={(tabId) => setHistoryTabId(tabId)}
              onArchiveCompletedTasks={handleArchiveCompletedTasks}
              onRestoreArchivedNote={handleRestoreTab}
              onRestoreArchivedTask={handleRestoreArchivedTask}
              onRestoreArchivedSection={handleRestoreArchivedSection}
              onJumpToTab={handleSelectTab}
              onJumpToBlock={handleJumpToBlock}
              onCreateSubNote={handleCreateSubNoteFromLink}
              editorVariant={editorVariant}
            />
          )}
        </main>
      </div>

      <MetadataInspector
        target={inspectorTarget}
        tabs={data.tabs}
        availableTags={allTags}
        onClose={() => setInspectorTarget(null)}
        onRenameTab={updateTabTitle}
        onAddTagOption={addTagOption}
        onRenameTag={renameTag}
        onDeleteTag={handleDeleteTag}
        onUpdateBlockMeta={updateBlockMeta}
        onUpdateTabMeta={updateTabMeta}
        onMoveTaskToTab={moveTaskToTab}
        onJumpToTab={handleSelectTab}
      />

      <DeleteTabModal
        summary={deletionSummary}
        onCancel={() => setPendingDeleteTabId(null)}
        onArchiveInstead={handleArchiveTab}
        onConfirmDelete={handleConfirmDeleteTab}
      />

      <SearchModal
        isOpen={searchOpen}
        tabs={data.tabs}
        activeTabId={activeTab?.id ?? ''}
        onSelectResult={(tabId, blockId) => {
          if (blockId) {
            handleJumpToBlock(tabId, blockId);
          } else {
            handleSelectTab(tabId);
          }
        }}
        onClose={() => setSearchOpen(false)}
      />

      <VersionHistoryDrawer
        tab={
          historyTabId
            ? data.tabs.find((t) => t.id === historyTabId) ?? null
            : null
        }
        onSaveCheckpoint={handleSaveNoteCheckpoint}
        onRestoreVersion={handleRestoreNoteVersion}
        onClose={() => setHistoryTabId(null)}
      />

      <PortabilityModal
        open={portabilityOpen}
        data={data}
        onClose={() => setPortabilityOpen(false)}
        onImportMarkdown={handleImportMarkdown}
        onRestoreJson={restoreWorkspaceJson}
        onLoadStressDataset={(scale) => {
          const generated = generateStressWorkspace(scale);
          restoreWorkspaceJson(generated);
          setActiveTabId(generated.tabs[0]?.id ?? null);
        }}
      />

      <DriveSyncModal
        open={driveModalOpen}
        data={data}
        user={driveUser}
        hasToken={driveHasToken}
        cloudSync={cloudSync}
        lastSyncedSnapshot={lastSyncedSnapshot}
        lastSyncedModifiedTime={lastSyncedModifiedTime}
        onClose={() => setDriveModalOpen(false)}
        onAuthChange={(nextUser, nextHasToken) => {
          setDriveUser(nextUser);
          setDriveHasToken(nextHasToken);
        }}
        onWorkspaceLoadedFromDrive={(loadedData, fileMeta) => {
          restoreWorkspaceJson(loadedData);
          setActiveTabId(loadedData.tabs[0]?.id ?? null);
          setLastSyncedSnapshot(JSON.stringify(loadedData));
          setLastSyncedModifiedTime(fileMeta.modifiedTime ?? null);
        }}
        onWorkspaceSavedToDrive={(savedData, fileMeta) => {
          setLastSyncedSnapshot(JSON.stringify(savedData));
          setLastSyncedModifiedTime(fileMeta.modifiedTime ?? null);
        }}
      />

      {undoToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-lg border border-[#374151] bg-[#111827] px-3.5 py-2.5 text-xs text-[#F9FAFB] shadow-lg"
        >
          <span>{undoToast.message}</span>
          {undoToast.showUndo && canUndo && (
            <button
              type="button"
              onClick={handleUndo}
              className="inline-flex items-center gap-1 rounded bg-[#FFFFFF]/15 px-2 py-1 font-medium text-[#FFFFFF] hover:bg-[#FFFFFF]/25 transition-colors whitespace-nowrap"
            >
              <Undo2 className="h-3 w-3" />
              <span>Undo</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setUndoToast(null)}
            aria-label="Dismiss notification"
            className="flex h-5 w-5 items-center justify-center rounded text-[#9CA3AF] hover:bg-[#FFFFFF]/10 hover:text-[#FFFFFF]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
