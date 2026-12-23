import type { JSONContent } from '@tiptap/core';
import { parseInlineSegments } from '../../../domain/inlineLinks';
import {
  createDefaultTaskHubConfig,
  createId,
} from '../../../domain/taskEngine';
import { normalizeOrderedListStyle } from '../../../folio-editor';
import type {
  BlockMetadata,
  DocBlock,
  DocGalleryImage,
  TaskHubConfig,
} from '../../../types/doc';

/**
 * Converts Note Can Do's inline Markdown string into ProseMirror/Tiptap text nodes with marks.
 * Keeps `[[Internal Links]]` intact as plain text so the wiki-link decoration plugin handles them
 * and so switching back to the Blocks editor preserves exact `[[...]]` syntax.
 */
export function parseInlineMarkdownToTiptap(text: string): JSONContent[] {
  if (!text) return [];
  const segments = parseInlineSegments(text);
  const nodes: JSONContent[] = [];

  for (const seg of segments) {
    switch (seg.kind) {
      case 'text':
        if (seg.text) nodes.push({ type: 'text', text: seg.text });
        break;
      case 'bold':
        if (seg.text) {
          nodes.push({
            type: 'text',
            text: seg.text,
            marks: [{ type: 'bold' }],
          });
        }
        break;
      case 'italic':
        if (seg.text) {
          nodes.push({
            type: 'text',
            text: seg.text,
            marks: [{ type: 'italic' }],
          });
        }
        break;
      case 'bold-italic':
        if (seg.text) {
          nodes.push({
            type: 'text',
            text: seg.text,
            marks: [{ type: 'bold' }, { type: 'italic' }],
          });
        }
        break;
      case 'strike':
        if (seg.text) {
          nodes.push({
            type: 'text',
            text: seg.text,
            marks: [{ type: 'strike' }],
          });
        }
        break;
      case 'code':
        if (seg.text) {
          nodes.push({
            type: 'text',
            text: seg.text,
            marks: [{ type: 'code' }],
          });
        }
        break;
      case 'external-link':
        nodes.push({
          type: 'text',
          text: seg.label || seg.url,
          marks: [{ type: 'link', attrs: { href: seg.url } }],
        });
        break;
      case 'internal-link':
        nodes.push({
          type: 'text',
          text: `[[${seg.raw}]]`,
        });
        break;
    }
  }

  return nodes;
}

/**
 * Serializes ProseMirror/Tiptap inline JSONContent back to Note Can Do's
 * inline Markdown string without losing links or formatting.
 */
export function serializeTiptapInlineToMarkdown(
  content?: JSONContent[],
): string {
  if (!content || content.length === 0) return '';

  let out = '';
  for (const node of content) {
    if (node.type === 'hardBreak') {
      out += '\n';
      continue;
    }
    if (node.type !== 'text' || typeof node.text !== 'string') {
      if (node.content) {
        out += serializeTiptapInlineToMarkdown(node.content);
      }
      continue;
    }

    let chunk = node.text;
    const marks = node.marks ?? [];
    const hasCode = marks.some((m) => m.type === 'code');
    const hasBold = marks.some((m) => m.type === 'bold');
    const hasItalic = marks.some((m) => m.type === 'italic');
    const hasStrike = marks.some((m) => m.type === 'strike');
    const linkMark = marks.find((m) => m.type === 'link');

    if (hasCode) {
      chunk = `\`${chunk}\``;
    } else {
      if (hasBold && hasItalic) {
        chunk = `***${chunk}***`;
      } else if (hasBold) {
        chunk = `**${chunk}**`;
      } else if (hasItalic) {
        chunk = `*${chunk}*`;
      }
      if (hasStrike) {
        chunk = `~~${chunk}~~`;
      }
    }

    if (linkMark && typeof linkMark.attrs?.href === 'string') {
      const href = linkMark.attrs.href;
      const cleanHref = href
        .replace(/^https?:\/\/(www\.)?/i, '')
        .replace(/\/$/, '');
      // Preserve clean bare URL when label matches URL; otherwise use [label](url)
      if (chunk === href || chunk === cleanHref) {
        chunk = href;
      } else {
        chunk = `[${chunk}](${href})`;
      }
    }

    out += chunk;
  }

  return out;
}

