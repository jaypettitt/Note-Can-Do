import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckSquare,
  FileText,
  Hash,
  Heading,
  Search,
  Square,
  X,
} from 'lucide-react';
import {
  getArchivedTabIds,
  searchWorkspace,
  type SearchResult,
} from '../domain/taskEngine';
import type { DocTab } from '../types/doc';

interface SearchModalProps {
  isOpen: boolean;
  tabs: DocTab[];
  activeTabId: string;
  onSelectResult: (tabId: string, blockId?: string) => void;
  onClose: () => void;
}

function MatchKindIcon({
  kind,
  checked,
}: {
  kind: SearchResult['matchKind'];
  checked?: boolean;
}) {
  switch (kind) {
    case 'title':
      return <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />;
    case 'tag':
      return <Hash className="h-3.5 w-3.5 text-slate-400 shrink-0" />;
    case 'heading':
      return <Heading className="h-3.5 w-3.5 text-slate-400 shrink-0" />;
    case 'task':
      return checked ? (
        <CheckSquare className="h-3.5 w-3.5 text-slate-400 shrink-0" />
      ) : (
        <Square className="h-3.5 w-3.5 text-slate-400 shrink-0" />
      );
    default:
      return <FileText className="h-3.5 w-3.5 text-slate-300 shrink-0" />;
  }
}

export const SearchModal: React.FC<SearchModalProps> = ({
  isOpen,
  tabs,
  activeTabId,
  onSelectResult,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [includeArchive, setIncludeArchive] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIndex(0);
    const id = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(id);
  }, [isOpen]);

  const { results, archivedMatchCount } = useMemo(
    () => searchWorkspace(tabs, query, { includeArchive, limit: 40 }),
    [tabs, query, includeArchive],
  );

  // When query is empty, show active notes as quick jump targets
  const quickJumpNotes = useMemo(() => {
    if (query.trim()) return [];
    const archivedIds = getArchivedTabIds(tabs);
    return tabs
      .filter((t) => includeArchive || !archivedIds.has(t.id))
      .slice(0, 14)
      .map(
        (t): SearchResult => ({
          id: `quick:${t.id}`,
          tabId: t.id,
          tabTitle: t.title || 'Untitled',
          tabPath: [t.title || 'Untitled'],
          matchKind: 'title',
          snippet: t.title || 'Untitled',
          matchedTags: t.meta.tags,
          isArchived: archivedIds.has(t.id),
          score: 0,
        }),
      );
  }, [tabs, query, includeArchive]);

  const displayItems = query.trim() ? results : quickJumpNotes;

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, includeArchive]);

  if (!isOpen) return null;

  const commitSelection = (item: SearchResult | undefined) => {
    if (!item) return;
    onSelectResult(item.tabId, item.blockId);
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        displayItems.length === 0 ? 0 : (prev + 1) % displayItems.length,
      );
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        displayItems.length === 0
          ? 0
          : (prev - 1 + displayItems.length) % displayItems.length,
      );
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      commitSelection(displayItems[selectedIndex]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/25 pt-[10vh] px-4"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search notes and tasks"
        className="w-full max-w-xl overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search input header */}
        <div className="flex items-center gap-2.5 border-b border-slate-200 px-3.5 py-2.5">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes, tasks, or #tags..."
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] font-mono text-slate-500 hover:bg-slate-50 whitespace-nowrap"
          >
            Esc
          </button>
        </div>

        {/* Filter strip */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3.5 py-1.5 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-600 select-none">
            <input
              type="checkbox"
              checked={includeArchive}
              onChange={(e) => setIncludeArchive(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-slate-900 focus:ring-slate-400"
            />
            <span>Include Archive</span>
          </label>

          <div className="flex items-center gap-2 text-[11px] text-slate-500 tabular-nums">
            {query.trim() && !includeArchive && archivedMatchCount > 0 && (
              <button
                type="button"
                onClick={() => setIncludeArchive(true)}
                className="inline-flex items-center gap-1 text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-900 whitespace-nowrap"
              >
                <Archive className="h-3 w-3" />
                +{archivedMatchCount} in Archive
              </button>
            )}
            {query.trim() && (
              <span>
                {results.length} {results.length === 1 ? 'result' : 'results'}
              </span>
            )}
          </div>
        </div>

        {/* Results list */}
        <div className="max-h-[55vh] overflow-y-auto py-1.5">
          {!query.trim() && (
            <div className="px-3.5 pb-1 pt-0.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Jump to note
            </div>
          )}

          {displayItems.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-sm text-slate-600">
                No matches for &ldquo;{query.trim()}&rdquo;
              </p>
              {!includeArchive && archivedMatchCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setIncludeArchive(true)}
                  className="mt-2 text-xs font-medium text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-slate-950"
                >
                  Show {archivedMatchCount} match
                  {archivedMatchCount === 1 ? '' : 'es'} in Archive
                </button>
              ) : (
                <p className="mt-1 text-xs text-slate-400">
                  Try searching by title, task text, or #tag.
                </p>
              )}
            </div>
          ) : (
            <ul>
              {displayItems.map((item, index) => {
                const isSelected = index === selectedIndex;
                const isCurrentNote = !item.blockId && item.tabId === activeTabId;
                const breadcrumb =
                  item.tabPath.length > 1
                    ? item.tabPath.join(' › ')
                    : item.tabTitle;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setSelectedIndex(index)}
                      onClick={() => commitSelection(item)}
                      className={`flex w-full items-start gap-2.5 px-3.5 py-2 text-left transition-colors ${
                        isSelected ? 'bg-slate-100' : 'hover:bg-slate-50'
                      }`}
                    >
                      <span className="mt-0.5">
                        <MatchKindIcon kind={item.matchKind} checked={item.checked} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`truncate text-sm ${
                              item.checked
                                ? 'text-slate-400 line-through'
                                : 'font-medium text-slate-900'
                            }`}
                          >
                            {item.snippet}
                          </span>
                          {isCurrentNote && (
                            <span className="text-[11px] text-slate-400 shrink-0">
                              Current
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500">
                          <span className="truncate">{breadcrumb}</span>
                          {item.isArchived && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-500">Archived</span>
                            </>
                          )}
                          {item.matchedTags.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate text-slate-400">
                                {item.matchedTags
                                  .slice(0, 3)
                                  .map((t) => `#${t}`)
                                  .join(' ')}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer keyboard hint */}
        <div className="flex items-center justify-between border-t border-slate-100 px-3.5 py-2 text-[11px] text-slate-400">
          <span>↑↓ Navigate · Enter Open · Esc Close</span>
          <span>Tip: prefix with # to filter tags</span>
        </div>
      </div>
    </div>
  );
};
