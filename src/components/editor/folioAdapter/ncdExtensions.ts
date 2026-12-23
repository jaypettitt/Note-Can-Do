import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { resolveInternalLink } from '../../../domain/inlineLinks';
import {
  createEmptyBlockMeta,
  createId,
  normalizeTag,
} from '../../../domain/taskEngine';
import type { BlockMetadata, DocTab } from '../../../types/doc';
import { getInlineTagQuery } from '../editorMarkdown';

/**
 * Preserves Note Can Do's `blockId` and `blockMeta` attributes on standard
 * ProseMirror block nodes so round-tripping to `DocBlock[]` never drops
 * heading tags, IDs, or links.
 */
export const NcdBlockIdentity = Extension.create({
  name: 'ncdBlockIdentity',

  addGlobalAttributes() {
    return [
      {
        types: [
          'paragraph',
          'heading',
          'blockquote',
          'codeBlock',
          'horizontalRule',
          'listItem',
          'imageGallery',
        ],
        attributes: {
          blockId: {
            default: null,
            renderHTML: (attrs) =>
              attrs.blockId ? { 'data-block-id': attrs.blockId } : {},
            parseHTML: (el) => el.getAttribute('data-block-id'),
          },
          blockMeta: {
            default: null,
            renderHTML: () => ({}),
            parseHTML: () => null,
          },
        },
      },
    ];
  },
});

export interface NcdWikiLinkPluginOptions {
  getTabs: () => DocTab[];
  getCurrentTabId: () => string;
  onNavigate: (tabId: string, blockId: string | null) => void;
  onCreateUnresolved?: (title: string) => void;
}

const WIKI_LINK_REGEX = /\[\[([^\]\n]+)\]\]/g;

/**
 * Highlights `[[Note]]` and `[[Note#Heading]]` inline inside ProseMirror and
 * lets Cmd/Ctrl+Click (or clicking with pointer without dragging) navigate
 * directly to the target note/heading or create a missing sub-note.
 */
export const NcdWikiLinkPlugin = Extension.create<NcdWikiLinkPluginOptions>({
  name: 'ncdWikiLinkPlugin',

  addOptions() {
    return {
      getTabs: () => [],
      getCurrentTabId: () => '',
      onNavigate: () => {},
      onCreateUnresolved: undefined,
    };
  },

  addProseMirrorPlugins() {
    const options = this.options;

    return [
      new Plugin({
        key: new PluginKey('ncdWikiLinks'),
        props: {
          decorations(state) {
            const decorations: Decoration[] = [];
            const tabs = options.getTabs();
            const currentTabId = options.getCurrentTabId();

            state.doc.descendants((node, pos) => {
              if (!node.isText || !node.text) return;
              WIKI_LINK_REGEX.lastIndex = 0;
              let match: RegExpExecArray | null;
              while ((match = WIKI_LINK_REGEX.exec(node.text)) !== null) {
                const from = pos + match.index;
                const to = from + match[0].length;
                const raw = match[1].trim();
                const hashIdx = raw.indexOf('#');
                const tabTitle =
                  hashIdx === 0
                    ? ''
                    : hashIdx > 0
                      ? raw.slice(0, hashIdx).trim()
                      : raw;
                const headingText =
                  hashIdx >= 0 ? raw.slice(hashIdx + 1).trim() || null : null;
                const resolved = resolveInternalLink(
                  tabs,
                  currentTabId,
                  tabTitle,
                  headingText,
                );
                decorations.push(
                  Decoration.inline(from, to, {
                    class: resolved
                      ? 'ncd-wiki-link ncd-wiki-link-resolved'
                      : 'ncd-wiki-link ncd-wiki-link-unresolved',
                    'data-wiki-raw': raw,
                    title: resolved
                      ? 'Cmd/Ctrl+Click to open note'
                      : 'Cmd/Ctrl+Click to create as sub-note',
                  }),
                );
              }
            });

            return DecorationSet.create(state.doc, decorations);
          },

          handleClick(_view, _pos, event) {
            if (!event.metaKey && !event.ctrlKey) return false;
            const target = event.target as HTMLElement | null;
            const span = target?.closest?.('[data-wiki-raw]') as
              | HTMLElement
              | null;
            const raw = span?.getAttribute('data-wiki-raw');
            if (!raw) return false;

            const hashIdx = raw.indexOf('#');
            const tabTitle =
              hashIdx === 0
                ? ''
                : hashIdx > 0
                  ? raw.slice(0, hashIdx).trim()
                  : raw;
            const headingText =
              hashIdx >= 0 ? raw.slice(hashIdx + 1).trim() || null : null;

            const resolved = resolveInternalLink(
              options.getTabs(),
              options.getCurrentTabId(),
              tabTitle,
              headingText,
            );
            if (resolved) {
              event.preventDefault();
              options.onNavigate(resolved.tabId, resolved.blockId);
              return true;
            }
            if (tabTitle && !headingText && options.onCreateUnresolved) {
              event.preventDefault();
              options.onCreateUnresolved(tabTitle);
              return true;
            }
            return false;
          },
        },
      }),
    ];
  },
});