function buildOrderedListAttrs(
  blk?: DocBlock,
): Record<string, unknown> | undefined {
  if (!blk) return undefined;
  const attrs: Record<string, unknown> = {};
  if (blk.listStyle && blk.listStyle !== 'decimal') {
    attrs.listStyle = blk.listStyle;
  }
  if (
    typeof blk.listStart === 'number' &&
    Number.isFinite(blk.listStart) &&
    Math.floor(blk.listStart) > 1
  ) {
    attrs.start = Math.floor(blk.listStart);
  }
  return Object.keys(attrs).length > 0 ? attrs : undefined;
}

function buildNestedListNode(
  blocks: DocBlock[],
  listType: 'bulletList' | 'orderedList',
): JSONContent {
  const rootAttrs =
    listType === 'orderedList' ? buildOrderedListAttrs(blocks[0]) : undefined;
  const rootList: JSONContent = rootAttrs
    ? { type: listType, attrs: rootAttrs, content: [] }
    : { type: listType, content: [] };
  const stack: Array<{ indent: number; list: JSONContent }> = [
    { indent: -1, list: rootList },
  ];

  for (const blk of blocks) {
    const indent = Math.max(0, Math.min(4, blk.indent ?? 0));
    const inlineContent = parseInlineMarkdownToTiptap(blk.text);
    const listItem: JSONContent = {
      type: 'listItem',
      attrs: {
        blockId: blk.id,
        blockMeta: blk.meta ?? null,
      },
      content: [
        {
          type: 'paragraph',
          content: inlineContent.length > 0 ? inlineContent : undefined,
        },
      ],
    };

    while (stack.length > 1 && stack[stack.length - 1].indent > indent) {
      stack.pop();
    }

    const parentEntry = stack[stack.length - 1];
    if (
      indent > parentEntry.indent &&
      parentEntry.list.content &&
      parentEntry.list.content.length > 0 &&
      parentEntry.indent >= 0
    ) {
      const lastItem =
        parentEntry.list.content[parentEntry.list.content.length - 1];
      const subAttrs =
        listType === 'orderedList' ? buildOrderedListAttrs(blk) : undefined;
      const subList: JSONContent = subAttrs
        ? { type: listType, attrs: subAttrs, content: [listItem] }
        : { type: listType, content: [listItem] };
      lastItem.content = [...(lastItem.content ?? []), subList];
      stack.push({ indent, list: subList });
    } else if (
      indent > 0 &&
      parentEntry.indent === -1 &&
      parentEntry.list.content &&
      parentEntry.list.content.length > 0
    ) {
      const lastItem =
        parentEntry.list.content[parentEntry.list.content.length - 1];
      const subAttrs =
        listType === 'orderedList' ? buildOrderedListAttrs(blk) : undefined;
      const subList: JSONContent = subAttrs
        ? { type: listType, attrs: subAttrs, content: [listItem] }
        : { type: listType, content: [listItem] };
      lastItem.content = [...(lastItem.content ?? []), subList];
      stack.push({ indent, list: subList });
    } else {
      parentEntry.list.content = [...(parentEntry.list.content ?? []), listItem];
      if (parentEntry.indent === -1) {
        stack.push({ indent, list: parentEntry.list });
      }
    }
  }

  return rootList;
}

/**
 * Losslessly converts Note Can Do's flat `DocBlock[]` array into a ProseMirror/Tiptap
 * JSONContent document, preserving block IDs, metadata, nesting, and Task Hub configs.
 */
