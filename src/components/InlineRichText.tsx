import { ExternalLink, Link2 } from 'lucide-react';
import {
  parseInlineSegments,
  resolveInternalLink,
} from '../domain/inlineLinks';
import type { DocTab } from '../types/doc';

interface InlineRichTextProps {
  text: string;
  tabs: DocTab[];
  currentTabId: string;
  onJumpToTab: (tabId: string) => void;
  onJumpToBlock: (tabId: string, blockId: string) => void;
  onCreateSubNote?: (title: string) => void;
  className?: string;
}

/**
 * Renders inline Markdown formatting (**bold**, *italic*, ~~strike~~, `code`),
 * clickable external web links, and internal `[[Note#Heading]]` anchors using safe React elements.
 */
export function InlineRichText({
  text,
  tabs,
  currentTabId,
  onJumpToTab,
  onJumpToBlock,
  onCreateSubNote,
  className = '',
}: InlineRichTextProps) {
  const segments = parseInlineSegments(text);

  return (
    <span className={className}>
      {segments.map((seg, i) => {
        switch (seg.kind) {
          case 'text':
            return <span key={i}>{seg.text}</span>;
          case 'bold':
            return (
              <strong key={i} className="font-semibold text-[#111827]">
                {seg.text}
              </strong>
            );
          case 'italic':
            return (
              <em key={i} className="italic">
                {seg.text}
              </em>
            );
          case 'bold-italic':
            return (
              <strong key={i} className="font-semibold italic text-[#111827]">
                {seg.text}
              </strong>
            );
          case 'strike':
            return (
              <del key={i} className="line-through text-[#6B7280]">
                {seg.text}
              </del>
            );
          case 'code':
            return (
              <code
                key={i}
                className="rounded bg-[#F3F4F6] px-1.5 py-0.5 font-mono text-[0.88em] text-[#111827]"
              >
                {seg.text}
              </code>
            );
          case 'external-link':
            return (
              <a
                key={i}
                href={seg.url}
                target="_blank"
                rel="noopener noreferrer"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                title={`Open ${seg.url}`}
                className="inline-flex cursor-pointer items-baseline gap-0.5 text-[#1D4ED8] underline decoration-[#1D4ED8]/35 underline-offset-2 hover:decoration-[#1D4ED8] transition-colors"
              >
                <span>{seg.label}</span>
                <ExternalLink
                  className="inline h-3 w-3 shrink-0 translate-y-[1px] opacity-70"
                  aria-hidden="true"
                />
              </a>
            );
          case 'internal-link': {
            const resolved = resolveInternalLink(
              tabs,
              currentTabId,
              seg.tabTitle,
              seg.headingText,
            );
            const canCreate =
              !resolved &&
              Boolean(onCreateSubNote) &&
              Boolean(seg.tabTitle) &&
              !seg.headingText;

            return (
              <button
                key={i}
                type="button"
                onMouseDown={(e) => {
                  if (resolved || canCreate) e.stopPropagation();
                }}
                onClick={(e) => {
                  if (resolved) {
                    e.stopPropagation();
                    if (resolved.blockId) {
                      onJumpToBlock(resolved.tabId, resolved.blockId);
                    } else {
                      onJumpToTab(resolved.tabId);
                    }
                    return;
                  }
                  if (canCreate && onCreateSubNote) {
                    e.stopPropagation();
                    onCreateSubNote(seg.tabTitle);
                  }
                }}
                title={
                  resolved
                    ? `Jump to ${seg.displayLabel}`
                    : canCreate
                      ? `Create & open sub-note "${seg.tabTitle}"`
                      : `Target not found: ${seg.raw} (click to edit)`
                }
                className={`inline-flex items-baseline gap-0.5 rounded-sm transition-colors ${
                  resolved
                    ? 'cursor-pointer text-[#1D4ED8] underline decoration-[#1D4ED8]/35 underline-offset-2 hover:decoration-[#1D4ED8]'
                    : canCreate
                      ? 'cursor-pointer text-[#4B5563] underline decoration-dashed decoration-[#9CA3AF] underline-offset-2 hover:text-[#1D4ED8] hover:decoration-[#1D4ED8]'
                      : 'cursor-text text-[#6B7280] underline decoration-dashed decoration-[#9CA3AF] underline-offset-2'
                }`}
              >
                <Link2
                  className="inline h-3 w-3 shrink-0 translate-y-[1px] opacity-70"
                  aria-hidden="true"
                />
                <span>{seg.displayLabel}</span>
              </button>
            );
          }
        }
      })}
    </span>
  );
}
