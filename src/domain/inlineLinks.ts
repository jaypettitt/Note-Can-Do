import type { DocTab } from '../types/doc';
import { getHeadingLevel, getTabSubtreeIds, isTabInArchive } from './taskEngine';

export type InlineSegment =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'italic'; text: string }
  | { kind: 'bold-italic'; text: string }
  | { kind: 'strike'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'external-link'; label: string; url: string }
  | {
      kind: 'internal-link';
      raw: string;
      tabTitle: string;
      headingText: string | null;
      displayLabel: string;
    };

/**
 * Pure, zero-dependency inline Markdown + link parser.
 * Supports:
 * - Inline code: `code`
 * - Markdown web links: [Label](https://...)
 * - Internal tab / heading anchors: [[Tab]], [[Tab#Heading]], [[#Heading]]
 * - Bare URLs: https://...
 * - Bold+Italic: ***text***
 * - Bold: **text** or __text__
 * - Strikethrough: ~~text~~
 * - Italic: *text* or _text_ (without breaking snake_case_identifiers)
 */
export function parseInlineSegments(text: string): InlineSegment[] {
  if (!text) return [];

  const tokenRegex =
    /`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\[\[([^\]\n]+)\]\]|(https?:\/\/[^\s<>()]+)|\*\*\*([^*\n]+)\*\*\*|\*\*([^*\n]+)\*\*|(?<![\w])__([^_\n]+)__(?![\w])|~~([^~\n]+)~~|\*([^*\n]+)\*|(?<![\w])_([^_\n]+)_(?![\w])/g;

  const segments: InlineSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(tokenRegex)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      segments.push({ kind: 'text', text: text.slice(lastIndex, idx) });
    }

    if (match[1] !== undefined) {
      segments.push({ kind: 'code', text: match[1] });
    } else if (match[2] !== undefined && match[3] !== undefined) {
      segments.push({
        kind: 'external-link',
        label: match[2].trim(),
        url: match[3].trim(),
      });
    } else if (match[4] !== undefined) {
      const raw = match[4].trim();
      const hashIdx = raw.indexOf('#');
      if (hashIdx === 0) {
        const headingText = raw.slice(1).trim();
        segments.push({
          kind: 'internal-link',
          raw,
          tabTitle: '',
          headingText: headingText || null,
          displayLabel: headingText ? `#${headingText}` : raw,
        });
      } else if (hashIdx > 0) {
        const tabTitle = raw.slice(0, hashIdx).trim();
        const headingText = raw.slice(hashIdx + 1).trim();
        segments.push({
          kind: 'internal-link',
          raw,
          tabTitle,
          headingText: headingText || null,
          displayLabel: headingText ? `${tabTitle} › ${headingText}` : tabTitle,
        });
      } else {
        segments.push({
          kind: 'internal-link',
          raw,
          tabTitle: raw,
          headingText: null,
          displayLabel: raw,
        });
      }
    } else if (match[5] !== undefined) {
      let url = match[5];
      let trailing = '';
      while (/[.,;:!?]$/.test(url)) {
        trailing = url.slice(-1) + trailing;
        url = url.slice(0, -1);
      }
      const cleanLabel = url
        .replace(/^https?:\/\/(www\.)?/i, '')
        .replace(/\/$/, '');
      segments.push({
        kind: 'external-link',
        label: cleanLabel || url,
        url,
      });
      if (trailing) {
        segments.push({ kind: 'text', text: trailing });
      }
    } else if (match[6] !== undefined) {
      segments.push({ kind: 'bold-italic', text: match[6] });
    } else if (match[7] !== undefined) {
      segments.push({ kind: 'bold', text: match[7] });
    } else if (match[8] !== undefined) {
      segments.push({ kind: 'bold', text: match[8] });
    } else if (match[9] !== undefined) {
      segments.push({ kind: 'strike', text: match[9] });
    } else if (match[10] !== undefined) {
      segments.push({ kind: 'italic', text: match[10] });
    } else if (match[11] !== undefined) {
      segments.push({ kind: 'italic', text: match[11] });
    }

    lastIndex = idx + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ kind: 'text', text: text.slice(lastIndex) });
  }

  return segments;
}

