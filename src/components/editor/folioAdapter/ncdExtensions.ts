import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { resolveInternalLink } from '../../../domain/inlineLinks';
import type { DocTab } from '../../../types/doc';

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