export function isTaggableProseMirrorNode(typeName: string): boolean {
  return typeName === 'ncdTask' || typeName === 'heading';
}

/**
 * Atomically strips the typed `#query` token from the active task or heading
 * and attaches the normalized tag directly onto that node's `blockMeta.tags`.
 */
export function attachInlineTagInEditor(
  editor: Editor,
  rawTag: string,
  rangeFrom: number,
  rangeTo: number,
  onAddTagOption?: (rawTag: string) => void,
): boolean {
  const tag = normalizeTag(rawTag);
  if (!tag) return false;

  const ok = editor.commands.command(({ state, tr, dispatch }) => {
    if (
      rangeFrom < 0 ||
      rangeTo > state.doc.content.size ||
      rangeFrom >= rangeTo
    ) {
      return false;
    }

    const $from = state.doc.resolve(rangeFrom);
    const parent = $from.parent;
    if (!isTaggableProseMirrorNode(parent.type.name)) return false;

    const blockPos = $from.before();
    const prevMeta = (parent.attrs.blockMeta as BlockMetadata | null) ?? null;
    const baseMeta = prevMeta ?? createEmptyBlockMeta();
    const nextTags = baseMeta.tags.includes(tag)
      ? baseMeta.tags
      : [...baseMeta.tags, tag];
    const nextMeta: BlockMetadata = {
      ...baseMeta,
      tags: nextTags,
    };
    const nextBlockId =
      typeof parent.attrs.blockId === 'string' && parent.attrs.blockId.trim()
        ? parent.attrs.blockId
        : createId('blk');

    // Remove a single leading space before `#tag` if at end-of-block or followed by another space
    let deleteFrom = rangeFrom;
    const parentStart = $from.start();
    const parentEnd = $from.end();
    if (rangeFrom > parentStart) {
      const charBefore = state.doc.textBetween(rangeFrom - 1, rangeFrom);
      const charAfter =
        rangeTo < parentEnd ? state.doc.textBetween(rangeTo, rangeTo + 1) : '';
      if (charBefore === ' ' && (charAfter === '' || charAfter === ' ')) {
        deleteFrom = rangeFrom - 1;
      }
    }

    tr.setNodeMarkup(blockPos, undefined, {
      ...parent.attrs,
      blockId: nextBlockId,
      blockMeta: nextMeta,
    });
    tr.delete(deleteFrom, rangeTo);
    tr.scrollIntoView();
    dispatch?.(tr);
    return true;
  });

  if (ok) {
    onAddTagOption?.(tag);
  }
  return ok;
}

export interface NcdInlineTagPluginOptions {
  getAllTags: () => string[];
  onAddTagOption?: (rawTag: string) => void;
  onTagAttached?: (tag: string) => void;
  onDismissMenu?: () => void;
}

/**
 * Enables `#tag` + `Tab` inline tagging inside Note Can Do tasks (`ncdTask`)
 * and headings (`heading`) while running at higher priority than task indent
 * so `Tab` attaches the tag whenever an inline `#query` is active and falls
 * through to normal indentation otherwise.
 */
export const NcdInlineTagPlugin = Extension.create<NcdInlineTagPluginOptions>({
  name: 'ncdInlineTagPlugin',
  priority: 1200,

  addOptions() {
    return {
      getAllTags: () => [],
      onAddTagOption: undefined,
      onTagAttached: undefined,
      onDismissMenu: undefined,
    };
  },

  addKeyboardShortcuts() {
    return {
      Tab: () => {
        const { editor } = this;
        const { $from, empty } = editor.state.selection;
        if (!empty || !isTaggableProseMirrorNode($from.parent.type.name)) {
          return false;
        }
        const textBeforeCursor = editor.state.doc.textBetween(
          $from.start(),
          $from.pos,
          '\n',
          '\uFFFC',
        );
        const match = getInlineTagQuery(textBeforeCursor);
        if (!match) return false;

        const existingTags =
          (
            $from.parent.attrs.blockMeta as BlockMetadata | null | undefined
          )?.tags ?? [];
        const suggestions = this.options
          .getAllTags()
          .filter(
            (t) => t.includes(match.query) && !existingTags.includes(t),
          );
        const picked = suggestions[0] ?? match.query;
        const rangeTo = $from.pos;
        const rangeFrom = rangeTo - match.match.length;

        const ok = attachInlineTagInEditor(
          editor,
          picked,
          rangeFrom,
          rangeTo,
          this.options.onAddTagOption,
        );
        if (ok) {
          this.options.onTagAttached?.(normalizeTag(picked));
        }
        return ok;
      },
      Escape: () => {
        this.options.onDismissMenu?.();
        return false;
      },
    };
  },
});
