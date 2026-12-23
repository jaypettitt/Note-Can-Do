import type { Editor } from '@tiptap/react';
import { Plus } from 'lucide-react';
import type { InternalLinkCandidate } from '../../../domain/inlineLinks';

export interface InlineTagMenuState {
  query: string;
  from: number;
  to: number;
  existingTags: string[];
}

export interface InlineWikiMenuState {
  query: string;
  from: number;
  to: number;
}

interface FolioInlinePopoversProps {
  editor: Editor | null;
  containerEl: HTMLDivElement | null;
  tagMenu: InlineTagMenuState | null;
  tagSuggestions: string[];
  onSelectTag: (rawTag: string) => void;
  wikiMenu: InlineWikiMenuState | null;
  wikiSuggestions: InternalLinkCandidate[];
  creatableSubNote: string | null;
  onSelectWiki: (insertText: string, createTitle?: string) => void;
}

function readCursorPopoverPosition(
  editor: Editor | null,
  containerEl: HTMLDivElement | null,
  pos: number,
): { top: number; left: number } | null {
  if (!editor || !containerEl) return null;
  try {
    const clamped = Math.max(0, Math.min(pos, editor.state.doc.content.size));
    const coords = editor.view.coordsAtPos(clamped);
    const containerRect = containerEl.getBoundingClientRect();
    const top = Math.max(8, Math.round(coords.bottom - containerRect.top + 6));
    const left = Math.max(
      12,
      Math.min(
        Math.round(coords.left - containerRect.left),
        Math.max(12, Math.round(containerRect.width - 300)),
      ),
    );
    return { top, left };
  } catch {
    return null;
  }
}

/**
 * Cursor-anchored suggestion popovers rendered inside Folio's overlay slot
 * for inline `#tag` attachment and `[[` internal note / sub-note linking.
 */
export function FolioInlinePopovers({
  editor,
  containerEl,
  tagMenu,
  tagSuggestions,
  onSelectTag,
  wikiMenu,
  wikiSuggestions,
  creatableSubNote,
  onSelectWiki,
}: FolioInlinePopoversProps) {
  if (tagMenu) {
    const showCreateNew =
      Boolean(tagMenu.query) &&
      !tagSuggestions.includes(tagMenu.query) &&
      !tagMenu.existingTags.includes(tagMenu.query);
    if (tagSuggestions.length > 0 || showCreateNew) {
      const coords = readCursorPopoverPosition(editor, containerEl, tagMenu.to);
      return (
        <div
          role="listbox"
          aria-label="Inline tag suggestions"
          onMouseDown={(e) => e.preventDefault()}
          style={
            coords
              ? { top: `${coords.top}px`, left: `${coords.left}px` }
              : undefined
          }
          className={`${
            coords ? 'absolute z-30' : 'mt-2'
          } flex max-w-sm flex-wrap items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] px-2.5 py-2 text-xs shadow-md`}
        >
          <span className="text-[11px] font-medium text-[#6B7280]">
            Tag (Tab):
          </span>
          {tagSuggestions.map((tag, idx) => (
            <button
              key={tag}
              type="button"
              onClick={() => onSelectTag(tag)}
              className={`rounded border px-2 py-0.5 font-mono transition-colors ${
                idx === 0
                  ? 'border-[#93C5FD] bg-[#EFF6FF] text-[#1D4ED8]'
                  : 'border-[#E5E7EB] bg-[#F9FAFB] text-[#374151] hover:border-[#93C5FD] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]'
              }`}
            >
              #{tag}
            </button>
          ))}
          {showCreateNew && (
            <button
              type="button"
              onClick={() => onSelectTag(tagMenu.query)}
              className="rounded border border-[#1D4ED8] bg-[#EFF6FF] px-2 py-0.5 font-mono text-[#1D4ED8] hover:bg-[#DBEAFE] transition-colors"
            >
              + #{tagMenu.query}
            </button>
          )}
        </div>
      );
    }
  }

  if (wikiMenu && (wikiSuggestions.length > 0 || creatableSubNote)) {
    const coords = readCursorPopoverPosition(editor, containerEl, wikiMenu.to);
    return (
      <div
        role="listbox"
        aria-label="Link or create note"
        onMouseDown={(e) => e.preventDefault()}
        style={
          coords
            ? { top: `${coords.top}px`, left: `${coords.left}px` }
            : undefined
        }
        className={`${
          coords ? 'absolute z-30 w-72' : 'mt-2 max-w-md'
        } rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-1.5 shadow-md`}
      >
        <div className="px-2 py-1 text-[11px] font-medium text-[#6B7280]">
          Link note or create sub-note
        </div>
        {wikiSuggestions.map((cand) => (
          <button
            key={cand.key}
            type="button"
            onClick={() => onSelectWiki(cand.insertText)}
            className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs text-[#111827] hover:bg-[#F3F4F6]"
          >
            <span className="truncate font-medium">{cand.label}</span>
            <span className="text-[11px] text-[#6B7280] shrink-0">
              {cand.sublabel}
            </span>
          </button>
        ))}
        {creatableSubNote && (
          <button
            type="button"
            onClick={() =>
              onSelectWiki(`[[${creatableSubNote}]]`, creatableSubNote)
            }
            className="mt-0.5 flex w-full items-center gap-1.5 rounded border-t border-[#F3F4F6] px-2 py-1.5 text-left text-xs font-medium text-[#1D4ED8] hover:bg-[#EFF6FF]"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">New sub-note “{creatableSubNote}”</span>
          </button>
        )}
      </div>
    );
  }

  return null;
}
