import { useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  ArchiveRestore,
  Calendar,
  Check,
  Clock,
  GripVertical,
  Hash,
  Link2,
  Repeat,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  canCreateWikiSubNoteTitle,
  getInternalLinkSuggestions,
  hasInlineFormatting,
} from '../../domain/inlineLinks';
import {
  getEffectiveTaskChecked,
  getHeadingLevel,
  getTaskHierarchyInfo,
  type DropPosition,
} from '../../domain/taskEngine';
import {
  en,
  formatLocaleDate,
  formatRepeatLabel,
  isDateDueSoon,
  isDateOverdue,
} from '../../i18n/en';
import type {
  BlockType,
  CollatedTask,
  DocBlock,
  DocTab,
  TaskHubConfig,
} from '../../types/doc';
import { EmbeddedTaskHub } from '../EmbeddedTaskHub';
import { InlineRichText } from '../InlineRichText';
import { ncdImageStore } from './folioAdapter/ncdImageAdapter';
import {
  SLASH_COMMANDS,
  getInlineTagQuery,
  getInlineWikiQuery,
  getNumberedListIndex,
} from './editorMarkdown';

interface EditorBlockRowProps {
  tab: DocTab;
  block: DocBlock;
  index: number;
  allTabs: DocTab[];
  allTags: string[];
  allCollatedTasks: CollatedTask[];
  collated?: CollatedTask;
  isFocused: boolean;
  isHighlighted: boolean;
  isBlockDragging: boolean;
  blockDropPos: DropPosition | null;
  setRowRef: (el: HTMLDivElement | null) => void;
  setTextareaRef: (el: HTMLTextAreaElement | null) => void;
  onFocusBlock: (blockId: string, caretAtEnd?: boolean) => void;
  onSetFocusedBlockId: (blockId: string | null) => void;
  onBlurBlock: (blockId: string) => void;
  onTextChange: (blockId: string, value: string) => void;
  onKeyDown: (
    event: KeyboardEvent<HTMLTextAreaElement>,
    block: DocBlock,
    index: number,
  ) => void;
  onApplySlashCommand: (block: DocBlock, nextType: BlockType) => void;
  onInsertInternalLink: (block: DocBlock, insertText: string) => void;
  onCreateSubNoteLink?: (block: DocBlock, title: string) => void;
  onCreateSubNoteFromUnresolved?: (title: string) => void;
  onAttachInlineTag: (block: DocBlock, tag: string) => void;
  onRemoveDirectTag: (block: DocBlock, tag: string) => void;
  onRemoveBlock: (blockId: string) => void;
  onRenameHub: (blockId: string, nextTitle: string) => void;
  onUpdateTaskHubConfig: (
    tabId: string,
    blockId: string,
    patch: Partial<TaskHubConfig>,
  ) => void;
  onToggleTask: (tabId: string, blockId: string) => void;
  onTogglePinTask: (tabId: string, blockId: string) => void;
  onResetChecklist: (tabId: string, parentBlockId: string) => void;
  onOpenBlockMeta: (tabId: string, blockId: string) => void;
  onJumpToTab: (tabId: string) => void;
  onJumpToBlock: (tabId: string, blockId: string) => void;
  onBlockDragStart: (e: DragEvent<HTMLElement>, block: DocBlock) => void;
  onBlockDragEnd: () => void;
  onBlockDragOver: (e: DragEvent<HTMLElement>, block: DocBlock) => void;
  onBlockDragLeave: (e: DragEvent<HTMLElement>, blockId: string) => void;
  onBlockDrop: (e: DragEvent<HTMLElement>, block: DocBlock) => void;
  onRestoreArchivedTask?: (tabId: string, blockId: string) => void;
  onRestoreArchivedSection?: (tabId: string, headingBlockId: string) => void;
}

/**
 * Compact icon button with a crisp hover/keyboard-focus tooltip.
 * Uses explicit React state and dismisses immediately on pointerDown/click/blur
 * so opening a slide-over drawer or pressing Escape can never leave a tooltip stuck.
 */
function InlineIconTooltip({
  label,
  ariaLabel,
  onClick,
  className,
  mono,
  children,
}: {
  label: string;
  ariaLabel: string;
  onClick: () => void;
  className: string;
  mono?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onPointerDown={() => setOpen(false)}
        onFocus={(e) => {
          if (e.currentTarget.matches(':focus-visible')) {
            setOpen(true);
          }
        }}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          setOpen(false);
          e.currentTarget.blur();
          onClick();
        }}
        aria-label={ariaLabel}
        className={className}
      >
        {children}
      </button>
      {open && (
        <span
          role="tooltip"
          className={`pointer-events-none absolute bottom-full right-0 mb-1.5 z-40 w-max max-w-[260px] whitespace-normal break-words rounded-md bg-[#111827] px-2.5 py-1 text-[11px] leading-snug text-[#F9FAFB] shadow-md ${
            mono ? 'font-mono' : 'font-sans'
          }`}
        >
          {label}
        </span>
      )}
    </span>
  );
}

