import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import type { JSONContent } from '@tiptap/core';
import type { Editor } from '@tiptap/react';
import { CheckSquare, ListChecks } from 'lucide-react';
import {
  canCreateWikiSubNoteTitle,
  detectNewlyClosedWikiTitle,
  getInternalLinkSuggestions,
} from '../../../domain/inlineLinks';
import {
  createDefaultTaskHubConfig,
  createId,
  normalizeTag,
} from '../../../domain/taskEngine';
import {
  FolioEditor,
  applyToolbarPreset,
  type FlatIndentConfig,
  type ToolbarItemId,
  type ToolbarPreferences,
  type ToolbarPresetId,
} from '../../../folio-editor';
import {
  loadFolioToolbarPrefs,
  saveFolioToolbarPrefs,
} from '../../../storage/uiPrefsStore';
import type {
  BlockMetadata,
  CollatedTask,
  DocBlock,
  DocTab,
  TaskHubConfig,
} from '../../../types/doc';
import { getInlineTagQuery, getInlineWikiQuery } from '../editorMarkdown';
import {
  FolioInlinePopovers,
  type InlineTagMenuState,
  type InlineWikiMenuState,
} from './FolioInlinePopovers';
import { FolioToolbarCustomizeModal } from './FolioToolbarCustomizeModal';
import { NcdEditorContext } from './NcdEditorContext';
import { NcdTaskHubNode } from './NcdTaskHubNode';
import { NcdTaskNode } from './NcdTaskNode';
import {
  computeBlocksSignature,
  docBlocksToTiptap,
  tiptapToDocBlocks,
} from './docBlockBridge';
import {
  NcdBlockIdentity,
  NcdInlineTagPlugin,
  NcdWikiLinkPlugin,
  attachInlineTagInEditor,
  isTaggableProseMirrorNode,
} from './ncdExtensions';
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
  onToggleTask: (
    tabId: string,
    blockId: string,
    source?: 'inline' | 'hub',
  ) => void;
  onTogglePinTask: (tabId: string, blockId: string) => void;
  onResetChecklist: (tabId: string, parentBlockId: string) => void;
  onOpenBlockMeta: (tabId: string, blockId: string) => void;
  onUpdateTaskHubConfig: (
    tabId: string,
    blockId: string,
    patch: Partial<TaskHubConfig>,
  ) => void;
  onAddTagOption?: (rawTag: string) => string;
  onJumpToTab: (tabId: string) => void;
  onJumpToBlock: (tabId: string, blockId: string) => void;
  onCreateSubNote?: (
    parentTabId: string,
    title: string,
    openAfter?: boolean,
  ) => void;
  focusBodyRef?: MutableRefObject<(() => void) | null>;
  onFocusTitle?: () => void;
}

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

