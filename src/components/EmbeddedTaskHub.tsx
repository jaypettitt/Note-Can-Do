import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Hash,
  Pin,
  Repeat,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  resolveTabColor,
  type ResolvedTabColor,
} from '../domain/tabColors';
import {
  createDefaultTaskHubConfig,
  getTasksForEmbeddedHub,
  normalizeTag,
} from '../domain/taskEngine';
import {
  en,
  formatLocaleDate,
  formatRepeatLabel,
  isDateOverdue,
} from '../i18n/en';
import type {
  CollatedTask,
  DocBlock,
  DocTab,
  TaskHubConfig,
  TaskHubScope,
  TaskSortMode,
} from '../types/doc';
import { InlineRichText } from './InlineRichText';

interface EmbeddedTaskHubProps {
  hostTab: DocTab;
  block: DocBlock;
  allTabs: DocTab[];
  allTags: string[];
  allCollatedTasks: CollatedTask[];
  onRenameHub: (nextTitle: string) => void;
  onUpdateConfig: (patch: Partial<TaskHubConfig>) => void;
  onRemoveHub: () => void;
  onToggleTask: (
    tabId: string,
    blockId: string,
    source?: 'inline' | 'hub',
  ) => void;
  onTogglePinTask: (tabId: string, blockId: string) => void;
  onOpenBlockMeta: (tabId: string, blockId: string) => void;
  onJumpToTab: (tabId: string) => void;
  onJumpToBlock: (tabId: string, blockId: string) => void;
}

const SCOPE_OPTIONS: { value: TaskHubScope; label: string }[] = [
  { value: 'branch', label: en.hub.scopeBranch },
  { value: 'children', label: en.hub.scopeChildren },
  { value: 'workspace', label: en.hub.scopeWorkspace },
];

