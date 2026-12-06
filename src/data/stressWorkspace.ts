import { TAB_COLOR_PRESETS } from '../domain/tabColors';
import { createDefaultTaskHubConfig } from '../domain/taskEngine';
import type { DocBlock, DocTab, WorkspaceData } from '../types/doc';

const BASE_TAGS = [
  'home',
  'work',
  'out-and-about',
  'at-desk',
  'phone-call',
  'quick-win',
  'waiting-on',
  'deep-focus',
  'weekend',
  'evening',
  'errands',
  'hardware',
  'garden',
  'shed',
  'kitchen',
  'electrical',
  'plumbing',
  'painting',
  'recycling',
  'timber-yard',
  'website',
  'proposals',
  'invoicing',
  'accounting',
  'tax-prep',
  'marketing',
  'case-studies',
  'client-a',
  'client-b',
  'client-c',
  'research',
  'writing',
  'reading',
  'podcast',
  'video',
  'newsletter',
  'open-source',
  'backups',
  'security',
  'hosting',
  'domain',
  'design',
  'accessibility',
  'testing',
  'mobile',
  'bike',
  'running',
  'physio',
  'dentist',
  'gp-clinic',
  'groceries',
  'post-office',
  'library',
  'town-centre',
  'charity-shop',
  'family',
  'holidays',
  'camping',
  'packing',
  'car-service',
  'insurance',
  'utilities',
  'energy',
  'solar',
  'compost',
  'seeds',
  'pruning',
  'tool-care',
  'woodworking',
  'storage',
  'declutter',
  'photos',
  'music',
  'guitar',
  'cooking',
  'sourdough',
  'community',
  'volunteering',
];

const INITIATIVE_SEEDS = [
  { title: 'Home Workshop & Repairs', tag: 'home', subs: ['Shed Shelving', 'Kitchen Lighting', 'Tool Maintenance', 'Loft Declutter', 'Energy & Insulation'] },
  { title: 'Garden & Allotment', tag: 'garden', subs: ['Raised Beds', 'Compost Bay', 'Spring Seedlings', 'Fruit Tree Pruning', 'Rainwater Capture'] },
  { title: 'Independent Consultancy', tag: 'work', subs: ['Website Refresh', 'Proposal Templates', 'Client A Audit', 'Client B Migration', 'Quarterly Tax & Accounts'] },
  { title: 'Open-Source Side Projects', tag: 'open-source', subs: ['Draftline Prototype', 'Markdown Utilities', 'Accessibility Audit', 'Self-Host Setup', 'Backup Scripts'] },
  { title: 'Health & Outdoors', tag: 'weekend', subs: ['Bike Commuter Tune-up', 'Autumn Camping Trip', 'Physio & Mobility', 'Local Trail Notes'] },
  { title: 'Admin & Errands', tag: 'errands', subs: ['Car & Insurance', 'Town Centre Loop', 'Family & Holidays', 'Library & Reading'] },
  { title: 'Community & Learning', tag: 'community', subs: ['Repair Cafe Volunteering', 'Woodworking Course', 'Local Tool Library'] },
  { title: 'Creative Notes', tag: 'writing', subs: ['Long-Form Essays', 'Recipe Log', 'Photo Archive'] },
];

const SECTION_NAMES = [
  'Immediate Next Steps',
  'Materials & Prep',
  'Follow-ups & Questions',
  'Notes & Reference',
  'Wrap-up Checklist',
];

const ACTION_VERBS = [
  'Check quotes for',
  'Draft notes on',
  'Measure and confirm',
  'Pick up supplies for',
  'Review checklist for',
  'Email contact regarding',
  'Clean up archive for',
  'Test workflow for',
  'Compare options for',
  'Schedule time for',
];

/**
 * Generates a deterministic synthetic workspace rooted under `Home` for scale testing.
 * - 'medium': ~20 tabs (3 levels deep), ~35 tags, ~80 tasks
 * - 'heavy':  ~40 tabs (4 levels deep), ~78 tags, ~240 tasks
 */
