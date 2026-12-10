import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import type { Editor } from '@tiptap/react';
import { CheckSquare, ListChecks, Plus, X } from 'lucide-react';
import {
  canCreateWikiSubNoteTitle,
  detectNewlyClosedWikiTitle,
  getInternalLinkSuggestions,
} from '../../../domain/inlineLinks';
import { createDefaultTaskHubConfig, createId } from '../../../domain/taskEngine';
import {
  FolioEditor,
  TOOLBAR_GROUPS,
  TOOLBAR_ITEMS,
  TOOLBAR_STORAGE_KEY,
  applyToolbarPreset,
  getActiveToolbarPreset,
  parseToolbarPreferences,
  tEditor,
  type FlatIndentConfig,
  type ToolbarItemId,
  type ToolbarPreferences,
  type ToolbarPresetId,
} from '../../../folio-editor';
import type {
  CollatedTask,
  DocBlock,
  DocTab,
  TaskHubConfig,
} from '../../../types/doc';
import { getInlineWikiQuery } from '../editorMarkdown';
import { NcdEditorContext } from './NcdEditorContext';
import { NcdTaskHubNode } from './NcdTaskHubNode';
import { NcdTaskNode } from './NcdTaskNode';
import {
  computeBlocksSignature,
  docBlocksToTiptap,
  tiptapToDocBlocks,
} from './docBlockBridge';
import { NcdBlockIdentity, NcdWikiLinkPlugin } from './ncdExtensions';
import { ensureNcdImagesHydrated, ncdImageStore } from './ncdImageAdapter';

interface FolioNoteBodyProps {
  tab: DocTab;
  allTabs: DocTab[];
  allTags: string[];
  allCollatedTasks: CollatedTask[];
  collatedByBlockId: Map<string, CollatedTask>;
  highlightedBlockId: string | null;
  canCreateSubNote: boolean;
  onUpdateBlocks: (
    tabId: string,
    updater: (blocks: DocBlock[]) => DocBlock[],
  ) => void;
  onToggleTask: (tabId: string, blockId: string) => void;
  onTogglePinTask: (tabId: string, blockId: string) => void;
  onResetChecklist: (tabId: string, parentBlockId: string) => void;
  onOpenBlockMeta: (tabId: string, blockId: string) => void;
  onUpdateTaskHubConfig: (
    tabId: string,
    blockId: string,
    patch: Partial<TaskHubConfig>,
  ) => void;
  onJumpToTab: (tabId: string) => void;
  onJumpToBlock: (tabId: string, blockId: string) => void;
  onCreateSubNote?: (
    parentTabId: string,
    title: string,
    openAfter?: boolean,
  ) => void;
}

const NCD_TOOLBAR_STORAGE_KEY = `ncd_${TOOLBAR_STORAGE_KEY}`;

/**
 * Schema-agnostic flat-indent config plugged into Folio's shared drag engine
 * so Note Can Do's flat indented tasks (`ncdTask`) drag, nest, outdent, and
 * move parent/child subtrees identically to Folio's built-in lists.
 */
const ncdFlatIndentConfig: FlatIndentConfig = {
  getIndent: (node) =>
    node.type.name === 'ncdTask' ? Number(node.attrs.indent ?? 0) : null,
  setIndent: (node, nextIndent) =>
    node.type.create(
      { ...node.attrs, indent: Math.max(0, Math.min(4, nextIndent)) },
      node.content,
      node.marks,
    ),
  maxIndent: 4,
};

function loadInitialToolbarPrefs(): ToolbarPreferences {
  try {
    const raw = localStorage.getItem(NCD_TOOLBAR_STORAGE_KEY);
    return parseToolbarPreferences(raw);
  } catch {
    return parseToolbarPreferences(null);
  }
}

/**
 * Connects Note Can Do's note body to Folio's canonical `src/folio-editor/`
 * package via our lossless DocBlock <-> Tiptap bridge, pluggable IndexedDB
 * image store, schema-agnostic flat-indent task dragging, and custom Note Can Do
 * task / Task Hub / wiki-link plugins.
 */
