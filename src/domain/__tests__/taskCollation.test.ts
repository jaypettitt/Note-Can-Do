import { describe, expect, it } from 'vitest';
import { SAMPLE_WORKSPACE } from '../../data/sampleWorkspace';
import { generateStressWorkspace } from '../../data/stressWorkspace';
import {
  collateAllTasks,
  countTagUsages,
  createDefaultTaskHubConfig,
  deleteTagFromWorkspace,
  getInheritedTagsForBlock,
  getTasksForEmbeddedHub,
  renameTagInWorkspace,
} from '../taskEngine';
import type { DocTab } from '../../types/doc';

describe('taskCollation & tag management', () => {
  it('inherits tags across H1 -> H2 -> H3 outline boundaries accurately', () => {
    const tab: DocTab = {
      id: 't1',
      parentId: null,
      title: 'Garden',
      order: 0,
      meta: { tags: ['home'], links: [] },
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
      blocks: [
        { id: 'h1', type: 'heading1', text: 'Spring', indent: 0, meta: { tags: ['spring'], links: [] } },
        { id: 'h2a', type: 'heading2', text: 'Timber Run', indent: 0, meta: { tags: ['town'], links: [] } },
        { id: 'taskA', type: 'task', text: 'Buy cedar', indent: 0, checked: false },
        { id: 'h2b', type: 'heading2', text: 'Planting', indent: 0, meta: { tags: ['soil'], links: [] } },
        { id: 'taskB', type: 'task', text: 'Sow peas', indent: 0, checked: false },
      ],
    };

    const tagsA = getInheritedTagsForBlock([tab], tab, 2).map((t) => t.tag);
    const tagsB = getInheritedTagsForBlock([tab], tab, 4).map((t) => t.tag);

    expect(tagsA).toEqual(['home', 'spring', 'town']);
    expect(tagsB).toEqual(['home', 'spring', 'soil']);
  });

  it('boosts salience for tasks that bridge across multiple notes via tags', () => {
    const tabs: DocTab[] = [
      {
        id: 'tab_shed',
        parentId: null,
        title: 'Shed',
        order: 0,
        meta: { tags: ['shed'], links: [] },
        createdAt: '2026-11-01',
        updatedAt: '2026-11-01',
        blocks: [
          { id: 's1', type: 'task', text: 'Sweep shed floor', indent: 0, checked: false },
        ],
      },
      {
        id: 'tab_garden',
        parentId: null,
        title: 'Garden',
        order: 1,
        meta: { tags: ['garden'], links: [] },
        createdAt: '2026-11-01',
        updatedAt: '2026-11-01',
        blocks: [
          {
            id: 'g1',
            type: 'task',
            text: 'Buy cedar timber & brackets',
            indent: 0,
            checked: false,
            meta: { tags: ['shed'], links: [] },
          },
        ],
      },
    ];

    const collated = collateAllTasks(tabs);
    const ordinary = collated.find((t) => t.blockId === 's1')!;
    const bridging = collated.find((t) => t.blockId === 'g1')!;

    expect(ordinary.bridgedTabs).toHaveLength(0);
    expect(bridging.bridgedTabs).toHaveLength(1);
    expect(bridging.bridgedTabs[0].tabId).toBe('tab_shed');
    expect(bridging.salienceWeight).toBeGreaterThan(ordinary.salienceWeight);
  });

  it('scopes embedded Task Hubs by children, branch, and cross-note bridges', () => {
    const all = collateAllTasks(SAMPLE_WORKSPACE.tabs);

    // Root Home doc with scope: 'children' excludes Home's own Today tasks
    const rootChildren = getTasksForEmbeddedHub(
      SAMPLE_WORKSPACE.tabs,
      all,
      'tab_root',
      createDefaultTaskHubConfig({ scope: 'children', includeBridged: false }),
    );
    expect(rootChildren.length).toBeGreaterThan(0);
    expect(rootChildren.some((t) => t.tabId === 'tab_root')).toBe(false);

    // Shed note with scope: 'branch' + includeBridged pulls Shed's own open leaves + bridged Garden timber task
    const shedBranch = getTasksForEmbeddedHub(
      SAMPLE_WORKSPACE.tabs,
      all,
      'tab_shed',
      createDefaultTaskHubConfig({ scope: 'branch', includeBridged: true }),
    );
    expect(shedBranch.some((t) => t.tabId === 'tab_shed')).toBe(true);
    expect(shedBranch.some((t) => t.blockId === 'blk_gar_twobirds')).toBe(true);
    expect(shedBranch.some((t) => t.tabId === 'tab_proposals')).toBe(false);
  });

  it('renames and merges tags across notes, blocks, and Task Hub filters with deduplication', () => {
    const workspace = {
      version: 2 as const,
      tags: ['laptop', 'on-line', 'home'],
      tabs: [
        {
          id: 't1',
          parentId: null,
          title: 'Admin',
          order: 0,
          meta: { tags: ['laptop', 'home'], links: [] },
          createdAt: '2026-11-25',
          updatedAt: '2026-11-25',
          blocks: [
            {
              id: 'b1',
              type: 'task' as const,
              text: 'Pay bills',
              indent: 0,
              checked: false,
              meta: { tags: ['laptop', 'on-line'], links: [] },
            },
            {
              id: 'hub1',
              type: 'task-hub' as const,
              text: 'Portable tasks',
              indent: 0,
              hubConfig: createDefaultTaskHubConfig({ tags: ['laptop'] }),
            },
          ],
        },
      ],
    };

    expect(countTagUsages(workspace.tabs, 'laptop')).toEqual({
      tabs: 1,
      blocks: 1,
      hubs: 1,
      total: 3,
    });

    const merged = renameTagInWorkspace(workspace, 'laptop', 'on-line');
    expect(merged.tags).toEqual(['on-line', 'home']);
    expect(merged.tabs[0].meta.tags).toEqual(['on-line', 'home']);
    expect(merged.tabs[0].blocks[0].meta?.tags).toEqual(['on-line']);
    expect(merged.tabs[0].blocks[1].hubConfig?.tags).toEqual(['on-line']);
    expect(countTagUsages(merged.tabs, 'laptop').total).toBe(0);
  });

  it('deletes a tag cleanly from vocabulary, notes, blocks, and Task Hubs', () => {
    const workspace = {
      version: 2 as const,
      tags: ['old-tag', 'keep'],
      tabs: [
        {
          id: 't1',
          parentId: null,
          title: 'Admin',
          order: 0,
          meta: { tags: ['old-tag', 'keep'], links: [] },
          createdAt: '2026-11-25',
          updatedAt: '2026-11-25',
          blocks: [
            {
              id: 'b1',
              type: 'task' as const,
              text: 'Check mail',
              indent: 0,
              checked: false,
              meta: { tags: ['old-tag'], links: [] },
            },
            {
              id: 'hub1',
              type: 'task-hub' as const,
              text: 'Filtered',
              indent: 0,
              hubConfig: createDefaultTaskHubConfig({ tags: ['old-tag', 'keep'] }),
            },
          ],
        },
      ],
    };

    const cleaned = deleteTagFromWorkspace(workspace, 'old-tag', '2026-11-25');
    expect(cleaned.tags).toEqual(['keep']);
    expect(cleaned.tabs[0].meta.tags).toEqual(['keep']);
    expect(cleaned.tabs[0].blocks[0].meta?.tags).toEqual([]);
    expect(cleaned.tabs[0].blocks[1].hubConfig?.tags).toEqual(['keep']);
  });

  it('builds valid medium and heavy stress-test workspaces', () => {
    const medium = generateStressWorkspace('medium');
    const heavy = generateStressWorkspace('heavy');

    const mediumTasks = collateAllTasks(medium.tabs);
    const heavyTasks = collateAllTasks(heavy.tabs);

    expect(medium.tags).toHaveLength(35);
    expect(medium.tabs.length).toBeGreaterThanOrEqual(16);
    expect(mediumTasks.length).toBeGreaterThanOrEqual(60);

    expect(heavy.tags.length).toBeGreaterThanOrEqual(75);
    expect(heavy.tabs.length).toBeGreaterThanOrEqual(40);
    expect(heavyTasks.length).toBeGreaterThanOrEqual(200);
  });
});
