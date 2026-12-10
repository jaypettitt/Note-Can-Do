import { Extension } from '@tiptap/core';
import { Fragment, Node as PMNode, Schema } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

export interface SmartInlineDropOptions {
  isSmartSpacingEnabled: () => boolean;
  onSmartDropFeedback?: (message: string) => void;
}

interface InternalDragState {
  from: number;
  to: number;
  doc: PMNode;
}

const isWordChar = (ch: string) => /[\p{L}\p{N}]/u.test(ch);
const isNoSpaceScript = (ch: string) =>
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]/u.test(
    ch,
  );
const isOpenPunct = (ch: string) => /[(\[{"'“‘«「『（【《—–]/.test(ch);
const isClosePunct = (ch: string) =>
  /[.,;:!?،؛؟。、！？)\]}"'”’»」』）】》]/.test(ch);

function trimLeadingSpace(fragment: Fragment, schema: Schema): Fragment {
  if (fragment.childCount === 0) return fragment;
  const first = fragment.firstChild;
  if (!first || !first.isText || !first.text) return fragment;
  const trimmed = first.text.replace(/^ +/, '');
  if (trimmed === first.text) return fragment;
  const nodes: PMNode[] = [];
  if (trimmed.length > 0) {
    nodes.push(schema.text(trimmed, first.marks));
  }
  for (let i = 1; i < fragment.childCount; i += 1) {
    nodes.push(fragment.child(i));
  }
  return Fragment.fromArray(nodes);
}

function trimTrailingSpace(fragment: Fragment, schema: Schema): Fragment {
  if (fragment.childCount === 0) return fragment;
  const last = fragment.lastChild;
  if (!last || !last.isText || !last.text) return fragment;
  const trimmed = last.text.replace(/ +$/, '');
  if (trimmed === last.text) return fragment;
  const nodes: PMNode[] = [];
  for (let i = 0; i < fragment.childCount - 1; i += 1) {
    nodes.push(fragment.child(i));
  }
  if (trimmed.length > 0) {
    nodes.push(schema.text(trimmed, last.marks));
  }
  return Fragment.fromArray(nodes);
}

function getFragmentText(fragment: Fragment): string {
  let out = '';
  fragment.forEach((n) => {
    out += n.textContent;
  });
  return out;
}

/**
 * Pure helper computing whether leading/trailing spaces should be inserted
 * around a dragged inline phrase at its drop site. Exported for unit tests.
 */
export function computeSmartDropSpacing(
  dstPrevChar: string,
  dstNextChar: string,
  movedText: string,
): { needLeadingSpace: boolean; needTrailingSpace: boolean } {
  const dragFirst = movedText[0] ?? '';
  const dragLast = movedText[movedText.length - 1] ?? '';

  const skipLeadingForScript =
    isNoSpaceScript(dstPrevChar) || isNoSpaceScript(dragFirst);
  const skipTrailingForScript =
    isNoSpaceScript(dstNextChar) || isNoSpaceScript(dragLast);

  const needLeadingSpace =
    !skipLeadingForScript &&
    dstPrevChar !== '' &&
    dstPrevChar !== ' ' &&
    !isOpenPunct(dstPrevChar) &&
    dragFirst !== ' ' &&
    !isClosePunct(dragFirst);

  const needTrailingSpace =
    !skipTrailingForScript &&
    dstNextChar !== '' &&
    dstNextChar !== ' ' &&
    !isClosePunct(dstNextChar) &&
    dragLast !== ' ' &&
    !isOpenPunct(dragLast) &&
    (isWordChar(dragLast) || isClosePunct(dragLast));

  return { needLeadingSpace, needTrailingSpace };
}

/**
 * Folio's SmartInlineDrop extension:
 * Allows dragging any highlighted inline selection to a new position in the
 * document while automatically tidying leftover double spaces at the source
 * and inserting natural single spaces at the destination in one atomic undo step.
 */
export const SmartInlineDrop = Extension.create<SmartInlineDropOptions>({
  name: 'smartInlineDrop',

  addOptions() {
    return {
      isSmartSpacingEnabled: () => true,
      onSmartDropFeedback: undefined,
    };
  },

  addProseMirrorPlugins() {
    const options = this.options;
    let internalDrag: InternalDragState | null = null;

    return [
      new Plugin({
        key: new PluginKey('folioSmartInlineDrop'),
        props: {
          handleDOMEvents: {
            dragstart(view: EditorView) {
              const { from, to, empty } = view.state.selection;
              if (empty) {
                internalDrag = null;
                return false;
              }
              const $from = view.state.doc.resolve(from);
              const $to = view.state.doc.resolve(to);
              // Only handle single-block inline text drags; let ProseMirror handle multi-block drags
              if (!$from.sameParent($to) || !$from.parent.isTextblock) {
                internalDrag = null;
                return false;
              }
              internalDrag = { from, to, doc: view.state.doc };
              return false;
            },
            dragend() {
              internalDrag = null;
              return false;
            },
          },

          handleDrop(view: EditorView, event: DragEvent, _slice, moved: boolean) {
            if (!options.isSmartSpacingEnabled()) {
              internalDrag = null;
              return false;
            }
            if (!moved || !internalDrag) {
              internalDrag = null;
              return false;
            }

            const { from, to, doc: dragDoc } = internalDrag;
            internalDrag = null;

            const state = view.state;
            if (state.doc !== dragDoc) return false;

            const coords = view.posAtCoords({
              left: event.clientX,
              top: event.clientY,
            });
            if (!coords) return false;

            const dropPos = coords.pos;
            // Dropping back inside the original selection is a no-op
            if (dropPos >= from && dropPos <= to) return true;

            const $drop = state.doc.resolve(dropPos);
            if (!$drop.parent.isTextblock) return false;

            const rawSlice = state.doc.slice(from, to);
            let movedFragment = rawSlice.content;
            movedFragment = trimLeadingSpace(movedFragment, state.schema);
            movedFragment = trimTrailingSpace(movedFragment, state.schema);
            const movedText = getFragmentText(movedFragment);
            if (!movedText) return false;

            event.preventDefault();

            // 1. Tidy surrounding whitespace at the source range before deleting
            const $srcFrom = state.doc.resolve(from);
            const $srcTo = state.doc.resolve(to);
            const srcBlockStart = $srcFrom.start();
            const srcBlockEnd = $srcTo.end();
            const srcPrevChar =
              from > srcBlockStart
                ? state.doc.textBetween(from - 1, from, '')
                : '';
            const srcNextChar =
              to < srcBlockEnd ? state.doc.textBetween(to, to + 1, '') : '';

            let deleteFrom = from;
            let deleteTo = to;
            if (srcPrevChar === ' ' && srcNextChar === ' ') {
              deleteTo = to + 1;
            } else if (
              srcPrevChar === ' ' &&
              (srcNextChar === '' || isClosePunct(srcNextChar))
            ) {
              deleteFrom = from - 1;
            } else if (srcPrevChar === '' && srcNextChar === ' ') {
              deleteTo = to + 1;
            }

            const tr = state.tr;
            tr.delete(deleteFrom, deleteTo);

            // 2. Map destination across the deletion and compute smart spacing
            const mappedDrop = tr.mapping.map(dropPos);
            const $dst = tr.doc.resolve(mappedDrop);
            const dstBlockStart = $dst.start();
            const dstBlockEnd = $dst.end();
            const dstPrevChar =
              mappedDrop > dstBlockStart
                ? tr.doc.textBetween(mappedDrop - 1, mappedDrop, '')
                : '';
            const dstNextChar =
              mappedDrop < dstBlockEnd
                ? tr.doc.textBetween(mappedDrop, mappedDrop + 1, '')
                : '';

            const { needLeadingSpace, needTrailingSpace } =
              computeSmartDropSpacing(dstPrevChar, dstNextChar, movedText);

            const pieces: PMNode[] = [];
            if (needLeadingSpace) {
              pieces.push(state.schema.text(' '));
            }
            movedFragment.forEach((n) => pieces.push(n));
            if (needTrailingSpace) {
              pieces.push(state.schema.text(' '));
            }

            const insertFrag = Fragment.fromArray(pieces);
            tr.insert(mappedDrop, insertFrag);

            // Keep the moved phrase highlighted (excluding auto-added spaces)
            const selStart = mappedDrop + (needLeadingSpace ? 1 : 0);
            const selEnd = selStart + movedFragment.size;
            tr.setSelection(TextSelection.create(tr.doc, selStart, selEnd));
            tr.scrollIntoView();
            view.dispatch(tr);
            view.focus();

            if (options.onSmartDropFeedback) {
              const preview =
                movedText.length > 28
                  ? `${movedText.slice(0, 28)}…`
                  : movedText;
              options.onSmartDropFeedback(`Moved “${preview}”`);
            }

            return true;
          },
        },
      }),
    ];
  },
});
