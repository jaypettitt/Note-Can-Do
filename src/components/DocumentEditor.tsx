import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Download,
  Hash,
  History,
  ListChecks,
  Palette,
} from 'lucide-react';
import { getActiveDrag, setActiveDrag } from '../domain/dragState';
import {
  canCreateWikiSubNoteTitle,
  detectNewlyClosedWikiTitle,
  getInternalLinkSuggestions,
} from '../domain/inlineLinks';
import { exportTabToMarkdown, triggerFileDownload } from '../domain/portability';
import { resolveTabColor } from '../domain/tabColors';
import {
  ARCHIVE_TAB_ID,
  COMPLETED_TASKS_TAB_ID,
  countArchivableCompletedTasks,
  createDefaultTaskHubConfig,
  createEmptyBlockMeta,
  createId,
  getDescendantTaskIndices,
  getHeadingLevel,
  getRelatedTasksForTab,
  getTabAncestors,
  isTabInArchive,
  normalizeTag,
  reconcileAncestors,
  type DropPosition,
} from '../domain/taskEngine';
import { en, formatLocaleDateTime } from '../i18n/en';
import type {
  BlockMetadata,
  BlockType,
  CollatedTask,
  DocBlock,
  DocTab,
  TabMetadata,
  TaskHubConfig,
} from '../types/doc';
import { EditorBlockRow } from './editor/EditorBlockRow';
import { RelatedTasksSection } from './editor/RelatedTasksSection';
import { FolioNoteBody } from './editor/folioAdapter/FolioNoteBody';
import type { EditorVariantId } from './sidebar/types';
import {
  SLASH_COMMANDS,
  applyParagraphMarkdownTrigger,
  computeWrappedSelection,
  getInlineTagQuery,
  getInlineWikiQuery,
  isNonEditableBlock,
} from './editor/editorMarkdown';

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
  onReorderBlocks: (
    tabId: string,
    draggedBlockId: string,
    targetBlockId: string,
    position: DropPosition,
  ) => void;
  onUpdateBlockMeta: (
    tabId: string,
    blockId: string,
    patch: Partial<BlockMetadata>,
  ) => void;
  onUpdateTaskHubConfig: (
    tabId: string,
    blockId: string,
    patch: Partial<TaskHubConfig>,
  ) => void;
  onInsertTaskHub: (tabId: string, afterBlockId?: string | null) => void;
  onAddTagOption: (rawTag: string) => string;
  onToggleTask: (tabId: string, blockId: string) => void;
  onTogglePinTask: (tabId: string, blockId: string) => void;
  onResetChecklist: (tabId: string, parentBlockId: string) => void;
  onOpenBlockMeta: (tabId: string, blockId: string) => void;
  onOpenTabMeta: (tabId: string) => void;
  onOpenVersionHistory: (tabId: string) => void;
  onArchiveCompletedTasks: (tabId: string) => void;
  onRestoreArchivedNote: (tabId: string) => void;
  onRestoreArchivedTask: (sourceArchiveTabId: string, blockId: string) => void;
  onRestoreArchivedSection: (
    sourceArchiveTabId: string,
    headingBlockId: string,
  ) => void;
  onJumpToTab: (tabId: string) => void;
  onJumpToBlock: (tabId: string, blockId: string) => void;
  onCreateSubNote?: (
    parentTabId: string,
    title: string,
    openAfter?: boolean,
  ) => void;
  editorVariant?: EditorVariantId;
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
  onReorderBlocks,
  onUpdateBlockMeta,
  onUpdateTaskHubConfig,
  onInsertTaskHub,
  onAddTagOption,
  onToggleTask,
  onTogglePinTask,
  onResetChecklist,
  onOpenBlockMeta,
  onOpenTabMeta,
  onOpenVersionHistory,
  onArchiveCompletedTasks,
  onRestoreArchivedNote,
  onRestoreArchivedTask,
  onRestoreArchivedSection,
  onJumpToTab,
  onJumpToBlock,
  onCreateSubNote,
  editorVariant = 'blocks',
}: DocumentEditorProps) {
  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);
  const [isTitleFocused, setIsTitleFocused] = useState(false);
  const [showRelated, setShowRelated] = useState(false);
  const [draggingBlockId, setDraggingBlockId] = useState<string | null>(null);
  const [blockDropIndicator, setBlockDropIndicator] = useState<{
    targetBlockId: string;
    position: DropPosition;
  } | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const inputRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const blockRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    setFocusedBlockId(null);
    setIsTitleFocused(false);
    setShowRelated(false);
    setDraggingBlockId(null);
    setBlockDropIndicator(null);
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

  const draggingBlockIds = useMemo(() => {
    const set = new Set<string>();
    if (!draggingBlockId) return set;
    const idx = tab.blocks.findIndex((b) => b.id === draggingBlockId);
    if (idx === -1) return set;
    set.add(draggingBlockId);
    if (tab.blocks[idx].type === 'task') {
      for (const descIdx of getDescendantTaskIndices(tab.blocks, idx)) {
        set.add(tab.blocks[descIdx].id);
      }
    }
    return set;
  }, [draggingBlockId, tab.blocks]);

  const handleBlockDragStart = (
    e: DragEvent<HTMLElement>,
    block: DocBlock,
  ) => {
    setDraggingBlockId(block.id);
    setActiveDrag({
      kind: 'block',
      tabId: tab.id,
      blockId: block.id,
      blockType: block.type,
    });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', `block:${tab.id}:${block.id}`);
    const rowEl = blockRowRefs.current[block.id];
    if (rowEl && e.dataTransfer.setDragImage) {
      e.dataTransfer.setDragImage(rowEl, 18, 16);
    }
  };

  const handleBlockDragEnd = () => {
    setDraggingBlockId(null);
    setBlockDropIndicator(null);
    setActiveDrag(null);
  };

  const getBlockDropPosition = (
    e: DragEvent<HTMLElement>,
    targetBlock: DocBlock,
    draggedBlockType: string,
  ): DropPosition => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
    if (draggedBlockType === 'task' && targetBlock.type === 'task') {
      return ratio < 0.28 ? 'before' : ratio > 0.72 ? 'after' : 'inside';
    }
    return ratio < 0.5 ? 'before' : 'after';
  };

  const handleBlockDragOver = (
    e: DragEvent<HTMLElement>,
    targetBlock: DocBlock,
  ) => {
    const active = getActiveDrag();
    if (!active || active.kind !== 'block' || active.tabId !== tab.id) return;
    if (draggingBlockIds.has(targetBlock.id)) return;

    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const position = getBlockDropPosition(e, targetBlock, active.blockType);
    setBlockDropIndicator((cur) =>
      cur &&
      cur.targetBlockId === targetBlock.id &&
      cur.position === position
        ? cur
        : { targetBlockId: targetBlock.id, position },
    );
  };

  const handleBlockDragLeave = (
    e: DragEvent<HTMLElement>,
    blockId: string,
  ) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setBlockDropIndicator((cur) =>
        cur?.targetBlockId === blockId ? null : cur,
      );
    }
  };

  const handleBlockDrop = (
    e: DragEvent<HTMLElement>,
    targetBlock: DocBlock,
  ) => {
    const active = getActiveDrag();
    if (!active || active.kind !== 'block' || active.tabId !== tab.id) return;
    if (draggingBlockIds.has(targetBlock.id)) return;

    e.preventDefault();
    e.stopPropagation();
    const position = getBlockDropPosition(e, targetBlock, active.blockType);
    onReorderBlocks(tab.id, active.blockId, targetBlock.id, position);
    setDraggingBlockId(null);
    setBlockDropIndicator(null);
    setActiveDrag(null);
  };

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

  const archivedNotesIndex = useMemo(() => {
    if (!isArchiveRoot) return [];
    return allTabs
      .filter(
        (t) =>
          t.parentId === ARCHIVE_TAB_ID && t.id !== COMPLETED_TASKS_TAB_ID,
      )
      .sort((a, b) => {
        const aTime = a.meta.archivedAt ? Date.parse(a.meta.archivedAt) : NaN;
        const bTime = b.meta.archivedAt ? Date.parse(b.meta.archivedAt) : NaN;
        if (!Number.isNaN(aTime) && !Number.isNaN(bTime) && bTime !== aTime) {
          return bTime - aTime;
        }
        return a.order - b.order;
      });
  }, [allTabs, isArchiveRoot]);

  const completedTasksNote = useMemo(
    () =>
      isArchiveRoot
        ? allTabs.find((t) => t.id === COMPLETED_TASKS_TAB_ID) ?? null
        : null,
    [allTabs, isArchiveRoot],
  );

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

  // Resize a single textarea without forcing reflow on sibling blocks
  const resizeTextarea = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };

  // Batch-resize mounted textareas only when switching tabs, block count changes, or focus switches
  useEffect(() => {
    const els: HTMLTextAreaElement[] = [];
    for (const block of tab.blocks) {
      const el = inputRefs.current[block.id];
      if (el) els.push(el);
    }
    // Two-pass batch: reset all heights first, then read scrollHeights, then apply -> 1 reflow instead of N
    for (const el of els) {
      el.style.height = 'auto';
    }
    const heights = els.map((el) => el.scrollHeight);
    for (let i = 0; i < els.length; i += 1) {
      els[i].style.height = `${heights[i]}px`;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id, tab.blocks.length, focusedBlockId]);

  // Scroll & focus a jumped-to heading or task anchor
  useEffect(() => {
    if (!highlightedBlockId) return;
    setFocusedBlockId(highlightedBlockId);
    window.requestAnimationFrame(() => {
      const el = inputRefs.current[highlightedBlockId];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
      }
    });
    const timer = window.setTimeout(() => {
      onClearHighlight();
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [highlightedBlockId, onClearHighlight]);

  const focusBlock = (blockId: string, caretAtEnd = true) => {
    setFocusedBlockId(blockId);
    window.requestAnimationFrame(() => {
      const el = inputRefs.current[blockId];
      if (!el) return;
      el.focus();
      if (caretAtEnd) {
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    });
  };

  const attachInlineTag = (block: DocBlock, chosenTag: string) => {
    const cleaned = normalizeTag(chosenTag);
    if (!cleaned) return;
    onAddTagOption(cleaned);

    const strippedText = block.text
      .replace(/(?:^|\s)#[a-zA-Z][a-zA-Z0-9_-]*$/, '')
      .trimEnd();

    const currentTags = block.meta?.tags ?? [];
    const nextTags = currentTags.includes(cleaned)
      ? currentTags
      : [...currentTags, cleaned];

    onUpdateBlocks(tab.id, (blocks) =>
      blocks.map((b) =>
        b.id === block.id
          ? {
              ...b,
              text: strippedText,
              meta: { ...(b.meta ?? createEmptyBlockMeta()), tags: nextTags },
            }
          : b,
      ),
    );
    focusBlock(block.id, true);
  };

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

  const insertInternalLink = (block: DocBlock, insertText: string) => {
    const nextText = block.text.replace(/\[\[[^\]\n]*$/, `${insertText} `);
    onUpdateBlocks(tab.id, (blocks) =>
      blocks.map((b) => (b.id === block.id ? { ...b, text: nextText } : b)),
    );
    focusBlock(block.id, true);
  };

  const createAndInsertSubNoteLink = (block: DocBlock, rawTitle: string) => {
    const cleaned = rawTitle.trim();
    if (!cleaned) return;
    if (
      onCreateSubNote &&
      tab.id !== ARCHIVE_TAB_ID &&
      tab.id !== COMPLETED_TASKS_TAB_ID
    ) {
      onCreateSubNote(tab.id, cleaned, false);
    }
    insertInternalLink(block, `[[${cleaned}]]`);
  };

  const applySlashCommand = (block: DocBlock, nextType: BlockType) => {
    if (nextType === 'task-hub') {
      onUpdateBlocks(tab.id, (blocks) =>
        blocks.map((b) =>
          b.id === block.id
            ? {
                ...b,
                type: 'task-hub',
                text: tab.title ? `${tab.title} — Next Steps` : en.hub.defaultTitle,
                indent: 0,
                hubConfig: createDefaultTaskHubConfig({
                  scope: tab.isRootDoc ? 'children' : 'branch',
                  includeBridged: !tab.isRootDoc,
                }),
              }
            : b,
        ),
      );
      setFocusedBlockId(null);
      return;
    }

    if (nextType === 'divider') {
      const followUp: DocBlock = {
        id: createId('blk'),
        type: 'paragraph',
        text: '',
        indent: 0,
      };
      onUpdateBlocks(tab.id, (blocks) => {
        const idx = blocks.findIndex((b) => b.id === block.id);
        if (idx === -1) return blocks;
        return [
          ...blocks.slice(0, idx),
          { ...blocks[idx], type: 'divider', text: '', indent: 0 },
          followUp,
          ...blocks.slice(idx + 1),
        ];
      });
      focusBlock(followUp.id);
      return;
    }

    const needsMeta = nextType === 'task' || getHeadingLevel(nextType) !== null;
    onUpdateBlocks(tab.id, (blocks) =>
      blocks.map((b) =>
        b.id === block.id
          ? {
              ...b,
              type: nextType,
              text: '',
              indent: 0,
              checked: nextType === 'task' ? false : undefined,
              meta: needsMeta ? b.meta ?? createEmptyBlockMeta() : undefined,
            }
          : b,
      ),
    );
    focusBlock(block.id, true);
  };

  const wrapSelectionWith = (
    el: HTMLTextAreaElement,
    block: DocBlock,
    marker: string,
  ) => {
    const { nextValue, nextStart, nextEnd } = computeWrappedSelection(
      block.text,
      el.selectionStart,
      el.selectionEnd,
      marker,
    );
    onUpdateBlocks(tab.id, (blocks) =>
      blocks.map((b) => (b.id === block.id ? { ...b, text: nextValue } : b)),
    );
    window.requestAnimationFrame(() => {
      const target = inputRefs.current[block.id];
      if (!target) return;
      target.focus();
      target.setSelectionRange(nextStart, nextEnd);
    });
  };

  const removeDirectTag = (block: DocBlock, tagToRemove: string) => {
    const currentTags = block.meta?.tags ?? [];
    onUpdateBlockMeta(tab.id, block.id, {
      tags: currentTags.filter((t) => t !== tagToRemove),
    });
  };

  const removeBlockSafely = (blockId: string) => {
    onUpdateBlocks(tab.id, (blocks) => {
      const remaining = blocks.filter((b) => b.id !== blockId);
      return remaining.length > 0
        ? remaining
        : [{ id: createId('blk'), type: 'paragraph', text: '', indent: 0 }];
    });
  };

  const handleTextChange = (blockId: string, rawValue: string) => {
    const prevBlock = tab.blocks.find((b) => b.id === blockId);
    const canAutoCreateSubNote =
      Boolean(onCreateSubNote) &&
      tab.id !== ARCHIVE_TAB_ID &&
      tab.id !== COMPLETED_TASKS_TAB_ID;
    const sanitizedForCheck =
      prevBlock && prevBlock.type !== 'code'
        ? rawValue.replace(/\n/g, '')
        : rawValue;
    const newlyClosedTitle =
      prevBlock && prevBlock.type !== 'code' && canAutoCreateSubNote
        ? detectNewlyClosedWikiTitle(prevBlock.text, sanitizedForCheck)
        : null;
    const creatableClosedTitle = newlyClosedTitle
      ? canCreateWikiSubNoteTitle(allTabs, newlyClosedTitle)
      : null;

    let createdFollowUpId: string | null = null;
    onUpdateBlocks(tab.id, (blocks) => {
      const idx = blocks.findIndex((b) => b.id === blockId);
      if (idx === -1) return blocks;
      const current = blocks[idx];

      // Preserve real line breaks inside multi-line code blocks
      if (current.type === 'code') {
        return blocks.map((b, i) => (i === idx ? { ...b, text: rawValue } : b));
      }

      const value = rawValue.replace(/\n/g, '');
      const triggered = applyParagraphMarkdownTrigger(blocks, idx, value);
      if (triggered) {
        createdFollowUpId = triggered.createdFollowUpId;
        return triggered.blocks;
      }

      return blocks.map((b, i) => (i === idx ? { ...b, text: value } : b));
    });

    if (creatableClosedTitle && onCreateSubNote) {
      onCreateSubNote(tab.id, creatableClosedTitle, false);
    }

    if (createdFollowUpId) {
      focusBlock(createdFollowUpId);
    } else {
      window.requestAnimationFrame(() => {
        resizeTextarea(inputRefs.current[blockId]);
      });
    }
  };

  const handleKeyDown = (
    event: KeyboardEvent<HTMLTextAreaElement>,
    block: DocBlock,
    index: number,
  ) => {
    const isMod = event.metaKey || event.ctrlKey;

    // 0. Multi-line code block controls: Enter adds newline; Cmd/Ctrl+Enter exits cleanly
    if (block.type === 'code') {
      if (isMod && event.key === 'Enter') {
        event.preventDefault();
        const created: DocBlock = {
          id: createId('blk'),
          type: 'paragraph',
          text: '',
          indent: 0,
        };
        onUpdateBlocks(tab.id, (blocks) => [
          ...blocks.slice(0, index + 1),
          created,
          ...blocks.slice(index + 1),
        ]);
        focusBlock(created.id);
        return;
      }
      if (event.key === 'Backspace' && block.text === '') {
        event.preventDefault();
        onUpdateBlocks(tab.id, (blocks) =>
          blocks.map((b, i) =>
            i === index ? { ...b, type: 'paragraph' as const, indent: 0 } : b,
          ),
        );
      }
      return;
    }

    // 0b. Keyboard inline Markdown formatting shortcuts (Cmd/Ctrl+B, I, Shift+X, E)
    if (isMod && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === 'b' && !event.shiftKey) {
        event.preventDefault();
        wrapSelectionWith(event.currentTarget, block, '**');
        return;
      }
      if (key === 'i' && !event.shiftKey) {
        event.preventDefault();
        wrapSelectionWith(event.currentTarget, block, '*');
        return;
      }
      if (key === 'x' && event.shiftKey) {
        event.preventDefault();
        wrapSelectionWith(event.currentTarget, block, '~~');
        return;
      }
      if (key === 'e' && !event.shiftKey) {
        event.preventDefault();
        wrapSelectionWith(event.currentTarget, block, '`');
        return;
      }
    }

    // 1. Slash command autocomplete on a paragraph starting with `/`
    const slashQuery =
      block.type === 'paragraph' && block.text.startsWith('/')
        ? block.text.slice(1).trim().toLowerCase()
        : null;
    if (slashQuery !== null && (event.key === 'Enter' || event.key === 'Tab')) {
      const matched = SLASH_COMMANDS.find(
        (cmd) =>
          cmd.label.toLowerCase().includes(slashQuery) ||
          cmd.id.includes(slashQuery),
      );
      if (matched) {
        event.preventDefault();
        applySlashCommand(block, matched.type);
        return;
      }
    }

    // 2. Internal `[[link` autocomplete (or create a brand-new sub-note on Tab/Enter when no note matches)
    const wikiQuery = getInlineWikiQuery(block.text);
    if (wikiQuery && (event.key === 'Tab' || event.key === 'Enter')) {
      const suggestions = getInternalLinkSuggestions(
        allTabs,
        tab.id,
        wikiQuery.query,
      );
      if (suggestions.length > 0) {
        event.preventDefault();
        insertInternalLink(block, suggestions[0].insertText);
        return;
      }
      const creatableTitle =
        onCreateSubNote &&
        tab.id !== ARCHIVE_TAB_ID &&
        tab.id !== COMPLETED_TASKS_TAB_ID
          ? canCreateWikiSubNoteTitle(allTabs, wikiQuery.query)
          : null;
      if (creatableTitle) {
        event.preventDefault();
        createAndInsertSubNoteLink(block, creatableTitle);
        return;
      }
    }

    // 3. Inline `#tag` autocomplete
    const isTaggable =
      block.type === 'task' || getHeadingLevel(block.type) !== null;
    const inlineQuery = isTaggable ? getInlineTagQuery(block.text) : null;
    if (event.key === 'Tab' && !event.shiftKey && inlineQuery) {
      event.preventDefault();
      const matching = allTags.filter(
        (t) =>
          t.includes(inlineQuery.query) &&
          !(block.meta?.tags ?? []).includes(t),
      );
      attachInlineTag(block, matching[0] ?? inlineQuery.query);
      return;
    }

    // 4. Enter creates next line (or triggers ``` / --- on Enter)
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();

      if (block.type === 'paragraph' && block.text.trim() === '```') {
        onUpdateBlocks(tab.id, (blocks) =>
          blocks.map((b, i) =>
            i === index ? { ...b, type: 'code' as const, text: '', indent: 0 } : b,
          ),
        );
        focusBlock(block.id);
        return;
      }

      if (block.type === 'paragraph' && /^---+$/.test(block.text.trim())) {
        const followUp: DocBlock = {
          id: createId('blk'),
          type: 'paragraph',
          text: '',
          indent: 0,
        };
        onUpdateBlocks(tab.id, (blocks) => [
          ...blocks.slice(0, index),
          { ...block, type: 'divider' as const, text: '', indent: 0 },
          followUp,
          ...blocks.slice(index + 1),
        ]);
        focusBlock(followUp.id);
        return;
      }

      if (
        (block.type === 'task' ||
          block.type === 'bullet' ||
          block.type === 'numbered' ||
          block.type === 'quote') &&
        block.text.trim() === ''
      ) {
        onUpdateBlocks(tab.id, (blocks) => {
          const next = blocks.map((b, i) =>
            i === index
              ? { ...b, type: 'paragraph' as const, indent: 0, checked: undefined }
              : b,
          );
          return index > 0 ? reconcileAncestors(next, index - 1) : next;
        });
        return;
      }

      const nextType: BlockType =
        block.type === 'task'
          ? 'task'
          : block.type === 'bullet'
            ? 'bullet'
            : block.type === 'numbered'
              ? 'numbered'
              : 'paragraph';
      const nextIndent =
        nextType === 'task' || nextType === 'bullet' || nextType === 'numbered'
          ? block.indent
          : 0;

      const created: DocBlock = {
        id: createId('blk'),
        type: nextType,
        text: '',
        indent: nextIndent,
        checked: nextType === 'task' ? false : undefined,
        meta: nextType === 'task' ? createEmptyBlockMeta() : undefined,
      };

      onUpdateBlocks(tab.id, (blocks) => {
        const next = [
          ...blocks.slice(0, index + 1),
          created,
          ...blocks.slice(index + 1),
        ];
        return nextType === 'task' ? reconcileAncestors(next, index + 1) : next;
      });
      focusBlock(created.id);
      return;
    }

    // 5. Tab / Shift+Tab indents tasks, bullets & numbered items
    if (
      event.key === 'Tab' &&
      (block.type === 'task' ||
        block.type === 'bullet' ||
        block.type === 'numbered')
    ) {
      event.preventDefault();
      const delta = event.shiftKey ? -1 : 1;
      onUpdateBlocks(tab.id, (blocks) => {
        const prevBlock = index > 0 ? blocks[index - 1] : null;
        const maxAllowed =
          prevBlock && prevBlock.type === block.type
            ? Math.min(4, prevBlock.indent + 1)
            : 0;
        const nextIndent = Math.max(
          0,
          Math.min(maxAllowed, block.indent + delta),
        );
        if (nextIndent === block.indent) return blocks;

        const next = blocks.map((b, i) =>
          i === index ? { ...b, indent: nextIndent } : b,
        );
        let reconciled = reconcileAncestors(next, index);
        if (index > 0) reconciled = reconcileAncestors(reconciled, index - 1);
        return reconciled;
      });
      return;
    }

    // 6. Backspace on empty block unindents, converts to text, or deletes
    if (event.key === 'Backspace' && block.text === '') {
      if (block.indent > 0) {
        event.preventDefault();
        onUpdateBlocks(tab.id, (blocks) => {
          const next = blocks.map((b, i) =>
            i === index ? { ...b, indent: Math.max(0, b.indent - 1) } : b,
          );
          return reconcileAncestors(next, index);
        });
        return;
      }

      if (block.type !== 'paragraph') {
        event.preventDefault();
        onUpdateBlocks(tab.id, (blocks) => {
          const next = blocks.map((b, i) =>
            i === index
              ? { ...b, type: 'paragraph' as const, indent: 0, checked: undefined }
              : b,
          );
          return index > 0 ? reconcileAncestors(next, index - 1) : next;
        });
        return;
      }

      if (tab.blocks.length > 1 && index > 0) {
        event.preventDefault();
        let prevIdx = index - 1;
        while (prevIdx > 0 && isNonEditableBlock(tab.blocks[prevIdx].type)) {
          prevIdx -= 1;
        }
        const prevTarget = tab.blocks[prevIdx];
        onUpdateBlocks(tab.id, (blocks) =>
          blocks.filter((b) => b.id !== block.id),
        );
        if (prevTarget && !isNonEditableBlock(prevTarget.type)) {
          focusBlock(prevTarget.id);
        }
      }
      return;
    }

    // 7. Up/Down arrow navigation across editable blocks (and back up into Note title)
    if (event.key === 'ArrowUp') {
      const el = event.currentTarget;
      if (el.selectionStart === 0 && el.selectionEnd === 0) {
        let prevIdx = index - 1;
        while (prevIdx >= 0 && isNonEditableBlock(tab.blocks[prevIdx].type)) {
          prevIdx -= 1;
        }
        if (prevIdx >= 0) {
          event.preventDefault();
          focusBlock(tab.blocks[prevIdx].id, true);
        } else if (!isArchiveRoot && !isCompletedTasksRoot && titleInputRef.current) {
          event.preventDefault();
          const titleEl = titleInputRef.current;
          titleEl.focus();
          const len = titleEl.value.length;
          titleEl.setSelectionRange(len, len);
        }
      }
    }

    if (event.key === 'ArrowDown' && index < tab.blocks.length - 1) {
      const el = event.currentTarget;
      if (el.selectionStart === el.value.length) {
        let nextIdx = index + 1;
        while (
          nextIdx < tab.blocks.length &&
          isNonEditableBlock(tab.blocks[nextIdx].type)
        ) {
          nextIdx += 1;
        }
        if (nextIdx < tab.blocks.length) {
          event.preventDefault();
          focusBlock(tab.blocks[nextIdx].id, false);
        }
      }
    }
  };

  const appendNewBlock = (type: BlockType) => {
    if (type === 'task-hub') {
      onInsertTaskHub(tab.id);
      return;
    }
    const needsMeta = type === 'task' || getHeadingLevel(type) !== null;
    const created: DocBlock = {
      id: createId('blk'),
      type,
      text: '',
      indent: 0,
      checked: type === 'task' ? false : undefined,
      meta: needsMeta ? createEmptyBlockMeta() : undefined,
    };
    onUpdateBlocks(tab.id, (blocks) => [...blocks, created]);
    focusBlock(created.id);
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
        {/* Quiet top banner for any archived note with one-click Restore */}
        {isArchivedUserNote && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-xs text-[#4B5563]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
              <Archive className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
              <span className="font-medium text-[#111827]">Archived note</span>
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
            <button
              type="button"
              onClick={() => onRestoreArchivedNote(tab.id)}
              className="inline-flex items-center gap-1.5 rounded border border-[#D1D5DB] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#111827] hover:border-[#9CA3AF] hover:bg-[#F3F4F6] transition-colors whitespace-nowrap shrink-0"
            >
              <ArchiveRestore className="h-3.5 w-3.5 text-[#1D4ED8]" />
              <span>Restore note</span>
            </button>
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
                  value={tab.title}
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
                      const firstEditable = tab.blocks.find(
                        (b) => !isNonEditableBlock(b.type),
                      );
                      if (firstEditable) {
                        e.preventDefault();
                        focusBlock(firstEditable.id, false);
                      } else if (
                        e.key === 'Enter' &&
                        !isArchiveRoot &&
                        !isCompletedTasksRoot
                      ) {
                        e.preventDefault();
                        appendNewBlock('paragraph');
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
                  onClick={() => onArchiveCompletedTasks(tab.id)}
                  title="Move completed one-off tasks to Archive → Completed Tasks (repeating tasks stay here)"
                  className="inline-flex items-center gap-1 text-[#6B7280] hover:text-[#111827] transition-colors whitespace-nowrap"
                >
                  <Archive className="h-3.5 w-3.5 shrink-0" />
                  <span>Archive {archivableDoneCount} done</span>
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

        {/* Timestamped Archive Index Shelf (when viewing root Archive note) */}
        {isArchiveRoot && (
          <div className="mb-8 space-y-5">
            {completedTasksNote && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] px-4 py-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <ListChecks className="h-4 w-4 shrink-0 text-[#4B5563]" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#111827]">
                      Completed Tasks
                    </div>
                    <p className="text-xs text-[#6B7280] tabular-nums">
                      {
                        completedTasksNote.blocks.filter(
                          (b) => b.type === 'task',
                        ).length
                      }{' '}
                      archived one-off tasks grouped newest first by note and date
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onJumpToTab(completedTasksNote.id)}
                  className="inline-flex items-center gap-1 rounded border border-[#D1D5DB] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827] whitespace-nowrap shrink-0"
                >
                  <span>Open</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <section className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[#6B7280]">
                <span className="font-semibold text-[#374151]">
                  Archived Notes
                </span>
                <span className="font-mono tabular-nums">
                  {archivedNotesIndex.length}
                </span>
              </div>

              {archivedNotesIndex.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#E5E7EB] px-4 py-5 text-xs text-[#6B7280]">
                  No archived notes yet. Use Archive Note from the sidebar to tuck away finished notes without deleting them.
                </p>
              ) : (
                <ul className="divide-y divide-[#E5E7EB] rounded-lg border border-[#E5E7EB] bg-[#FFFFFF]">
                  {archivedNotesIndex.map((archivedNote) => (
                    <li
                      key={archivedNote.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => onJumpToTab(archivedNote.id)}
                          className="text-left text-sm font-medium text-[#111827] hover:text-[#1D4ED8] hover:underline truncate block max-w-full"
                        >
                          {archivedNote.title || en.editor.untitledTab}
                        </button>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-[#6B7280]">
                          {archivedNote.meta.archivedAt && (
                            <span className="font-mono tabular-nums">
                              {formatLocaleDateTime(archivedNote.meta.archivedAt)}
                            </span>
                          )}
                          {archivedNote.meta.archivedFromPath && (
                            <>
                              {archivedNote.meta.archivedAt && (
                                <span aria-hidden="true">·</span>
                              )}
                              <span className="truncate">
                                From {archivedNote.meta.archivedFromPath}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onJumpToTab(archivedNote.id)}
                          className="rounded border border-[#E5E7EB] px-2.5 py-1 text-xs text-[#4B5563] hover:bg-[#F9FAFB] hover:text-[#111827] whitespace-nowrap"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => onRestoreArchivedNote(archivedNote.id)}
                          className="inline-flex items-center gap-1 rounded border border-[#D1D5DB] bg-[#FAFAFB] px-2.5 py-1 text-xs font-medium text-[#111827] hover:border-[#9CA3AF] hover:bg-[#F3F4F6] whitespace-nowrap"
                        >
                          <ArchiveRestore className="h-3 w-3 text-[#1D4ED8]" />
                          <span>Restore</span>
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {/* Clean Pageless Writing Stream */}
        {editorVariant === 'folio' && !isInsideArchive ? (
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
              onJumpToTab={onJumpToTab}
              onJumpToBlock={onJumpToBlock}
              onCreateSubNote={onCreateSubNote}
            />
          </div>
        ) : (
          <>
            <div className="space-y-1 min-h-[55vh]">
              {tab.blocks.map((block, index) => (
                <EditorBlockRow
                  key={block.id}
                  tab={tab}
                  block={block}
                  index={index}
                  allTabs={allTabs}
                  allTags={allTags}
                  allCollatedTasks={allCollatedTasks}
                  collated={collatedByBlockId.get(block.id)}
                  isFocused={focusedBlockId === block.id}
                  isHighlighted={highlightedBlockId === block.id}
                  isBlockDragging={draggingBlockIds.has(block.id)}
                  blockDropPos={
                    blockDropIndicator?.targetBlockId === block.id
                      ? blockDropIndicator.position
                      : null
                  }
                  setRowRef={(el) => {
                    blockRowRefs.current[block.id] = el;
                  }}
                  setTextareaRef={(el) => {
                    inputRefs.current[block.id] = el;
                  }}
                  onFocusBlock={focusBlock}
                  onSetFocusedBlockId={setFocusedBlockId}
                  onBlurBlock={(id) =>
                    setFocusedBlockId((cur) => (cur === id ? null : cur))
                  }
                  onTextChange={handleTextChange}
                  onKeyDown={handleKeyDown}
                  onApplySlashCommand={applySlashCommand}
                  onInsertInternalLink={insertInternalLink}
                  onCreateSubNoteLink={
                    onCreateSubNote && !isArchiveRoot && !isCompletedTasksRoot
                      ? createAndInsertSubNoteLink
                      : undefined
                  }
                  onCreateSubNoteFromUnresolved={
                    onCreateSubNote && !isArchiveRoot && !isCompletedTasksRoot
                      ? (title) => onCreateSubNote(tab.id, title, true)
                      : undefined
                  }
                  onAttachInlineTag={attachInlineTag}
                  onRemoveDirectTag={removeDirectTag}
                  onRemoveBlock={removeBlockSafely}
                  onRenameHub={(blockId, nextTitle) =>
                    onUpdateBlocks(tab.id, (blocks) =>
                      blocks.map((b) =>
                        b.id === blockId ? { ...b, text: nextTitle } : b,
                      ),
                    )
                  }
                  onUpdateTaskHubConfig={onUpdateTaskHubConfig}
                  onToggleTask={onToggleTask}
                  onTogglePinTask={onTogglePinTask}
                  onResetChecklist={onResetChecklist}
                  onOpenBlockMeta={onOpenBlockMeta}
                  onJumpToTab={onJumpToTab}
                  onJumpToBlock={onJumpToBlock}
                  onBlockDragStart={handleBlockDragStart}
                  onBlockDragEnd={handleBlockDragEnd}
                  onBlockDragOver={handleBlockDragOver}
                  onBlockDragLeave={handleBlockDragLeave}
                  onBlockDrop={handleBlockDrop}
                  onRestoreArchivedTask={
                    isInsideArchive ? onRestoreArchivedTask : undefined
                  }
                  onRestoreArchivedSection={
                    isInsideArchive ? onRestoreArchivedSection : undefined
                  }
                />
              ))}
            </div>

            {/* Quiet bottom append controls */}
            <div className="mt-8 pt-4 border-t border-[#F3F4F6] flex flex-wrap items-center gap-3 text-xs text-[#6B7280]">
              <button
                type="button"
                onClick={() => appendNewBlock('task')}
                className="hover:text-[#1D4ED8] transition-colors whitespace-nowrap"
              >
                + {en.editor.addTaskBlock}
              </button>
              <span className="text-[#D1D5DB]" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() => appendNewBlock('heading2')}
                className="hover:text-[#111827] transition-colors whitespace-nowrap"
              >
                + {en.editor.addHeading}
              </button>
              <span className="text-[#D1D5DB]" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() => appendNewBlock('task-hub')}
                className="inline-flex items-center gap-1 hover:text-[#1D4ED8] transition-colors whitespace-nowrap"
              >
                <ListChecks className="h-3.5 w-3.5" />
                <span>+ {en.editor.addTaskHub}</span>
              </button>
              <span className="text-[#D1D5DB]" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() => appendNewBlock('paragraph')}
                className="hover:text-[#111827] transition-colors whitespace-nowrap"
              >
                + {en.editor.addParagraph}
              </button>
            </div>
          </>
        )}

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
