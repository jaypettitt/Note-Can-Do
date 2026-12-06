import { describe, expect, it } from 'vitest';
import {
  TAB_COLOR_PRESETS,
  mixHexWithWhite,
  normalizeHexColor,
  pickNewTabColor,
  resolveTabColor,
} from '../tabColors';
import {
  ARCHIVE_TAB_ID,
  COMPLETED_TASKS_TAB_ID,
  archiveCompletedTasksInTab,
  archiveTabInWorkspace,
  collateAllTasks,
  countArchivableCompletedTasks,
  createDefaultTaskHubConfig,
  getTabDeletionSummary,
  getTasksForEmbeddedHub,
  moveTaskBlockBetweenTabs,
  reconstructTabVersions,
  recordTabEditHistory,
  reorderDocBlocks,
  reorderTabTree,
  restoreArchivedSection,
  restoreArchivedTaskBlock,
  restoreTabFromArchive,
  restoreTabToVersion,
  saveManualCheckpointOnTab,
  searchWorkspace,
} from '../taskEngine';
import type { DocBlock, DocTab } from '../../types/doc';

describe('reorderEngine & tabColors', () => {
  it('graduates a task cleanly from Quick Tasks into a target note', () => {
    const tabs: DocTab[] = [
      {
        id: 'q',
        parentId: null,
        title: 'Quick Tasks',
        order: 0,
        isQuickTab: true,
        meta: { tags: [], links: [] },
        createdAt: '2026-11-22',
        updatedAt: '2026-11-22',
        blocks: [{ id: 'b1', type: 'task', text: 'Research heat pump', indent: 0, checked: false }],
      },
      {
        id: 'home',
        parentId: null,
        title: 'Home',
        order: 1,
        meta: { tags: ['home'], links: [] },
        createdAt: '2026-11-22',
        updatedAt: '2026-11-22',
        blocks: [{ id: 'b2', type: 'paragraph', text: 'Notes', indent: 0 }],
      },
    ];

    const moved = moveTaskBlockBetweenTabs(tabs, 'q', 'b1', 'home');
    expect(moved[0].blocks.some((b) => b.id === 'b1')).toBe(false);
    expect(moved[1].blocks.some((b) => b.id === 'b1')).toBe(true);
  });

  it('reorders sibling notes, nests sub-notes, updates colour inheritance, and guards against cycles', () => {
    const tabs: DocTab[] = [
      {
        id: 'a',
        parentId: null,
        title: 'A',
        order: 0,
        meta: { tags: [], color: '#15803D', links: [] },
        createdAt: '2026-11-24',
        updatedAt: '2026-11-24',
        blocks: [],
      },
      {
        id: 'b',
        parentId: null,
        title: 'B',
        order: 1,
        collapsed: true,
        meta: { tags: [], color: '#2563EB', links: [] },
        createdAt: '2026-11-24',
        updatedAt: '2026-11-24',
        blocks: [],
      },
      {
        id: 'a1',
        parentId: 'a',
        title: 'A1',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-11-24',
        updatedAt: '2026-11-24',
        blocks: [],
      },
    ];

    const nested = reorderTabTree(tabs, 'a1', 'b', 'inside');
    expect(nested.find((t) => t.id === 'a1')?.parentId).toBe('b');
    expect(nested.find((t) => t.id === 'b')?.collapsed).toBe(false);
    expect(resolveTabColor(nested, 'a1')?.baseHex).toBe('#2563EB');

    const reordered = reorderTabTree(nested, 'b', 'a', 'before');
    const roots = reordered
      .filter((t) => t.parentId === null)
      .sort((x, y) => x.order - y.order)
      .map((t) => t.id);
    expect(roots).toEqual(['b', 'a']);

    // Cycle guard: dropping B inside its own child A1 is a no-op
    const cyclic = reorderTabTree(reordered, 'b', 'a1', 'inside');
    expect(cyclic.find((t) => t.id === 'b')?.parentId).toBeNull();
  });

  it('reorders task subtrees intact, nests subtasks, and prevents stealing target children', () => {
    const blocks: DocBlock[] = [
      { id: 't1', type: 'task', text: 'Parent 1', indent: 0, checked: false },
      { id: 't1a', type: 'task', text: 'Child 1a', indent: 1, checked: false },
      { id: 't2', type: 'task', text: 'Parent 2', indent: 0, checked: false },
      { id: 't2a', type: 'task', text: 'Child 2a', indent: 1, checked: false },
    ];

    const afterParent1 = reorderDocBlocks(blocks, 't2', 't1', 'after');
    expect(afterParent1.map((b) => `${b.id}:${b.indent}`)).toEqual([
      't1:0',
      't1a:1',
      't2:0',
      't2a:1',
    ]);

    const nestedInParent1 = reorderDocBlocks(blocks, 't2', 't1', 'inside');
    expect(nestedInParent1.map((b) => `${b.id}:${b.indent}`)).toEqual([
      't1:0',
      't1a:1',
      't2:1',
      't2a:2',
    ]);

    const unnested = reorderDocBlocks(blocks, 't1a', 't1', 'before');
    expect(unnested.map((b) => `${b.id}:${b.indent}`)).toEqual([
      't1a:0',
      't1:0',
      't2:0',
      't2a:1',
    ]);

    // Cycle guard: cannot drop Parent 1 inside its own Child 1a
    const selfDrop = reorderDocBlocks(blocks, 't1', 't1a', 'inside');
    expect(selfDrop.map((b) => b.id)).toEqual(['t1', 't1a', 't2', 't2a']);
  });

  it('cascades note colours into progressively lighter shades unless overridden', () => {
    const tabs: DocTab[] = [
      {
        id: 'parent',
        parentId: null,
        title: 'Workshop',
        order: 0,
        meta: { tags: [], color: '#15803D', links: [] },
        createdAt: '2026-11-24',
        updatedAt: '2026-11-24',
        blocks: [],
      },
      {
        id: 'child',
        parentId: 'parent',
        title: 'Shed',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-11-24',
        updatedAt: '2026-11-24',
        blocks: [],
      },
      {
        id: 'grandchild',
        parentId: 'child',
        title: 'Shelving',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-11-24',
        updatedAt: '2026-11-24',
        blocks: [],
      },
      {
        id: 'override',
        parentId: 'parent',
        title: 'Custom Accent Sub-note',
        order: 1,
        meta: { tags: [], color: '#BE123C', links: [] },
        createdAt: '2026-11-24',
        updatedAt: '2026-11-24',
        blocks: [],
      },
    ];

    const parentCol = resolveTabColor(tabs, 'parent')!;
    const childCol = resolveTabColor(tabs, 'child')!;
    const grandCol = resolveTabColor(tabs, 'grandchild')!;
    const overrideCol = resolveTabColor(tabs, 'override')!;

    expect(parentCol.isInherited).toBe(false);
    expect(parentCol.barHex).toBe('#15803D');
    expect(childCol.isInherited).toBe(true);
    expect(childCol.depthOffset).toBe(1);
    expect(childCol.barHex).not.toBe(parentCol.barHex);
    expect(grandCol.depthOffset).toBe(2);
    expect(grandCol.barHex).not.toBe(childCol.barHex);
    expect(overrideCol.isInherited).toBe(false);
    expect(overrideCol.barHex).toBe('#BE123C');

    expect(normalizeHexColor('2563eb')).toBe('#2563EB');
    expect(normalizeHexColor('not-a-hex')).toBeUndefined();
    expect(mixHexWithWhite('#000000', 1)).toBe('#FFFFFF');
    expect(mixHexWithWhite('#2563EB', 0)).toBe('#2563EB');
  });

  it('picks an unused palette colour under uncoloured Home and leaves coloured sub-notes to inherit', () => {
    const tabs: DocTab[] = [
      {
        id: 'home',
        parentId: null,
        isRootDoc: true,
        title: 'Home',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-11-25',
        updatedAt: '2026-11-25',
        blocks: [],
      },
      {
        id: 'garden',
        parentId: 'home',
        title: 'Garden',
        order: 1,
        meta: { tags: [], links: [], color: TAB_COLOR_PRESETS[0].hex },
        createdAt: '2026-11-25',
        updatedAt: '2026-11-25',
        blocks: [],
      },
    ];

    expect(pickNewTabColor(tabs, 'garden')).toBeUndefined();

    const picked = pickNewTabColor(tabs, 'home', () => 0);
    expect(picked).toBeDefined();
    expect(picked).not.toBe(TAB_COLOR_PRESETS[0].hex);
    expect(TAB_COLOR_PRESETS.some((p) => p.hex === picked)).toBe(true);
  });
});