/**
 * Returns true if the line contains any inline Markdown formatting or links
 * that benefit from Live Preview rendering when unfocused.
 */
export function hasInlineFormatting(text: string): boolean {
  if (!text) return false;
  return parseInlineSegments(text).some((seg) => seg.kind !== 'text');
}

export const hasInlineLinks = hasInlineFormatting;

export interface ResolvedInternalTarget {
  tabId: string;
  blockId: string | null;
}

/**
 * Resolves a parsed `[[Note]]`, `[[Parent / Note]]`, `[[Note#Heading]]`, or `[[#Heading]]`
 * internal link against live workspace notes and headings (case-insensitive).
 * When multiple notes share a title, prefers a direct child of the current note first,
 * then descendants, siblings, active notes, and finally archived notes.
 */
export function resolveInternalLink(
  tabs: DocTab[],
  currentTabId: string,
  tabTitle: string,
  headingText: string | null,
): ResolvedInternalTarget | null {
  let targetTab: DocTab | undefined;

  if (!tabTitle) {
    targetTab = tabs.find((t) => t.id === currentTabId);
  } else {
    const normalized = tabTitle.trim().toLowerCase();

    // Support explicit `Parent / Note` disambiguation for shared note titles
    const slashIdx = normalized.lastIndexOf(' / ');
    if (slashIdx > 0) {
      const parentQuery = normalized.slice(0, slashIdx).trim();
      const childQuery = normalized.slice(slashIdx + 3).trim();
      if (parentQuery && childQuery) {
        const byId = new Map(tabs.map((t) => [t.id, t]));
        targetTab = tabs.find((t) => {
          if (t.title.trim().toLowerCase() !== childQuery) return false;
          const parent = t.parentId ? byId.get(t.parentId) : undefined;
          return (
            parent !== undefined &&
            parent.title.trim().toLowerCase() === parentQuery
          );
        });
      }
    }

    if (!targetTab) {
      const matches = tabs.filter(
        (t) => t.title.trim().toLowerCase() === normalized,
      );
      if (matches.length === 1) {
        targetTab = matches[0];
      } else if (matches.length > 1) {
        const currentTab = tabs.find((t) => t.id === currentTabId);
        const subtree = getTabSubtreeIds(tabs, currentTabId);
        targetTab =
          matches.find((t) => t.parentId === currentTabId) ??
          matches.find((t) => t.id !== currentTabId && subtree.has(t.id)) ??
          matches.find(
            (t) =>
              currentTab &&
              t.id !== currentTabId &&
              t.parentId === currentTab.parentId,
          ) ??
          matches.find((t) => !isTabInArchive(tabs, t.id)) ??
          matches[0];
      }
    }
  }

  if (!targetTab) return null;

  if (!headingText) {
    return { tabId: targetTab.id, blockId: null };
  }

  const normalizedHeading = headingText.trim().toLowerCase();
  const matchedBlock = targetTab.blocks.find(
    (b) =>
      getHeadingLevel(b.type) !== null &&
      b.text.trim().toLowerCase() === normalizedHeading,
  );

  return {
    tabId: targetTab.id,
    blockId: matchedBlock?.id ?? null,
  };
}

export interface InternalLinkCandidate {
  key: string;
  insertText: string;
  label: string;
  sublabel: string;
}

/**
 * Produces autocomplete suggestions when the user types `[[...` inside the editor.
 * Automatically disambiguates notes that share a title by showing `Parent / Note`.
 */
