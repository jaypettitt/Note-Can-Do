import { InputRule, Node, mergeAttributes } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import {
  AlertCircle,
  Calendar,
  Check,
  Clock,
  Hash,
  Link2,
  Pin,
  Repeat,
  RotateCcw,
} from 'lucide-react';
import {
  getEffectiveTaskChecked,
  getTaskHierarchyInfo,
} from '../../../domain/taskEngine';
import {
  formatLocaleDate,
  formatRepeatLabel,
  isDateDueSoon,
  isDateOverdue,
} from '../../../i18n/en';
import type { BlockMetadata } from '../../../types/doc';
import { useNcdEditorContext } from './NcdEditorContext';

/**
 * Interactive Note Can Do Task NodeView plugged into Folio's Tiptap editor.
 * Preserves Note Can Do's exact UX rules:
 * - Faint vertical indent rails for subtasks (indent 0..4)
 * - Cascading checkbox via Note Can Do's toggleTask handler
 * - Parent tasks stay single-line with compact right-edge metadata icons
 * - Actionable leaf tasks display quiet, unboxed metadata directly underneath
 */
function NcdTaskView({ node, updateAttributes }: NodeViewProps) {
  const ctx = useNcdEditorContext();
  const blockId = (node.attrs.blockId as string | null) ?? '';
  const indent = Math.max(0, Math.min(4, Number(node.attrs.indent ?? 0)));
  const checkedAttr = Boolean(node.attrs.checked);

  const liveIndex = ctx
    ? ctx.tab.blocks.findIndex((b) => b.id === blockId)
    : -1;
  const liveBlock = liveIndex >= 0 ? ctx?.tab.blocks[liveIndex] : undefined;
  const collated = blockId ? ctx?.collatedByBlockId.get(blockId) : undefined;
  const hierarchy =
    ctx && liveIndex >= 0
      ? getTaskHierarchyInfo(ctx.tab.blocks, liveIndex)
      : { isLeaf: true, isActionable: true, childDone: 0, childTotal: 0 };

  const effectiveState = liveBlock
    ? getEffectiveTaskChecked(liveBlock)
    : { checked: checkedAttr, isSleepingRepeat: false };
  const isChecked = effectiveState.checked;
  const meta: BlockMetadata | undefined =
    liveBlock?.meta ?? (node.attrs.blockMeta as BlockMetadata | undefined);

  const directTags = meta?.tags ?? [];
  const dueDisplay = meta?.dueDate
    ? {
        label: formatLocaleDate(meta.dueDate),
        urgency: !isChecked && isDateOverdue(meta.dueDate)
          ? ('overdue' as const)
          : !isChecked && isDateDueSoon(meta.dueDate)
            ? ('soon' as const)
            : ('normal' as const),
      }
    : null;
  const repeatLabel = meta?.repeat ? formatRepeatLabel(meta.repeat) : null;
  const linksCount = meta?.links?.length ?? 0;
  const bridgedTabs = collated?.bridgedTabs ?? [];
  const isHighlighted = Boolean(
    blockId && ctx?.highlightedBlockId === blockId,
  );
  const isParent = !hierarchy.isLeaf;

  const handleToggle = () => {
    if (ctx && blockId && liveBlock) {
      ctx.onToggleTask(ctx.tab.id, blockId);
    } else {
      updateAttributes({ checked: !checkedAttr });
    }
  };

  return (
    <NodeViewWrapper
      as="div"
      data-type="ncd-task"
      data-block-id={blockId}
      className={`group/task relative my-1 rounded-md transition-colors ${
        isHighlighted ? 'bg-[#EFF6FF] ring-1 ring-[#BFDBFE]' : ''
      }`}
      style={{ paddingInlineStart: `${indent * 1.5}rem` }}
    >
      {/* Faint vertical indent rails tethering subtasks to their parent */}
      {indent > 0 &&
        Array.from({ length: indent }).map((_, level) => (
          <span
            key={level}
            contentEditable={false}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#E5E7EB]"
            style={{ insetInlineStart: `${level * 1.5 + 0.5}rem` }}
          />
        ))}

      <div className="flex items-start gap-2.5 py-0.5">
        <button
          type="button"
          contentEditable={false}
          aria-label={isChecked ? 'Mark task incomplete' : 'Complete task'}
          aria-pressed={isChecked}
          onClick={handleToggle}
          className={`mt-1 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
            isChecked
              ? 'border-[#1D4ED8] bg-[#1D4ED8] text-white'
              : 'border-[#9CA3AF] bg-[#FFFFFF] hover:border-[#1D4ED8]'
          }`}
        >
          {isChecked && <Check className="h-3 w-3 stroke-[2.5]" />}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <NodeViewContent
              as="div"
              className={`min-w-0 flex-1 text-[15px] leading-relaxed outline-none ${
                isChecked
                  ? 'line-through text-[#9CA3AF]'
                  : isParent
                    ? 'font-medium text-[#111827]'
                    : 'text-[#111827]'
              }`}
            />

            {/* Right-edge subtle progress + compact parent icons + details trigger */}
            <div
              contentEditable={false}
              className="flex shrink-0 items-center gap-1.5 pt-1 text-xs text-[#9CA3AF]"
            >
              {meta?.pinned && (
                <Pin
                  className="h-3 w-3 text-[#1D4ED8]"
                  aria-label="Pinned task"
                />
              )}

              {isParent && (
                <span className="font-mono text-[11px] tabular-nums text-[#6B7280]">
                  {hierarchy.childDone}/{hierarchy.childTotal}
                </span>
              )}

              {/* Parent tasks keep metadata single-line as quiet icons at right edge */}
              {isParent && dueDisplay && (
                <span
                  title={`Due ${dueDisplay.label}`}
                  className={
                    dueDisplay.urgency === 'overdue'
                      ? 'text-[#DC2626]'
                      : dueDisplay.urgency === 'soon'
                        ? 'text-[#D97706]'
                        : 'text-[#6B7280]'
                  }
                >
                  {dueDisplay.urgency === 'overdue' ? (
                    <AlertCircle className="h-3.5 w-3.5" />
                  ) : dueDisplay.urgency === 'soon' ? (
                    <Clock className="h-3.5 w-3.5" />
                  ) : (
                    <Calendar className="h-3.5 w-3.5" />
                  )}
                </span>
              )}
              {isParent && repeatLabel && (
                <span title={`Repeats ${repeatLabel}`} className="text-[#6B7280]">
                  <Repeat className="h-3.5 w-3.5" />
                </span>
              )}
              {isParent && linksCount > 0 && (
                <span
                  title={`${linksCount} reference ${linksCount === 1 ? 'link' : 'links'}`}
                  className="text-[#6B7280]"
                >
                  <Link2 className="h-3.5 w-3.5" />
                </span>
              )}
              {isParent && directTags.length > 0 && (
                <span
                  title={directTags.map((t) => `#${t}`).join(' · ')}
                  className="text-[#6B7280]"
                >
                  <Hash className="h-3.5 w-3.5" />
                </span>
              )}

              {isParent && hierarchy.childDone > 0 && ctx && blockId && (
                <button
                  type="button"
                  title="Reset checklist subtasks"
                  aria-label="Reset checklist subtasks"
                  onClick={() => ctx.onResetChecklist(ctx.tab.id, blockId)}
                  className="opacity-0 group-hover/task:opacity-100 focus:opacity-100 rounded p-0.5 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] transition-opacity"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              )}

              {ctx && blockId && (
                <button
                  type="button"
                  title="Edit tags, due date, repeat & links"
                  aria-label="Edit task details"
                  onClick={() => ctx.onOpenBlockMeta(ctx.tab.id, blockId)}
                  className="opacity-0 group-hover/task:opacity-100 focus:opacity-100 rounded p-0.5 text-[#9CA3AF] hover:bg-[#F3F4F6] hover:text-[#111827] transition-opacity"
                >
                  <Hash className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Actionable leaf tasks keep quiet unboxed metadata directly underneath */}
          {!isParent &&
            (directTags.length > 0 ||
              dueDisplay ||
              repeatLabel ||
              linksCount > 0 ||
              bridgedTabs.length > 0) && (
              <div
                contentEditable={false}
                className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#6B7280]"
              >
                {directTags.map((tag, i) => (
                  <span key={tag} className="inline-flex items-center gap-1.5 font-mono">
                    {i > 0 && <span aria-hidden="true">·</span>}
                    <span className="text-[#4B5563]">#{tag}</span>
                  </span>
                ))}
                {dueDisplay && (
                  <>
                    {directTags.length > 0 && <span aria-hidden="true">·</span>}
                    <span
                      className={`tabular-nums ${
                        dueDisplay.urgency === 'overdue'
                          ? 'text-[#DC2626] font-medium'
                          : dueDisplay.urgency === 'soon'
                            ? 'text-[#D97706] font-medium'
                            : 'text-[#6B7280]'
                      }`}
                    >
                      {dueDisplay.label}
                    </span>
                  </>
                )}
                {repeatLabel && (
                  <>
                    {(directTags.length > 0 || dueDisplay) && (
                      <span aria-hidden="true">·</span>
                    )}
                    <span>{repeatLabel}</span>
                  </>
                )}
                {linksCount > 0 && (
                  <>
                    {(directTags.length > 0 || dueDisplay || repeatLabel) && (
                      <span aria-hidden="true">·</span>
                    )}
                    <span>
                      {linksCount} {linksCount === 1 ? 'link' : 'links'}
                    </span>
                  </>
                )}
                {bridgedTabs.length > 0 && (
                  <>
                    {(directTags.length > 0 ||
                      dueDisplay ||
                      repeatLabel ||
                      linksCount > 0) && <span aria-hidden="true">·</span>}
                    <span className="text-[#1D4ED8]">
                      Bridges {bridgedTabs.map((b) => b.tabTitle).join(', ')}
                    </span>
                  </>
                )}
              </div>
            )}
        </div>
      </div>
    </NodeViewWrapper>
  );
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    ncdTask: {
      insertNcdTask: (attrs?: {
        indent?: number;
        checked?: boolean;
      }) => ReturnType;
      toggleNcdTask: () => ReturnType;
    };
  }
}