describe('archiveEngine, versionHistory & searchEngine', () => {
  it('archives and restores notes while hiding archived tasks from active hubs', () => {
    const tabs: DocTab[] = [
      {
        id: 'home',
        parentId: null,
        isRootDoc: true,
        title: 'Home',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-11-25',
        updatedAt: '2026-11-25',
        blocks: [],
      },
      {
        id: 'garden',
        parentId: 'home',
        title: 'Garden',
        order: 1,
        meta: { tags: ['outdoors'], links: [] },
        createdAt: '2026-11-25',
        updatedAt: '2026-11-25',
        blocks: [{ id: 't1', type: 'task', text: 'Buy mulch', indent: 0, checked: false }],
      },
      {
        id: 'shed',
        parentId: 'garden',
        title: 'Shed',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-11-25',
        updatedAt: '2026-11-25',
        blocks: [{ id: 't2', type: 'task', text: 'Oil hinges', indent: 0, checked: false }],
      },
    ];

    const summary = getTabDeletionSummary(tabs, 'garden');
    expect(summary).toBeTruthy();
    expect(summary?.subTabCount).toBe(1);
    expect(summary?.subTabTitles).toEqual(['Shed']);
    expect(summary?.taskCount).toBe(2);

    const archived = archiveTabInWorkspace(tabs, 'garden', '2026-11-25');
    expect(archived.find((t) => t.id === 'garden')?.parentId).toBe(ARCHIVE_TAB_ID);
    const activeHubTasks = getTasksForEmbeddedHub(
      archived,
      collateAllTasks(archived),
      'home',
      createDefaultTaskHubConfig({ scope: 'workspace' }),
    );
    expect(activeHubTasks).toHaveLength(0);

    const restored = restoreTabFromArchive(archived, 'garden', '2026-11-25');
    expect(restored.find((t) => t.id === 'garden')?.parentId).toBe('home');
    const restoredHubTasks = getTasksForEmbeddedHub(
      restored,
      collateAllTasks(restored),
      'home',
      createDefaultTaskHubConfig({ scope: 'workspace' }),
    );
    expect(restoredHubTasks).toHaveLength(2);
  });

  it('remembers original parent on archive and falls back to Home if the parent was deleted', () => {
    const tabs: DocTab[] = [
      {
        id: 'home',
        parentId: null,
        isRootDoc: true,
        title: 'Home',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-11-25',
        updatedAt: '2026-11-25',
        blocks: [{ id: 'p0', type: 'paragraph', text: '', indent: 0 }],
      },
      {
        id: 'garden',
        parentId: 'home',
        title: 'Garden',
        order: 1,
        meta: { tags: [], links: [] },
        createdAt: '2026-11-25',
        updatedAt: '2026-11-25',
        blocks: [{ id: 'p1', type: 'paragraph', text: '', indent: 0 }],
      },
      {
        id: 'shed',
        parentId: 'garden',
        title: 'Shed',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-11-25',
        updatedAt: '2026-11-25',
        blocks: [{ id: 't1', type: 'task', text: 'Oil hinges', indent: 0, checked: true }],
      },
    ];

    const archived = archiveTabInWorkspace(
      tabs,
      'shed',
      '2026-12-04',
      '2026-12-04T09:00:00.000Z',
    );
    const archivedShed = archived.find((t) => t.id === 'shed')!;
    expect(archivedShed.parentId).toBe(ARCHIVE_TAB_ID);
    expect(archivedShed.meta.archivedFromParentId).toBe('garden');
    expect(archivedShed.meta.archivedFromPath).toBe('Home → Garden');
    expect(archivedShed.meta.archivedAt).toBe('2026-12-04T09:00:00.000Z');

    const restoredToGarden = restoreTabFromArchive(archived, 'shed', '2026-12-04');
    const shedBack = restoredToGarden.find((t) => t.id === 'shed')!;
    expect(shedBack.parentId).toBe('garden');
    expect(shedBack.meta.archivedAt).toBeUndefined();
    expect(shedBack.meta.archivedFromParentId).toBeUndefined();

    const withoutGarden = archived.filter((t) => t.id !== 'garden');
    const restoredFallback = restoreTabFromArchive(withoutGarden, 'shed', '2026-12-04');
    expect(restoredFallback.find((t) => t.id === 'shed')?.parentId).toBe('home');
  });

  it('archives completed non-repeating tasks, creates a checkpoint, and restores sections or single tasks', () => {
    const tabs: DocTab[] = [
      {
        id: 'home',
        parentId: null,
        isRootDoc: true,
        title: 'Home',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-11-25',
        updatedAt: '2026-11-25',
        blocks: [
          { id: 'done1', type: 'task', text: 'Done parent', indent: 0, checked: true },
          { id: 'done1a', type: 'task', text: 'Done child', indent: 1, checked: true },
          { id: 'open1', type: 'task', text: 'Still open', indent: 0, checked: false },
          {
            id: 'rep1',
            type: 'task',
            text: 'Water plants',
            indent: 0,
            checked: true,
            meta: {
              tags: [],
              links: [],
              repeat: { kind: 'weekly' },
              nextEligibleDate: '2026-12-02',
            },
          },
        ],
      },
    ];

    expect(countArchivableCompletedTasks(tabs[0].blocks, '2026-11-25')).toBe(2);
    const { tabs: nextTabs, archivedCount } = archiveCompletedTasksInTab(
      tabs,
      'home',
      '2026-11-25',
      '2026-11-25T10:00:00.000Z',
    );
    expect(archivedCount).toBe(2);
    expect(nextTabs.find((t) => t.id === 'home')?.blocks.map((b) => b.id)).toEqual([
      'open1',
      'rep1',
    ]);
    expect(nextTabs.find((t) => t.id === 'home')?.meta.history).toHaveLength(1);

    const completedTab = nextTabs.find((t) => t.id === COMPLETED_TASKS_TAB_ID)!;
    expect(completedTab.parentId).toBe(ARCHIVE_TAB_ID);
    const heading = completedTab.blocks.find(
      (b) => b.type === 'heading2' && b.text === 'Home · 2026-11-25',
    )!;
    expect(heading).toBeDefined();

    // Restore entire section and prune empty heading
    const batchRestored = restoreArchivedSection(
      nextTabs,
      COMPLETED_TASKS_TAB_ID,
      heading.id,
      '2026-11-25',
    );
    expect(batchRestored.restoredCount).toBe(2);
    expect(batchRestored.destinationTitle).toBe('Home');
    expect(batchRestored.tabs.find((t) => t.id === 'home')?.blocks.map((b) => b.id)).toEqual([
      'open1',
      'rep1',
      'done1',
      'done1a',
    ]);
    expect(
      batchRestored.tabs
        .find((t) => t.id === COMPLETED_TASKS_TAB_ID)
        ?.blocks.some((b) => b.id === heading.id),
    ).toBe(false);

    // Also verify single-task restore leaves sibling archived tasks intact
    const twoDone: DocTab[] = [
      {
        id: 'home',
        parentId: null,
        isRootDoc: true,
        title: 'Home',
        order: 0,
        meta: { tags: [], links: [] },
        createdAt: '2026-12-04',
        updatedAt: '2026-12-04',
        blocks: [
          { id: 'a', type: 'task', text: 'Task A', indent: 0, checked: true },
          { id: 'b', type: 'task', text: 'Task B', indent: 0, checked: true },
        ],
      },
    ];
    const archivedTwo = archiveCompletedTasksInTab(twoDone, 'home', '2026-12-04');
    const single = restoreArchivedTaskBlock(
      archivedTwo.tabs,
      COMPLETED_TASKS_TAB_ID,
      'a',
      '2026-12-04',
    );
    expect(single.restoredCount).toBe(1);
    expect(single.tabs.find((t) => t.id === 'home')?.blocks.some((b) => b.id === 'a')).toBe(true);
    const remaining = single.tabs.find((t) => t.id === COMPLETED_TASKS_TAB_ID)!;
    expect(remaining.blocks.some((b) => b.id === 'a')).toBe(false);
    expect(remaining.blocks.some((b) => b.id === 'b')).toBe(true);
  });

  it('reconstructs reverse-delta version history accurately and keeps restores reversible', () => {
    let note: DocTab = {
      id: 'note_1',
      parentId: null,
      title: 'Draft v1',
      order: 0,
      meta: { tags: [], links: [] },
      createdAt: '2026-12-04',
      updatedAt: '2026-12-04',
      blocks: [
        { id: 'b1', type: 'paragraph', text: 'Original paragraph', indent: 0 },
        { id: 'b2', type: 'task', text: 'Original task', indent: 0, checked: false },
      ],
    };

    const blocksV2: DocBlock[] = [
      { id: 'b1', type: 'paragraph', text: 'Edited once', indent: 0 },
      { id: 'b2', type: 'task', text: 'Original task', indent: 0, checked: false },
    ];
    note = {
      ...note,
      blocks: blocksV2,
      meta: {
        ...note.meta,
        history: recordTabEditHistory(note, note.title, blocksV2, {
          nowIso: '2026-12-04T10:00:00.000Z',
        }),
      },
    };

    // Continuous typing within 15-min window modifies title and b2; v1 anchor must stay lossless
    const blocksV2b: DocBlock[] = [
      { id: 'b1', type: 'paragraph', text: 'Edited twice', indent: 0 },
      { id: 'b2', type: 'task', text: 'Renamed task', indent: 0, checked: true },
      { id: 'b3', type: 'paragraph', text: 'Added third block', indent: 0 },
    ];
    note = {
      ...note,
      title: 'Draft v2',
      blocks: blocksV2b,
      meta: {
        ...note.meta,
        history: recordTabEditHistory(note, 'Draft v2', blocksV2b, {
          nowIso: '2026-12-04T10:01:00.000Z',
        }),
      },
    };

    note = saveManualCheckpointOnTab(
      note,
      'Before rewrite',
      '2026-12-04T10:05:00.000Z',
    );
    const blocksV3: DocBlock[] = [
      { id: 'b1', type: 'paragraph', text: 'Completely rewritten', indent: 0 },
    ];
    note = {
      ...note,
      title: 'Draft v3',
      blocks: blocksV3,
      meta: {
        ...note.meta,
        history: recordTabEditHistory(note, 'Draft v3', blocksV3, {
          nowIso: '2026-12-04T10:25:00.000Z',
        }),
      },
    };

    const versions = reconstructTabVersions(note);
    expect(versions).toHaveLength(3);
    const v1 = versions[versions.length - 1];
    expect(v1.title).toBe('Draft v1');
    expect(v1.blocks.map((b) => b.text)).toEqual(['Original paragraph', 'Original task']);

    const restored = restoreTabToVersion(note, v1.entry.id, '2026-12-04T10:30:00.000Z');
    expect(restored.title).toBe('Draft v1');
    expect(restored.blocks.map((b) => b.text)).toEqual(['Original paragraph', 'Original task']);

    const afterRestoreVersions = reconstructTabVersions(restored);
    expect(afterRestoreVersions[0].title).toBe('Draft v3');
    expect(afterRestoreVersions[0].blocks.map((b) => b.text)).toEqual(['Completely rewritten']);
  });

  it('searches active notes by text and #tag while excluding Archive by default', () => {
    let tabs: DocTab[] = [
      {
        id: 'home',
        parentId: null,
        isRootDoc: true,
        title: 'Home',
        order: 0,
        meta: { tags: ['planning'], links: [] },
        createdAt: '2026-12-04',
        updatedAt: '2026-12-04',
        blocks: [
          { id: 'h1', type: 'heading2', text: 'Weekly Priorities', indent: 0 },
          {
            id: 't1',
            type: 'task',
            text: 'Renew passport',
            indent: 0,
            checked: false,
            meta: { tags: ['travel'], links: [] },
          },
        ],
      },
      {
        id: 'old_trip',
        parentId: 'home',
        title: 'Old Trip',
        order: 1,
        meta: { tags: ['travel'], links: [] },
        createdAt: '2026-12-04',
        updatedAt: '2026-12-04',
        blocks: [{ id: 't2', type: 'task', text: 'Passport photos', indent: 0, checked: true }],
      },
    ];
    tabs = archiveTabInWorkspace(tabs, 'old_trip', '2026-12-04');

    const activeOnly = searchWorkspace(tabs, 'passport', { includeArchive: false });
    expect(activeOnly.results).toHaveLength(1);
    expect(activeOnly.results[0].blockId).toBe('t1');
    expect(activeOnly.archivedMatchCount).toBe(1);

    const withArchive = searchWorkspace(tabs, 'passport', { includeArchive: true });
    expect(withArchive.results).toHaveLength(2);
    expect(withArchive.results.some((r) => r.tabId === 'old_trip' && r.isArchived)).toBe(true);

    const tagSearch = searchWorkspace(tabs, '#travel', { includeArchive: false });
    expect(tagSearch.results).toHaveLength(1);
    expect(tagSearch.results[0].blockId).toBe('t1');
    expect(tagSearch.archivedMatchCount).toBe(1);
  });
});
