import type { DocBlock, DocTab } from '../types/doc';
import { getArchivedTabIds, ARCHIVE_TAB_ID } from './archiveEngine';
import { getTabAncestors } from './reorderEngine';
import { getHeadingLevel, normalizeTag } from './taskHierarchy';

export interface SearchResult {
  id: string;
  tabId: string;
  tabTitle: string;
  tabPath: string[];
  blockId?: string;
  matchKind: 'title' | 'tag' | 'heading' | 'task' | 'note';
  snippet: string;
  matchedTags: string[];
  checked?: boolean;
  isArchived: boolean;
  score: number;
}

export interface WorkspaceSearchResponse {
  results: SearchResult[];
  archivedMatchCount: number;
}

function buildSnippet(text: string, needle: string, maxLen = 130): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  const idx = trimmed.toLowerCase().indexOf(needle);
  if (idx <= 30) {
    return `${trimmed.slice(0, maxLen - 1)}…`;
  }
  const start = Math.max(0, idx - 35);
  const slice = trimmed.slice(start, start + maxLen - 2);
  return `${start > 0 ? '…' : ''}${slice}${start + maxLen - 2 < trimmed.length ? '…' : ''}`;
}

function matchesAllTokens(haystack: string, tokens: string[]): boolean {
  for (const token of tokens) {
    if (!haystack.includes(token)) return false;
  }
  return true;
}

/**
 * Searches note titles, tags, headings, tasks, and body lines across the workspace.
 * Excludes archived notes by default while returning `archivedMatchCount` so the UI
 * can show how many additional matches live in Archive.
 */
export function searchWorkspace(
  tabs: DocTab[],
  rawQuery: string,
  options: { includeArchive: boolean; limit?: number },
): WorkspaceSearchResponse {
  const cleaned = rawQuery.trim().toLowerCase();
  if (!cleaned) {
    return { results: [], archivedMatchCount: 0 };
  }

  const rawTokens = cleaned.split(/\s+/).filter(Boolean);
  const tagTokens = rawTokens
    .filter((t) => t.startsWith('#') && t.length > 1)
    .map((t) => normalizeTag(t));
  const textTokens = rawTokens.filter((t) => !t.startsWith('#'));

  const archivedIds = getArchivedTabIds(tabs);
  const activeResults: SearchResult[] = [];
  const archivedResults: SearchResult[] = [];

  for (const tab of tabs) {
    const isArchived = archivedIds.has(tab.id);
    if (tab.id === ARCHIVE_TAB_ID && tab.blocks.length <= 1) {
      // Skip default empty Archive shelf boilerplate unless its text specifically matches
    }
    const ancestors = getTabAncestors(tabs, tab.id);
    const tabPath = ancestors.map((a) => a.title || 'Untitled');
    const tabTitle = tab.title || 'Untitled';
    const tabTitleLower = tabTitle.toLowerCase();
    const tabTags = tab.meta.tags ?? [];

    // 1. Check note-level match (title and/or note tags)
    const tabTagMatches = tagTokens.every((tt) =>
      tabTags.some((tag) => tag.includes(tt)),
    );
    const tabTextMatches =
      textTokens.length === 0
        ? tagTokens.length > 0
        : matchesAllTokens(
            `${tabTitleLower} ${tabTags.map((t) => `#${t} ${t}`).join(' ')}`,
            textTokens,
          );

    if (tabTagMatches && tabTextMatches) {
      const exactTitle =
        textTokens.length > 0 && tabTitleLower.startsWith(textTokens[0]);
      const entry: SearchResult = {
        id: `tab:${tab.id}`,
        tabId: tab.id,
        tabTitle,
        tabPath,
        matchKind: tagTokens.length > 0 && textTokens.length === 0 ? 'tag' : 'title',
        snippet: tabTitle,
        matchedTags: tabTags,
        isArchived,
        score: (exactTitle ? 120 : 90) + (isArchived ? -15 : 0),
      };
      if (isArchived) archivedResults.push(entry);
      else activeResults.push(entry);
    }

    // 2. Check block-level matches
    for (const block of tab.blocks) {
      if (block.type === 'divider') continue;
      const text = block.text ?? '';
      const blockTags = block.meta?.tags ?? [];
      const effectiveTags = Array.from(new Set([...tabTags, ...blockTags]));

      if (
        tagTokens.length > 0 &&
        !tagTokens.every((tt) => effectiveTags.some((t) => t.includes(tt)))
      ) {
        continue;
      }

      const combinedText = `${text.toLowerCase()} ${blockTags.map((t) => `#${t} ${t}`).join(' ')}`;
      if (textTokens.length > 0 && !matchesAllTokens(combinedText, textTokens)) {
        continue;
      }
      if (textTokens.length === 0 && blockTags.length === 0) {
        // When searching strictly by #tag, only surface blocks explicitly tagged with it
        continue;
      }
      if (!text.trim() && blockTags.length === 0) continue;

      const isHeading = getHeadingLevel(block.type) !== null;
      const matchKind: SearchResult['matchKind'] = isHeading
        ? 'heading'
        : block.type === 'task'
          ? 'task'
          : 'note';

      const baseScore = isHeading ? 70 : block.type === 'task' ? 60 : 50;
      const bonus =
        textTokens.length > 0 && text.toLowerCase().includes(cleaned) ? 15 : 0;

      const entry: SearchResult = {
        id: `blk:${tab.id}:${block.id}`,
        tabId: tab.id,
        tabTitle,
        tabPath,
        blockId: block.id,
        matchKind,
        snippet: buildSnippet(text || '(Untitled block)', textTokens[0] ?? ''),
        matchedTags: blockTags,
        checked: block.type === 'task' ? Boolean(block.checked) : undefined,
        isArchived,
        score: baseScore + bonus + (isArchived ? -15 : 0),
      };

      if (isArchived) archivedResults.push(entry);
      else activeResults.push(entry);
    }
  }

  const combined = options.includeArchive
    ? [...activeResults, ...archivedResults]
    : activeResults;

  combined.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.tabTitle.localeCompare(b.tabTitle);
  });

  const limit = options.limit ?? 50;
  return {
    results: combined.slice(0, limit),
    archivedMatchCount: archivedResults.length,
  };
}
