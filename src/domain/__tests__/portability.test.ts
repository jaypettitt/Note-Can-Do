import { describe, expect, it } from 'vitest';
import { SAMPLE_WORKSPACE } from '../../data/sampleWorkspace';
import {
  exportTabToMarkdown,
  exportWorkspaceToMarkdown,
  importMarkdownAsTab,
} from '../portability';
import type { DocTab } from '../../types/doc';

describe('portability (Markdown round-trip)', () => {
  it('round-trips YAML frontmatter, headings, checklists, tags, colour, and due dates', () => {
    const original: DocTab = {
      id: 'tab_rt',
      parentId: null,
      title: 'Workshop Plan',
      order: 0,
      meta: { tags: ['home', 'diy'], color: '#15803D', links: [] },
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
      blocks: [
        { id: 'b1', type: 'heading2', text: 'Materials', indent: 0, meta: { tags: ['town'], links: [] } },
        {
          id: 'b2',
          type: 'task',
          text: 'Order brackets',
          indent: 0,
          checked: false,
          meta: { tags: ['hardware'], dueDate: '2026-12-05', links: [] },
        },
        {
          id: 'b3',
          type: 'task',
          text: 'Verify screw length',
          indent: 1,
          checked: true,
          meta: { tags: [], links: [] },
        },
      ],
    };

    const md = exportTabToMarkdown(original);
    const imported = importMarkdownAsTab(md, 'fallback.md', 0);

    expect(imported.title).toBe('Workshop Plan');
    expect(imported.meta.tags).toEqual(['home', 'diy']);
    expect(imported.meta.color).toBe('#15803D');
    expect(imported.blocks).toHaveLength(3);
    expect(imported.blocks[0].type).toBe('heading2');
    expect(imported.blocks[0].meta?.tags).toEqual(['town']);
    expect(imported.blocks[1].type).toBe('task');
    expect(imported.blocks[1].checked).toBe(false);
    expect(imported.blocks[1].meta?.tags).toEqual(['hardware']);
    expect(imported.blocks[1].meta?.dueDate).toBe('2026-12-05');
    expect(imported.blocks[2].indent).toBe(1);
    expect(imported.blocks[2].checked).toBe(true);
  });

  it('round-trips embedded task-hub blocks', () => {
    const rootTab = SAMPLE_WORKSPACE.tabs[0];
    const md = exportTabToMarkdown(rootTab);
    const reimported = importMarkdownAsTab(md, 'home.md', 0);
    const hubBlock = reimported.blocks.find((b) => b.type === 'task-hub');

    expect(hubBlock).toBeDefined();
    expect(hubBlock?.hubConfig?.scope).toBe('children');
    expect(hubBlock?.hubConfig?.includeBridged).toBe(false);
  });

  it('round-trips quotes, numbered lists, dividers, and fenced code blocks', () => {
    const richTab: DocTab = {
      id: 'tab_md_rich',
      parentId: null,
      title: 'Markdown Notes',
      order: 0,
      meta: { tags: [], links: [] },
      createdAt: '2026-11-24',
      updatedAt: '2026-11-24',
      blocks: [
        { id: 'q1', type: 'quote', text: 'Keep the tool calm and **clear**.', indent: 0 },
        { id: 'n1', type: 'numbered', text: 'First step', indent: 0 },
        { id: 'n2', type: 'numbered', text: 'Second step', indent: 0 },
        { id: 'd1', type: 'divider', text: '', indent: 0 },
        { id: 'c1', type: 'code', text: 'const x = 1;\nconsole.log(x);', indent: 0 },
      ],
    };

    const md = exportTabToMarkdown(richTab);
    const reimported = importMarkdownAsTab(md, 'md.md', 0);

    expect(reimported.blocks).toHaveLength(5);
    expect(reimported.blocks[0].type).toBe('quote');
    expect(reimported.blocks[0].text).toBe('Keep the tool calm and **clear**.');
    expect(reimported.blocks[1].type).toBe('numbered');
    expect(reimported.blocks[2].type).toBe('numbered');
    expect(reimported.blocks[3].type).toBe('divider');
    expect(reimported.blocks[4].type).toBe('code');
    expect(reimported.blocks[4].text).toBe('const x = 1;\nconsole.log(x);');
  });

  it('exports the full workspace in parent-before-child tree order with parent frontmatter', () => {
    const md = exportWorkspaceToMarkdown(SAMPLE_WORKSPACE);
    const homeIdx = md.indexOf('title: "Home"');
    const shedIdx = md.indexOf('title: "Shed Clear-out & Shelving"');

    expect(homeIdx).toBeGreaterThanOrEqual(0);
    expect(shedIdx).toBeGreaterThan(homeIdx);
    expect(md).toContain('parent: "Home"');
  });
});