export function EmbeddedTaskHub({
  hostTab,
  block,
  allTabs,
  allTags,
  allCollatedTasks,
  onRenameHub,
  onUpdateConfig,
  onRemoveHub,
  onToggleTask,
  onTogglePinTask,
  onOpenBlockMeta,
  onJumpToTab,
  onJumpToBlock,
}: EmbeddedTaskHubProps) {
  const config = block.hubConfig ?? createDefaultTaskHubConfig();
  const [filterOpen, setFilterOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [tagSearch, setTagSearch] = useState('');
  const [expanded, setExpanded] = useState(false);

  const matchingTasks = useMemo(
    () =>
      getTasksForEmbeddedHub(
        allTabs,
        allCollatedTasks,
        hostTab.id,
        config,
        searchQuery,
      ),
    [allTabs, allCollatedTasks, hostTab.id, config, searchQuery],
  );

  // Scoped tag counts so the filter picker surfaces tags actually used in this branch first
  const tagSuggestions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of matchingTasks) {
      for (const tag of task.effectiveTags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    const q = normalizeTag(tagSearch);
    const pool = q ? allTags.filter((t) => t.includes(q)) : allTags;
    const sorted = [...pool].sort((a, b) => {
      const aSelected = config.tags.includes(a) ? 0 : 1;
      const bSelected = config.tags.includes(b) ? 0 : 1;
      if (aSelected !== bSelected) return aSelected - bSelected;
      const countDiff = (counts.get(b) ?? 0) - (counts.get(a) ?? 0);
      if (countDiff !== 0) return countDiff;
      return a.localeCompare(b);
    });
    return q ? sorted.slice(0, 24) : sorted.slice(0, 14);
  }, [allTags, matchingTasks, config.tags, tagSearch]);

  const activeFilterCount =
    config.tags.length +
    (config.onlyWithDueDate ? 1 : 0) +
    (config.includeCompleted ? 1 : 0) +
    (!config.peripheryOnly ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const visibleTasks = expanded
    ? matchingTasks
    : matchingTasks.slice(0, config.limit || 8);

  const scopeLabel =
    SCOPE_OPTIONS.find((opt) => opt.value === config.scope)?.label ??
    en.hub.scopeBranch;

  const toggleFilterTag = (tag: string) => {
    const next = config.tags.includes(tag)
      ? config.tags.filter((t) => t !== tag)
      : [...config.tags, tag];
    onUpdateConfig({ tags: next });
  };

  const tabColorById = useMemo(() => {
    const map = new Map<string, ResolvedTabColor | null>();
    for (const tab of allTabs) {
      map.set(tab.id, resolveTabColor(allTabs, tab.id));
    }
    return map;
  }, [allTabs]);

  return (
    <section
      aria-label={block.text || en.hub.defaultTitle}
      className="my-5 overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#FAFAFB]/80"
    >
      {/* Calm single-row header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#E5E7EB]/80">
        <div className="flex-1 min-w-[180px]">
          <input
            type="text"
            value={block.text}
            onChange={(e) => onRenameHub(e.target.value)}
            placeholder={en.hub.defaultTitle}
            aria-label="Task Hub section title"
            className="w-full select-text rounded bg-transparent px-1 -mx-1 py-0.5 font-display text-sm font-semibold text-[#111827] placeholder:text-[#9CA3AF] hover:bg-[#F3F4F6]/80 focus:bg-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-[#93C5FD] transition-colors"
          />
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-[#6B7280]">
            <span>{scopeLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {matchingTasks.length}{' '}
              {matchingTasks.length === 1 ? 'task' : 'tasks'}
            </span>
            {config.tags.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[#1D4ED8]">
                  {config.tags.map((t) => `#${t}`).join(' ')}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setFilterOpen((v) => !v)}
            aria-expanded={filterOpen}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              filterOpen || activeFilterCount > 0
                ? 'bg-[#FFFFFF] text-[#1D4ED8] ring-1 ring-[#D1D5DB]'
                : 'text-[#4B5563] hover:bg-[#ECEEF2] hover:text-[#111827]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>
              {en.hub.filterButton}
              {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={onRemoveHub}
            title={en.hub.removeHub}
            aria-label={en.hub.removeHub}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#9CA3AF] hover:bg-[#ECEEF2] hover:text-[#DC2626] transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Collapsible Filter Panel (tucked away by default for calm reading) */}
      {filterOpen && (
        <div className="px-4 py-3.5 border-b border-[#E5E7EB] bg-[#FFFFFF] space-y-3 text-xs">
          {/* Scope selector */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-0.5 rounded-md bg-[#F3F4F6] p-0.5">
              {SCOPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onUpdateConfig({ scope: opt.value })}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    config.scope === opt.value
                      ? 'bg-[#FFFFFF] text-[#111827] shadow-xs'
                      : 'text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <select
              aria-label="Sort tasks"
              value={config.sortMode}
              onChange={(e) =>
                onUpdateConfig({ sortMode: e.target.value as TaskSortMode })
              }
              className="rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-2 py-1 text-xs text-[#374151] focus:border-[#1D4ED8] focus:outline-none"
            >
              <option value="salience">{en.hub.sortSalience}</option>
              <option value="tag-count">{en.hub.sortTagCount}</option>
              <option value="tab-order">{en.hub.sortTabOrder}</option>
            </select>
          </div>

          {/* Search tasks + Searchable tag picker */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#9CA3AF]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={en.hub.searchPlaceholder}
                className="w-full rounded-md border border-[#D1D5DB] bg-[#FFFFFF] pl-8 pr-2.5 py-1.5 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
            <div className="relative">
              <Hash
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#9CA3AF]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={tagSearch}
                onChange={(e) => setTagSearch(e.target.value)}
                placeholder={en.hub.tagFilterPlaceholder}
                className="w-full rounded-md border border-[#D1D5DB] bg-[#FFFFFF] pl-8 pr-2.5 py-1.5 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#1D4ED8] focus:outline-none"
              />
            </div>
          </div>

          {tagSuggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {tagSuggestions.map((tag) => {
                const active = config.tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleFilterTag(tag)}
                    aria-pressed={active}
                    className={`rounded-md border px-2 py-0.5 font-mono text-xs transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8] font-medium'
                        : 'border-[#E5E7EB] bg-[#FAFAFB] text-[#4B5563] hover:border-[#D1D5DB] hover:text-[#111827]'
                    }`}
                  >
                    #{tag}
                  </button>
                );
              })}
              {config.tags.length > 0 && (
                <button
                  type="button"
                  onClick={() => onUpdateConfig({ tags: [] })}
                  className="text-xs text-[#6B7280] hover:text-[#111827] underline ml-1"
                >
                  Clear tags
                </button>
              )}
            </div>
          )}

          {/* Clean behavior toggles */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-[#4B5563]">
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={config.peripheryOnly}
                onChange={(e) =>
                  onUpdateConfig({ peripheryOnly: e.target.checked })
                }
                className="rounded border-[#D1D5DB] accent-[#1D4ED8]"
              />
              <span>{en.hub.peripheryOnly}</span>
            </label>

            {config.scope !== 'workspace' && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={config.includeBridged}
                  onChange={(e) =>
                    onUpdateConfig({ includeBridged: e.target.checked })
                  }
                  className="rounded border-[#D1D5DB] accent-[#1D4ED8]"
                />
                <span>{en.hub.includeBridged}</span>
              </label>
            )}

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={config.includeCompleted}
                onChange={(e) =>
                  onUpdateConfig({ includeCompleted: e.target.checked })
                }
                className="rounded border-[#D1D5DB] accent-[#1D4ED8]"
              />
              <span>{en.hub.showCompleted}</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={config.onlyWithDueDate}
                onChange={(e) =>
                  onUpdateConfig({ onlyWithDueDate: e.target.checked })
                }
                className="rounded border-[#D1D5DB] accent-[#1D4ED8]"
              />
              <span>{en.hub.onlyDueDates}</span>
            </label>
          </div>
        </div>
      )}

      {/* Task Rows */}
      {visibleTasks.length === 0 ? (
        <div className="px-4 py-6 text-center">
          <p className="text-sm font-medium text-[#374151]">
            {en.hub.emptyTitle}
          </p>
          <p className="mt-1 text-xs text-[#6B7280]">
            {en.hub.emptyDescription}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-[#E5E7EB]/70">
          {visibleTasks.map((task) => {
            const overdue = isDateOverdue(task.dueDate, task.checked);
            const repeatLabel = formatRepeatLabel(task.repeat);
            const shownTags = task.effectiveTags.slice(0, 3);
            const extraTagCount = task.effectiveTags.length - shownTags.length;
            const isSameTab = task.tabId === hostTab.id;
            const contextLabel = isSameTab
              ? task.headingContext || 'This document'
              : task.tabTitle;
            const taskColor = tabColorById.get(task.tabId) ?? null;

            return (
              <li
                key={`${task.tabId}-${task.blockId}`}
                style={
                  taskColor
                    ? { backgroundColor: taskColor.surfaceHex }
                    : undefined
                }
                className={`group flex items-start justify-between gap-3 px-4 py-2.5 transition-all ${
                  taskColor
                    ? 'hover:brightness-[0.97]'
                    : 'hover:bg-[#FFFFFF]'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={task.checked}
                    aria-label={`Toggle task: ${task.text}`}
                    onClick={() =>
                      onToggleTask(task.tabId, task.blockId, 'hub')
                    }
                    className={`mt-0.5 flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-[4px] border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                      task.checked
                        ? 'border-[#16A34A] bg-[#16A34A] text-white'
                        : 'border-[#9CA3AF] bg-[#FFFFFF] hover:border-[#1D4ED8]'
                    }`}
                  >
                    {task.checked && (
                      <Check className="h-3 w-3 stroke-[2.75]" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-sm leading-snug ${
                        task.checked
                          ? taskColor
                            ? 'text-[#6B7280] line-through'
                            : 'text-[#9CA3AF] line-through'
                          : 'text-[#111827]'
                      }`}
                    >
                      <InlineRichText
                        text={task.text}
                        tabs={allTabs}
                        currentTabId={task.tabId}
                        onJumpToTab={onJumpToTab}
                        onJumpToBlock={onJumpToBlock}
                      />
                    </div>

                    {/* Clean, unboxed single-line metadata */}
                    <div
                      className={`mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs ${
                        taskColor ? 'text-[#4B5563]' : 'text-[#6B7280]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onJumpToBlock(task.tabId, task.blockId)}
                        className="hover:text-[#1D4ED8] hover:underline truncate max-w-[200px]"
                      >
                        {contextLabel}
                      </button>

                      {!task.isLeaf && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {en.hub.subtasksProgress(
                              task.childDone,
                              task.childTotal,
                            )}
                          </span>
                        </>
                      )}

                      {task.bridgedTabs.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#1D4ED8]">
                            {en.hub.bridgesTabs(task.bridgedTabs.length)}
                          </span>
                        </>
                      )}

                      {shownTags.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[#4B5563]">
                            {shownTags.map((t) => `#${t}`).join(' ')}
                            {extraTagCount > 0 ? ` +${extraTagCount}` : ''}
                          </span>
                        </>
                      )}

                      {repeatLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-0.5">
                            <Repeat className="h-3 w-3" />
                            <span>
                              {task.isSleepingRepeat && task.nextEligibleDate
                                ? `Returns ${formatLocaleDate(task.nextEligibleDate)}`
                                : repeatLabel}
                            </span>
                          </span>
                        </>
                      )}

                      {task.dueDate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-mono tabular-nums ${
                              overdue ? 'text-[#DC2626] font-medium' : ''
                            }`}
                          >
                            {formatLocaleDate(task.dueDate)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Quiet hover/focus actions */}
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                  <button
                    type="button"
                    onClick={() => onTogglePinTask(task.tabId, task.blockId)}
                    title={task.pinned ? en.hub.unpin : en.hub.pinToTop}
                    aria-label={task.pinned ? en.hub.unpin : en.hub.pinToTop}
                    className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
                      task.pinned
                        ? 'text-[#1D4ED8] bg-[#EFF6FF]'
                        : taskColor
                          ? 'text-[#4B5563] hover:bg-black/10 hover:text-[#111827]'
                          : 'text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]'
                    }`}
                  >
                    <Pin className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenBlockMeta(task.tabId, task.blockId)}
                    title="Edit tags, repeat & due date"
                    aria-label={`Edit details for ${task.text}`}
                    className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
                      taskColor
                        ? 'text-[#4B5563] hover:bg-black/10 hover:text-[#111827]'
                        : 'text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]'
                    }`}
                  >
                    <Hash className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onJumpToBlock(task.tabId, task.blockId)}
                    title="Open in document"
                    aria-label={`Open ${task.text} in document`}
                    className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
                      taskColor
                        ? 'text-[#4B5563] hover:bg-black/10 hover:text-[#1D4ED8]'
                        : 'text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#1D4ED8]'
                    }`}
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Quiet expand/collapse footer when capped */}
      {matchingTasks.length > (config.limit || 8) && (
        <div className="border-t border-[#E5E7EB]/80 px-4 py-2 flex justify-center">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#4B5563] hover:text-[#1D4ED8] transition-colors"
          >
            {expanded ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>Show top {config.limit || 8}</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                <span>Show all {matchingTasks.length} tasks</span>
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
}