export function generateStressWorkspace(
  scale: 'medium' | 'heavy',
): WorkspaceData {
  const isHeavy = scale === 'heavy';
  const tagCount = isHeavy ? BASE_TAGS.length : 35;
  const tagPool = BASE_TAGS.slice(0, tagCount);
  const initiativeLimit = isHeavy ? INITIATIVE_SEEDS.length : 4;
  const subsPerInitiative = isHeavy ? 4 : 3;

  const tabs: DocTab[] = [
    {
      id: 'stab_home_root',
      parentId: null,
      title: 'Home',
      order: 0,
      collapsed: false,
      isRootDoc: true,
      meta: { tags: [], links: [] },
      createdAt: '2026-11-01',
      updatedAt: '2026-11-23',
      blocks: [
        {
          id: 'sblk_root_h',
          type: 'heading2',
          text: 'Today',
          indent: 0,
          meta: { tags: [], links: [] },
        },
        {
          id: 'sblk_q_1',
          type: 'task',
          text: 'Post return parcel before 4pm',
          indent: 0,
          checked: false,
          meta: { tags: ['out-and-about', 'post-office'], links: [] },
        },
        {
          id: 'sblk_q_2',
          type: 'task',
          text: 'Put recycling & garden waste bins out',
          indent: 0,
          checked: false,
          meta: { tags: ['home'], repeat: { kind: 'weekly' }, links: [] },
        },
        {
          id: 'sblk_q_3',
          type: 'task',
          text: 'Book dental check-up call',
          indent: 0,
          checked: false,
          meta: { tags: ['phone-call', 'dentist'], links: [] },
        },
        {
          id: 'sblk_q_4',
          type: 'task',
          text: 'Water greenhouse seedlings',
          indent: 0,
          checked: false,
          meta: {
            tags: ['garden'],
            repeat: { kind: 'every_n_days', intervalDays: 3 },
            links: [],
          },
        },
        {
          id: 'sblk_root_hub',
          type: 'task-hub',
          text: 'Top Priorities Across All Initiatives',
          indent: 0,
          hubConfig: createDefaultTaskHubConfig({
            scope: 'children',
            includeBridged: false,
            limit: 8,
          }),
        },
      ],
    },
  ];
  let blockSeq = 0;
  let tagCursor = 0;

  const nextTag = () => {
    const tag = tagPool[tagCursor % tagPool.length];
    tagCursor += 1;
    return tag;
  };

  const makeBlocks = (
    tabLabel: string,
    tabIndex: number,
    sectionsCount: number,
    tasksPerSection: number,
    includeEmbeddedHub = false,
  ): DocBlock[] => {
    const blocks: DocBlock[] = [
      {
        id: `sblk_${++blockSeq}`,
        type: 'paragraph',
        text: `Working notes for ${tabLabel}. Generated deterministically to stress-test headings, cascading tags, and scoped Task Hubs at ${scale} scale.`,
        indent: 0,
      },
    ];

    if (includeEmbeddedHub) {
      blocks.push({
        id: `sblk_${++blockSeq}`,
        type: 'task-hub',
        text: `${tabLabel} — Next Steps`,
        indent: 0,
        hubConfig: createDefaultTaskHubConfig({
          scope: 'branch',
          includeBridged: true,
          limit: 8,
        }),
      });
    }

    for (let s = 0; s < sectionsCount; s += 1) {
      const sectionTag = tagPool[(tabIndex * 5 + s * 3) % tagPool.length];
      const extraSectionTag =
        isHeavy && s % 2 === 0
          ? tagPool[(tabIndex * 7 + s * 5 + 11) % tagPool.length]
          : null;

      blocks.push({
        id: `sblk_${++blockSeq}`,
        type: s % 3 === 2 ? 'heading3' : 'heading2',
        text: `${SECTION_NAMES[s % SECTION_NAMES.length]} — ${tabLabel.split(' ')[0]}`,
        indent: 0,
        meta: {
          tags:
            extraSectionTag && extraSectionTag !== sectionTag
              ? [sectionTag, extraSectionTag]
              : [sectionTag],
          links: [],
        },
      });

      for (let t = 0; t < tasksPerSection; t += 1) {
        const isParent = t === 0 && tasksPerSection >= 3;
        const verb = ACTION_VERBS[(blockSeq + t) % ACTION_VERBS.length];
        const directTags: string[] = [];

        if ((blockSeq + t) % 2 === 0) {
          directTags.push(nextTag());
        }
        if ((blockSeq + t) % 5 === 0) {
          const bridgeTag = tagPool[(tabIndex + 4) % Math.min(20, tagPool.length)];
          if (!directTags.includes(bridgeTag)) directTags.push(bridgeTag);
        }
        if (isHeavy && (blockSeq + t) % 9 === 0) {
          const thirdTag = nextTag();
          if (!directTags.includes(thirdTag)) directTags.push(thirdTag);
        }

        const dueDate =
          (blockSeq + t) % 7 === 0
            ? `2026-12-${String(((blockSeq + t) % 24) + 1).padStart(2, '0')}`
            : undefined;

        blocks.push({
          id: `sblk_${++blockSeq}`,
          type: 'task',
          text: isParent
            ? `Milestone: Complete ${tabLabel.toLowerCase()} phase ${s + 1}`
            : `${verb} ${tabLabel.toLowerCase()} item ${s + 1}.${t + 1}`,
          indent: 0,
          checked: isParent ? false : (blockSeq + t) % 6 === 0,
          meta: {
            tags: directTags,
            dueDate,
            links: [],
          },
        });

        if (isParent) {
          const childCount = isHeavy ? 3 : 2;
          for (let c = 0; c < childCount; c += 1) {
            const childTags = c === childCount - 1 ? [nextTag()] : [];
            blocks.push({
              id: `sblk_${++blockSeq}`,
              type: 'task',
              text: `${ACTION_VERBS[(blockSeq + c) % ACTION_VERBS.length]} step ${c + 1} for ${tabLabel.toLowerCase()}`,
              indent: 1,
              checked: c === 0,
              meta: {
                tags: childTags,
                links: [],
              },
            });

            if (isHeavy && c === childCount - 1 && s === 0) {
              blocks.push({
                id: `sblk_${++blockSeq}`,
                type: 'task',
                text: `Confirm final measurement before starting ${tabLabel.toLowerCase()}`,
                indent: 2,
                checked: false,
                meta: {
                  tags: [nextTag()],
                  links: [],
                },
              });
            }
          }
        }
      }
    }

    return blocks;
  };

  let tabCounter = 0;
  for (let i = 0; i < initiativeLimit; i += 1) {
    const seed = INITIATIVE_SEEDS[i];
    const rootId = `stab_root_${i}`;
    tabCounter += 1;

    tabs.push({
      id: rootId,
      parentId: 'stab_home_root',
      title: seed.title,
      order: i,
      collapsed: i > 1,
      meta: {
        tags: [seed.tag],
        color: TAB_COLOR_PRESETS[i % TAB_COLOR_PRESETS.length].hex,
        links: [],
      },
      createdAt: '2026-10-01',
      updatedAt: '2026-11-23',
      blocks: makeBlocks(seed.title, tabCounter, 1, 2, true),
    });

    const subCount = Math.min(subsPerInitiative, seed.subs.length);
    for (let j = 0; j < subCount; j += 1) {
      const subTitle = seed.subs[j];
      const subId = `stab_sub_${i}_${j}`;
      const subTag = tagPool[(i * 6 + j + 10) % tagPool.length];
      tabCounter += 1;

      tabs.push({
        id: subId,
        parentId: rootId,
        title: subTitle,
        order: j,
        collapsed: isHeavy && j > 1,
        meta: {
          tags: [subTag],
          links: [],
        },
        createdAt: '2026-10-15',
        updatedAt: '2026-11-23',
        blocks: makeBlocks(subTitle, tabCounter, 2, isHeavy ? 3 : 2, false),
      });

      if (j === 0) {
        const deepId = `stab_deep_${i}_${j}`;
        const deepTitle = `${subTitle} — Field Notes`;
        const deepTag = tagPool[(i * 8 + 22) % tagPool.length];
        tabCounter += 1;

        tabs.push({
          id: deepId,
          parentId: subId,
          title: deepTitle,
          order: 0,
          collapsed: false,
          meta: {
            tags: [deepTag],
            links: [],
          },
          createdAt: '2026-11-01',
          updatedAt: '2026-11-23',
          blocks: makeBlocks(deepTitle, tabCounter, 1, isHeavy ? 3 : 2, false),
        });

        if (isHeavy && i < 4) {
          const level4Id = `stab_l4_${i}`;
          const level4Title = `Supplier & Reference Check`;
          tabCounter += 1;
          tabs.push({
            id: level4Id,
            parentId: deepId,
            title: level4Title,
            order: 0,
            meta: {
              tags: [nextTag()],
              links: [],
            },
            createdAt: '2026-11-10',
            updatedAt: '2026-11-23',
            blocks: makeBlocks(level4Title, tabCounter, 1, 2, false),
          });
        }
      }
    }
  }

  return {
    version: 2,
    tags: tagPool,
    tabs,
  };
}
