import { Extension } from '@tiptap/core';
import { Fragment, type Node as PMNode } from '@tiptap/pm/model';
import {
  TextSelection,
  type EditorState,
  type Transaction,
} from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

export const MAX_INDENT_LEVEL = 4;

export type DraggableKind = 'block' | 'listItem' | 'indentable';

export type DropPlacement = 'before' | 'after' | 'inside';

export interface DraggableBlock {
  kind: DraggableKind;
  pos: number;
  endPos: number;
  /** End position of this block plus any nested descendants (flat indentable subtree or nested listItem). */
  subtreeEndPos: number;
  /** Number of nodes moved when dragging this block (1 for single items, >1 for parent tasks with subtasks). */
  subtreeCount: number;
  node: PMNode;
  index: number;
  /** Nesting depth (list depth for listItems, numeric attrs.indent for indentable blocks, 0 for regular blocks). */
  indent: number;
  /** Position of enclosing parent listItem or parent indentable block, if nested. */
  parentPos: number | null;
  /** Position of the enclosing top-level document block (useful when dropping non-list blocks near a list). */
  rootBlockPos: number;
  rootBlockEndPos: number;
  /** True when this block currently has child items/subtasks. */
  hasChildren: boolean;
  /** List-specific metadata (only populated when kind === 'listItem'). */
  listPos?: number;
  listEndPos?: number;
  listType?: 'bulletList' | 'orderedList';
  listChildCount?: number;
  /** Inline-start padding in px (used for flat indented blocks like tasks). */
  contentInsetPx: number;
  isRtl: boolean;
  dom: HTMLElement;
  /** Full bounding rect (includes nested children/subtasks). */
  rect: DOMRect;
  /** Own content row bounding rect (excludes nested sublists / descendant subtasks). */
  ownRect: DOMRect;
  label: string;
}

export interface HandleBounds {
  top: number;
  left: number;
  height: number;
  isTall: boolean;
}

export interface BlockDropTarget {
  target: DraggableBlock;
  placement: DropPlacement;
  lineY: number;
  lineLeft: number;
  lineWidth: number;
  highlightRect?: {
    top: number;
    left: number;
    width: number;
    height: number;
  };
  isRtl: boolean;
  actionHint?: string;
}

function clampIndent(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_INDENT_LEVEL, Math.round(n)));
}

function isIndentableNode(node: PMNode): boolean {
  return typeof node.attrs?.indent === 'number';
}

function detectIsRtl(dom: HTMLElement): boolean {
  try {
    return window.getComputedStyle(dom).direction === 'rtl';
  } catch {
    return false;
  }
}

