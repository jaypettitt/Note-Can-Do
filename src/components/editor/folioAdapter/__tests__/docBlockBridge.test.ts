import { describe, expect, it } from 'vitest';
import { SAMPLE_WORKSPACE } from '../../../../data/sampleWorkspace';
import { createDefaultTaskHubConfig } from '../../../../domain/taskEngine';
import type { DocBlock } from '../../../../types/doc';
import { docBlocksToTiptap, tiptapToDocBlocks } from '../docBlockBridge';

describe('docBlockBridge (DocBlock[] <-> Tiptap lossless round-trip)', () => {
  it('preserves every block type, ID, indent, checked state, metadata, and Task Hub config', () => {
    const original: DocBlock[] = [
      {
        id: 'h1',
        type: 'heading1',
        text: 'Project Overview',
        indent: 0,
        meta: { tags: ['planning'], links: [] },
      },
      {
        id: 'p1',
        type: 'paragraph',
        text: 'Use **bold**, *italic*, ***both***, ~~strike~~, `code`, [Docs](https://example.com/docs), and [[Sub Note#Section]].',
        indent: 0,
      },
      { id: 'b1', type: 'bullet', text: 'Top bullet', indent: 0 },
      { id: 'b2', type: 'bullet', text: 'Nested bullet', indent: 1 },
      { id: 'n1', type: 'numbered', text: 'First step', indent: 0 },
      { id: 'n2', type: 'numbered', text: 'Second step', indent: 0 },
      { id: 'q1', type: 'quote', text: 'Stay calm and clear.', indent: 0 },
      { id: 'c1', type: 'code', text: 'const x = 1;\nconsole.log(x);', indent: 0 },
      { id: 'd1', type: 'divider', text: '', indent: 0 },
      {
        id: 't1',
        type: 'task',
        text: 'Order cedar timber',
        indent: 0,
        checked: false,
        meta: {
          tags: ['shed', 'town'],
          dueDate: '2026-12-20',
          pinned: true,
          repeat: { kind: 'weekly' },
          nextEligibleDate: '2026-12-27',
          links: [{ id: 'lnk_1', label: 'Supplier', url: 'https://example.org' }],
        },
      },
      {
        id: 't2',
        type: 'task',
        text: 'Measure wall width',
        indent: 1,
        checked: true,
        meta: { tags: ['shed'], links: [] },
      },
      {
        id: 'hub1',
        type: 'task-hub',
        text: 'Project Tasks',
        indent: 0,
        hubConfig: createDefaultTaskHubConfig({
          scope: 'branch',
          includeBridged: true,
          tags: ['shed'],
        }),
      },
      {
        id: 'gal1',
        type: 'image-gallery',
        text: 'Timber sketch, Site photo',
        indent: 0,
        images: [
          {
            id: 'img_1',
            src: 'assets/timber-sketch.webp',
            alt: 'Timber sketch',
            aspectRatio: 1.5,
          },
          {
            id: 'img_2',
            src: 'https://example.com/site.jpg',
            alt: 'Site photo',
            aspectRatio: 1.3333,
          },
        ],
      },
    ];

    const tiptapDoc = docBlocksToTiptap(original);
    const roundTripped = tiptapToDocBlocks(tiptapDoc, original);

    expect(roundTripped).toHaveLength(original.length);
    for (let i = 0; i < original.length; i += 1) {
      expect(roundTripped[i].id).toBe(original[i].id);
      expect(roundTripped[i].type).toBe(original[i].type);
      expect(roundTripped[i].text).toBe(original[i].text);
      expect(roundTripped[i].indent).toBe(original[i].indent);
      expect(roundTripped[i].checked).toBe(original[i].checked);
      expect(roundTripped[i].meta).toEqual(original[i].meta);
      expect(roundTripped[i].hubConfig).toEqual(original[i].hubConfig);
      expect(roundTripped[i].images).toEqual(original[i].images);
    }
  });

  it('deduplicates blockId and clears copied metadata when a block is split via Enter', () => {
    const original: DocBlock[] = [
      {
        id: 't_orig',
        type: 'task',
        text: 'Original task',
        indent: 0,
        checked: false,
        meta: { tags: ['urgent'], dueDate: '2026-12-15', links: [] },
      },
    ];

    const simulatedSplitDoc = {
      type: 'doc',
      content: [
        {
          type: 'ncdTask',
          attrs: {
            blockId: 't_orig',
            indent: 0,
            checked: false,
            blockMeta: original[0].meta,
          },
          content: [{ type: 'text', text: 'Original' }],
        },
        {
          type: 'ncdTask',
          attrs: {
            blockId: 't_orig',
            indent: 0,
            checked: false,
            blockMeta: original[0].meta,
          },
          content: [{ type: 'text', text: 'New split task' }],
        },
      ],
    };

    const result = tiptapToDocBlocks(simulatedSplitDoc, original);
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe('t_orig');
    expect(result[0].meta?.tags).toEqual(['urgent']);
    expect(result[1].id).not.toBe('t_orig');
    expect(result[1].meta).toBeUndefined();
  });

  it('preserves explicit blockMeta on a brand-new task that has no blockId yet', () => {
    const freshTaggedDoc = {
      type: 'doc',
      content: [
        {
          type: 'ncdTask',
          attrs: {
            blockId: null,
            indent: 0,
            checked: false,
            blockMeta: { tags: ['shed'], links: [] },
          },
          content: [{ type: 'text', text: 'Order timber' }],
        },
      ],
    };

    const result = tiptapToDocBlocks(freshTaggedDoc, []);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBeTruthy();
    expect(result[0].meta).toEqual({ tags: ['shed'], links: [] });
  });

  it('round-trips Folio ordered list styles, custom start numbers, and nested sibling sublists losslessly', () => {
    const blocks: DocBlock[] = [
      {
        id: 'ol_1',
        type: 'numbered',
        text: 'Clause one',
        indent: 0,
        listStyle: 'legal',
        listStart: 2,
      },
      {
        id: 'ol_1a',
        type: 'numbered',
        text: 'Sub-clause alpha',
        indent: 1,
        listStyle: 'paren-lower-alpha',
      },
      {
        id: 'ol_1b',
        type: 'numbered',
        text: 'Sub-clause beta',
        indent: 1,
        listStyle: 'paren-lower-alpha',
      },
      {
        id: 'ol_1bi',
        type: 'numbered',
        text: 'Roman detail',
        indent: 2,
        listStyle: 'lower-roman',
        listStart: 3,
      },
      {
        id: 'ol_2',
        type: 'numbered',
        text: 'Clause two',
        indent: 0,
        listStyle: 'legal',
      },
      {
        id: 'ol_3',
        type: 'numbered',
        text: 'Separate lettered list',
        indent: 0,
        listStyle: 'upper-alpha',
      },
    ];

    const tiptapDoc = docBlocksToTiptap(blocks);
    // Two distinct top-level orderedList nodes: legal (starting at 2) and upper-alpha
    expect(tiptapDoc.content).toHaveLength(2);
    expect(tiptapDoc.content?.[0]).toMatchObject({
      type: 'orderedList',
      attrs: { listStyle: 'legal', start: 2 },
    });
    expect(tiptapDoc.content?.[1]).toMatchObject({
      type: 'orderedList',
      attrs: { listStyle: 'upper-alpha' },
    });

    // Both indent-1 siblings live inside the same nested paren-lower-alpha orderedList
    const firstItemChildren = tiptapDoc.content?.[0]?.content?.[0]?.content ?? [];
    const nestedParenList = firstItemChildren.find(
      (c) => c.type === 'orderedList',
    );
    expect(nestedParenList?.attrs).toEqual({ listStyle: 'paren-lower-alpha' });
    expect(nestedParenList?.content).toHaveLength(2);

    const roundTripped = tiptapToDocBlocks(tiptapDoc, blocks);
    expect(roundTripped).toHaveLength(blocks.length);
    for (let i = 0; i < blocks.length; i += 1) {
      expect(roundTripped[i].id).toBe(blocks[i].id);
      expect(roundTripped[i].text).toBe(blocks[i].text);
      expect(roundTripped[i].indent).toBe(blocks[i].indent);
      expect(roundTripped[i].listStyle).toBe(blocks[i].listStyle);
      expect(roundTripped[i].listStart).toBe(blocks[i].listStart);
    }
  });

  it('round-trips every single tab in SAMPLE_WORKSPACE without losing blocks, IDs, or metadata', () => {
    for (const tab of SAMPLE_WORKSPACE.tabs) {
      const tiptapDoc = docBlocksToTiptap(tab.blocks);
      const back = tiptapToDocBlocks(tiptapDoc, tab.blocks);
      expect(back).toHaveLength(tab.blocks.length);
      for (let i = 0; i < tab.blocks.length; i += 1) {
        expect(back[i].id).toBe(tab.blocks[i].id);
        expect(back[i].type).toBe(tab.blocks[i].type);
        expect(back[i].indent).toBe(tab.blocks[i].indent);
        expect(back[i].checked).toBe(tab.blocks[i].checked);
        expect(back[i].meta).toEqual(tab.blocks[i].meta);
        expect(back[i].hubConfig).toEqual(tab.blocks[i].hubConfig);
      }
    }
  });
});