export function FolioNoteBody({
  tab,
  allTabs,
  allTags,
  allCollatedTasks,
  collatedByBlockId,
  highlightedBlockId,
  canCreateSubNote,
  onUpdateBlocks,
  onToggleTask,
  onTogglePinTask,
  onResetChecklist,
  onOpenBlockMeta,
  onUpdateTaskHubConfig,
  onJumpToTab,
  onJumpToBlock,
  onCreateSubNote,
}: FolioNoteBodyProps) {
  const editorRef = useRef<Editor | null>(null);
  const lastCommittedSigRef = useRef<string>(computeBlocksSignature(tab.blocks));
  const prevActiveLineRef = useRef<string>('');
  const [liveStatus, setLiveStatus] = useState('');
  const [imagesHydratedTick, setImagesHydratedTick] = useState(0);
  const [toolbarPrefs, setToolbarPrefs] = useState<ToolbarPreferences>(
    loadInitialToolbarPrefs,
  );
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [wikiMenu, setWikiMenu] = useState<{
    query: string;
    from: number;
    to: number;
  } | null>(null);

  // Hydrate persisted IndexedDB images once per session and refresh collage views if any loaded
  useEffect(() => {
    let active = true;
    void ensureNcdImagesHydrated().then((loadedAny) => {
      if (active && loadedAny) {
        setImagesHydratedTick((t) => t + 1);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist toolbar customization preferences locally
  useEffect(() => {
    try {
      localStorage.setItem(NCD_TOOLBAR_STORAGE_KEY, JSON.stringify(toolbarPrefs));
    } catch {
      // Ignore storage quota errors
    }
  }, [toolbarPrefs]);

  // Refs so Tiptap extensions read latest props without recreating the editor
  const tabsRef = useRef(allTabs);
  tabsRef.current = allTabs;
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const onJumpToTabRef = useRef(onJumpToTab);
  onJumpToTabRef.current = onJumpToTab;
  const onJumpToBlockRef = useRef(onJumpToBlock);
  onJumpToBlockRef.current = onJumpToBlock;
  const onCreateSubNoteRef = useRef(onCreateSubNote);
  onCreateSubNoteRef.current = onCreateSubNote;
  const canCreateSubNoteRef = useRef(canCreateSubNote);
  canCreateSubNoteRef.current = canCreateSubNote;

  const currentSig = useMemo(
    () => computeBlocksSignature(tab.blocks),
    [tab.blocks],
  );

  // Only bump externalSyncCounter when blocks changed from OUTSIDE this editor
  // (e.g., Task Hub checkbox toggle, Undo, Version Restore, or Metadata drawer edit)
  const externalSyncCounterRef = useRef(0);
  const lastTabIdRef = useRef(tab.id);
  if (lastTabIdRef.current !== tab.id) {
    lastTabIdRef.current = tab.id;
    lastCommittedSigRef.current = currentSig;
    prevActiveLineRef.current = '';
  } else if (currentSig !== lastCommittedSigRef.current) {
    externalSyncCounterRef.current += 1;
    lastCommittedSigRef.current = currentSig;
  }

  const initialContent = useMemo(
    () => docBlocksToTiptap(tab.blocks),
    // Recompute only when switching notes, hydrating images, or receiving an external sync mutation
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab.id, externalSyncCounterRef.current, imagesHydratedTick],
  );

  const extraExtensions = useMemo(
    () => [
      NcdBlockIdentity,
      NcdTaskNode,
      NcdTaskHubNode,
      NcdWikiLinkPlugin.configure({
        getTabs: () => tabsRef.current,
        getCurrentTabId: () => tabRef.current.id,
        onNavigate: (targetTabId, targetBlockId) => {
          if (targetBlockId) {
            onJumpToBlockRef.current(targetTabId, targetBlockId);
          } else {
            onJumpToTabRef.current(targetTabId);
          }
        },
        onCreateUnresolved: (title) => {
          if (canCreateSubNoteRef.current) {
            onCreateSubNoteRef.current?.(tabRef.current.id, title, true);
          }
        },
      }),
    ],
    [],
  );

  const handleJsonChange = useCallback(
    (json: JSONContent) => {
      const nextBlocks = tiptapToDocBlocks(json, tabRef.current.blocks);
      const nextSig = computeBlocksSignature(nextBlocks);
      lastCommittedSigRef.current = nextSig;

      // Detect `[[...` live autocomplete & newly closed `[[New Sub-note]]`
      const editor = editorRef.current;
      if (editor) {
        const { $from, empty } = editor.state.selection;
        if (empty && $from.parent.isTextblock) {
          const lineText = $from.parent.textContent;
          const offset = $from.parentOffset;
          const textBeforeCursor = lineText.slice(0, offset);
          const wikiQuery = getInlineWikiQuery(textBeforeCursor);
          if (wikiQuery !== null) {
            const triggerStart =
              $from.start() + textBeforeCursor.lastIndexOf('[[');
            setWikiMenu({
              query: wikiQuery.query,
              from: triggerStart,
              to: $from.pos,
            });
          } else {
            setWikiMenu(null);
          }

          // Auto-create a unique sub-note on closing `]]`
          if (canCreateSubNoteRef.current && onCreateSubNoteRef.current) {
            const newlyClosed = detectNewlyClosedWikiTitle(
              prevActiveLineRef.current,
              lineText,
            );
            if (newlyClosed) {
              const creatable = canCreateWikiSubNoteTitle(
                tabsRef.current,
                newlyClosed,
              );
              if (creatable) {
                onCreateSubNoteRef.current(tabRef.current.id, creatable, false);
              }
            }
          }
          prevActiveLineRef.current = lineText;
        } else {
          setWikiMenu(null);
        }
      }

      onUpdateBlocks(tabRef.current.id, () => nextBlocks);
    },
    [onUpdateBlocks],
  );

  const handleRenameHub = useCallback(
    (blockId: string, nextTitle: string) => {
      onUpdateBlocks(tab.id, (blocks) =>
        blocks.map((b) => (b.id === blockId ? { ...b, text: nextTitle } : b)),
      );
    },
    [tab.id, onUpdateBlocks],
  );

  const handleRemoveBlock = useCallback(
    (blockId: string) => {
      onUpdateBlocks(tab.id, (blocks) => {
        const remaining = blocks.filter((b) => b.id !== blockId);
        return remaining.length > 0
          ? remaining
          : [{ id: createId('blk'), type: 'paragraph', text: '', indent: 0 }];
      });
    },
    [tab.id, onUpdateBlocks],
  );

  const contextValue = useMemo(
    () => ({
      tab,
      allTabs,
      allTags,
      allCollatedTasks,
      collatedByBlockId,
      highlightedBlockId,
      onToggleTask,
      onTogglePinTask,
      onResetChecklist,
      onOpenBlockMeta,
      onUpdateTaskHubConfig,
      onRenameHub: handleRenameHub,
      onRemoveBlock: handleRemoveBlock,
      onJumpToTab,
      onJumpToBlock,
    }),
    [
      tab,
      allTabs,
      allTags,
      allCollatedTasks,
      collatedByBlockId,
      highlightedBlockId,
      onToggleTask,
      onTogglePinTask,
      onResetChecklist,
      onOpenBlockMeta,
      onUpdateTaskHubConfig,
      handleRenameHub,
      handleRemoveBlock,
      onJumpToTab,
      onJumpToBlock,
    ],
  );

  const wikiSuggestions = useMemo(() => {
    if (!wikiMenu) return [];
    return getInternalLinkSuggestions(allTabs, tab.id, wikiMenu.query);
  }, [wikiMenu, allTabs, tab.id]);

  const creatableSubNote = useMemo(() => {
    if (!wikiMenu || !canCreateSubNote) return null;
    return canCreateWikiSubNoteTitle(allTabs, wikiMenu.query, tab.id);
  }, [wikiMenu, canCreateSubNote, allTabs, tab.id]);

  const insertWikiChoice = (insertText: string, createTitle?: string) => {
    const ed = editorRef.current;
    if (!ed || !wikiMenu) return;
    ed.chain()
      .focus()
      .insertContentAt({ from: wikiMenu.from, to: wikiMenu.to }, insertText)
      .run();
    if (createTitle && onCreateSubNote) {
      onCreateSubNote(tab.id, createTitle, false);
    }
    setWikiMenu(null);
  };

  const activePreset = getActiveToolbarPreset(toolbarPrefs);

  const toggleToolbarItem = (id: ToolbarItemId) => {
    setToolbarPrefs((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const applyPreset = (preset: ToolbarPresetId) => {
    setToolbarPrefs(applyToolbarPreset(preset));
  };

  return (
    <NcdEditorContext.Provider value={contextValue}>
      <div className="ncd-folio-host">
        <FolioEditor
          embedded
          jsonValue={initialContent}
          onJsonChange={handleJsonChange}
          documentKey={tab.id}
          disableBuiltInTaskList
          showMarkdownToggle={false}
          flatIndent={ncdFlatIndentConfig}
          imageAdapter={ncdImageStore}
          extraExtensions={extraExtensions}
          toolbarPrefs={toolbarPrefs}
          onOpenCustomizeToolbar={() => setCustomizeOpen(true)}
          onFeedback={setLiveStatus}
          onEditorReady={(ed) => {
            editorRef.current = ed;
          }}
          placeholder="Write freely, paste images, type # for headings, [ ] for tasks, or [[ to link notes…"
          extraToolbarActions={(ed) =>
            ed ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => ed.chain().focus().toggleNcdTask().run()}
                  aria-pressed={ed.isActive('ncdTask')}
                  title="Toggle task ([ ] )"
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    ed.isActive('ncdTask')
                      ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'text-[#4B5563] hover:bg-[#F1F3F7] hover:text-[#111827]'
                  }`}
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                  <span>Task</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    ed.chain()
                      .focus()
                      .insertContent({
                        type: 'ncdTaskHub',
                        attrs: {
                          blockId: createId('blk'),
                          title: 'Task Hub',
                          hubConfig: createDefaultTaskHubConfig(),
                        },
                      })
                      .run();
                  }}
                  title="Insert live Task Hub"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#4B5563] hover:bg-[#F1F3F7] hover:text-[#111827] transition-colors whitespace-nowrap"
                >
                  <ListChecks className="h-3.5 w-3.5" />
                  <span>Task Hub</span>
                </button>
              </div>
            ) : null
          }
          renderOverlay={() =>
            wikiMenu && (wikiSuggestions.length > 0 || creatableSubNote) ? (
              <div
                role="listbox"
                aria-label="Link or create note"
                onMouseDown={(e) => e.preventDefault()}
                className="mt-2 max-w-md rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-1.5 shadow-md"
              >
                <div className="px-2 py-1 text-[11px] font-medium text-[#6B7280]">
                  Link note or create sub-note
                </div>
                {wikiSuggestions.map((cand) => (
                  <button
                    key={cand.key}
                    type="button"
                    onClick={() => insertWikiChoice(cand.insertText)}
                    className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs text-[#111827] hover:bg-[#F3F4F6]"
                  >
                    <span className="truncate font-medium">{cand.label}</span>
                    <span className="text-[11px] text-[#6B7280] shrink-0">
                      {cand.sublabel}
                    </span>
                  </button>
                ))}
                {creatableSubNote && (
                  <button
                    type="button"
                    onClick={() =>
                      insertWikiChoice(
                        `[[${creatableSubNote}]]`,
                        creatableSubNote,
                      )
                    }
                    className="mt-0.5 flex w-full items-center gap-1.5 rounded border-t border-[#F3F4F6] px-2 py-1.5 text-left text-xs font-medium text-[#1D4ED8] hover:bg-[#EFF6FF]"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      New sub-note “{creatableSubNote}”
                    </span>
                  </button>
                )}
              </div>
            ) : null
          }
        />

        {/* Customize Folio Toolbar Modal */}
        {customizeOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Customize editor toolbar"
            onClick={() => setCustomizeOpen(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xl"
            >
              <div className="flex items-center justify-between pb-3 border-b border-[#F3F4F6]">
                <h2 className="text-sm font-semibold text-[#111827]">
                  Customize Editor Toolbar
                </h2>
                <button
                  type="button"
                  onClick={() => setCustomizeOpen(false)}
                  aria-label="Close toolbar customization"
                  className="rounded-md p-1 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 flex items-center gap-2">
                {(['all', 'minimal', 'markdown'] as const).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                      activePreset === preset
                        ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                        : 'border-[#E5E7EB] text-[#4B5563] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div className="mt-4 max-h-72 space-y-3 overflow-y-auto pr-1">
                {TOOLBAR_GROUPS.map((group) => {
                  const items = TOOLBAR_ITEMS.filter(
                    (it) =>
                      it.group === group.id &&
                      it.id !== 'taskList' &&
                      it.id !== 'markdownToggle',
                  );
                  if (items.length === 0) return null;
                  return (
                    <div key={group.id}>
                      <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
                        {tEditor(group.labelKey)}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {items.map((item) => (
                          <label
                            key={item.id}
                            className="flex cursor-pointer items-center gap-2 rounded-md border border-[#F3F4F6] px-2.5 py-1.5 text-xs text-[#374151] hover:bg-[#F9FAFB]"
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(toolbarPrefs[item.id])}
                              onChange={() => toggleToolbarItem(item.id)}
                              className="h-3.5 w-3.5 rounded border-[#D1D5DB] text-[#1D4ED8]"
                            />
                            <span className="truncate">
                              {tEditor(item.labelKey)}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 flex justify-end border-t border-[#F3F4F6] pt-3">
                <button
                  type="button"
                  onClick={() => setCustomizeOpen(false)}
                  className="rounded-md bg-[#111827] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1F2937]"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Polite screen-reader status region (WCAG 2.2 AA) */}
        <div role="status" aria-live="polite" className="sr-only">
          {liveStatus}
        </div>
      </div>
    </NcdEditorContext.Provider>
  );
}