function readInlineStartPadding(dom: HTMLElement, isRtl: boolean): number {
  try {
    const style = window.getComputedStyle(dom);
    const raw = isRtl ? style.paddingRight : style.paddingLeft;
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function getBlockLabel(node: PMNode): string {
  // For list items, read only the primary paragraph text rather than nested sublists
  if (node.type.name === 'listItem') {
    let primary = '';
    node.forEach((child) => {
      if (!primary && child.type.name !== 'bulletList' && child.type.name !== 'orderedList') {
        primary = child.textContent.trim().replace(/\s+/g, ' ');
      }
    });
    if (primary) {
      return primary.length > 42 ? `${primary.slice(0, 42)}…` : primary;
    }
    return 'List item';
  }

  const text = node.textContent.trim().replace(/\s+/g, ' ');
  if (text) {
    return text.length > 42 ? `${text.slice(0, 42)}…` : text;
  }
  switch (node.type.name) {
    case 'horizontalRule':
      return 'Divider';
    case 'codeBlock':
      return 'Code block';
    case 'blockquote':
      return 'Quote';
    case 'heading':
      return `Heading ${node.attrs.level ?? 1}`;
    default:
      if (typeof node.attrs?.title === 'string' && node.attrs.title.trim()) {
        return node.attrs.title.trim();
      }
      return 'Block';
  }
}

/**
 * Computes the bounding rect of a listItem's own primary content, excluding any
 * nested <ul>/<ol> children so grab handles and hover bands match just this row.
 */
function computeOwnRect(dom: HTMLElement, fullRect: DOMRect): DOMRect {
  let minTop = Infinity;
  let maxBottom = -Infinity;
  let minLeft = Infinity;
  let maxRight = -Infinity;
  let foundOwnChild = false;

  for (let i = 0; i < dom.children.length; i += 1) {
    const child = dom.children[i] as HTMLElement;
    const tag = child.tagName;
    if (tag === 'UL' || tag === 'OL') continue;
    const r = child.getBoundingClientRect();
    if (r.height <= 0 && r.width <= 0) continue;
    foundOwnChild = true;
    minTop = Math.min(minTop, r.top);
    maxBottom = Math.max(maxBottom, r.bottom);
    minLeft = Math.min(minLeft, r.left);
    maxRight = Math.max(maxRight, r.right);
  }

  if (!foundOwnChild) return fullRect;

  return new DOMRect(
    minLeft,
    minTop,
    Math.max(1, maxRight - minLeft),
    Math.max(1, maxBottom - minTop),
  );
}

function collectListItems(
  view: EditorView,
  listNode: PMNode,
  listPos: number,
  depth: number,
  parentItemPos: number | null,
  rootBlockPos: number,
  rootBlockEndPos: number,
  out: DraggableBlock[],
): void {
  const listType =
    listNode.type.name === 'orderedList' ? 'orderedList' : 'bulletList';
  const listEndPos = listPos + listNode.nodeSize;
  const listChildCount = listNode.childCount;

  listNode.forEach((itemNode, offset) => {
    const itemPos = listPos + 1 + offset;
    const itemEndPos = itemPos + itemNode.nodeSize;
    if (itemNode.type.name !== 'listItem') return;

    const domNode = view.nodeDOM(itemPos);
    let hasNestedList = false;
    itemNode.forEach((sub) => {
      if (sub.type.name === 'bulletList' || sub.type.name === 'orderedList') {
        hasNestedList = true;
      }
    });

    if (domNode instanceof HTMLElement) {
      const rect = domNode.getBoundingClientRect();
      if (rect.height > 0) {
        const ownRect = computeOwnRect(domNode, rect);
        out.push({
          kind: 'listItem',
          pos: itemPos,
          endPos: itemEndPos,
          subtreeEndPos: itemEndPos,
          subtreeCount: 1,
          node: itemNode,
          index: out.length,
          indent: depth,
          parentPos: parentItemPos,
          rootBlockPos,
          rootBlockEndPos,
          hasChildren: hasNestedList,
          listPos,
          listEndPos,
          listType,
          listChildCount,
          contentInsetPx: 0,
          isRtl: detectIsRtl(domNode),
          dom: domNode,
          rect,
          ownRect,
          label: getBlockLabel(itemNode),
        });
      }
    }

    // Recurse into any nested lists inside this listItem
    itemNode.forEach((subNode, subOffset) => {
      if (
        subNode.type.name === 'bulletList' ||
        subNode.type.name === 'orderedList'
      ) {
        const nestedListPos = itemPos + 1 + subOffset;
        collectListItems(
          view,
          subNode,
          nestedListPos,
          depth + 1,
          itemPos,
          rootBlockPos,
          rootBlockEndPos,
          out,
        );
      }
    });
  });
}

interface RawTopBlock {
  pos: number;
  endPos: number;
  node: PMNode;
  dom: HTMLElement;
  rect: DOMRect;
  isRtl: boolean;
}

/**
 * Collects all draggable items in the document:
 * - Individual nested listItems inside bulletList / orderedList
 * - Flat indentable blocks (any top-level block with a numeric `indent` attr)
 *   with computed parent/child subtree boundaries
 * - Standard top-level blocks (paragraphs, headings, quotes, code, cards, etc.)
 */
export function getDraggableBlocks(view: EditorView): DraggableBlock[] {
  const topEntries: Array<{
    pos: number;
    endPos: number;
    node: PMNode;
    raw?: RawTopBlock;
  }> = [];

  view.state.doc.forEach((node, offset) => {
    const pos = offset;
    const endPos = pos + node.nodeSize;
    if (node.type.name === 'bulletList' || node.type.name === 'orderedList') {
      topEntries.push({ pos, endPos, node });
      return;
    }
    const domNode = view.nodeDOM(pos);
    if (domNode instanceof HTMLElement) {
      const rect = domNode.getBoundingClientRect();
      if (rect.height > 0) {
        topEntries.push({
          pos,
          endPos,
          node,
          raw: {
            pos,
            endPos,
            node,
            dom: domNode,
            rect,
            isRtl: detectIsRtl(domNode),
          },
        });
      }
    }
  });

  const blocks: DraggableBlock[] = [];

  for (let i = 0; i < topEntries.length; i += 1) {
    const entry = topEntries[i];
    if (
      entry.node.type.name === 'bulletList' ||
      entry.node.type.name === 'orderedList'
    ) {
      collectListItems(
        view,
        entry.node,
        entry.pos,
        0,
        null,
        entry.pos,
        entry.endPos,
        blocks,
      );
      continue;
    }

    const raw = entry.raw;
    if (!raw) continue;

    if (isIndentableNode(entry.node)) {
      const myIndent = clampIndent(entry.node.attrs.indent);
      const typeName = entry.node.type.name;

      // Compute contiguous descendant subtree
      let subtreeEndPos = entry.endPos;
      let subtreeCount = 1;
      let maxBottom = raw.rect.bottom;

      for (let j = i + 1; j < topEntries.length; j += 1) {
        const next = topEntries[j];
        if (next.node.type.name !== typeName) break;
        const nextIndent = clampIndent(next.node.attrs.indent);
        if (nextIndent <= myIndent) break;
        subtreeEndPos = next.endPos;
        subtreeCount += 1;
        if (next.raw) {
          maxBottom = Math.max(maxBottom, next.raw.rect.bottom);
        }
      }

      // Compute nearest preceding parent at lower indent
      let parentPos: number | null = null;
      if (myIndent > 0) {
        for (let j = i - 1; j >= 0; j -= 1) {
          const prev = topEntries[j];
          if (prev.node.type.name !== typeName) break;
          const prevIndent = clampIndent(prev.node.attrs.indent);
          if (prevIndent < myIndent) {
            parentPos = prev.pos;
            break;
          }
        }
      }

      const subtreeRect = new DOMRect(
        raw.rect.left,
        raw.rect.top,
        raw.rect.width,
        Math.max(raw.rect.height, maxBottom - raw.rect.top),
      );

      blocks.push({
        kind: 'indentable',
        pos: entry.pos,
        endPos: entry.endPos,
        subtreeEndPos,
        subtreeCount,
        node: entry.node,
        index: blocks.length,
        indent: myIndent,
        parentPos,
        rootBlockPos: entry.pos,
        rootBlockEndPos: subtreeEndPos,
        hasChildren: subtreeCount > 1,
        contentInsetPx: readInlineStartPadding(raw.dom, raw.isRtl),
        isRtl: raw.isRtl,
        dom: raw.dom,
        rect: subtreeRect,
        ownRect: raw.rect,
        label: getBlockLabel(entry.node),
      });
      continue;
    }

    blocks.push({
      kind: 'block',
      pos: entry.pos,
      endPos: entry.endPos,
      subtreeEndPos: entry.endPos,
      subtreeCount: 1,
      node: entry.node,
      index: blocks.length,
      indent: 0,
      parentPos: null,
      rootBlockPos: entry.pos,
      rootBlockEndPos: entry.endPos,
      hasChildren: false,
      contentInsetPx: 0,
      isRtl: raw.isRtl,
      dom: raw.dom,
      rect: raw.rect,
      ownRect: raw.rect,
      label: getBlockLabel(entry.node),
    });
  }

  return blocks;
}

/** Backwards-compatible alias */
export const getTopLevelBlocks = getDraggableBlocks;

/**
 * Computes full-height grab-handle coordinates aligned cleanly to the hovered
 * block's own visual bounds, with RTL mirroring and zero hover dead zones.
 */
export function getHandleBounds(
  block: DraggableBlock,
  containerRect: DOMRect,
): HandleBounds {
  const r = block.ownRect;
  const isHr = block.node.type.name === 'horizontalRule';
  const rawHeight = r.height;
  const inset = rawHeight > 32 ? 2 : 0;
  const height = isHr ? 22 : Math.max(24, Math.round(rawHeight - inset * 2));
  const top = isHr
    ? Math.round(r.top - containerRect.top + rawHeight / 2 - 11)
    : Math.round(r.top - containerRect.top + inset);

  // Place handle right beside the block's inline-start edge inside the extended gutter.
  // For listItems, offset slightly further so we clear the bullet/number marker cleanly.
  const handleWidth = 26;
  const gutterGap = block.kind === 'listItem' ? 38 : 28;
  const left = block.isRtl
    ? Math.min(
        containerRect.width - handleWidth - 2,
        Math.round(r.right - containerRect.left + (gutterGap - handleWidth)),
      )
    : Math.max(2, Math.round(r.left - containerRect.left - gutterGap));

  return {
    top,
    left,
    height,
    isTall: height > 44,
  };
}

/**
 * Finds the hovered draggable block using `ownRect` bands so nested list items
 * and subtasks never overlap vertically and moving horizontally toward the
 * grab handle keeps the same block active with zero dead zone.
 */
export function findHoveredBlock(
  blocks: DraggableBlock[],
  clientY: number,
  clientX?: number,
  containerRect?: DOMRect,
): DraggableBlock | null {
  if (
    typeof clientX === 'number' &&
    containerRect &&
    (clientX < containerRect.left - 8 || clientX > containerRect.right + 8)
  ) {
    return null;
  }

  // Exact ownRect vertical band match first (deepest/most specific wins if any overlap)
  let match: DraggableBlock | null = null;
  for (const block of blocks) {
    if (clientY >= block.ownRect.top - 2 && clientY <= block.ownRect.bottom + 2) {
      if (!match || block.indent >= match.indent) {
        match = block;
      }
    }
  }
  return match;
}

function isDescendantOf(candidate: DraggableBlock, ancestor: DraggableBlock): boolean {
  return (
    candidate.pos >= ancestor.pos && candidate.endPos <= ancestor.subtreeEndPos
  );
}

function canNestInside(source: DraggableBlock, target: DraggableBlock): boolean {
  if (target.kind === 'listItem') {
    return (
      source.kind === 'listItem' ||
      source.node.type.name === 'paragraph' ||
      source.node.type.name === 'heading'
    );
  }
  if (
    target.kind === 'indentable' &&
    source.kind === 'indentable' &&
    source.node.type.name === target.node.type.name
  ) {
    return target.indent < MAX_INDENT_LEVEL;
  }
  return false;
}

/**
 * Computes the active drop target, placement ('before' | 'after' | 'inside'),
 * visual indicator line, optional parent highlight, and outdent gesture.
 */
export function findBlockDropTarget(
  blocks: DraggableBlock[],
  source: DraggableBlock,
  clientX: number,
  clientY: number,
  containerRect: DOMRect,
): BlockDropTarget | null {
  const candidates = blocks.filter(
    (b) => b.pos !== source.pos && !isDescendantOf(b, source),
  );
  if (candidates.length === 0) return null;

  // Prefer direct ownRect vertical hit; otherwise pick closest ownRect center
  let best = candidates[0];
  let bestDist = Infinity;
  for (const c of candidates) {
    if (clientY >= c.ownRect.top && clientY <= c.ownRect.bottom) {
      best = c;
      bestDist = 0;
      break;
    }
    const midY = (c.ownRect.top + c.ownRect.bottom) / 2;
    const dist = Math.abs(clientY - midY);
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }

  const r = best.ownRect;
  const relY = (clientY - r.top) / Math.max(1, r.height);
  const nestAllowed = canNestInside(source, best);
  const startEdge = best.isRtl
    ? r.right - best.contentInsetPx
    : r.left + best.contentInsetPx;
  const pulledTowardEnd = best.isRtl
    ? clientX < startEdge - 36
    : clientX > startEdge + 36;

  let placement: DropPlacement;
  if (nestAllowed) {
    if (relY < 0.25) {
      placement = 'before';
    } else if (relY > 0.75 && !pulledTowardEnd) {
      placement = 'after';
    } else if (
      (relY >= 0.28 && relY <= 0.72) ||
      (pulledTowardEnd && relY >= 0.25)
    ) {
      placement = 'inside';
    } else {
      placement = relY < 0.5 ? 'before' : 'after';
    }
  } else {
    placement = relY < 0.5 ? 'before' : 'after';
  }

  let effectiveTarget = best;
  let actionHint: string | undefined;

  // Outdent gesture: dragging past the bottom of the last child of a nested parent
  // while pulling toward the inline-start margin promotes the drop to `after` the parent.
  if (
    placement === 'after' &&
    best.parentPos !== null &&
    best.indent > 0 &&
    ((best.kind === 'listItem' && source.kind === 'listItem') ||
      (best.kind === 'indentable' &&
        source.kind === 'indentable' &&
        source.node.type.name === best.node.type.name))
  ) {
    const parent = blocks.find((b) => b.pos === best.parentPos);
    const isLastChildOfParent =
      parent &&
      (best.kind === 'listItem'
        ? best.endPos === (best.listEndPos ?? -1) - 1
        : best.subtreeEndPos === parent.subtreeEndPos);

    const pulledTowardStart = best.isRtl
      ? clientX > startEdge + 12
      : clientX < startEdge - 12;

    if (parent && isLastChildOfParent && pulledTowardStart) {
      effectiveTarget = parent;
      actionHint = 'Outdent';
    }
  }

  const targetRect = effectiveTarget.ownRect;
  const fullTargetRect = effectiveTarget.rect;
  const baseStartOffset = effectiveTarget.contentInsetPx;

  if (placement === 'inside') {
    const nestStepPx = 24;
    const indentOffset = baseStartOffset + nestStepPx;
    const lineLeft = effectiveTarget.isRtl
      ? Math.max(0, targetRect.left - containerRect.left)
      : Math.max(0, targetRect.left - containerRect.left + indentOffset);
    const lineWidth = Math.max(48, targetRect.width - indentOffset);

    return {
      target: effectiveTarget,
      placement: 'inside',
      lineY: targetRect.bottom - containerRect.top + 1,
      lineLeft,
      lineWidth,
      highlightRect: {
        top: targetRect.top - containerRect.top - 2,
        left: Math.max(0, targetRect.left - containerRect.left - 4),
        width: targetRect.width + 8,
        height: targetRect.height + 4,
      },
      isRtl: effectiveTarget.isRtl,
      actionHint: `Nest inside “${effectiveTarget.label}”`,
    };
  }

  // If dropping 'after' a parent that has children, show the line below its full subtree
  // (where the moved item will actually land so it doesn't split the parent from its children).
  const isBefore = placement === 'before';
  const rawY = isBefore
    ? targetRect.top - 2
    : effectiveTarget.hasChildren
      ? fullTargetRect.bottom + 2
      : targetRect.bottom + 2;

  // When dragging an indentable/listItem onto a non-matching top-level block, drop at indent 0.
  const useTargetInset =
    effectiveTarget.kind === 'indentable' &&
    source.kind === 'indentable' &&
    source.node.type.name === effectiveTarget.node.type.name;
  const lineInset = useTargetInset ? baseStartOffset : 0;

  const lineLeft = effectiveTarget.isRtl
    ? Math.max(0, targetRect.left - containerRect.left)
    : Math.max(0, targetRect.left - containerRect.left + lineInset);
  const lineWidth = Math.max(48, targetRect.width - lineInset);

  return {
    target: effectiveTarget,
    placement,
    lineY: rawY - containerRect.top,
    lineLeft,
    lineWidth,
    isRtl: effectiveTarget.isRtl,
    actionHint,
  };
}

/**
 * Pure, DOM-free move specification used by `buildMoveTransaction` so
 * reordering, nesting, outdenting, and subtree shifts are unit-testable
 * directly against ProseMirror `EditorState`.
 */
export interface MoveNodeSpec {
  kind: DraggableKind;
  pos: number;
  endPos: number;
  subtreeEndPos: number;
  node: PMNode;
  indent: number;
  parentPos: number | null;
  rootBlockPos: number;
  rootBlockEndPos: number;
  listPos?: number;
  listEndPos?: number;
  listType?: 'bulletList' | 'orderedList';
  listChildCount?: number;
}

function collectSubtreeNodes(
  doc: PMNode,
  fromPos: number,
  toPos: number,
): PMNode[] {
  const nodes: PMNode[] = [];
  doc.forEach((child, offset) => {
    const start = offset;
    const end = offset + child.nodeSize;
    if (start >= fromPos && end <= toPos) {
      nodes.push(child);
    }
  });
  return nodes;
}

function findFirstNestedListPos(
  itemNode: PMNode,
  itemPos: number,
): number | null {
  let found: number | null = null;
  itemNode.forEach((child, offset) => {
    if (
      found === null &&
      (child.type.name === 'bulletList' || child.type.name === 'orderedList')
    ) {
      found = itemPos + 1 + offset;
    }
  });
  return found;
}

function setSelectionNearInsert(tr: Transaction, insertPos: number): void {
  const targetSelectionPos = Math.min(insertPos + 1, tr.doc.content.size);
  try {
    tr.setSelection(TextSelection.near(tr.doc.resolve(targetSelectionPos)));
  } catch {
    // Atomic nodes without text positions keep default selection
  }
}

/**
 * Builds a single atomic ProseMirror transaction for moving `source` relative
 * to `target` with `placement` ('before' | 'after' | 'inside').
 *
 * Supports:
 * - Indentable subtrees (e.g. tasks + subtasks) moving intact with automatic indent shifting
 * - Nested listItems (bulletList / orderedList) moving intact, nesting, outdenting, and empty-list cleanup
 * - Standard blocks reordering and converting paragraphs/headings into list items when dropped on a list
 *
 * Returns `null` if the move is a no-op or would create a parent->descendant cycle.
 */
export function buildMoveTransaction(
  state: EditorState,
  source: MoveNodeSpec,
  target: MoveNodeSpec,
  placement: DropPlacement,
): Transaction | null {
  if (source.pos === target.pos) return null;

  // Cycle guard: cannot drop any node onto itself or inside its own subtree
  if (target.pos >= source.pos && target.endPos <= source.subtreeEndPos) {
    return null;
  }

  const { schema } = state;

  // ── 1. Flat indentable block + descendant subtree (e.g. tasks & subtasks) ──
  if (source.kind === 'indentable') {
    const sameIndentable =
      target.kind === 'indentable' &&
      target.node.type.name === source.node.type.name;

    let insertPosOriginal: number;
    let newRootIndent: number;

    if (sameIndentable) {
      if (placement === 'before') {
        insertPosOriginal = target.pos;
        newRootIndent = target.indent;
      } else if (placement === 'inside') {
        insertPosOriginal = target.endPos;
        newRootIndent = Math.min(MAX_INDENT_LEVEL, target.indent + 1);
      } else {
        insertPosOriginal = target.subtreeEndPos;
        newRootIndent = target.indent;
      }
    } else if (target.kind === 'listItem') {
      insertPosOriginal =
        placement === 'before' ? target.rootBlockPos : target.rootBlockEndPos;
      newRootIndent = 0;
    } else {
      insertPosOriginal = placement === 'before' ? target.pos : target.endPos;
      newRootIndent = 0;
    }

    const delta = newRootIndent - source.indent;
    if (
      delta === 0 &&
      (insertPosOriginal === source.pos ||
        insertPosOriginal === source.subtreeEndPos)
    ) {
      return null;
    }

    const subtreeNodes = collectSubtreeNodes(
      state.doc,
      source.pos,
      source.subtreeEndPos,
    );
    if (subtreeNodes.length === 0) return null;

    const shifted = subtreeNodes.map((n) => {
      const nextIndent = clampIndent((n.attrs.indent ?? 0) + delta);
      if (nextIndent === n.attrs.indent) return n;
      return n.type.create(
        { ...n.attrs, indent: nextIndent },
        n.content,
        n.marks,
      );
    });

    const tr = state.tr;
    tr.delete(source.pos, source.subtreeEndPos);
    const mappedInsert = tr.mapping.map(insertPosOriginal);
    tr.insert(mappedInsert, Fragment.fromArray(shifted));
    setSelectionNearInsert(tr, mappedInsert);
    return tr;
  }

  // ── 2. Nested ProseMirror listItem (bulletList / orderedList) ──────────────
  if (source.kind === 'listItem') {
    const deleteFrom =
      source.listChildCount === 1 && typeof source.listPos === 'number'
        ? source.listPos
        : source.pos;
    const deleteTo =
      source.listChildCount === 1 && typeof source.listEndPos === 'number'
        ? source.listEndPos
        : source.endPos;

    if (target.kind === 'listItem') {
      if (placement === 'inside') {
        const nestedListPos = findFirstNestedListPos(target.node, target.pos);
        if (nestedListPos !== null) {
          // Already first child of this exact nested list -> no-op
          if (source.pos === nestedListPos + 1) return null;
          // Sole child of this exact nested list -> no-op
          if (
            source.listChildCount === 1 &&
            source.listPos === nestedListPos
          ) {
            return null;
          }
          const tr = state.tr;
          tr.delete(deleteFrom, deleteTo);
          const mappedInsert = tr.mapping.map(nestedListPos + 1);
          tr.insert(mappedInsert, source.node);
          setSelectionNearInsert(tr, mappedInsert);
          return tr;
        }

        const listTypeName = target.listType ?? source.listType ?? 'bulletList';
        const listNodeType = schema.nodes[listTypeName];
        if (!listNodeType) return null;

        const wrapped = listNodeType.create(null, [source.node]);
        const insertPosOriginal = target.endPos - 1;
        const tr = state.tr;
        tr.delete(deleteFrom, deleteTo);
        const mappedInsert = tr.mapping.map(insertPosOriginal);
        tr.insert(mappedInsert, wrapped);
        setSelectionNearInsert(tr, mappedInsert + 1);
        return tr;
      }

      // placement === 'before' | 'after' sibling inside target's list
      const insertPosOriginal =
        placement === 'before' ? target.pos : target.endPos;
      if (
        insertPosOriginal === source.pos ||
        insertPosOriginal === source.endPos
      ) {
        return null;
      }

      const tr = state.tr;
      tr.delete(deleteFrom, deleteTo);
      const mappedInsert = tr.mapping.map(insertPosOriginal);
      tr.insert(mappedInsert, source.node);
      setSelectionNearInsert(tr, mappedInsert);
      return tr;
    }

    // Moving a listItem onto a top-level block or indentable task: wrap in its own list
    const listTypeName = source.listType ?? 'bulletList';
    const listNodeType = schema.nodes[listTypeName];
    if (!listNodeType) return null;

    const insertPosOriginal =
      placement === 'before' ? target.pos : target.subtreeEndPos;
    const wrapped = listNodeType.create(null, [source.node]);

    const tr = state.tr;
    tr.delete(deleteFrom, deleteTo);
    const mappedInsert = tr.mapping.map(insertPosOriginal);
    tr.insert(mappedInsert, wrapped);
    setSelectionNearInsert(tr, mappedInsert + 1);
    return tr;
  }

  // ── 3. Standard top-level block ────────────────────────────────────────────
  if (target.kind === 'listItem') {
    const canConvertToListItem =
      (source.node.type.name === 'paragraph' ||
        source.node.type.name === 'heading') &&
      Boolean(schema.nodes.listItem) &&
      Boolean(schema.nodes.paragraph);

    if (canConvertToListItem) {
      const listItemType = schema.nodes.listItem;
      const paragraphType = schema.nodes.paragraph;
      const converted = listItemType.create(null, [
        paragraphType.create(null, source.node.content),
      ]);

      if (placement === 'inside') {
        const nestedListPos = findFirstNestedListPos(target.node, target.pos);
        const tr = state.tr;
        tr.delete(source.pos, source.endPos);
        if (nestedListPos !== null) {
          const mappedInsert = tr.mapping.map(nestedListPos + 1);
          tr.insert(mappedInsert, converted);
          setSelectionNearInsert(tr, mappedInsert);
          return tr;
        }
        const listTypeName = target.listType ?? 'bulletList';
        const listNodeType = schema.nodes[listTypeName];
        if (!listNodeType) return null;
        const wrapped = listNodeType.create(null, [converted]);
        const mappedInsert = tr.mapping.map(target.endPos - 1);
        tr.insert(mappedInsert, wrapped);
        setSelectionNearInsert(tr, mappedInsert + 1);
        return tr;
      }

      const insertPosOriginal =
        placement === 'before' ? target.pos : target.endPos;
      const tr = state.tr;
      tr.delete(source.pos, source.endPos);
      const mappedInsert = tr.mapping.map(insertPosOriginal);
      tr.insert(mappedInsert, converted);
      setSelectionNearInsert(tr, mappedInsert);
      return tr;
    }

    // Non-convertible block (code block, quote, divider, hub): place before/after enclosing list
    const insertPosOriginal =
      placement === 'before' ? target.rootBlockPos : target.rootBlockEndPos;
    if (
      insertPosOriginal === source.pos ||
      insertPosOriginal === source.endPos
    ) {
      return null;
    }
    const tr = state.tr;
    tr.delete(source.pos, source.endPos);
    const mappedInsert = tr.mapping.map(insertPosOriginal);
    tr.insert(mappedInsert, source.node);
    setSelectionNearInsert(tr, mappedInsert);
    return tr;
  }

  // Standard block -> standard block or indentable block
  const insertPosOriginal =
    placement === 'before' ? target.pos : target.subtreeEndPos;
  if (
    insertPosOriginal === source.pos ||
    insertPosOriginal === source.endPos
  ) {
    return null;
  }

  const tr = state.tr;
  tr.delete(source.pos, source.endPos);
  const mappedInsert = tr.mapping.map(insertPosOriginal);
  tr.insert(mappedInsert, source.node);
  setSelectionNearInsert(tr, mappedInsert);
  return tr;
}

/**
 * Dispatches an atomic block/listItem/subtree move transaction on the editor view.
 */
export function moveDraggableBlock(
  view: EditorView,
  source: DraggableBlock,
  target: DraggableBlock,
  placement: DropPlacement,
): boolean {
  const tr = buildMoveTransaction(view.state, source, target, placement);
  if (!tr) return false;
  tr.scrollIntoView();
  view.dispatch(tr);
  view.focus();
  return true;
}

/** Backwards-compatible alias */
export const moveTopLevelBlock = moveDraggableBlock;

export interface KeyboardBlockMoveOptions {
  onMoveFeedback?: (message: string) => void;
}

/**
 * WCAG 2.2 AA keyboard parity for block dragging:
 * Alt + ArrowUp / Alt + ArrowDown moves the active block, task subtree, or list item cleanly.
 */
export const KeyboardBlockMove = Extension.create<KeyboardBlockMoveOptions>({
  name: 'keyboardBlockMove',

  addOptions() {
    return {
      onMoveFeedback: undefined,
    };
  },

  addKeyboardShortcuts() {
    const moveCurrent = (direction: 'up' | 'down'): boolean => {
      const { editor } = this;
      const { view, state } = editor;
      if (view.composing) return false;

      const blocks = getDraggableBlocks(view);
      if (blocks.length < 2) return false;

      const selPos = state.selection.from;
      // Pick the deepest/innermost draggable block containing the selection
      let activeIdx = -1;
      for (let i = 0; i < blocks.length; i += 1) {
        const b = blocks[i];
        if (selPos >= b.pos && selPos <= b.endPos) {
          activeIdx = i;
        }
      }
      if (activeIdx === -1) return false;

      const active = blocks[activeIdx];
      let target: DraggableBlock | undefined;

      if (direction === 'up') {
        for (let i = activeIdx - 1; i >= 0; i -= 1) {
          const cand = blocks[i];
          if (isDescendantOf(cand, active)) continue;
          // If inside a listItem or indentable, prefer moving past a previous sibling at same parent
          if (active.kind === 'listItem') {
            if (cand.listPos === active.listPos) {
              target = cand;
              break;
            }
            if (cand.pos === active.parentPos) continue;
          }
          target = cand;
          break;
        }
      } else {
        for (let i = activeIdx + 1; i < blocks.length; i += 1) {
          const cand = blocks[i];
          if (isDescendantOf(cand, active)) continue;
          if (active.kind === 'listItem' && cand.listPos === active.listPos) {
            target = cand;
            break;
          }
          target = cand;
          break;
        }
      }

      if (!target) return false;

      const moved = moveDraggableBlock(
        view,
        active,
        target,
        direction === 'up' ? 'before' : 'after',
      );
      if (moved) {
        this.options.onMoveFeedback?.(`Moved block ${direction}`);
      }
      return moved;
    };

    return {
      'Alt-ArrowUp': () => moveCurrent('up'),
      'Alt-ArrowDown': () => moveCurrent('down'),
    };
  },
});
