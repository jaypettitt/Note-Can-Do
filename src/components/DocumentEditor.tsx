import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCheck,
  Download,
  Hash,
  History,
  Palette,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { exportTabToMarkdown, triggerFileDownload } from '../domain/portability';
import { resolveTabColor } from '../domain/tabColors';
import {
  ARCHIVE_TAB_ID,
  COMPLETED_TASKS_TAB_ID,
  countArchivableCompletedTasks,
  getRelatedTasksForTab,
  getTabAncestors,
  isTabInArchive,
  normalizeTag,
} from '../domain/taskEngine';
import { en, formatLocaleDateTime } from '../i18n/en';
import type {
  CollatedTask,
  DocBlock,
  DocTab,
  TabMetadata,
  TaskHubConfig,
} from '../types/doc';
import { RelatedTasksSection } from './editor/RelatedTasksSection';
import { TrashIndexShelf } from './editor/TrashIndexShelf';
import { getInlineTagQuery } from './editor/editorMarkdown';
import { FolioNoteBody } from './editor/folioAdapter/FolioNoteBody';

interface DocumentEditorProps {
  tab: DocTab;
  allTabs: DocTab[];
  allTags: string[];
  allCollatedTasks: CollatedTask[];
  highlightedBlockId: string | null;
  autoFocusTitle?: boolean;
  onTitleFocused?: () => void;
  onClearHighlight: () => void;
  onUpdateTitle: (tabId: string, title: string) => void;
  onUpdateTabMeta: (tabId: string, patch: Partial<TabMetadata>) => void;
  onUpdateBlocks: (
    tabId: string,
    updater: (blocks: DocBlock[]) => DocBlock[],
  ) => void;
  onUpdateTaskHubConfig: (
    tabId: string,
    blockId: string,
    patch: Partial<TaskHubConfig>,
  ) => void;
  onAddTagOption: (rawTag: string) => string;
  onToggleTask: (
    tabId: string,
    blockId: string,
    source?: 'inline' | 'hub',
  ) => void;
  onTogglePinTask: (tabId: string, blockId: string) => void;
  onResetChecklist: (tabId: string, parentBlockId: string) => void;
  onOpenBlockMeta: (tabId: string, blockId: string) => void;
  onOpenTabMeta: (tabId: string) => void;
  onOpenVersionHistory: (tabId: string) => void;
  onClearCompletedTasks: (tabId: string) => void;
  onRestoreArchivedNote: (tabId: string) => void;
  onDeleteTab?: (tabId: string) => void;
  onJumpToTab: (tabId: string) => void;
  onJumpToBlock: (tabId: string, blockId: string) => void;
  onCreateSubNote?: (
    parentTabId: string,
    title: string,
    openAfter?: boolean,
  ) => void;
}