export function getInternalLinkSuggestions(
  tabs: DocTab[],
  currentTabId: string,
  query: string,
): InternalLinkCandidate[] {
  const q = query.trim().toLowerCase();
  const candidates: InternalLinkCandidate[] = [];

  const byId = new Map(tabs.map((t) => [t.id, t]));
  const titleCounts = new Map<string, number>();
  for (const t of tabs) {
    const key = t.title.trim().toLowerCase();
    if (key) {
      titleCounts.set(key, (titleCounts.get(key) ?? 0) + 1);
    }
  }

  const currentTab = byId.get(currentTabId);
  if (currentTab) {
    for (const blk of currentTab.blocks) {
      if (getHeadingLevel(blk.type) !== null && blk.text.trim()) {
        const heading = blk.text.trim();
        candidates.push({
          key: `local-${blk.id}`,
          insertText: `[[#${heading}]]`,
          label: `#${heading}`,
          sublabel: 'This document',
        });
      }
    }
  }

  for (const tab of tabs) {
    const title = tab.title.trim();
    if (!title) continue;
    const isDuplicateTitle = (titleCounts.get(title.toLowerCase()) ?? 0) > 1;
    const parentTitle = tab.parentId
      ? byId.get(tab.parentId)?.title.trim() || ''
      : '';
    const linkTarget =
      isDuplicateTitle && parentTitle && tab.parentId !== currentTabId
        ? `${parentTitle} / ${title}`
        : title;
    const displayLabel =
      isDuplicateTitle && parentTitle ? `${parentTitle} / ${title}` : title;

    candidates.push({
      key: `tab-${tab.id}`,
      insertText: `[[${linkTarget}]]`,
      label: displayLabel,
      sublabel: 'Note',
    });

    if (tab.id !== currentTabId) {
      for (const blk of tab.blocks) {
        if (getHeadingLevel(blk.type) !== null && blk.text.trim()) {
          const heading = blk.text.trim();
          candidates.push({
            key: `tab-${tab.id}-h-${blk.id}`,
            insertText: `[[${linkTarget}#${heading}]]`,
            label: `${displayLabel} › ${heading}`,
            sublabel: 'Section anchor',
          });
        }
      }
    }
  }

  const filtered = q
    ? candidates.filter(
        (c) =>
          c.label.toLowerCase().includes(q) ||
          c.insertText.toLowerCase().includes(q),
      )
    : candidates;

  return filtered.slice(0, 7);
}

/**
 * Checks whether a candidate `[[...]]` query is a valid sub-note title.
 * - When `parentTabId` is provided, allows creating a sub-note even if another
 *   branch already has a note with the same title (only prevents creating a
 *   duplicate direct child inside the same parent).
 * - When `parentTabId` is omitted, checks across the whole workspace (used for
 *   silent auto-creation when closing `]]` so typing `[[Home]]` still links to `Home`).
 */
export function canCreateWikiSubNoteTitle(
  tabs: DocTab[],
  rawQuery: string,
  parentTabId?: string,
): string | null {
  const cleaned = rawQuery.trim();
  if (!cleaned || /[\[\]#\n]/.test(cleaned)) return null;
  const normalized = cleaned.toLowerCase();
  const exists = parentTabId
    ? tabs.some(
        (t) =>
          t.parentId === parentTabId &&
          t.title.trim().toLowerCase() === normalized,
      )
    : tabs.some((t) => t.title.trim().toLowerCase() === normalized);
  return exists ? null : cleaned;
}

/**
 * Detects when the user just finished typing the closing `]]` of a `[[New Note]]`
 * link (pure single-character `]` insertion completing a `]]` pair).
 * Returns the trimmed note title, or `null` if no new link was just closed,
 * if the title is empty, or if it references a heading anchor (`#`).
 */
export function detectNewlyClosedWikiTitle(
  prevText: string,
  nextText: string,
): string | null {
  if (nextText.length !== prevText.length + 1) return null;

  let diffIdx = 0;
  while (diffIdx < prevText.length && prevText[diffIdx] === nextText[diffIdx]) {
    diffIdx += 1;
  }
  if (nextText[diffIdx] !== ']') return null;
  if (prevText.slice(diffIdx) !== nextText.slice(diffIdx + 1)) return null;

  const endsClosingPair = diffIdx >= 1 && nextText[diffIdx - 1] === ']';
  const startsClosingPair =
    diffIdx + 1 < nextText.length && nextText[diffIdx + 1] === ']';
  if (!endsClosingPair && !startsClosingPair) return null;

  const closingStart = endsClosingPair ? diffIdx - 1 : diffIdx;
  const beforeClose = nextText.slice(0, closingStart);
  const openIdx = beforeClose.lastIndexOf('[[');
  if (openIdx === -1) return null;

  const inside = beforeClose.slice(openIdx + 2);
  if (!inside || /[\[\]#\n]/.test(inside)) return null;
  const title = inside.trim();
  return title || null;
}

