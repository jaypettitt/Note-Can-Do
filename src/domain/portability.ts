import type {
  DocBlock,
  DocTab,
  TaskHubScope,
  WorkspaceData,
} from '../types/doc';
import {
  createDefaultTaskHubConfig,
  createEmptyBlockMeta,
  createId,
  normalizeTag,
} from './taskEngine';

/**
 * Serializes a single DocTab into standard Markdown with YAML frontmatter
 * and clean HTML-comment metadata for round-trip portability.
 */
export function exportTabToMarkdown(tab: DocTab, parentTitle?: string): string {
  const lines: string[] = [];

  // Standard YAML frontmatter (widely supported across Obsidian, Pandoc, Jekyll, etc.)
  lines.push('---');
  lines.push(`title: "${(tab.title || 'Untitled Tab').replace(/"/g, '\\"')}"`);
  if (parentTitle) {
    lines.push(`parent: "${parentTitle.replace(/"/g, '\\"')}"`);
  }
  if (tab.meta.tags.length > 0) {
    lines.push(`tags: [${tab.meta.tags.join(', ')}]`);
  }
  if (tab.meta.color) {
    lines.push(`color: "${tab.meta.color}"`);
  }
  lines.push('---');
  lines.push('');

  for (const block of tab.blocks) {
    const pad = '  '.repeat(Math.max(0, block.indent));
    const tagSuffix = (meta?: DocBlock['meta']) => {
      const parts: string[] = [];
      if (meta?.tags?.length) {
        parts.push(meta.tags.map((t) => `#${t}`).join(' '));
      }
      if (meta?.dueDate) {
        parts.push(`due:${meta.dueDate}`);
      }
      return parts.length > 0 ? `  <!-- ${parts.join(' | ')} -->` : '';
    };

    switch (block.type) {
      case 'heading1':
        lines.push(`# ${block.text}${tagSuffix(block.meta)}`);
        break;
      case 'heading2':
        lines.push(`## ${block.text}${tagSuffix(block.meta)}`);
        break;
      case 'heading3':
        lines.push(`### ${block.text}${tagSuffix(block.meta)}`);
        break;
      case 'bullet':
        lines.push(`${pad}- ${block.text}`);
        break;
      case 'numbered':
        lines.push(`${pad}1. ${block.text}`);
        break;
      case 'quote':
        lines.push(`> ${block.text}`);
        break;
      case 'divider':
        lines.push('---');
        break;
      case 'code':
        lines.push('```');
        lines.push(block.text);
        lines.push('```');
        break;
      case 'task': {
        const mark = block.checked ? 'x' : ' ';
        lines.push(`${pad}- [${mark}] ${block.text}${tagSuffix(block.meta)}`);
        break;
      }
      case 'task-hub': {
        const cfg = block.hubConfig ?? createDefaultTaskHubConfig();
        const parts = [`scope=${cfg.scope}`];
        if (!cfg.includeBridged) parts.push('bridged=false');
        if (cfg.tags.length > 0) {
          parts.push(`tags=${cfg.tags.map((t) => `#${t}`).join(',')}`);
        }
        const label = block.text.trim() ? ` | title=${block.text.trim()}` : '';
        lines.push(`<!-- task-hub: ${parts.join(' | ')}${label} -->`);
        break;
      }
      case 'image-gallery': {
        for (const img of block.images ?? []) {
          lines.push(`![${img.alt || 'Image'}](${img.src})`);
        }
        break;
      }
      case 'paragraph':
      default:
        lines.push(block.text);
        break;
    }
  }

  lines.push('');
  return lines.join('\n');
}

/**
 * Exports the entire nested workspace into a single clean Markdown document.
 */
export function exportWorkspaceToMarkdown(data: WorkspaceData): string {
  const byId = new Map(data.tabs.map((t) => [t.id, t]));
  const orderedTabs: DocTab[] = [];

  const visit = (parentId: string | null) => {
    const children = data.tabs
      .filter((t) => t.parentId === parentId)
      .sort((a, b) => a.order - b.order);
    for (const child of children) {
      orderedTabs.push(child);
      visit(child.id);
    }
  };
  visit(null);

  return orderedTabs
    .map((tab) => {
      const parent = tab.parentId ? byId.get(tab.parentId)?.title : undefined;
      return exportTabToMarkdown(tab, parent);
    })
    .join('\n');
}

function extractInlineCommentMeta(rawText: string): {
  text: string;
  tags: string[];
  dueDate?: string;
} {
  const commentMatch = rawText.match(/\s*<!--([\s\S]*?)-->\s*$/);
  if (!commentMatch) {
    return { text: rawText.trim(), tags: [] };
  }

  const body = commentMatch[1];
  const tags: string[] = [];
  const tagMatches = body.matchAll(/#([a-zA-Z0-9_-]+)/g);
  for (const m of tagMatches) {
    const cleaned = normalizeTag(m[1]);
    if (cleaned && !tags.includes(cleaned)) tags.push(cleaned);
  }
  const dueMatch = body.match(/due:(\d{4}-\d{2}-\d{2})/);

  return {
    text: rawText.replace(/\s*<!--[\s\S]*?-->\s*$/, '').trim(),
    tags,
    dueDate: dueMatch?.[1],
  };
}

/**
 * Parses a standard Markdown file (including optional YAML frontmatter and
 * `<!-- #tag | due:YYYY-MM-DD -->` annotations) into a new DocTab.
 */
export function importMarkdownAsTab(
  markdown: string,
  fallbackTitle: string,
  order: number,
): DocTab {
  const normalized = markdown.replace(/\r\n/g, '\n');
  let title = fallbackTitle.replace(/\.md$/i, '').trim() || 'Imported Note';
  const tabTags: string[] = [];
  let tabColor: string | undefined;
  let body = normalized;

  // Parse optional YAML frontmatter
  const fmMatch = normalized.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fmMatch) {
    const fmLines = fmMatch[1].split('\n');
    for (const line of fmLines) {
      const titleLine = line.match(/^title:\s*["']?(.+?)["']?\s*$/);
      if (titleLine) title = titleLine[1].trim();

      const colorLine = line.match(/^color:\s*["']?(#[0-9a-fA-F]{6})["']?\s*$/);
      if (colorLine) tabColor = colorLine[1].toUpperCase();

      const tagsLine = line.match(/^tags:\s*\[([^\]]*)\]\s*$/);
      if (tagsLine) {
        for (const rawTag of tagsLine[1].split(',')) {
          const cleaned = normalizeTag(rawTag);
          if (cleaned && !tabTags.includes(cleaned)) tabTags.push(cleaned);
        }
      }
    }
    body = normalized.slice(fmMatch[0].length);
  }

  const rawLines = body.split('\n');
  const blocks: DocBlock[] = [];
  let consumedFirstH1 = Boolean(fmMatch);
  let inCodeFence = false;
  let codeLines: string[] = [];

  for (const rawLine of rawLines) {
    const trimmedRight = rawLine.trimEnd();
    const trimmed = trimmedRight.trim();

    if (trimmed.startsWith('```')) {
      if (inCodeFence) {
        blocks.push({
          id: createId('blk'),
          type: 'code',
          text: codeLines.join('\n'),
          indent: 0,
        });
        inCodeFence = false;
        codeLines = [];
      } else {
        inCodeFence = true;
        codeLines = [];
      }
      continue;
    }

    if (inCodeFence) {
      codeLines.push(rawLine);
      continue;
    }

    if (!trimmed) {
      continue;
    }

    if (/^(?:---+|___+|\*\*\*+)$/.test(trimmed)) {
      blocks.push({
        id: createId('blk'),
        type: 'divider',
        text: '',
        indent: 0,
      });
      continue;
    }

    const hubMatch = trimmed.match(/^<!--\s*task-hub:\s*([\s\S]*?)\s*-->$/);
    if (hubMatch) {
      const bodyStr = hubMatch[1];
      const scopeMatch = bodyStr.match(/scope=(branch|children|workspace)/);
      const bridgedFalse = /bridged=false/.test(bodyStr);
      const titleMatch = bodyStr.match(/title=([^|]+)/);
      const tagsMatch = bodyStr.match(/tags=([^|]+)/);
      const parsedTags = tagsMatch
        ? tagsMatch[1]
            .split(',')
            .map((t) => normalizeTag(t))
            .filter(Boolean)
        : [];
      blocks.push({
        id: createId('blk'),
        type: 'task-hub',
        text: titleMatch ? titleMatch[1].trim() : 'Task Hub',
        indent: 0,
        hubConfig: createDefaultTaskHubConfig({
          scope: (scopeMatch?.[1] as TaskHubScope) ?? 'branch',
          includeBridged: !bridgedFalse,
          tags: parsedTags,
        }),
      });
      continue;
    }

    const h3Match = trimmedRight.match(/^###\s+(.+)$/);
    if (h3Match) {
      const parsed = extractInlineCommentMeta(h3Match[1]);
      blocks.push({
        id: createId('blk'),
        type: 'heading3',
        text: parsed.text,
        indent: 0,
        meta: { ...createEmptyBlockMeta(), tags: parsed.tags },
      });
      continue;
    }

    const h2Match = trimmedRight.match(/^##\s+(.+)$/);
    if (h2Match) {
      const parsed = extractInlineCommentMeta(h2Match[1]);
      blocks.push({
        id: createId('blk'),
        type: 'heading2',
        text: parsed.text,
        indent: 0,
        meta: { ...createEmptyBlockMeta(), tags: parsed.tags },
      });
      continue;
    }

    const h1Match = trimmedRight.match(/^#\s+(.+)$/);
    if (h1Match) {
      const parsed = extractInlineCommentMeta(h1Match[1]);
      if (!consumedFirstH1 && blocks.length === 0) {
        title = parsed.text;
        consumedFirstH1 = true;
      } else {
        blocks.push({
          id: createId('blk'),
          type: 'heading1',
          text: parsed.text,
          indent: 0,
          meta: { ...createEmptyBlockMeta(), tags: parsed.tags },
        });
      }
      continue;
    }

    const quoteMatch = trimmedRight.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      blocks.push({
        id: createId('blk'),
        type: 'quote',
        text: quoteMatch[1].trim(),
        indent: 0,
      });
      continue;
    }

    const taskMatch = trimmedRight.match(/^(\s*)(?:[-*]\s+)?\[([ xX]?)\]\s+(.*)$/);
    if (taskMatch) {
      const leadingSpaces = taskMatch[1].replace(/\t/g, '  ').length;
      const indent = Math.min(4, Math.floor(leadingSpaces / 2));
      const checked = taskMatch[2].toLowerCase() === 'x';
      const parsed = extractInlineCommentMeta(taskMatch[3]);
      blocks.push({
        id: createId('blk'),
        type: 'task',
        text: parsed.text,
        indent,
        checked,
        meta: {
          tags: parsed.tags,
          dueDate: parsed.dueDate,
          links: [],
        },
      });
      continue;
    }

    const numberedMatch = trimmedRight.match(/^(\s*)\d+\.\s+(.*)$/);
    if (numberedMatch) {
      const leadingSpaces = numberedMatch[1].replace(/\t/g, '  ').length;
      const indent = Math.min(4, Math.floor(leadingSpaces / 2));
      blocks.push({
        id: createId('blk'),
        type: 'numbered',
        text: numberedMatch[2].trim(),
        indent,
      });
      continue;
    }

    const bulletMatch = trimmedRight.match(/^(\s*)[-*]\s+(.*)$/);
    if (bulletMatch) {
      const leadingSpaces = bulletMatch[1].replace(/\t/g, '  ').length;
      const indent = Math.min(4, Math.floor(leadingSpaces / 2));
      blocks.push({
        id: createId('blk'),
        type: 'bullet',
        text: bulletMatch[2].trim(),
        indent,
      });
      continue;
    }

    blocks.push({
      id: createId('blk'),
      type: 'paragraph',
      text: trimmed,
      indent: 0,
    });
  }

  if (inCodeFence && codeLines.length > 0) {
    blocks.push({
      id: createId('blk'),
      type: 'code',
      text: codeLines.join('\n'),
      indent: 0,
    });
  }

  if (blocks.length === 0) {
    blocks.push({
      id: createId('blk'),
      type: 'paragraph',
      text: '',
      indent: 0,
    });
  }

  const now = new Date().toISOString().slice(0, 10);
  return {
    id: createId('tab'),
    parentId: null,
    title,
    order,
    meta: { tags: tabTags, color: tabColor, links: [] },
    blocks,
    createdAt: now,
    updatedAt: now,
  };
}

export function triggerFileDownload(
  filename: string,
  content: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