export function EditorBlockRow({
  tab,
  block,
  index,
  allTabs,
  allTags,
  allCollatedTasks,
  collated,
  isFocused,
  isHighlighted,
  isBlockDragging,
  blockDropPos,
  setRowRef,
  setTextareaRef,
  onFocusBlock,
  onSetFocusedBlockId,
  onBlurBlock,
  onTextChange,
  onKeyDown,
  onApplySlashCommand,
  onInsertInternalLink,
  onCreateSubNoteLink,
  onCreateSubNoteFromUnresolved,
  onAttachInlineTag,
  onRemoveDirectTag,
  onRemoveBlock,
  onRenameHub,
  onUpdateTaskHubConfig,
  onToggleTask,
  onTogglePinTask,
  onResetChecklist,
  onOpenBlockMeta,
  onJumpToTab,
  onJumpToBlock,
  onBlockDragStart,
  onBlockDragEnd,
  onBlockDragOver,
  onBlockDragLeave,
  onBlockDrop,
  onRestoreArchivedTask,
  onRestoreArchivedSection,
}: EditorBlockRowProps) {
  const isBlockDropTarget = blockDropPos !== null;
  const isBlockNestHighlight = blockDropPos === 'inside';

  if (block.type === 'image-gallery') {
    const imgs = block.images ?? [];
    return (
      <div
        ref={setRowRef}
        onDragOver={(e) => onBlockDragOver(e, block)}
        onDragLeave={(e) => onBlockDragLeave(e, block.id)}
        onDrop={(e) => onBlockDrop(e, block)}
        className={`group/img relative my-2 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] p-3 ${isBlockDragging ? 'opacity-40' : ''}`}
      >
        <div className="mb-2 flex items-center justify-between text-xs text-[#6B7280]">
          <span>
            Image gallery ({imgs.length} {imgs.length === 1 ? 'image' : 'images'}) · Switch to Folio editor to edit collage
          </span>
          <button
            type="button"
            onClick={() => onRemoveBlock(block.id)}
            className="rounded px-1.5 py-0.5 text-[11px] text-[#6B7280] hover:bg-[#E5E7EB] hover:text-[#111827]"
          >
            Remove
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {imgs.map((img) => (
            <img
              key={img.id}
              src={ncdImageStore.resolveSrc(img.src)}
              alt={img.alt}
              className="h-28 w-full rounded object-cover"
            />
          ))}
        </div>
      </div>
    );
  }

  if (block.type === 'task-hub') {
    return (
      <div
        ref={setRowRef}
        onDragOver={(e) => onBlockDragOver(e, block)}
        onDragLeave={(e) => onBlockDragLeave(e, block.id)}
        onDrop={(e) => onBlockDrop(e, block)}
        className={`group/hub relative ${isBlockDragging ? 'opacity-40' : ''}`}
      >
        {isBlockDropTarget && blockDropPos === 'before' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-1 left-0 right-0 z-20 h-[2px] rounded-full bg-[#1D4ED8]"
          />
        )}
        <button
          type="button"
          draggable
          onDragStart={(e) => onBlockDragStart(e, block)}
          onDragEnd={onBlockDragEnd}
          aria-label="Drag to reorder Task Hub"
          title="Drag to reorder"
          className="opacity-0 group-hover/hub:opacity-100 focus-visible:opacity-100 absolute -left-6 top-6 flex h-6 w-5 cursor-grab active:cursor-grabbing items-center justify-center rounded text-[#9CA3AF] hover:bg-[#F3F4F6] hover:text-[#4B5563] transition-opacity"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
        <EmbeddedTaskHub
          hostTab={tab}
          block={block}
          allTabs={allTabs}
          allTags={allTags}
          allCollatedTasks={allCollatedTasks}
          onRenameHub={(nextTitle) => onRenameHub(block.id, nextTitle)}
          onUpdateConfig={(patch) =>
            onUpdateTaskHubConfig(tab.id, block.id, patch)
          }
          onRemoveHub={() => onRemoveBlock(block.id)}
          onToggleTask={onToggleTask}
          onTogglePinTask={onTogglePinTask}
          onOpenBlockMeta={onOpenBlockMeta}
          onJumpToTab={onJumpToTab}
          onJumpToBlock={onJumpToBlock}
        />
        {isBlockDropTarget && blockDropPos === 'after' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-1 left-0 right-0 z-20 h-[2px] rounded-full bg-[#1D4ED8]"
          />
        )}
      </div>
    );
  }

  if (block.type === 'divider') {
    return (
      <div
        ref={setRowRef}
        onDragOver={(e) => onBlockDragOver(e, block)}
        onDragLeave={(e) => onBlockDragLeave(e, block.id)}
        onDrop={(e) => onBlockDrop(e, block)}
        className={`group relative flex items-center gap-1 py-3 ${
          isBlockDragging ? 'opacity-40' : ''
        }`}
      >
        {isBlockDropTarget && blockDropPos === 'before' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 right-0 z-20 h-[2px] rounded-full bg-[#1D4ED8]"
          />
        )}
        <button
          type="button"
          draggable
          onDragStart={(e) => onBlockDragStart(e, block)}
          onDragEnd={onBlockDragEnd}
          aria-label="Drag to reorder divider"
          title="Drag to reorder"
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 -ml-6 flex h-5 w-5 shrink-0 cursor-grab active:cursor-grabbing items-center justify-center rounded text-[#9CA3AF] hover:bg-[#F3F4F6] hover:text-[#4B5563] transition-opacity"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
        <hr className="w-full border-t border-[#E5E7EB]" />
        <button
          type="button"
          onClick={() => onRemoveBlock(block.id)}
          aria-label="Remove divider"
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 absolute right-0 rounded bg-[#FFFFFF] p-1 text-[#9CA3AF] hover:text-[#DC2626] transition-opacity"
        >
          <X className="h-3.5 w-3.5" />
        </button>
        {isBlockDropTarget && blockDropPos === 'after' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 right-0 z-20 h-[2px] rounded-full bg-[#1D4ED8]"
          />
        )}
      </div>
    );
  }

  if (block.type === 'code') {
    return (
      <div
        ref={setRowRef}
        onDragOver={(e) => onBlockDragOver(e, block)}
        onDragLeave={(e) => onBlockDragLeave(e, block.id)}
        onDrop={(e) => onBlockDrop(e, block)}
        className={`group relative my-2 rounded-md border border-[#E5E7EB] bg-[#F4F5F7] px-3.5 py-2.5 ${
          isBlockDragging ? 'opacity-40' : ''
        }`}
      >
        {isBlockDropTarget && blockDropPos === 'before' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-1.5 left-0 right-0 z-20 h-[2px] rounded-full bg-[#1D4ED8]"
          />
        )}
        <button
          type="button"
          draggable
          onDragStart={(e) => onBlockDragStart(e, block)}
          onDragEnd={onBlockDragEnd}
          aria-label="Drag to reorder code block"
          title="Drag to reorder"
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 absolute -left-6 top-2.5 flex h-5 w-5 cursor-grab active:cursor-grabbing items-center justify-center rounded text-[#9CA3AF] hover:bg-[#F3F4F6] hover:text-[#4B5563] transition-opacity"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
        <textarea
          ref={setTextareaRef}
          rows={Math.max(1, block.text.split('\n').length)}
          value={block.text}
          spellCheck={false}
          onFocus={() => onSetFocusedBlockId(block.id)}
          onBlur={() => onBlurBlock(block.id)}
          onChange={(e) => onTextChange(block.id, e.target.value)}
          onKeyDown={(e) => onKeyDown(e, block, index)}
          placeholder={en.editor.codePlaceholder}
          className="w-full resize-none overflow-hidden bg-transparent font-mono text-[13px] leading-relaxed text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none"
        />
        <button
          type="button"
          onClick={() => onRemoveBlock(block.id)}
          aria-label="Remove code block"
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 absolute top-2 right-2 rounded p-1 text-[#9CA3AF] hover:bg-[#E5E7EB] hover:text-[#DC2626] transition-opacity"
        >
          <X className="h-3.5 w-3.5" />
        </button>
        {isBlockDropTarget && blockDropPos === 'after' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-1.5 left-0 right-0 z-20 h-[2px] rounded-full bg-[#1D4ED8]"
          />
        )}
      </div>
    );
  }

  const isTask = block.type === 'task';
  const isHeading = getHeadingLevel(block.type) !== null;
  const isQuote = block.type === 'quote';
  const isTaggable = isTask || isHeading;

  const hierarchy = isTask ? getTaskHierarchyInfo(tab.blocks, index) : null;
  const { checked: effectiveChecked, isSleepingRepeat } = isTask
    ? getEffectiveTaskChecked(block)
    : { checked: false, isSleepingRepeat: false };
  const directTags = block.meta?.tags ?? [];
  const linksCount = block.meta?.links?.length ?? 0;
  const dueDate = block.meta?.dueDate;
  const overdue = isDateOverdue(dueDate, effectiveChecked);
  const dueSoon = !overdue && isDateDueSoon(dueDate, effectiveChecked);
  const repeatLabel = isTask ? formatRepeatLabel(block.meta?.repeat) : '';
  const listNumber =
    block.type === 'numbered' ? getNumberedListIndex(tab.blocks, index) : null;

  // Contextual keyboard autocomplete popovers (only when focused)
  const slashQuery =
    isFocused && block.type === 'paragraph' && block.text.startsWith('/')
      ? block.text.slice(1).trim().toLowerCase()
      : null;
  const slashMatches =
    slashQuery !== null
      ? SLASH_COMMANDS.filter(
          (cmd) =>
            cmd.label.toLowerCase().includes(slashQuery) ||
            cmd.id.includes(slashQuery),
        )
      : [];

  const wikiQuery = isFocused ? getInlineWikiQuery(block.text) : null;
  const wikiSuggestions = wikiQuery
    ? getInternalLinkSuggestions(allTabs, tab.id, wikiQuery.query)
    : [];
  const wikiCreatableSubNoteTitle =
    wikiQuery && onCreateSubNoteLink
      ? canCreateWikiSubNoteTitle(allTabs, wikiQuery.query, tab.id)
      : null;

  const inlineTagQuery =
    isFocused && isTaggable && !wikiQuery
      ? getInlineTagQuery(block.text)
      : null;
  const inlineTagSuggestions = inlineTagQuery
    ? allTags
        .filter(
          (t) => t.includes(inlineTagQuery.query) && !directTags.includes(t),
        )
        .slice(0, 5)
    : [];

  const showRenderedInline = !isFocused && hasInlineFormatting(block.text);

  const textStyle =
    block.type === 'heading1'
      ? 'font-display text-2xl font-bold text-[#111827] pt-5 pb-0.5'
      : block.type === 'heading2'
        ? 'font-display text-lg font-semibold text-[#111827] pt-4 pb-0.5'
        : block.type === 'heading3'
          ? 'font-display text-base font-semibold text-[#1F2937] pt-3'
          : isQuote
            ? 'text-[15px] leading-relaxed italic text-[#4B5563]'
            : block.type === 'task' && effectiveChecked
              ? 'text-[15px] leading-relaxed text-[#9CA3AF] line-through'
              : 'text-[15px] leading-relaxed text-[#1F2937]';

  const placeholder = isHeading
    ? en.editor.headingPlaceholder
    : block.type === 'task'
      ? en.editor.taskPlaceholder
      : block.type === 'bullet' || block.type === 'numbered'
        ? en.editor.bulletPlaceholder
        : isQuote
          ? en.editor.quotePlaceholder
          : index === 0
            ? en.editor.emptyBlockPlaceholder
            : '';

  const isParentTask = isTask && Boolean(hierarchy && !hierarchy.isLeaf);
  const isLeafTask = isTask && !isParentTask;
  const bridgedCount = isTask ? (collated?.bridgedTabs.length ?? 0) : 0;

  const hasHeadingMetaLine = isHeading && directTags.length > 0;
  const hasLeafTaskMetaLine =
    isLeafTask &&
    (directTags.length > 0 ||
      Boolean(dueDate) ||
      Boolean(repeatLabel) ||
      linksCount > 0 ||
      bridgedCount > 0);
  const hasParentTagSignal =
    isParentTask && (directTags.length > 0 || bridgedCount > 0);
  const hasAnyParentSignal =
    isParentTask &&
    (Boolean(dueDate) ||
      Boolean(repeatLabel) ||
      linksCount > 0 ||
      hasParentTagSignal);

  const isIndentable =
    block.type === 'task' ||
    block.type === 'bullet' ||
    block.type === 'numbered';
  const indentLevel = isIndentable ? Math.max(0, Math.min(4, block.indent)) : 0;
  const indentPx = indentLevel * 24;

  const dueTooltip = dueDate
    ? overdue
      ? `Overdue · ${formatLocaleDate(dueDate)}`
      : dueSoon
        ? `Due soon · ${formatLocaleDate(dueDate)}`
        : `Due ${formatLocaleDate(dueDate)}`
    : '';
  const repeatTooltip = repeatLabel
    ? isSleepingRepeat && block.meta?.nextEligibleDate
      ? `${repeatLabel} · Returns ${formatLocaleDate(block.meta.nextEligibleDate)}`
      : repeatLabel
    : '';
  const tagTooltipParts: string[] = [];
  if (directTags.length > 0) {
    tagTooltipParts.push(directTags.map((t) => `#${t}`).join(' · '));
  }
  if (bridgedCount > 0) {
    tagTooltipParts.push(en.hub.bridgesTabs(bridgedCount));
  }
  const tagTooltip = tagTooltipParts.join(' · ');

  const leafMetaSegments: Array<{ key: string; node: ReactNode }> = [];
  if (hasLeafTaskMetaLine) {
    if (directTags.length > 0) {
      leafMetaSegments.push({
        key: 'tags',
        node: (
          <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            {directTags.map((tag, tIdx) => (
              <span
                key={tag}
                className="inline-flex items-center gap-0.5 font-mono text-[#4B5563]"
              >
                {tIdx > 0 && (
                  <span className="text-[#D1D5DB] mr-0.5" aria-hidden="true">
                    ·
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onOpenBlockMeta(tab.id, block.id)}
                  className="hover:text-[#1D4ED8] hover:underline"
                >
                  #{tag}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveDirectTag(block, tag)}
                  aria-label={`Remove tag #${tag}`}
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-[#9CA3AF] hover:text-[#DC2626] transition-opacity"
                >
                  ×
                </button>
              </span>
            ))}
          </span>
        ),
      });
    }
    if (dueDate) {
      leafMetaSegments.push({
        key: 'due',
        node: (
          <button
            type="button"
            onClick={() => onOpenBlockMeta(tab.id, block.id)}
            className={`inline-flex items-center gap-1 tabular-nums hover:underline ${
              overdue
                ? 'font-medium text-[#DC2626]'
                : dueSoon
                  ? 'font-medium text-[#D97706]'
                  : 'text-[#6B7280] hover:text-[#374151]'
            }`}
          >
            {overdue ? (
              <AlertCircle className="h-3 w-3 shrink-0" />
            ) : dueSoon ? (
              <Clock className="h-3 w-3 shrink-0" />
            ) : (
              <Calendar className="h-3 w-3 shrink-0" />
            )}
            <span>
              {overdue
                ? `Overdue · ${formatLocaleDate(dueDate)}`
                : `Due ${formatLocaleDate(dueDate)}`}
            </span>
          </button>
        ),
      });
    }
    if (repeatLabel) {
      leafMetaSegments.push({
        key: 'repeat',
        node: (
          <button
            type="button"
            onClick={() => onOpenBlockMeta(tab.id, block.id)}
            className="inline-flex items-center gap-1 text-[#6B7280] hover:text-[#374151] hover:underline tabular-nums"
          >
            <Repeat className="h-3 w-3 shrink-0" />
            <span>{repeatTooltip}</span>
          </button>
        ),
      });
    }
    if (linksCount > 0) {
      leafMetaSegments.push({
        key: 'links',
        node: (
          <button
            type="button"
            onClick={() => onOpenBlockMeta(tab.id, block.id)}
            className="inline-flex items-center gap-1 text-[#6B7280] hover:text-[#374151] hover:underline tabular-nums"
          >
            <Link2 className="h-3 w-3 shrink-0" />
            <span>
              {linksCount} {linksCount === 1 ? 'link' : 'links'}
            </span>
          </button>
        ),
      });
    }
    if (bridgedCount > 0) {
      leafMetaSegments.push({
        key: 'bridged',
        node: (
          <button
            type="button"
            onClick={() => onOpenBlockMeta(tab.id, block.id)}
            className="text-[#1D4ED8]/85 hover:text-[#1D4ED8] hover:underline tabular-nums"
          >
            {en.hub.bridgesTabs(bridgedCount)}
          </button>
        ),
      });
    }
  }

  return (
    <div
      ref={setRowRef}
      onDragOver={(e) => onBlockDragOver(e, block)}
      onDragLeave={(e) => onBlockDragLeave(e, block.id)}
      onDrop={(e) => onBlockDrop(e, block)}
      onContextMenu={
        isTaggable
          ? (e) => {
              e.preventDefault();
              onOpenBlockMeta(tab.id, block.id);
            }
          : undefined
      }
      style={{
        paddingLeft: indentPx > 0 ? `${indentPx + 6}px` : undefined,
      }}
      className={`group relative flex items-start gap-2.5 rounded-md transition-colors duration-150 ${
        isBlockDragging ? 'opacity-40' : ''
      } ${
        isQuote
          ? 'my-1.5 border border-[#E5E7EB]/90 bg-[#F9FAFB] px-3.5 py-2'
          : 'px-1.5 py-0.5'
      } ${
        isBlockNestHighlight
          ? 'bg-[#EFF6FF] ring-1 ring-[#1D4ED8]'
          : isHighlighted
            ? 'bg-[#EFF6FF]'
            : !isQuote
              ? 'hover:bg-[#FAFAFB]'
              : ''
      }`}
    >
      {/* Subtle vertical indent rails visually tethering nested subtasks to their parent */}
      {indentLevel > 0 &&
        Array.from({ length: indentLevel }, (_, lvl) => (
          <span
            key={lvl}
            aria-hidden="true"
            style={{ left: `${lvl * 24 + 15}px` }}
            className="pointer-events-none absolute -top-1 -bottom-1 w-px bg-[#E5E7EB]"
          />
        ))}

      {isBlockDropTarget && blockDropPos === 'before' && (
        <div
          aria-hidden="true"
          style={{ left: `${indentPx + 6}px` }}
          className="pointer-events-none absolute -top-[2px] right-0 z-20 h-[2px] rounded-full bg-[#1D4ED8]"
        />
      )}

      <button
        type="button"
        draggable
        onDragStart={(e) => onBlockDragStart(e, block)}
        onDragEnd={onBlockDragEnd}
        aria-label={`Drag to reorder: ${block.text || block.type}`}
        title="Drag to reorder or move to a note"
        style={{ left: `${indentPx - 20}px` }}
        className={`opacity-0 group-hover:opacity-100 focus-visible:opacity-100 absolute flex h-5 w-5 cursor-grab active:cursor-grabbing items-center justify-center rounded text-[#9CA3AF] hover:bg-[#F3F4F6] hover:text-[#4B5563] transition-opacity ${
          block.type === 'heading1'
            ? 'top-6'
            : block.type === 'heading2'
              ? 'top-5'
              : block.type === 'heading3'
                ? 'top-3.5'
                : isQuote
                  ? 'top-2.5'
                  : 'top-1'
        }`}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>

      {block.type === 'task' && (
        <button
          type="button"
          role="checkbox"
          aria-checked={effectiveChecked}
          aria-label={
            block.text
              ? `Toggle task: ${block.text}`
              : 'Toggle task checkbox'
          }
          onClick={() => onToggleTask(tab.id, block.id)}
          className={`mt-1 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
            effectiveChecked
              ? 'border-[#16A34A] bg-[#16A34A] text-white'
              : hierarchy && !hierarchy.isLeaf
                ? 'border-[#6B7280] bg-[#F9FAFB] hover:border-[#1D4ED8]'
                : 'border-[#9CA3AF] bg-[#FFFFFF] hover:border-[#1D4ED8]'
          }`}
        >
          {effectiveChecked && <Check className="h-3 w-3 stroke-[2.75]" />}
        </button>
      )}

      {block.type === 'bullet' && (
        <span
          aria-hidden="true"
          className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#6B7280]"
        />
      )}

      {block.type === 'numbered' && (
        <span
          aria-hidden="true"
          className="mt-0.5 min-w-[1.25rem] text-right font-mono text-xs tabular-nums text-[#6B7280] shrink-0 select-none"
        >
          {listNumber}.
        </span>
      )}

      <div className="flex-1 min-w-0">
        {showRenderedInline ? (
          <div
            role="textbox"
            tabIndex={0}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('a, button')) return;
              onFocusBlock(block.id, true);
            }}
            onFocus={(e) => {
              if (e.target === e.currentTarget) {
                onFocusBlock(block.id, true);
              }
            }}
            className={`w-full cursor-text whitespace-pre-wrap break-words ${textStyle}`}
          >
            <InlineRichText
              text={block.text}
              tabs={allTabs}
              currentTabId={tab.id}
              onJumpToTab={onJumpToTab}
              onJumpToBlock={onJumpToBlock}
              onCreateSubNote={onCreateSubNoteFromUnresolved}
            />
          </div>
        ) : (
          <textarea
            ref={setTextareaRef}
            rows={1}
            value={block.text}
            onFocus={() => onSetFocusedBlockId(block.id)}
            onBlur={() => onBlurBlock(block.id)}
            onChange={(e) => onTextChange(block.id, e.target.value)}
            onKeyDown={(e) => onKeyDown(e, block, index)}
            placeholder={placeholder}
            className={`w-full resize-none overflow-hidden bg-transparent placeholder:text-[#9CA3AF] focus:outline-none ${textStyle}`}
          />
        )}

        {/* Calm inline `/` insert picker */}
        {slashQuery !== null && slashMatches.length > 0 && (
          <div
            role="listbox"
            aria-label="Insert block"
            className="mt-1 mb-1 flex flex-wrap items-center gap-1.5 text-xs"
          >
            <span className="text-[#6B7280]">Insert:</span>
            {slashMatches.map((cmd) => (
              <button
                key={cmd.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onApplySlashCommand(block, cmd.type);
                }}
                className="inline-flex items-center gap-1 rounded border border-[#D1D5DB] bg-[#FFFFFF] px-2 py-0.5 text-[#111827] hover:border-[#1D4ED8] hover:text-[#1D4ED8]"
              >
                <span className="font-medium">{cmd.label}</span>
                <span className="font-mono text-[10px] text-[#9CA3AF]">
                  {cmd.hint}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Calm inline `[[` internal note / heading anchor autocomplete + new sub-note creation */}
        {wikiQuery &&
          (wikiSuggestions.length > 0 || wikiCreatableSubNoteTitle) && (
            <div
              role="listbox"
              aria-label="Link to note or create sub-note"
              className="mt-1 mb-1 flex flex-wrap items-center gap-1.5 text-xs"
            >
              <span className="text-[#6B7280]">Link (Tab):</span>
              {wikiSuggestions.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onInsertInternalLink(block, item.insertText);
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[#D1D5DB] bg-[#F9FAFB] px-2 py-0.5 text-[#1D4ED8] hover:bg-[#EFF6FF]"
                >
                  <span>{item.label}</span>
                </button>
              ))}
              {wikiCreatableSubNoteTitle && onCreateSubNoteLink && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onCreateSubNoteLink(block, wikiCreatableSubNoteTitle);
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[#1D4ED8] bg-[#EFF6FF] px-2 py-0.5 font-medium text-[#1D4ED8] hover:bg-[#DBEAFE]"
                >
                  <span>+ New sub-note &ldquo;{wikiCreatableSubNoteTitle}&rdquo;</span>
                </button>
              )}
            </div>
          )}

        {/* Inline `#tag` keyboard suggestion bar */}
        {inlineTagQuery && (
          <div
            role="listbox"
            aria-label="Tag suggestions"
            className="mt-1 mb-1 flex flex-wrap items-center gap-1.5 text-xs"
          >
            <span className="text-[#6B7280]">Tag (Tab):</span>
            {inlineTagSuggestions.map((tag) => (
              <button
                key={tag}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onAttachInlineTag(block, tag);
                }}
                className="rounded border border-[#D1D5DB] bg-[#F9FAFB] px-2 py-0.5 font-mono text-[#1D4ED8] hover:bg-[#EFF6FF]"
              >
                #{tag}
              </button>
            ))}
            {!inlineTagSuggestions.includes(inlineTagQuery.query) &&
              !directTags.includes(inlineTagQuery.query) && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onAttachInlineTag(block, inlineTagQuery.query);
                  }}
                  className="rounded border border-[#1D4ED8] bg-[#EFF6FF] px-2 py-0.5 font-mono text-[#1D4ED8]"
                >
                  + #{inlineTagQuery.query}
                </button>
              )}
          </div>
        )}

        {/* Quiet section tags under Headings */}
        {hasHeadingMetaLine && (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6B7280]">
            {directTags.map((tag, tIdx) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 font-mono text-[#4B5563]"
              >
                {tIdx > 0 && (
                  <span className="text-[#9CA3AF]" aria-hidden="true">
                    ·
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onOpenBlockMeta(tab.id, block.id)}
                  className="hover:text-[#1D4ED8] hover:underline"
                  title="Section tag — inherited by tasks below"
                >
                  #{tag}
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveDirectTag(block, tag)}
                  aria-label={`Remove tag #${tag}`}
                  className="opacity-0 group-hover:opacity-100 text-[#9CA3AF] hover:text-[#DC2626] transition-opacity"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Intact, scannable metadata under actionable leaf tasks (parent tasks stay single-line above their children) */}
        {leafMetaSegments.length > 0 && (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6B7280]">
            {leafMetaSegments.map((seg, segIdx) => (
              <span
                key={seg.key}
                className="inline-flex items-center gap-2"
              >
                {segIdx > 0 && (
                  <span className="text-[#D1D5DB]" aria-hidden="true">
                    ·
                  </span>
                )}
                {seg.node}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Right-aligned contextual actions & parent-task compact metadata icons */}
      {isTaggable && (
        <div
          className={`${
            isHeading ? 'mt-3.5' : 'mt-1'
          } inline-flex items-center gap-1 shrink-0`}
        >
          {/* Hover/focus contextual controls */}
          <div
            className={`${
              block.type === 'heading2' &&
              Boolean(block.meta?.archivedFromTabId) &&
              onRestoreArchivedSection
                ? 'opacity-100'
                : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100'
            } inline-flex items-center gap-1 transition-opacity`}
          >
            {block.type === 'heading2' &&
              Boolean(block.meta?.archivedFromTabId) &&
              onRestoreArchivedSection && (
                <button
                  type="button"
                  onClick={() => onRestoreArchivedSection(tab.id, block.id)}
                  title={`Restore all tasks in this batch to ${block.meta?.archivedFromTabTitle || 'original note'}`}
                  className="inline-flex items-center gap-1 rounded border border-[#E5E7EB] bg-[#FFFFFF] px-2 py-1 text-xs font-medium text-[#374151] hover:border-[#D1D5DB] hover:text-[#1D4ED8] whitespace-nowrap"
                >
                  <ArchiveRestore className="h-3 w-3" />
                  <span>Restore batch</span>
                </button>
              )}
            {isTask &&
              Boolean(block.meta?.archivedFromTabId) &&
              onRestoreArchivedTask && (
                <button
                  type="button"
                  onClick={() => onRestoreArchivedTask(tab.id, block.id)}
                  title={`Restore task to ${block.meta?.archivedFromTabTitle || 'original note'}`}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] hover:text-[#1D4ED8] whitespace-nowrap"
                >
                  <ArchiveRestore className="h-3 w-3" />
                  <span>Restore</span>
                </button>
              )}
            {isParentTask && hierarchy && hierarchy.childDone > 0 && (
              <InlineIconTooltip
                label="Reset checklist & subtasks"
                ariaLabel={`Reset checklist: ${block.text || 'checklist'}`}
                onClick={() => onResetChecklist(tab.id, block.id)}
                className="flex h-5 w-5 items-center justify-center rounded text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </InlineIconTooltip>
            )}
            {isHeading && (
              <button
                type="button"
                onClick={() => onOpenBlockMeta(tab.id, block.id)}
                title="Section tags (inherited below)"
                aria-label={`Edit section tags for: ${block.text || 'heading'}`}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] whitespace-nowrap"
              >
                <Hash className="h-3 w-3" />
                <span className="hidden sm:inline">{en.hub.editMeta}</span>
              </button>
            )}
            {isTask && !hasAnyParentSignal && (
              <InlineIconTooltip
                label={
                  hasLeafTaskMetaLine
                    ? 'Edit tags, due date & repeat'
                    : 'Add tags, due date or repeat'
                }
                ariaLabel={`Edit details for: ${block.text || 'task'}`}
                onClick={() => onOpenBlockMeta(tab.id, block.id)}
                className="flex h-5 w-5 items-center justify-center rounded text-[#9CA3AF] hover:bg-[#F3F4F6] hover:text-[#111827] transition-colors"
              >
                <Hash className="h-3.5 w-3.5" />
              </InlineIconTooltip>
            )}
          </div>

          {/* Always-visible compact inline signals for parent tasks only (keeps parent flush above subtasks) */}
          {hasAnyParentSignal && (
            <div className="inline-flex items-center gap-1">
              {dueDate && (
                <InlineIconTooltip
                  label={dueTooltip}
                  ariaLabel={dueTooltip}
                  onClick={() => onOpenBlockMeta(tab.id, block.id)}
                  className={`flex h-5 w-5 items-center justify-center rounded hover:bg-[#F3F4F6] transition-colors ${
                    overdue
                      ? 'text-[#DC2626]'
                      : dueSoon
                        ? 'text-[#D97706]'
                        : 'text-[#9CA3AF] hover:text-[#374151]'
                  }`}
                >
                  {overdue ? (
                    <AlertCircle className="h-3.5 w-3.5" />
                  ) : dueSoon ? (
                    <Clock className="h-3.5 w-3.5" />
                  ) : (
                    <Calendar className="h-3.5 w-3.5" />
                  )}
                </InlineIconTooltip>
              )}

              {repeatLabel && (
                <InlineIconTooltip
                  label={repeatTooltip}
                  ariaLabel={`Repeats: ${repeatTooltip}`}
                  onClick={() => onOpenBlockMeta(tab.id, block.id)}
                  className="flex h-5 w-5 items-center justify-center rounded text-[#9CA3AF] hover:bg-[#F3F4F6] hover:text-[#374151] transition-colors"
                >
                  <Repeat className="h-3.5 w-3.5" />
                </InlineIconTooltip>
              )}

              {linksCount > 0 && (
                <InlineIconTooltip
                  label={`${linksCount} reference ${linksCount === 1 ? 'link' : 'links'}`}
                  ariaLabel={`${linksCount} reference ${linksCount === 1 ? 'link' : 'links'}`}
                  onClick={() => onOpenBlockMeta(tab.id, block.id)}
                  className="flex h-5 w-5 items-center justify-center rounded text-[#9CA3AF] hover:bg-[#F3F4F6] hover:text-[#374151] transition-colors"
                >
                  <Link2 className="h-3.5 w-3.5" />
                </InlineIconTooltip>
              )}

              {hasParentTagSignal && (
                <InlineIconTooltip
                  label={tagTooltip}
                  ariaLabel={`Task tags: ${tagTooltip}`}
                  mono
                  onClick={() => onOpenBlockMeta(tab.id, block.id)}
                  className={`inline-flex h-5 items-center gap-0.5 rounded px-1 text-[11px] font-mono tabular-nums hover:bg-[#F3F4F6] transition-colors ${
                    bridgedCount > 0
                      ? 'text-[#1D4ED8]/80 hover:text-[#1D4ED8]'
                      : 'text-[#9CA3AF] hover:text-[#374151]'
                  }`}
                >
                  <Hash className="h-3 w-3 shrink-0" />
                  {directTags.length > 1 && <span>{directTags.length}</span>}
                </InlineIconTooltip>
              )}
            </div>
          )}
        </div>
      )}

      {isBlockNestHighlight && (
        <span className="mt-0.5 shrink-0 text-[10px] font-medium text-[#1D4ED8] whitespace-nowrap">
          Nest subtask
        </span>
      )}

      {isBlockDropTarget && blockDropPos === 'after' && (
        <div
          aria-hidden="true"
          style={{ left: `${indentPx + 6}px` }}
          className="pointer-events-none absolute -bottom-[2px] right-0 z-20 h-[2px] rounded-full bg-[#1D4ED8]"
        />
      )}
    </div>
  );
}
