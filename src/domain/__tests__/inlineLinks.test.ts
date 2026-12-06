import { describe, expect, it } from 'vitest';
import { SAMPLE_WORKSPACE } from '../../data/sampleWorkspace';
import {
  canCreateWikiSubNoteTitle,
  detectNewlyClosedWikiTitle,
  getInternalLinkSuggestions,
  parseInlineSegments,
  resolveInternalLink,
} from '../inlineLinks';
import type { DocTab } from '../../types/doc';

describe('inlineLinks', () => {
  it('parses web URLs, Markdown links, and internal note/heading anchors', () => {
    const text =
      'Check [Screwfix](https://www.screwfix.com), https://example.org/spec, [[Shed Clear-out & Shelving#Wall Prep & Shelving]], and [[#Today]].';
    const segs = parseInlineSegments(text);

    const externals = segs.filter((s) => s.kind === 'external-link');
    const internals = segs.filter((s) => s.kind === 'internal-link');

    expect(externals).toHaveLength(2);
    expect(externals[0].label).toBe('Screwfix');
    expect(externals[1].url).toBe('https://example.org/spec');

    expect(internals).toHaveLength(2);
    expect(
      resolveInternalLink(
        SAMPLE_WORKSPACE.tabs,
        'tab_root',
        internals[0].tabTitle,
        internals[0].headingText,
      ),
    ).toEqual({ tabId: 'tab_shed', blockId: 'blk_shed_2' });

    expect(
      resolveInternalLink(
        SAMPLE_WORKSPACE.tabs,
        'tab_root',
        internals[1].tabTitle,
        internals[1].headingText,
      ),
    ).toEqual({ tabId: 'tab_root', blockId: 'blk_root_h1' });
  });

  it('parses inline formatting without breaking snake_case or allowing javascript: links', () => {
    const segs = parseInlineSegments(
      'Use **bold**, *italic*, ***both***, ~~old~~, `npm test`, my_var_name, and [bad](javascript:alert(1)).',
    );
    expect(segs.some((s) => s.kind === 'bold' && s.text === 'bold')).toBe(true);
    expect(segs.some((s) => s.kind === 'italic' && s.text === 'italic')).toBe(true);
    expect(segs.some((s) => s.kind === 'bold-italic' && s.text === 'both')).toBe(true);
    expect(segs.some((s) => s.kind === 'strike' && s.text === 'old')).toBe(true);
    expect(segs.some((s) => s.kind === 'code' && s.text === 'npm test')).toBe(true);
    expect(segs.some((s) => s.kind === 'text' && s.text.includes('my_var_name'))).toBe(true);
    // Security invariant: javascript: links must never parse as clickable external links
    expect(segs.some((s) => s.kind === 'external-link')).toBe(false);
  });

  it('resolves shared note titles child-first and supports explicit Parent / Note disambiguation', () => {
    const tabs: DocTab[] = [
      {
        id: 'home',
        parentId: null,
        isRootDoc: true,
        title: 'Home',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-12-05',
        updatedAt: '2026-12-05',
        blocks: [],
      },
      {
        id: 'garden',
        parentId: 'home',
        title: 'Garden',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-12-05',
        updatedAt: '2026-12-05',
        blocks: [],
      },
      {
        id: 'garden_notes',
        parentId: 'garden',
        title: 'Notes',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-12-05',
        updatedAt: '2026-12-05',
        blocks: [],
      },
      {
        id: 'kitchen',
        parentId: 'home',
        title: 'Kitchen',
        order: 1,
        meta: { tags: [], links: [] },
        createdAt: '2026-12-05',
        updatedAt: '2026-12-05',
        blocks: [],
      },
      {
        id: 'kitchen_notes',
        parentId: 'kitchen',
        title: 'Notes',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-12-05',
        updatedAt: '2026-12-05',
        blocks: [],
      },
    ];

    // Inside Kitchen, [[Notes]] resolves to Kitchen's own child first
    expect(resolveInternalLink(tabs, 'kitchen', 'Notes', null)).toEqual({
      tabId: 'kitchen_notes',
      blockId: null,
    });

    // Inside Garden, [[Notes]] resolves to Garden's own child first
    expect(resolveInternalLink(tabs, 'garden', 'Notes', null)).toEqual({
      tabId: 'garden_notes',
      blockId: null,
    });

    // Explicit [[Garden / Notes]] from inside Kitchen jumps to Garden's Notes
    expect(resolveInternalLink(tabs, 'kitchen', 'Garden / Notes', null)).toEqual({
      tabId: 'garden_notes',
      blockId: null,
    });

    // Suggestions inside Kitchen disambiguate Garden's Notes while keeping local child short
    const suggestions = getInternalLinkSuggestions(tabs, 'kitchen', 'Notes');
    const kitchenSuggestion = suggestions.find((s) => s.key === 'tab-kitchen_notes');
    const gardenSuggestion = suggestions.find((s) => s.key === 'tab-garden_notes');
    expect(kitchenSuggestion?.insertText).toBe('[[Notes]]');
    expect(gardenSuggestion?.insertText).toBe('[[Garden / Notes]]');
  });

  it('allows creating a sub-note with a shared title in another branch while preventing duplicate direct children', () => {
    const tabs: DocTab[] = [
      {
        id: 'garden',
        parentId: null,
        title: 'Garden',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-12-05',
        updatedAt: '2026-12-05',
        blocks: [],
      },
      {
        id: 'garden_budget',
        parentId: 'garden',
        title: 'Budget',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-12-05',
        updatedAt: '2026-12-05',
        blocks: [],
      },
      {
        id: 'kitchen',
        parentId: null,
        title: 'Kitchen',
        order: 1,
        meta: { tags: [], links: [] },
        createdAt: '2026-12-05',
        updatedAt: '2026-12-05',
        blocks: [],
      },
    ];

    // Kitchen does not have a direct child named Budget yet -> allowed when scoped to Kitchen
    expect(canCreateWikiSubNoteTitle(tabs, 'Budget', 'kitchen')).toBe('Budget');
    // Garden already has a direct child named Budget -> blocked when scoped to Garden
    expect(canCreateWikiSubNoteTitle(tabs, 'budget', 'garden')).toBeNull();
    // Workspace-wide check (used for silent auto-create on `]]`) blocks existing titles
    expect(canCreateWikiSubNoteTitle(tabs, 'Budget')).toBeNull();
    // Rejects heading anchors and empty strings
    expect(canCreateWikiSubNoteTitle(tabs, 'Budget#Q1', 'kitchen')).toBeNull();
    expect(canCreateWikiSubNoteTitle(tabs, '   ', 'kitchen')).toBeNull();
  });

  it('detects newly closed [[Sub-note Title]] links only on single closing bracket insertion', () => {
    expect(detectNewlyClosedWikiTitle('Plan [[Winter Trip]', 'Plan [[Winter Trip]]')).toBe(
      'Winter Trip',
    );
    // Rejects heading anchors, empty links, and multi-character pastes
    expect(detectNewlyClosedWikiTitle('See [[#Today]', 'See [[#Today]]')).toBeNull();
    expect(detectNewlyClosedWikiTitle('Empty [[]', 'Empty [[]]')).toBeNull();
    expect(detectNewlyClosedWikiTitle('Plan ', 'Plan [[Winter Trip]]')).toBeNull();
  });
});