/**
 * Connects Note Can Do's note body to Folio's canonical `src/folio-editor/`
 * package via our lossless DocBlock <-> Tiptap bridge, pluggable IndexedDB
 * image store, schema-agnostic flat-indent task dragging, and custom Note Can Do
 * task / Task Hub / inline `#tag` / wiki-link plugins.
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
  onAddTagOption,
  onJumpToTab,
  onJumpToBlock,
  onCreateSubNote,
  focusBodyRef,
  onFocusTitle,
}: FolioNoteBodyProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const cleanupEditorListenersRef = useRef<(() => void) | null>(null);
  const lastCommittedSigRef = useRef<string>(computeBlocksSignature(tab.blocks));
  const prevActiveLineRef = useRef<string>('');
  const [liveStatus, setLiveStatus] = useState('');
  const [imagesHydratedTick, setImagesHydratedTick] = useState(0);
  const [toolbarPrefs, setToolbarPrefs] = useState<ToolbarPreferences>(
    loadFolioToolbarPrefs,
  );
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [wikiMenu, setWikiMenu] = useState<InlineWikiMenuState | null>(null);
  const [tagMenu, setTagMenu] = useState<InlineTagMenuState | null>(null);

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
    saveFolioToolbarPrefs(toolbarPrefs);
  }, [toolbarPrefs]);

  // Refs so Tiptap extensions read latest props without recreating the editor
  const tabsRef = useRef(allTabs);
  tabsRef.current = allTabs;
  const allTagsRef = useRef(allTags);
  allTagsRef.current = allTags;
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const onAddTagOptionRef = useRef(onAddTagOption);
  onAddTagOptionRef.current = onAddTagOption;
  const onJumpToTabRef = useRef(onJumpToTab);
  onJumpToTabRef.current = onJumpToTab;
  const onJumpToBlockRef = useRef(onJumpToBlock);
  onJumpToBlockRef.current = onJumpToBlock;
  const onCreateSubNoteRef = useRef(onCreateSubNote);
  onCreateSubNoteRef.current = onCreateSubNote;
  const canCreateSubNoteRef = useRef(canCreateSubNote);
  canCreateSubNoteRef.current = canCreateSubNote;
  const onFocusTitleRef = useRef(onFocusTitle);
  onFocusTitleRef.current = onFocusTitle;

  // Scroll smoothly to any jumped-to heading or task anchor (from Search, Sidebar Outline, or Task Hub)
  useEffect(() => {
    if (!highlightedBlockId) return;
    const rafId = window.requestAnimationFrame(() => {
      const root = hostRef.current;
      if (!root) return;
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(highlightedBlockId)
          : highlightedBlockId.replace(/"/g, '\\"');
      const target = root.querySelector<HTMLElement>(
        `[data-block-id="${escaped}"]`,
      );
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [highlightedBlockId, tab.id]);

  const syncInlinePopovers = useCallback((editor: Editor | null) => {
    if (!editor) {
      setWikiMenu(null);
      setTagMenu(null);
      return;
    }
    const { $from, empty } = editor.state.selection;
    if (!empty || !$from.parent.isTextblock) {
      setWikiMenu(null);
      setTagMenu(null);
      return;
    }

    const textBeforeCursor = editor.state.doc.textBetween(
      $from.start(),
      $from.pos,
      '\n',
      '\uFFFC',
    );

    // 1. Inline `[[...` wiki-link suggestions
    const wikiQuery = getInlineWikiQuery(textBeforeCursor);
    if (wikiQuery !== null) {
      const triggerStart = $from.pos - (textBeforeCursor.length - textBeforeCursor.lastIndexOf('[['));
      setWikiMenu({
        query: wikiQuery.query,
        from: triggerStart,
        to: $from.pos,
      });
    } else {
      setWikiMenu(null);
    }

    // 2. Inline `#tag` suggestions inside tasks & headings
    if (isTaggableProseMirrorNode($from.parent.type.name)) {
      const tagMatch = getInlineTagQuery(textBeforeCursor);
      if (tagMatch) {
        const existingTags =
          (
            $from.parent.attrs.blockMeta as BlockMetadata | null | undefined
          )?.tags ?? [];
        setTagMenu({
          query: tagMatch.query,
          from: $from.pos - tagMatch.match.length,
          to: $from.pos,
          existingTags,
        });
      } else {
        setTagMenu(null);
      }
    } else {
      setTagMenu(null);
    }
  }, []);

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
      NcdInlineTagPlugin.configure({
        getAllTags: () => allTagsRef.current,
        onAddTagOption: (rawTag) => onAddTagOptionRef.current?.(rawTag),
        onTagAttached: (tag) => {
          setTagMenu(null);
          setLiveStatus(`Added tag #${tag}`);
        },
        onDismissMenu: () => {
          setTagMenu(null);
          setWikiMenu(null);
        },
      }),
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

  useEffect(() => {
    return () => {
      cleanupEditorListenersRef.current?.();
      cleanupEditorListenersRef.current = null;
    };
  }, []);

  const handleEditorReady = useCallback(
    (ed: Editor | null) => {
      cleanupEditorListenersRef.current?.();
      cleanupEditorListenersRef.current = null;
      editorRef.current = ed;
      if (focusBodyRef) {
        focusBodyRef.current = ed ? () => ed.commands.focus('start') : null;
      }
      if (ed) {
        const handleSelectionUpdate = () => syncInlinePopovers(ed);
        const handleBlur = () => {
          setTagMenu(null);
          setWikiMenu(null);
        };
        const handleKeyDown = (event: KeyboardEvent) => {
          if (
            event.key === 'ArrowUp' &&
            !event.shiftKey &&
            !event.metaKey &&
            !event.ctrlKey &&
            !event.altKey &&
            onFocusTitleRef.current
          ) {
            const { empty, from } = ed.state.selection;
            if (empty && from <= 1) {
              event.preventDefault();
              onFocusTitleRef.current();
            }
          }
        };
        const dom = ed.view.dom;
        ed.on('selectionUpdate', handleSelectionUpdate);
        ed.on('blur', handleBlur);
        dom.addEventListener('keydown', handleKeyDown);
        cleanupEditorListenersRef.current = () => {
          ed.off('selectionUpdate', handleSelectionUpdate);
          ed.off('blur', handleBlur);
          dom.removeEventListener('keydown', handleKeyDown);
        };
      }
    },
    [focusBodyRef, syncInlinePopovers],
  );

  const handleJsonChange = useCallback(
    (json: JSONContent) => {
      const nextBlocks = tiptapToDocBlocks(json, tabRef.current.blocks);
      const nextSig = computeBlocksSignature(nextBlocks);
      lastCommittedSigRef.current = nextSig;

      const editor = editorRef.current;
      syncInlinePopovers(editor);

      // Auto-create a unique sub-note on closing `]]`
      if (editor) {
        const { $from, empty } = editor.state.selection;
        if (empty && $from.parent.isTextblock) {
          const lineText = $from.parent.textContent;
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
        }
      }

      onUpdateBlocks(tabRef.current.id, () => nextBlocks);
    },
    [onUpdateBlocks, syncInlinePopovers],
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

  const tagSuggestions = useMemo(() => {
    if (!tagMenu) return [];
    return allTags
      .filter(
        (t) =>
          t.includes(tagMenu.query) && !tagMenu.existingTags.includes(t),
      )
      .slice(0, 6);
  }, [tagMenu, allTags]);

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

  const applyInlineTagChoice = (rawTag: string) => {
    const ed = editorRef.current;
    if (!ed || !tagMenu) return;
    const ok = attachInlineTagInEditor(
      ed,
      rawTag,
      tagMenu.from,
      tagMenu.to,
      onAddTagOption,
    );
    if (ok) {
      setLiveStatus(`Added tag #${normalizeTag(rawTag)}`);
    }
    setTagMenu(null);
    ed.commands.focus();
  };

  const toggleToolbarItem = (id: ToolbarItemId) => {
    setToolbarPrefs((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const applyPreset = (preset: ToolbarPresetId) => {
    setToolbarPrefs(applyToolbarPreset(preset));
  };

  return (
    <NcdEditorContext.Provider value={contextValue}>
      <div ref={hostRef} className="ncd-folio-host">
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
          onEditorReady={handleEditorReady}
          placeholder="Write freely, paste images, type # for headings, [ ] for tasks (#tag + Tab), or [[ to link notes…"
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
          renderOverlay={({ editor: overlayEditor, containerRef }) => (
            <FolioInlinePopovers
              editor={overlayEditor}
              containerEl={containerRef.current}
              tagMenu={tagMenu}
              tagSuggestions={tagSuggestions}
              onSelectTag={applyInlineTagChoice}
              wikiMenu={wikiMenu}
              wikiSuggestions={wikiSuggestions}
              creatableSubNote={creatableSubNote}
              onSelectWiki={insertWikiChoice}
            />
          )}
        />

        {/* Customize Folio Toolbar Modal */}
        <FolioToolbarCustomizeModal
          open={customizeOpen}
          toolbarPrefs={toolbarPrefs}
          onToggleItem={toggleToolbarItem}
          onApplyPreset={applyPreset}
          onClose={() => setCustomizeOpen(false)}
        />

        {/* Polite screen-reader status region (WCAG 2.2 AA) */}
        <div role="status" aria-live="polite" className="sr-only">
          {liveStatus}
        </div>
      </div>
    </NcdEditorContext.Provider>
  );
}
