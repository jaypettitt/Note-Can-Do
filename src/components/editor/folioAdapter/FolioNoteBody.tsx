import { useCallback, useMemo, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import type { Editor } from '@tiptap/react';
import { CheckSquare, ListChecks, Plus } from 'lucide-react';
import {
  canCreateWikiSubNoteTitle,
  detectNewlyClosedWikiTitle,
  getInternalLinkSuggestions,
} from '../../../domain/inlineLinks';
import { createDefaultTaskHubConfig, createId } from '../../../domain/taskEngine';
import { FolioRichEditor } from '../../../folio-editor';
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

/**
 * Connects Note Can Do's note body to the isolated `src/folio-editor/` core
 * using our lossless DocBlock <-> Tiptap bridge and custom Note Can Do plugins.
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
  const [wikiMenu, setWikiMenu] = useState<{
    query: string;
    from: number;
    to: number;
  } | null>(null);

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

  // Only bump externalSyncKey when blocks changed from OUTSIDE this editor (e.g., Task Hub toggle, Undo, Metadata drawer)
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
    // Recompute when switching notes or receiving an external sync mutation
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab.id, externalSyncCounterRef.current],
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

  const handleDocUpdate = useCallback(
    (json: JSONContent, editor: Editor) => {
      const nextBlocks = tiptapToDocBlocks(json, tabRef.current.blocks);
      const nextSig = computeBlocksSignature(nextBlocks);
      lastCommittedSigRef.current = nextSig;

      // Detect `[[...` live autocomplete & newly closed `[[New Sub-note]]`
      const { $from, empty } = editor.state.selection;
      if (empty && $from.parent.isTextblock) {
        const lineText = $from.parent.textContent;
        const offset = $from.parentOffset;
        const textBeforeCursor = lineText.slice(0, offset);
        const wikiQuery = getInlineWikiQuery(textBeforeCursor);
        if (wikiQuery !== null) {
          const triggerStart = $from.start() + textBeforeCursor.lastIndexOf('[[');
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

  return (
    <NcdEditorContext.Provider value={contextValue}>
      <FolioRichEditor
        content={initialContent}
        contentKey={tab.id}
        externalSyncKey={String(externalSyncCounterRef.current)}
        extraExtensions={extraExtensions}
        onDocUpdate={handleDocUpdate}
        onEditorReady={(ed) => {
          editorRef.current = ed;
        }}
        extraToolbarActions={(ed) => (
          <>
            <button
              type="button"
              onClick={() => ed.chain().focus().toggleNcdTask().run()}
              aria-pressed={ed.isActive('ncdTask')}
              title="Toggle task ([ ] )"
              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                ed.isActive('ncdTask')
                  ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                  : 'text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]'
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
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827] transition-colors whitespace-nowrap"
            >
              <ListChecks className="h-3.5 w-3.5" />
              <span>Task Hub</span>
            </button>
          </>
        )}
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
                    insertWikiChoice(`[[${creatableSubNote}]]`, creatableSubNote)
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
    </NcdEditorContext.Provider>
  );
}