export function DocumentEditor({
  tab,
  allTabs,
  allTags,
  allCollatedTasks,
  highlightedBlockId,
  autoFocusTitle,
  onTitleFocused,
  onClearHighlight,
  onUpdateTitle,
  onUpdateTabMeta,
  onUpdateBlocks,
  onUpdateTaskHubConfig,
  onAddTagOption,
  onToggleTask,
  onTogglePinTask,
  onResetChecklist,
  onOpenBlockMeta,
  onOpenTabMeta,
  onOpenVersionHistory,
  onClearCompletedTasks,
  onRestoreArchivedNote,
  onDeleteTab,
  onJumpToTab,
  onJumpToBlock,
  onCreateSubNote,
}: DocumentEditorProps) {
  const [isTitleFocused, setIsTitleFocused] = useState(false);
  const [showRelated, setShowRelated] = useState(false);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const focusBodyRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setIsTitleFocused(false);
    setShowRelated(false);
  }, [tab.id]);

  // Immediately focus the Note title when a newly created Note or Sub-note opens
  useEffect(() => {
    if (!autoFocusTitle) return;
    const rafId = window.requestAnimationFrame(() => {
      const el = titleInputRef.current;
      if (el) {
        el.focus();
        el.select();
      }
      onTitleFocused?.();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [autoFocusTitle, tab.id, onTitleFocused]);

  // Clear temporary jump highlight after a brief pause
  useEffect(() => {
    if (!highlightedBlockId) return;
    const timer = window.setTimeout(() => {
      onClearHighlight();
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [highlightedBlockId, onClearHighlight]);

  const ancestors = useMemo(
    () => getTabAncestors(allTabs, tab.id),
    [allTabs, tab.id],
  );

  const resolvedColor = useMemo(
    () => resolveTabColor(allTabs, tab.id),
    [allTabs, tab.id],
  );

  const isArchiveRoot = tab.id === ARCHIVE_TAB_ID;
  const isCompletedTasksRoot = tab.id === COMPLETED_TASKS_TAB_ID;
  const isInsideArchive = useMemo(
    () => isTabInArchive(allTabs, tab.id),
    [allTabs, tab.id],
  );
  const isArchivedUserNote =
    isInsideArchive && !isArchiveRoot && !isCompletedTasksRoot;

  const archivableDoneCount = useMemo(
    () => (isInsideArchive ? 0 : countArchivableCompletedTasks(tab.blocks)),
    [isInsideArchive, tab.blocks],
  );

  const historyCount = tab.meta.history?.length ?? 0;

  const tabInheritedTags = useMemo(() => {
    const list: { tag: string; isDirect: boolean }[] = [];
    const seen = new Set<string>();
    for (const tag of tab.meta.tags) {
      seen.add(tag);
      list.push({ tag, isDirect: true });
    }
    for (const anc of ancestors) {
      if (anc.id === tab.id) continue;
      for (const tag of anc.meta.tags) {
        if (!seen.has(tag)) {
          seen.add(tag);
          list.push({ tag, isDirect: false });
        }
      }
    }
    return list;
  }, [ancestors, tab.id, tab.meta.tags]);

  const collatedByBlockId = useMemo(() => {
    const map = new Map<string, CollatedTask>();
    for (const t of allCollatedTasks) {
      if (t.tabId === tab.id) map.set(t.blockId, t);
    }
    return map;
  }, [allCollatedTasks, tab.id]);

  const hasBridgingHub = useMemo(
    () =>
      tab.blocks.some(
        (b) =>
          b.type === 'task-hub' &&
          (b.hubConfig?.includeBridged ?? true) &&
          b.hubConfig?.scope !== 'workspace',
      ),
    [tab.blocks],
  );

  const relatedTasks = useMemo(
    () => (hasBridgingHub ? [] : getRelatedTasksForTab(allCollatedTasks, tab.id)),
    [allCollatedTasks, tab.id, hasBridgingHub],
  );

  const attachTitleInlineTag = (chosenTag: string) => {
    const cleaned = normalizeTag(chosenTag);
    if (!cleaned) return;
    onAddTagOption(cleaned);

    const strippedTitle = tab.title
      .replace(/(?:^|\s)#[a-zA-Z][a-zA-Z0-9_-]*$/, '')
      .trimEnd();
    onUpdateTitle(tab.id, strippedTitle);

    const nextTags = tab.meta.tags.includes(cleaned)
      ? tab.meta.tags
      : [...tab.meta.tags, cleaned];
    onUpdateTabMeta(tab.id, { tags: nextTags });

    window.requestAnimationFrame(() => {
      const input = titleInputRef.current;
      if (input) {
        input.focus();
        const len = input.value.length;
        input.setSelectionRange(len, len);
      }
    });
  };

  const focusTitleAtEnd = () => {
    if (isArchiveRoot || isCompletedTasksRoot) return;
    const titleEl = titleInputRef.current;
    if (!titleEl) return;
    titleEl.focus();
    const len = titleEl.value.length;
    titleEl.setSelectionRange(len, len);
  };

  const handleExportSingleTab = () => {
    const parentTab = tab.parentId
      ? allTabs.find((t) => t.id === tab.parentId)
      : undefined;
    const md = exportTabToMarkdown(tab, parentTab?.title);
    const slug =
      (tab.title || 'untitled')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '') || 'note';
    triggerFileDownload(`${slug}.md`, md, 'text/markdown;charset=utf-8');
  };

  return (
    <div className="w-full">
      {/* Subtle full-width colour bar at the top of the document canvas (page remains crisp white) */}
      {resolvedColor && (
        <div
          aria-hidden="true"
          style={{ backgroundColor: resolvedColor.barHex }}
          className="h-1.5 w-full transition-colors duration-200"
        />
      )}

      <div className="mx-auto w-full max-w-3xl pl-8 pr-5 sm:px-10 py-8 sm:py-12">
        {/* Quiet top banner for any trashed note with one-click Restore & permanent Delete */}
        {isArchivedUserNote && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-xs text-[#4B5563]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              <Trash2 className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
              <span className="font-medium text-[#111827]">In Trash</span>
              {tab.meta.archivedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#6B7280]">
                    {formatLocaleDateTime(tab.meta.archivedAt)}
                  </span>
                </>
              )}
              {tab.meta.archivedFromPath && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate text-[#6B7280]">
                    From {tab.meta.archivedFromPath}
                  </span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onRestoreArchivedNote(tab.id)}
                className="inline-flex items-center gap-1.5 rounded border border-[#D1D5DB] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#111827] hover:border-[#9CA3AF] hover:bg-[#F3F4F6] transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#1D4ED8]" />
                <span>Restore note</span>
              </button>
              {onDeleteTab && (
                <button
                  type="button"
                  onClick={() => onDeleteTab(tab.id)}
                  className="inline-flex items-center gap-1 rounded border border-transparent px-2 py-1 text-xs text-[#6B7280] hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626] transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete permanently</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Calm Pageless Note Header */}
        <div className="pb-4 mb-6 border-b border-[#E5E7EB]/80">
          {(() => {
            const titleInlineTagQuery =
              isTitleFocused && !isArchiveRoot && !isCompletedTasksRoot
                ? getInlineTagQuery(tab.title)
                : null;
            const titleInlineTagSuggestions = titleInlineTagQuery
              ? allTags
                  .filter(
                    (t) =>
                      t.includes(titleInlineTagQuery.query) &&
                      !tab.meta.tags.includes(t),
                  )
                  .slice(0, 5)
              : [];

            return (
              <>
                <input
                  ref={titleInputRef}
                  type="text"
                  value={
                    isArchiveRoot && tab.title === 'Archive'
                      ? 'Trash'
                      : tab.title
                  }
                  onFocus={() => setIsTitleFocused(true)}
                  onBlur={() => setIsTitleFocused(false)}
                  onChange={(e) => onUpdateTitle(tab.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Tab' &&
                      !e.shiftKey &&
                      titleInlineTagQuery
                    ) {
                      e.preventDefault();
                      attachTitleInlineTag(
                        titleInlineTagSuggestions[0] ??
                          titleInlineTagQuery.query,
                      );
                      return;
                    }
                    if (e.key === 'Enter' || e.key === 'ArrowDown') {
                      if (focusBodyRef.current) {
                        e.preventDefault();
                        focusBodyRef.current();
                      }
                    }
                  }}
                  placeholder={en.editor.titlePlaceholder}
                  aria-label="Note title"
                  readOnly={isArchiveRoot || isCompletedTasksRoot}
                  className="w-full bg-transparent font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none"
                />

                {titleInlineTagQuery && (
                  <div
                    role="listbox"
                    aria-label="Note tag suggestions"
                    className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs"
                  >
                    <span className="text-[#6B7280]">Note tag (Tab):</span>
                    {titleInlineTagSuggestions.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          attachTitleInlineTag(tag);
                        }}
                        className="rounded border border-[#D1D5DB] bg-[#F9FAFB] px-2 py-0.5 font-mono text-[#1D4ED8] hover:bg-[#EFF6FF]"
                      >
                        #{tag}
                      </button>
                    ))}
                    {!titleInlineTagSuggestions.includes(
                      titleInlineTagQuery.query,
                    ) &&
                      !tab.meta.tags.includes(titleInlineTagQuery.query) && (
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            attachTitleInlineTag(titleInlineTagQuery.query);
                          }}
                          className="rounded border border-[#1D4ED8] bg-[#EFF6FF] px-2 py-0.5 font-mono text-[#1D4ED8]"
                        >
                          + #{titleInlineTagQuery.query}
                        </button>
                      )}
                  </div>
                )}
              </>
            );
          })()}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6B7280]">
            <button
              type="button"
              onClick={() => onOpenTabMeta(tab.id)}
              className="inline-flex flex-wrap items-center gap-1.5 text-left hover:text-[#111827] transition-colors"
            >
              <Hash className="h-3.5 w-3.5 shrink-0 opacity-75" />
              {tabInheritedTags.length > 0 ? (
                <span className="inline-flex flex-wrap items-center gap-1.5 font-mono">
                  {tabInheritedTags.map((item, i) => (
                    <span
                      key={item.tag}
                      className="inline-flex items-center gap-1.5"
                    >
                      {i > 0 && <span aria-hidden="true">·</span>}
                      <span
                        className={
                          item.isDirect
                            ? 'text-[#111827] font-medium'
                            : 'text-[#6B7280]'
                        }
                        title={
                          item.isDirect
                            ? 'Direct note tag (inherited by tasks here & in sub-notes)'
                            : 'Inherited from parent note'
                        }
                      >
                        #{item.tag}
                      </span>
                    </span>
                  ))}
                  {tab.meta.links.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans text-[#6B7280]">
                        {tab.meta.links.length}{' '}
                        {tab.meta.links.length === 1 ? 'link' : 'links'}
                      </span>
                    </>
                  )}
                </span>
              ) : (
                <span>{en.editor.tabTagsEmpty}</span>
              )}
            </button>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {archivableDoneCount > 0 && (
                <button
                  type="button"
                  onClick={() => onClearCompletedTasks(tab.id)}
                  title="Clear completed one-off tasks from this note (saved in Version History; repeating tasks stay)"
                  className="inline-flex items-center gap-1 text-[#6B7280] hover:text-[#111827] transition-colors whitespace-nowrap"
                >
                  <CheckCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>Clear {archivableDoneCount} done</span>
                </button>
              )}

              {!isArchiveRoot && !isCompletedTasksRoot && (
                <button
                  type="button"
                  onClick={() => onOpenVersionHistory(tab.id)}
                  title="View and restore earlier versions of this note"
                  className="inline-flex items-center gap-1 text-[#9CA3AF] hover:text-[#374151] transition-colors whitespace-nowrap"
                >
                  <History className="h-3.5 w-3.5 shrink-0" />
                  <span>History</span>
                  {historyCount > 0 && (
                    <span className="font-mono text-[11px] tabular-nums text-[#6B7280]">
                      ({historyCount})
                    </span>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenTabMeta(tab.id)}
                className="inline-flex items-center gap-1 text-[#9CA3AF] hover:text-[#374151] transition-colors whitespace-nowrap"
              >
                <Palette
                  className="h-3.5 w-3.5 shrink-0"
                  style={
                    resolvedColor ? { color: resolvedColor.barHex } : undefined
                  }
                />
                <span>Colour</span>
              </button>

              <button
                type="button"
                onClick={handleExportSingleTab}
                className="inline-flex items-center gap-1 text-[#9CA3AF] hover:text-[#374151] transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>{en.editor.exportMarkdown}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Timestamped Trash Index Shelf (when viewing root Trash note) */}
        {isArchiveRoot && (
          <TrashIndexShelf
            allTabs={allTabs}
            onJumpToTab={onJumpToTab}
            onRestoreArchivedNote={onRestoreArchivedNote}
            onDeleteTab={onDeleteTab}
          />
        )}

        {/* Canonical Folio Writing Stream */}
        <div className="min-h-[55vh]">
          <FolioNoteBody
            tab={tab}
            allTabs={allTabs}
            allTags={allTags}
            allCollatedTasks={allCollatedTasks}
            collatedByBlockId={collatedByBlockId}
            highlightedBlockId={highlightedBlockId}
            canCreateSubNote={
              Boolean(onCreateSubNote) &&
              !isArchiveRoot &&
              !isCompletedTasksRoot
            }
            onUpdateBlocks={onUpdateBlocks}
            onToggleTask={onToggleTask}
            onTogglePinTask={onTogglePinTask}
            onResetChecklist={onResetChecklist}
            onOpenBlockMeta={onOpenBlockMeta}
            onUpdateTaskHubConfig={onUpdateTaskHubConfig}
            onAddTagOption={onAddTagOption}
            onJumpToTab={onJumpToTab}
            onJumpToBlock={onJumpToBlock}
            onCreateSubNote={onCreateSubNote}
            focusBodyRef={focusBodyRef}
            onFocusTitle={focusTitleAtEnd}
          />
        </div>

        {/* Collapsed-by-default bridged tasks note */}
        <RelatedTasksSection
          hostTabId={tab.id}
          allTabs={allTabs}
          relatedTasks={relatedTasks}
          expanded={showRelated}
          onToggleExpanded={() => setShowRelated((v) => !v)}
          onToggleTask={onToggleTask}
          onJumpToTab={onJumpToTab}
          onJumpToBlock={onJumpToBlock}
        />
      </div>
    </div>
  );
}
