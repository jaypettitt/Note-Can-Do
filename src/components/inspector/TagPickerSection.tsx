import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Hash, Search, Trash2, X } from 'lucide-react';
import { countTagUsages, normalizeTag } from '../../domain/taskEngine';
import { en } from '../../i18n/en';
import type { DocTab, InheritedTag } from '../../types/doc';

interface TagPickerSectionProps {
  resetKey: string;
  tabs: DocTab[];
  availableTags: string[];
  directTags: string[];
  inheritedNonDirect: InheritedTag[];
  tagsHint: string;
  onToggleTag: (tag: string) => void;
  onAddTagOption: (rawTag: string) => string;
  onRenameTag: (oldTag: string, newTag: string) => void;
  onDeleteTag: (tag: string) => void;
}

function sourceLabelText(item: InheritedTag): string {
  if (item.source === 'tab') return `from note: ${item.sourceLabel}`;
  if (item.source === 'heading') return `from heading: ${item.sourceLabel}`;
  return `from parent task: ${item.sourceLabel}`;
}

export function TagPickerSection({
  resetKey,
  tabs,
  availableTags,
  directTags,
  inheritedNonDirect,
  tagsHint,
  onToggleTag,
  onAddTagOption,
  onRenameTag,
  onDeleteTag,
}: TagPickerSectionProps) {
  const [tagFilter, setTagFilter] = useState('');
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [editingTagValue, setEditingTagValue] = useState('');
  const [pendingMerge, setPendingMerge] = useState<{
    fromTag: string;
    toTag: string;
  } | null>(null);
  const [pendingDeleteTag, setPendingDeleteTag] = useState<string | null>(null);
  const [renameNotice, setRenameNotice] = useState<string | null>(null);
  const tagRenameInputRef = useRef<HTMLInputElement | null>(null);
  const clickTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setTagFilter('');
    setEditingTag(null);
    setEditingTagValue('');
    setPendingMerge(null);
    setPendingDeleteTag(null);
    setRenameNotice(null);
  }, [resetKey]);

  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!editingTag || pendingMerge || pendingDeleteTag) return;
    const input = tagRenameInputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, [editingTag, pendingMerge, pendingDeleteTag]);

  // Capture Escape while merge/delete confirmation or inline tag edit is active so the drawer stays open
  useEffect(() => {
    if (!pendingMerge && !pendingDeleteTag && !editingTag) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (pendingDeleteTag) {
        setPendingDeleteTag(null);
        return;
      }
      if (pendingMerge) {
        setPendingMerge(null);
        return;
      }
      if (editingTag) {
        setEditingTag(null);
        setEditingTagValue('');
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [editingTag, pendingMerge, pendingDeleteTag]);

  const normalizedFilter = normalizeTag(tagFilter);

  // Order tags cleanly: selected direct tags first, then alphabetical; keep unfiltered view compact
  const visibleTagOptions = useMemo(() => {
    const matching = normalizedFilter
      ? availableTags.filter((t) => t.includes(normalizedFilter))
      : availableTags;

    const sorted = [...matching].sort((a, b) => {
      const aDirect = directTags.includes(a) ? 0 : 1;
      const bDirect = directTags.includes(b) ? 0 : 1;
      if (aDirect !== bDirect) return aDirect - bDirect;
      return a.localeCompare(b);
    });

    if (!normalizedFilter && sorted.length > 20) {
      return sorted.slice(0, 20);
    }
    return sorted;
  }, [availableTags, normalizedFilter, directTags]);

  const hiddenTagCount =
    !normalizedFilter && availableTags.length > visibleTagOptions.length
      ? availableTags.length - visibleTagOptions.length
      : 0;

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!normalizedFilter) return;
    onAddTagOption(normalizedFilter);
    if (!directTags.includes(normalizedFilter)) {
      onToggleTag(normalizedFilter);
    }
    setTagFilter('');
  };

  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-[#111827]">
          {en.meta.tagsHeading}
        </h3>
        <p className="text-xs text-[#6B7280] mt-0.5 leading-relaxed">
          {tagsHint} Click to toggle · Double-click any tag to rename or delete.
        </p>
      </div>

      <form onSubmit={handleFilterSubmit} className="flex gap-2">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#9CA3AF]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            placeholder={en.meta.filterOrAddTagPlaceholder}
            className="w-full rounded-md border border-[#D1D5DB] bg-[#FFFFFF] pl-8 pr-3 py-1.5 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/15"
          />
        </div>
        {normalizedFilter && (
          <button
            type="submit"
            className="rounded-md bg-[#1D4ED8] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF] whitespace-nowrap"
          >
            {availableTags.includes(normalizedFilter)
              ? `Toggle #${normalizedFilter}`
              : `+ #${normalizedFilter}`}
          </button>
        )}
      </form>

      <div className="max-h-40 overflow-y-auto flex flex-wrap gap-1.5 py-0.5">
        {visibleTagOptions.map((tag) => {
          const isDirect = directTags.includes(tag);
          const isInherited = inheritedNonDirect.some((i) => i.tag === tag);
          const isEditingThis = editingTag === tag;

          const commitTagRename = () => {
            const cleaned = normalizeTag(editingTagValue);
            if (!cleaned || cleaned === tag) {
              setEditingTag(null);
              setEditingTagValue('');
              return;
            }
            if (availableTags.includes(cleaned)) {
              setPendingMerge({ fromTag: tag, toTag: cleaned });
              return;
            }
            onRenameTag(tag, cleaned);
            setEditingTag(null);
            setEditingTagValue('');
            setPendingMerge(null);
            setRenameNotice(
              `Renamed #${tag} to #${cleaned} across the workspace.`,
            );
          };

          if (isEditingThis) {
            return (
              <form
                key={tag}
                onSubmit={(e) => {
                  e.preventDefault();
                  commitTagRename();
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[#1D4ED8] bg-[#FFFFFF] px-2 py-0.5 ring-2 ring-[#1D4ED8]/15"
              >
                <Hash className="h-3 w-3 shrink-0 text-[#1D4ED8]" />
                <input
                  ref={tagRenameInputRef}
                  type="text"
                  value={editingTagValue}
                  aria-label={`Rename tag #${tag}`}
                  onChange={(e) => {
                    setEditingTagValue(e.target.value);
                    setPendingMerge(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setEditingTag(null);
                      setEditingTagValue('');
                      setPendingMerge(null);
                    }
                  }}
                  style={{
                    width: `${Math.max(6, editingTagValue.length + 2)}ch`,
                  }}
                  className="min-w-[4rem] max-w-[14rem] bg-transparent font-mono text-xs text-[#111827] focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Confirm tag rename"
                  className="flex h-4 w-4 items-center justify-center rounded text-[#1D4ED8] hover:bg-[#EFF6FF]"
                >
                  <Check className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const usages = countTagUsages(tabs, tag);
                    if (usages.total === 0) {
                      onDeleteTag(tag);
                      setEditingTag(null);
                      setEditingTagValue('');
                      setPendingMerge(null);
                      setPendingDeleteTag(null);
                      setRenameNotice(`Deleted unused tag #${tag}.`);
                    } else {
                      setPendingMerge(null);
                      setPendingDeleteTag(tag);
                    }
                  }}
                  title="Delete tag from workspace"
                  aria-label={`Delete tag #${tag}`}
                  className="flex h-4 w-4 items-center justify-center rounded text-[#6B7280] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingTag(null);
                    setEditingTagValue('');
                    setPendingMerge(null);
                    setPendingDeleteTag(null);
                  }}
                  aria-label="Cancel tag rename"
                  className="flex h-4 w-4 items-center justify-center rounded text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
                >
                  <X className="h-3 w-3" />
                </button>
              </form>
            );
          }

          return (
            <button
              key={tag}
              type="button"
              onClick={() => {
                if (clickTimerRef.current !== null) {
                  window.clearTimeout(clickTimerRef.current);
                }
                clickTimerRef.current = window.setTimeout(() => {
                  clickTimerRef.current = null;
                  onToggleTag(tag);
                }, 180);
              }}
              onDoubleClick={(e) => {
                e.preventDefault();
                if (clickTimerRef.current !== null) {
                  window.clearTimeout(clickTimerRef.current);
                  clickTimerRef.current = null;
                }
                setEditingTag(tag);
                setEditingTagValue(tag);
                setPendingMerge(null);
                setPendingDeleteTag(null);
                setRenameNotice(null);
              }}
              title="Click to toggle · Double-click to rename or delete"
              aria-pressed={isDirect}
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-mono transition-colors whitespace-nowrap ${
                isDirect
                  ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8] font-medium'
                  : isInherited
                    ? 'border-[#D1D5DB] border-dashed bg-[#F9FAFB] text-[#4B5563] hover:border-[#1D4ED8]'
                    : 'border-[#E5E7EB] bg-[#FFFFFF] text-[#374151] hover:border-[#D1D5DB] hover:bg-[#F9FAFB]'
              }`}
            >
              <Hash className="h-3 w-3 shrink-0 opacity-70" />
              <span>{tag}</span>
            </button>
          );
        })}
      </div>

      {pendingMerge &&
        (() => {
          const usages = countTagUsages(tabs, pendingMerge.fromTag);
          const usageSummary =
            usages.total === 0
              ? 'currently unused'
              : usages.total === 1
                ? '1 use'
                : `${usages.total} uses`;
          return (
            <div
              role="alertdialog"
              aria-label="Confirm tag merge"
              className="rounded-lg border border-[#F59E0B]/50 bg-[#FFFBEB] p-3 space-y-2.5 text-xs"
            >
              <div className="flex items-start gap-2 text-[#92400E]">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#D97706]" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    #{pendingMerge.toTag} already exists
                  </p>
                  <p className="leading-relaxed">
                    Merge{' '}
                    <span className="font-mono font-medium">
                      #{pendingMerge.fromTag}
                    </span>{' '}
                    ({usageSummary}) into{' '}
                    <span className="font-mono font-medium">
                      #{pendingMerge.toTag}
                    </span>
                    ? Every note, heading, task, and Task Hub using it will
                    update and duplicates will be merged cleanly.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingMerge(null)}
                  className="rounded border border-[#D1D5DB] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB]"
                >
                  Keep editing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingMerge(null);
                    setEditingTag(null);
                    setEditingTagValue('');
                  }}
                  className="rounded px-2 py-1 text-xs text-[#6B7280] hover:text-[#111827]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onRenameTag(pendingMerge.fromTag, pendingMerge.toTag);
                    setRenameNotice(
                      `Merged #${pendingMerge.fromTag} into #${pendingMerge.toTag} across the workspace.`,
                    );
                    setPendingMerge(null);
                    setEditingTag(null);
                    setEditingTagValue('');
                  }}
                  className="rounded bg-[#D97706] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#B45309]"
                >
                  Merge into #{pendingMerge.toTag}
                </button>
              </div>
            </div>
          );
        })()}

      {pendingDeleteTag &&
        (() => {
          const usages = countTagUsages(tabs, pendingDeleteTag);
          const parts: string[] = [];
          if (usages.tabs > 0) {
            parts.push(`${usages.tabs} ${usages.tabs === 1 ? 'note' : 'notes'}`);
          }
          if (usages.blocks > 0) {
            parts.push(
              `${usages.blocks} ${usages.blocks === 1 ? 'task or heading' : 'tasks & headings'}`,
            );
          }
          if (usages.hubs > 0) {
            parts.push(
              `${usages.hubs} ${usages.hubs === 1 ? 'Task Hub' : 'Task Hubs'}`,
            );
          }
          return (
            <div
              role="alertdialog"
              aria-label="Confirm tag deletion"
              className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 space-y-2.5 text-xs"
            >
              <div className="flex items-start gap-2 text-[#991B1B]">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#DC2626]" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    Remove <span className="font-mono">#{pendingDeleteTag}</span>{' '}
                    everywhere?
                  </p>
                  <p className="leading-relaxed text-[#7F1D1D]">
                    Currently used in {parts.join(', ')}. Deleting removes this
                    tag from all of them (you can press Undo right after).
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingDeleteTag(null)}
                  className="rounded border border-[#D1D5DB] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteTag(pendingDeleteTag);
                    setRenameNotice(
                      `Removed #${pendingDeleteTag} across the workspace.`,
                    );
                    setPendingDeleteTag(null);
                    setEditingTag(null);
                    setEditingTagValue('');
                  }}
                  className="rounded bg-[#DC2626] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#B91C1C]"
                >
                  Remove everywhere
                </button>
              </div>
            </div>
          );
        })()}

      {renameNotice && !pendingMerge && !pendingDeleteTag && (
        <p role="status" className="text-xs text-[#15803D]">
          {renameNotice}
        </p>
      )}

      {hiddenTagCount > 0 && (
        <p className="text-xs text-[#6B7280]">
          Showing {visibleTagOptions.length} of {availableTags.length} tags —
          type above to search all tags.
        </p>
      )}

      {/* Transparent Inherited Provenance */}
      {inheritedNonDirect.length > 0 && (
        <div className="pt-2 border-t border-[#F3F4F6] space-y-1.5">
          <div className="text-xs font-medium text-[#6B7280]">
            {en.meta.inheritedHeading}
          </div>
          <ul className="space-y-1 text-xs text-[#4B5563]">
            {inheritedNonDirect.map((item) => (
              <li
                key={`${item.source}-${item.tag}`}
                className="flex items-baseline justify-between gap-2"
              >
                <span className="font-mono text-[#111827]">#{item.tag}</span>
                <span className="text-[#6B7280] truncate">
                  {sourceLabelText(item)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