export const NcdTaskNode = Node.create({
  name: 'ncdTask',
  priority: 1000,
  group: 'block',
  content: 'inline*',
  defining: true,

  addAttributes() {
    return {
      blockId: {
        default: null,
      },
      indent: {
        default: 0,
      },
      checked: {
        default: false,
      },
      blockMeta: {
        default: null,
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="ncd-task"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-type': 'ncd-task' }),
      0,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(NcdTaskView);
  },

  addCommands() {
    return {
      insertNcdTask:
        (attrs) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: {
              blockId: null,
              indent: attrs?.indent ?? 0,
              checked: attrs?.checked ?? false,
              blockMeta: null,
            },
          });
        },
      toggleNcdTask:
        () =>
        ({ commands }) => {
          return commands.toggleNode(this.name, 'paragraph', {
            blockId: null,
            indent: 0,
            checked: false,
            blockMeta: null,
          });
        },
    };
  },

  addInputRules() {
    return [
      new InputRule({
        find: /^(?:-\s)?\[([ xX]?)\]\s$/,
        handler: ({ state, range, match }) => {
          const checked = match[1]?.toLowerCase() === 'x';
          const $start = state.doc.resolve(range.from);
          const blockStart = $start.before();
          const tr = state.tr;
          tr.delete(range.from, range.to);
          tr.setNodeMarkup(blockStart, this.type, {
            blockId: $start.parent.attrs?.blockId ?? null,
            indent: 0,
            checked,
            blockMeta: $start.parent.attrs?.blockMeta ?? null,
          });
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      Tab: () => {
        const { state, commands } = this.editor;
        const { $from } = state.selection;
        if ($from.parent.type.name !== this.name) return false;
        const nextIndent = Math.min(4, Number($from.parent.attrs.indent ?? 0) + 1);
        return commands.updateAttributes(this.name, { indent: nextIndent });
      },
      'Shift-Tab': () => {
        const { state, commands } = this.editor;
        const { $from } = state.selection;
        if ($from.parent.type.name !== this.name) return false;
        const nextIndent = Math.max(0, Number($from.parent.attrs.indent ?? 0) - 1);
        return commands.updateAttributes(this.name, { indent: nextIndent });
      },
      Enter: () => {
        const { state, commands } = this.editor;
        const { $from, empty } = state.selection;
        if ($from.parent.type.name !== this.name) return false;
        const curIndent = Number($from.parent.attrs.indent ?? 0);

        // Empty task: outdent first if nested, or convert cleanly to a paragraph (matching bullets)
        if (empty && $from.parent.content.size === 0) {
          if (curIndent > 0) {
            return commands.updateAttributes(this.name, {
              indent: curIndent - 1,
            });
          }
          return commands.setParagraph();
        }

        // Non-empty task: create a fresh unchecked task at the same indent
        const freshAttrs = {
          blockId: null,
          checked: false,
          indent: curIndent,
          blockMeta: null,
        };

        return this.editor.commands.command(({ tr, dispatch }) => {
          if (!tr.selection.empty) {
            tr.deleteSelection();
          }
          const $pos = tr.selection.$from;
          if ($pos.parent.type.name !== this.name) return false;

          // At start of a non-empty task: insert an empty task above while preserving original task's ID/meta
          if ($pos.parentOffset === 0 && $pos.parent.content.size > 0) {
            const insertPos = $pos.before();
            const emptyTask = this.type.create(freshAttrs);
            tr.insert(insertPos, emptyTask);
            tr.setSelection(
              TextSelection.near(
                tr.doc.resolve(insertPos + emptyTask.nodeSize + 1),
              ),
            );
            tr.scrollIntoView();
            dispatch?.(tr);
            return true;
          }

          // Middle or end of task: split explicitly into a new `ncdTask` (never falling back to `paragraph`)
          tr.split($pos.pos, 1, [{ type: this.type, attrs: freshAttrs }]);
          tr.scrollIntoView();
          dispatch?.(tr);
          return true;
        });
      },
      Backspace: () => {
        const { state, commands } = this.editor;
        const { $from, empty } = state.selection;
        if ($from.parent.type.name !== this.name) return false;
        if (!empty || $from.parentOffset !== 0) return false;
        const curIndent = Number($from.parent.attrs.indent ?? 0);
        if (curIndent > 0) {
          return commands.updateAttributes(this.name, {
            indent: curIndent - 1,
          });
        }
        return commands.setParagraph();
      },
    };
  },
});
