import {
  createEmptyBlockMeta,
  createId,
  reconcileAncestors,
} from '../../domain/taskEngine';
import type { BlockType, DocBlock } from '../../types/doc';

export const SLASH_COMMANDS: {
  id: string;
  label: string;
  hint: string;
  type: BlockType;
}[] = [
  { id: 'task', label: 'Task', hint: '[]', type: 'task' },
  { id: 'task-hub', label: 'Task Hub', hint: 'Live summary', type: 'task-hub' },
  { id: 'h2', label: 'Heading', hint: '##', type: 'heading2' },
  { id: 'h3', label: 'Subheading', hint: '###', type: 'heading3' },
  { id: 'bullet', label: 'Bullet', hint: '-', type: 'bullet' },
  { id: 'numbered', label: 'Numbered', hint: '1.', type: 'numbered' },
  { id: 'quote', label: 'Quote', hint: '>', type: 'quote' },
  { id: 'code', label: 'Code', hint: '```', type: 'code' },
  { id: 'divider', label: 'Divider', hint: '---', type: 'divider' },
];

export const isNonEditableBlock = (type: BlockType): boolean =>
  type === 'task-hub' || type === 'divider';

/**
 * Computes sequential 1-based list number for a `numbered` block at `index`,
 * resetting whenever the list is interrupted by a non-numbered block or shallower indent.
 */
export function getNumberedListIndex(blocks: DocBlock[], index: number): number {
  const target = blocks[index];
  if (!target || target.type !== 'numbered') return 1;
  let count = 1;
  for (let i = index - 1; i >= 0; i -= 1) {
    const prev = blocks[i];
    if (prev.type !== 'numbered') break;
    if (prev.indent === target.indent) {
      count += 1;
    } else if (prev.indent < target.indent) {
      break;
    }
  }
  return count;
}

export function getInlineTagQuery(
  text: string,
): { match: string; query: string } | null {
  const m = text.match(/(?:^|\s)#([a-zA-Z][a-zA-Z0-9_-]*)$/);
  if (!m) return null;
  return { match: `#${m[1]}`, query: m[1].toLowerCase() };
}

export function getInlineWikiQuery(text: string): { query: string } | null {
  const m = text.match(/\[\[([^\]\n]*)$/);
  if (!m) return null;
  return { query: m[1] };
}

/**
 * Wraps (or unwraps) the selected slice of text with Markdown delimiters
 * (used for Cmd/Ctrl+B, Cmd/Ctrl+I, Cmd/Ctrl+Shift+X, and Cmd/Ctrl+E).
 */
export function computeWrappedSelection(
  value: string,
  start: number,
  end: number,
  marker: string,
): { nextValue: string; nextStart: number; nextEnd: number } {
  const selected = value.slice(start, end);
  const mLen = marker.length;

  if (
    start >= mLen &&
    value.slice(start - mLen, start) === marker &&
    value.slice(end, end + mLen) === marker
  ) {
    return {
      nextValue:
        value.slice(0, start - mLen) + selected + value.slice(end + mLen),
      nextStart: start - mLen,
      nextEnd: end - mLen,
    };
  }

  return {
    nextValue:
      value.slice(0, start) + marker + selected + marker + value.slice(end),
    nextStart: start + mLen,
    nextEnd: end + mLen,
  };
}

/**
 * Checks whether typed text inside a paragraph triggers an instant Markdown block conversion.
 * Returns the updated block array (and optional follow-up block ID to focus), or `null` if no trigger matched.
 */
export function applyParagraphMarkdownTrigger(
  blocks: DocBlock[],
  idx: number,
  value: string,
): { blocks: DocBlock[]; createdFollowUpId: string | null } | null {
  const current = blocks[idx];
  if (!current || current.type !== 'paragraph') return null;

  const taskTrigger = value.match(/^(?:\[\]|\[ \])\s(.*)$/);
  if (taskTrigger) {
    const updated = blocks.map((b, i) =>
      i === idx
        ? {
            ...b,
            type: 'task' as const,
            text: taskTrigger[1],
            checked: false,
            meta: b.meta ?? createEmptyBlockMeta(),
          }
        : b,
    );
    return { blocks: reconcileAncestors(updated, idx), createdFollowUpId: null };
  }

  const checkedTrigger = value.match(/^\[[xX]\]\s(.*)$/);
  if (checkedTrigger) {
    const updated = blocks.map((b, i) =>
      i === idx
        ? {
            ...b,
            type: 'task' as const,
            text: checkedTrigger[1],
            checked: true,
            meta: b.meta ?? createEmptyBlockMeta(),
          }
        : b,
    );
    return { blocks: reconcileAncestors(updated, idx), createdFollowUpId: null };
  }

  const headingMatchers: { regex: RegExp; type: 'heading3' | 'heading2' | 'heading1' }[] = [
    { regex: /^###\s(.*)$/, type: 'heading3' },
    { regex: /^##\s(.*)$/, type: 'heading2' },
    { regex: /^#\s(.*)$/, type: 'heading1' },
  ];
  for (const { regex, type } of headingMatchers) {
    const m = value.match(regex);
    if (m) {
      return {
        blocks: blocks.map((b, i) =>
          i === idx
            ? {
                ...b,
                type,
                text: m[1],
                indent: 0,
                meta: b.meta ?? createEmptyBlockMeta(),
              }
            : b,
        ),
        createdFollowUpId: null,
      };
    }
  }

  const quoteTrigger = value.match(/^>\s(.*)$/);
  if (quoteTrigger) {
    return {
      blocks: blocks.map((b, i) =>
        i === idx
          ? { ...b, type: 'quote' as const, text: quoteTrigger[1], indent: 0 }
          : b,
      ),
      createdFollowUpId: null,
    };
  }

  const codeTrigger = value.match(/^```\s(.*)$/);
  if (codeTrigger) {
    return {
      blocks: blocks.map((b, i) =>
        i === idx
          ? { ...b, type: 'code' as const, text: codeTrigger[1], indent: 0 }
          : b,
      ),
      createdFollowUpId: null,
    };
  }

  if (/^---\s$/.test(value)) {
    const followUp: DocBlock = {
      id: createId('blk'),
      type: 'paragraph',
      text: '',
      indent: 0,
    };
    return {
      blocks: [
        ...blocks.slice(0, idx),
        { ...current, type: 'divider' as const, text: '', indent: 0 },
        followUp,
        ...blocks.slice(idx + 1),
      ],
      createdFollowUpId: followUp.id,
    };
  }

  const numberedTrigger = value.match(/^\d+\.\s(.*)$/);
  if (numberedTrigger) {
    return {
      blocks: blocks.map((b, i) =>
        i === idx
          ? { ...b, type: 'numbered' as const, text: numberedTrigger[1] }
          : b,
      ),
      createdFollowUpId: null,
    };
  }

  const bulletTrigger = value.match(/^[-*]\s(.*)$/);
  if (bulletTrigger) {
    return {
      blocks: blocks.map((b, i) =>
        i === idx
          ? { ...b, type: 'bullet' as const, text: bulletTrigger[1] }
          : b,
      ),
      createdFollowUpId: null,
    };
  }

  return null;
}