export function docBlocksToTiptap(blocks: DocBlock[]): JSONContent {
  if (blocks.length === 0) {
    return {
      type: 'doc',
      content: [{ type: 'paragraph' }],
    };
  }

  const content: JSONContent[] = [];
  let i = 0;

  while (i < blocks.length) {
    const blk = blocks[i];

    // Group consecutive bullet or numbered blocks into native ProseMirror lists
    if (blk.type === 'bullet' || blk.type === 'numbered') {
      const runType = blk.type;
      const run: DocBlock[] = [];
      const rootStyle = blk.listStyle ?? 'decimal';
      while (i < blocks.length && blocks[i].type === runType) {
        const candidate = blocks[i];
        // Start a separate orderedList when a top-level item explicitly changes style or restarts numbering
        if (
          runType === 'numbered' &&
          run.length > 0 &&
          (candidate.indent ?? 0) === 0 &&
          ((candidate.listStyle ?? 'decimal') !== rootStyle ||
            (typeof candidate.listStart === 'number' &&
              candidate.listStart > 1))
        ) {
          break;
        }
        run.push(candidate);
        i += 1;
      }
      content.push(
        buildNestedListNode(
          run,
          runType === 'bullet' ? 'bulletList' : 'orderedList',
        ),
      );
      continue;
    }

    const inlineNodes = parseInlineMarkdownToTiptap(blk.text);

    switch (blk.type) {
      case 'heading1':
      case 'heading2':
      case 'heading3': {
        const level =
          blk.type === 'heading1' ? 1 : blk.type === 'heading2' ? 2 : 3;
        content.push({
          type: 'heading',
          attrs: {
            level,
            blockId: blk.id,
            blockMeta: blk.meta ?? null,
          },
          content: inlineNodes.length > 0 ? inlineNodes : undefined,
        });
        break;
      }
      case 'quote':
        content.push({
          type: 'blockquote',
          attrs: {
            blockId: blk.id,
            blockMeta: blk.meta ?? null,
          },
          content: [
            {
              type: 'paragraph',
              content: inlineNodes.length > 0 ? inlineNodes : undefined,
            },
          ],
        });
        break;
      case 'code':
        content.push({
          type: 'codeBlock',
          attrs: {
            blockId: blk.id,
            blockMeta: blk.meta ?? null,
          },
          content: blk.text ? [{ type: 'text', text: blk.text }] : undefined,
        });
        break;
      case 'divider':
        content.push({
          type: 'horizontalRule',
          attrs: {
            blockId: blk.id,
          },
        });
        break;
      case 'task':
        content.push({
          type: 'ncdTask',
          attrs: {
            blockId: blk.id,
            indent: Math.max(0, Math.min(4, blk.indent ?? 0)),
            checked: Boolean(blk.checked),
            blockMeta: blk.meta ?? null,
          },
          content: inlineNodes.length > 0 ? inlineNodes : undefined,
        });
        break;
      case 'task-hub':
        content.push({
          type: 'ncdTaskHub',
          attrs: {
            blockId: blk.id,
            title: blk.text || 'Task Hub',
            hubConfig: blk.hubConfig ?? createDefaultTaskHubConfig(),
          },
        });
        break;
      case 'image-gallery':
        content.push({
          type: 'imageGallery',
          attrs: {
            blockId: blk.id,
            images: Array.isArray(blk.images) ? blk.images : [],
            caption: blk.galleryCaption ?? '',
          },
        });
        break;
      case 'paragraph':
      default:
        content.push({
          type: 'paragraph',
          attrs: {
            blockId: blk.id,
            blockMeta: blk.meta ?? null,
          },
          content: inlineNodes.length > 0 ? inlineNodes : undefined,
        });
        break;
    }

    i += 1;
  }

  return {
    type: 'doc',
    content: content.length > 0 ? content : [{ type: 'paragraph' }],
  };
}

/**
 * Losslessly converts a ProseMirror/Tiptap JSONContent document back to Note Can Do's
 * `DocBlock[]` storage contract.
 * - Preserves existing `blockId` and `meta` on untouched/edited blocks.
 * - Automatically assigns a fresh ID and clean metadata whenever splitting a block
 *   duplicates an existing `blockId`.
 */
export function tiptapToDocBlocks(
  doc: JSONContent,
  previousBlocks: DocBlock[] = [],
): DocBlock[] {
  const prevById = new Map(previousBlocks.map((b) => [b.id, b]));
  const seenIds = new Set<string>();
  const out: DocBlock[] = [];

  const claimIdAndMeta = (
    rawId: unknown,
    rawMeta: unknown,
  ): { id: string; meta?: BlockMetadata } => {
    const candidate = typeof rawId === 'string' && rawId.trim() ? rawId : null;
    if (candidate && !seenIds.has(candidate)) {
      seenIds.add(candidate);
      const prevMeta = prevById.get(candidate)?.meta;
      const meta =
        rawMeta && typeof rawMeta === 'object'
          ? (rawMeta as BlockMetadata)
          : prevMeta;
      return { id: candidate, meta };
    }
    const freshId = createId('blk');
    seenIds.add(freshId);
    // Preserve explicit metadata attached to a brand-new node (e.g. inline #tag),
    // but strip copied metadata when an existing blockId was duplicated via split.
    const isDuplicateId = candidate !== null;
    const freshMeta =
      !isDuplicateId && rawMeta && typeof rawMeta === 'object'
        ? (rawMeta as BlockMetadata)
        : undefined;
    return { id: freshId, meta: freshMeta };
  };

  const flattenList = (
    listNode: JSONContent,
    blockType: 'bullet' | 'numbered',
    depth: number,
  ) => {
    const orderedStyle =
      blockType === 'numbered'
        ? normalizeOrderedListStyle(listNode.attrs?.listStyle)
        : 'decimal';
    const rawStart =
      blockType === 'numbered' ? Number(listNode.attrs?.start ?? 1) : 1;
    const orderedStart =
      Number.isFinite(rawStart) && Math.floor(rawStart) > 1
        ? Math.floor(rawStart)
        : undefined;
    let isFirstItem = true;

    for (const item of listNode.content ?? []) {
      if (item.type !== 'listItem') continue;
      const { id, meta } = claimIdAndMeta(
        item.attrs?.blockId,
        item.attrs?.blockMeta,
      );
      const children = item.content ?? [];
      const firstTextBlock = children.find((c) => c.type === 'paragraph');
      const text = serializeTiptapInlineToMarkdown(firstTextBlock?.content);
      const block: DocBlock = {
        id,
        type: blockType,
        text,
        indent: Math.min(4, depth),
      };
      if (blockType === 'numbered') {
        if (orderedStyle !== 'decimal') {
          block.listStyle = orderedStyle;
        }
        if (isFirstItem && orderedStart !== undefined) {
          block.listStart = orderedStart;
        }
      }
      if (meta) block.meta = meta;
      out.push(block);
      isFirstItem = false;

      for (const child of children) {
        if (child.type === 'bulletList') {
          flattenList(child, 'bullet', depth + 1);
        } else if (child.type === 'orderedList') {
          flattenList(child, 'numbered', depth + 1);
        } else if (child !== firstTextBlock && child.type === 'paragraph') {
          const extraText = serializeTiptapInlineToMarkdown(child.content);
          if (extraText) {
            const extraBlock: DocBlock = {
              id: createId('blk'),
              type: blockType,
              text: extraText,
              indent: Math.min(4, depth),
            };
            if (blockType === 'numbered' && orderedStyle !== 'decimal') {
              extraBlock.listStyle = orderedStyle;
            }
            out.push(extraBlock);
          }
        }
      }
    }
  };

  for (const node of doc.content ?? []) {
    switch (node.type) {
      case 'heading': {
        const level = Number(node.attrs?.level ?? 2);
        const type =
          level === 1 ? 'heading1' : level === 3 ? 'heading3' : 'heading2';
        const { id, meta } = claimIdAndMeta(
          node.attrs?.blockId,
          node.attrs?.blockMeta,
        );
        const block: DocBlock = {
          id,
          type,
          text: serializeTiptapInlineToMarkdown(node.content),
          indent: 0,
        };
        if (meta) block.meta = meta;
        out.push(block);
        break;
      }
      case 'paragraph': {
        const { id, meta } = claimIdAndMeta(
          node.attrs?.blockId,
          node.attrs?.blockMeta,
        );
        const block: DocBlock = {
          id,
          type: 'paragraph',
          text: serializeTiptapInlineToMarkdown(node.content),
          indent: 0,
        };
        if (meta) block.meta = meta;
        out.push(block);
        break;
      }
      case 'bulletList':
        flattenList(node, 'bullet', 0);
        break;
      case 'orderedList':
        flattenList(node, 'numbered', 0);
        break;
      case 'blockquote': {
        const { id, meta } = claimIdAndMeta(
          node.attrs?.blockId,
          node.attrs?.blockMeta,
        );
        const lines = (node.content ?? []).map((child) =>
          serializeTiptapInlineToMarkdown(child.content),
        );
        const block: DocBlock = {
          id,
          type: 'quote',
          text: lines.join('\n'),
          indent: 0,
        };
        if (meta) block.meta = meta;
        out.push(block);
        break;
      }
      case 'codeBlock': {
        const { id, meta } = claimIdAndMeta(
          node.attrs?.blockId,
          node.attrs?.blockMeta,
        );
        const codeText = (node.content ?? [])
          .map((c) => (typeof c.text === 'string' ? c.text : ''))
          .join('');
        const block: DocBlock = {
          id,
          type: 'code',
          text: codeText,
          indent: 0,
        };
        if (meta) block.meta = meta;
        out.push(block);
        break;
      }
      case 'horizontalRule': {
        const { id } = claimIdAndMeta(node.attrs?.blockId, undefined);
        out.push({
          id,
          type: 'divider',
          text: '',
          indent: 0,
        });
        break;
      }
      case 'ncdTask': {
        const { id, meta } = claimIdAndMeta(
          node.attrs?.blockId,
          node.attrs?.blockMeta,
        );
        const block: DocBlock = {
          id,
          type: 'task',
          text: serializeTiptapInlineToMarkdown(node.content),
          indent: Math.max(0, Math.min(4, Number(node.attrs?.indent ?? 0))),
          checked: Boolean(node.attrs?.checked),
        };
        if (meta) block.meta = meta;
        out.push(block);
        break;
      }
      case 'ncdTaskHub': {
        const { id } = claimIdAndMeta(node.attrs?.blockId, undefined);
        const prevHub = prevById.get(id);
        const hubConfig =
          (node.attrs?.hubConfig as TaskHubConfig | undefined) ??
          prevHub?.hubConfig ??
          createDefaultTaskHubConfig();
        const title =
          typeof node.attrs?.title === 'string'
            ? node.attrs.title
            : prevHub?.text ?? 'Task Hub';
        out.push({
          id,
          type: 'task-hub',
          text: title,
          indent: 0,
          hubConfig,
        });
        break;
      }
      case 'imageGallery': {
        const { id } = claimIdAndMeta(node.attrs?.blockId, undefined);
        const rawImages = Array.isArray(node.attrs?.images)
          ? (node.attrs.images as DocGalleryImage[])
          : [];
        const rawCaption =
          typeof node.attrs?.caption === 'string'
            ? node.attrs.caption.trim()
            : '';
        if (rawImages.length > 0) {
          const galleryBlock: DocBlock = {
            id,
            type: 'image-gallery',
            text:
              rawCaption ||
              rawImages
                .map((img) => img.caption || img.alt)
                .filter(Boolean)
                .join(', '),
            indent: 0,
            images: rawImages,
          };
          if (rawCaption) {
            galleryBlock.galleryCaption = rawCaption;
          }
          out.push(galleryBlock);
        }
        break;
      }
      default: {
        // Gracefully preserve text from any unexpected node type
        const fallbackText = serializeTiptapInlineToMarkdown(node.content);
        if (fallbackText) {
          out.push({
            id: createId('blk'),
            type: 'paragraph',
            text: fallbackText,
            indent: 0,
          });
        }
        break;
      }
    }
  }

  if (out.length === 0) {
    out.push({
      id: previousBlocks[0]?.id ?? createId('blk'),
      type: 'paragraph',
      text: '',
      indent: 0,
    });
  }

  return out;
}

/**
 * Computes a lightweight structural signature of a note's blocks so the Folio
 * editor can detect genuine external updates (Task Hub toggles, metadata drawer
 * edits, undo/restore) without re-triggering on its own typing commits.
 */
export function computeBlocksSignature(blocks: DocBlock[]): string {
  return JSON.stringify(
    blocks.map((b) => [
      b.id,
      b.type,
      b.text,
      b.indent,
      b.checked ?? false,
      b.meta ?? null,
      b.hubConfig ?? null,
      b.images ?? null,
      b.galleryCaption ?? null,
      b.listStyle ?? null,
      b.listStart ?? null,
    ]),
  );
}
