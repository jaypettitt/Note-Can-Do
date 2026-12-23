import { useEffect, useRef } from 'react';
import {
  ArrowDownUp,
  ChevronDown,
  ChevronRight,
  Cloud,
  FileText,
  Hash,
  Home,
  ListChecks,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { resolveTabColor } from '../../domain/tabColors';
import {
  ARCHIVE_TAB_ID,
  COMPLETED_TASKS_TAB_ID,
  getTabHeadings,
  isTabInArchive,
} from '../../domain/taskEngine';
import { en } from '../../i18n/en';
import type { DocSidebarProps } from './types';
import { useSidebarDragDrop } from './useSidebarDragDrop';

/**
 * Primary Note Can Do sidebar:
 * - Click anywhere on a collapsed note row to select & expand; click an already-selected
 *   expanded row (or the chevron directly) to collapse, with a 220ms double-click guard.
 * - Double-click a note row to open the Note Details drawer (editable title, colour, tags, links).
 * - Subtle typography-relative 0.5rem stepped left edge for nested colored note blocks.
 * - Pinned active-note Move to Trash / Restore & Delete permanently bar above the static bottom utilities.
 */
export function Sidebar({
  tabs,
  collatedTasks,
  activeTabId,
  onCloseMobile,
  onSelectTab,
  onJumpToHeading,
  onAddTab,
  onToggleCollapse,
  onOpenTabSettings,
  onDeleteTab,
  onArchiveTab,
  onRestoreTab,
  onReorderTabs,
  onMoveBlockToTab,
  driveUserLabel,
  onOpenSearch,
  onOpenDriveSync,
  onOpenPortability,
  onResetSample,
  onClearWorkspace,
}: DocSidebarProps) {
  const {
    draggingTabId,
    dropIndicator,
    handleTabDragStart,
    handleTabDragEnd,
    handleTabDragOver,
    handleTabDragLeave,
    handleTabDrop,
  } = useSidebarDragDrop({ tabs, onReorderTabs, onMoveBlockToTab });

  const lastRowToggleRef = useRef<{ tabId: string; time: number } | null>(null);
  const pendingToggleTimerRef = useRef<number | null>(null);

  const clearPendingToggle = () => {
    if (pendingToggleTimerRef.current !== null) {
      window.clearTimeout(pendingToggleTimerRef.current);
      pendingToggleTimerRef.current = null;
    }
  };

  useEffect(() => clearPendingToggle, []);

  const rootDoc = tabs.find((t) => t.isRootDoc) ?? tabs[0] ?? null;

  const openTaskCountForTab = (tabId: string) =>
    collatedTasks.filter(
      (t) => t.tabId === tabId && !t.checked && t.isActionable,
    ).length;

  const renderTabTree = (parentId: string | null, depth: number) => {
    const children = tabs
      .filter((t) => t.parentId === parentId)
      .sort((a, b) => {
        if (parentId === null) {
          if (a.id === ARCHIVE_TAB_ID) return 1;
          if (b.id === ARCHIVE_TAB_ID) return -1;
        }
        if (parentId === ARCHIVE_TAB_ID) {
          if (a.id === COMPLETED_TASKS_TAB_ID) return -1;
          if (b.id === COMPLETED_TASKS_TAB_ID) return 1;
          const aTime = a.meta.archivedAt ? Date.parse(a.meta.archivedAt) : NaN;
          const bTime = b.meta.archivedAt ? Date.parse(b.meta.archivedAt) : NaN;
          if (!Number.isNaN(aTime) && !Number.isNaN(bTime) && bTime !== aTime) {
            return bTime - aTime;
          }
        }
        return a.order - b.order;
      });

    if (children.length === 0) return null;

    return (
      <ul
        role={depth === 0 ? 'tree' : 'group'}
        aria-label={depth === 0 ? en.nav.documentsHeading : undefined}
        className="space-y-0.5"
      >
        {children.map((tab) => {
          const hasSubTabs = tabs.some((t) => t.parentId === tab.id);
          const isActive = activeTabId === tab.id;
          const headings = isActive ? getTabHeadings(tab) : [];
          const isRoot = Boolean(tab.isRootDoc);
          const isArchive = tab.id === ARCHIVE_TAB_ID;
          const isCompletedTasks = tab.id === COMPLETED_TASKS_TAB_ID;
          const isSystemArchiveNode = isArchive || isCompletedTasks;
          const isArchived = isTabInArchive(tabs, tab.id);
          const openLeaves = isArchived ? 0 : openTaskCountForTab(tab.id);
          const tabColor = isSystemArchiveNode
            ? null
            : resolveTabColor(tabs, tab.id);
          const isDragging = draggingTabId === tab.id;
          const isDropTarget = dropIndicator?.targetTabId === tab.id;
          const dropPos = isDropTarget ? dropIndicator.position : null;
          const isNestHighlight = isDropTarget && dropPos === 'inside';

          const rowIndentRem = Math.min(depth, 6) * 0.5;

          return (
            <li
              key={tab.id}
              role="treeitem"
              aria-expanded={hasSubTabs ? !tab.collapsed : undefined}
              aria-selected={isActive}
              className={`relative ${
                depth === 0 && isArchive
                  ? 'mt-3 pt-3 border-t border-[#E5E7EB]/80'
                  : ''
              }`}
            >
              {isDropTarget && dropPos === 'before' && (
                <div
                  aria-hidden="true"
                  style={{ left: `${rowIndentRem}rem` }}
                  className="pointer-events-none absolute -top-[2px] right-0 z-20 h-[2px] rounded-full bg-[#1D4ED8]"
                />
              )}

              <div
                draggable={!isSystemArchiveNode}
                onClick={(e) => {
                  clearPendingToggle();
                  if (e.detail > 1) return;
                  onSelectTab(tab.id);
                  if (hasSubTabs) {
                    if (isActive) {
                      lastRowToggleRef.current = null;
                      if (isSystemArchiveNode) {
                        onToggleCollapse(tab.id);
                      } else {
                        pendingToggleTimerRef.current = window.setTimeout(() => {
                          pendingToggleTimerRef.current = null;
                          onToggleCollapse(tab.id);
                        }, 220);
                      }
                    } else if (tab.collapsed) {
                      onToggleCollapse(tab.id);
                      lastRowToggleRef.current = {
                        tabId: tab.id,
                        time: Date.now(),
                      };
                    } else {
                      lastRowToggleRef.current = null;
                      onCloseMobile();
                    }
                  } else {
                    lastRowToggleRef.current = null;
                    onCloseMobile();
                  }
                }}
                onDoubleClick={(e) => {
                  if (isSystemArchiveNode) return;
                  e.stopPropagation();
                  clearPendingToggle();
                  const recentToggle = lastRowToggleRef.current;
                  if (
                    recentToggle &&
                    recentToggle.tabId === tab.id &&
                    Date.now() - recentToggle.time < 500
                  ) {
                    onToggleCollapse(tab.id);
                    lastRowToggleRef.current = null;
                  }
                  onOpenTabSettings(tab.id);
                  onCloseMobile();
                }}
                onDragStart={(e) => {
                  clearPendingToggle();
                  if (isSystemArchiveNode) {
                    e.preventDefault();
                    return;
                  }
                  handleTabDragStart(e, tab.id);
                }}
                onDragEnd={handleTabDragEnd}
                onDragOver={(e) => handleTabDragOver(e, tab)}
                onDragLeave={(e) => handleTabDragLeave(e, tab.id)}
                onDrop={(e) => handleTabDrop(e, tab)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onOpenTabSettings(tab.id);
                }}
                style={{
                  marginLeft: rowIndentRem > 0 ? `${rowIndentRem}rem` : undefined,
                  backgroundColor: isNestHighlight
                    ? '#EFF6FF'
                    : tabColor
                      ? isActive
                        ? tabColor.activeSurfaceHex
                        : tabColor.surfaceHex
                      : undefined,
                  boxShadow: isNestHighlight
                    ? 'inset 0 0 0 1.5px #1D4ED8'
                    : isActive && tabColor
                      ? `inset 0 0 0 1.5px ${tabColor.borderHex}`
                      : undefined,
                }}
                className={`group flex items-center gap-1 rounded-md px-1.5 py-1.5 text-sm transition-all duration-150 cursor-pointer select-none ${
                  isDragging ? 'opacity-40' : ''
                } ${
                  isNestHighlight
                    ? 'text-[#1D4ED8] font-medium'
                    : isActive
                      ? tabColor
                        ? 'text-[#111827] font-semibold'
                        : 'bg-[#FFFFFF] text-[#111827] font-medium ring-1 ring-[#E5E7EB]'
                      : tabColor
                        ? 'text-[#111827] hover:brightness-[0.95]'
                        : 'text-[#374151] hover:bg-[#ECEEF2] hover:text-[#111827]'
                }`}
              >
                {hasSubTabs ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      clearPendingToggle();
                      onToggleCollapse(tab.id);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    aria-label={
                      tab.collapsed ? 'Expand sub-notes' : 'Collapse sub-notes'
                    }
                    style={tabColor ? { color: tabColor.iconHex } : undefined}
                    className="flex h-6 w-5 items-center justify-center rounded text-[#6B7280] hover:text-[#111827] shrink-0"
                  >
                    {tab.collapsed ? (
                      <ChevronRight className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                ) : (
                  <span
                    style={tabColor ? { color: tabColor.iconHex } : undefined}
                    className="flex h-6 w-5 items-center justify-center shrink-0 text-[#9CA3AF]"
                  >
                    {isRoot ? (
                      <Home className="h-3.5 w-3.5 text-[#4B5563]" />
                    ) : isArchive ? (
                      <Trash2 className="h-3.5 w-3.5 text-[#6B7280]" />
                    ) : isCompletedTasks ? (
                      <ListChecks className="h-3.5 w-3.5 text-[#6B7280]" />
                    ) : (
                      <FileText className="h-3.5 w-3.5" />
                    )}
                  </span>
                )}

                <button
                  type="button"
                  title={
                    isArchive
                      ? hasSubTabs
                        ? tab.collapsed
                          ? 'Click to expand deleted notes (never auto-purged)'
                          : isActive
                            ? 'Click to collapse deleted notes'
                            : 'Deleted notes (never auto-purged)'
                        : 'Deleted notes (never auto-purged)'
                      : isCompletedTasks
                        ? 'Legacy archived completed tasks'
                        : hasSubTabs
                          ? tab.collapsed
                            ? 'Click to expand · Double-click for details'
                            : isActive
                              ? 'Click to collapse · Double-click for details'
                              : 'Double-click for details'
                          : 'Double-click for details'
                  }
                  className={`flex-1 flex items-center gap-1.5 truncate text-left py-0.5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8] rounded-sm ${
                    isSystemArchiveNode && !isActive ? 'text-[#6B7280]' : ''
                  }`}
                >
                  {isRoot && hasSubTabs && (
                    <Home className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
                  )}
                  {isArchive && hasSubTabs && (
                    <Trash2 className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
                  )}
                  <span className="truncate">
                    {isArchive && tab.title === 'Archive'
                      ? 'Trash'
                      : tab.title || en.editor.untitledTab}
                  </span>
                </button>

                {isNestHighlight ? (
                  <span className="text-[10px] font-medium text-[#1D4ED8] px-1 shrink-0 whitespace-nowrap">
                    {dropIndicator?.kind === 'block' ? 'Move here' : 'Nest inside'}
                  </span>
                ) : (
                  <>
                    {openLeaves > 0 && (
                      <span
                        className={`font-mono text-xs tabular-nums px-1 group-hover:hidden shrink-0 ${
                          tabColor ? 'text-[#374151]' : 'text-[#6B7280]'
                        }`}
                        title={`${openLeaves} open actionable tasks`}
                      >
                        {openLeaves}
                      </span>
                    )}

                    {!isSystemArchiveNode && (
                      <div className="hidden group-hover:flex group-focus-within:flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddTab(tab.id);
                            onCloseMobile();
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                          title={en.nav.newSubTab}
                          aria-label={`${en.nav.newSubTab} under ${tab.title || en.editor.untitledTab}`}
                          className={`flex h-6 w-6 items-center justify-center rounded ${
                            tabColor
                              ? 'text-[#374151] hover:bg-black/10 hover:text-[#111827]'
                              : 'text-[#6B7280] hover:bg-[#E5E7EB] hover:text-[#111827]'
                          }`}
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenTabSettings(tab.id);
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                          title={en.nav.tabSettings}
                          aria-label={`${en.nav.tabSettings} for ${tab.title || en.editor.untitledTab}`}
                          className={`flex h-6 w-6 items-center justify-center rounded ${
                            tabColor
                              ? 'text-[#374151] hover:bg-black/10 hover:text-[#111827]'
                              : 'text-[#6B7280] hover:bg-[#E5E7EB] hover:text-[#111827]'
                          }`}
                        >
                          <Hash className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>

              {isDropTarget && dropPos === 'after' && (
                <div
                  aria-hidden="true"
                  style={{ left: `${rowIndentRem}rem` }}
                  className="pointer-events-none absolute -bottom-[2px] right-0 z-20 h-[2px] rounded-full bg-[#1D4ED8]"
                />
              )}

              {/* Heading Outline directly under the active tab */}
              {isActive && headings.length > 0 && (
                <ul
                  aria-label={en.nav.outlineHeading}
                  className="mt-0.5 mb-1.5 space-y-0.5"
                >
                  {headings.map((h) => (
                    <li key={h.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onJumpToHeading(tab.id, h.id);
                          onCloseMobile();
                        }}
                        style={{
                          paddingLeft: `${rowIndentRem + 1.75 + (h.level - 1) * 0.625}rem`,
                        }}
                        className="flex w-full items-center justify-between gap-2 py-1 pr-3 text-left text-xs text-[#6B7280] hover:text-[#1D4ED8] transition-colors rounded-sm focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                      >
                        <span className="truncate">{h.text}</span>
                        {h.tags.length > 0 && (
                          <span className="font-mono text-[10px] text-[#9CA3AF] shrink-0">
                            #{h.tags[0]}
                            {h.tags.length > 1 ? ` +${h.tags.length - 1}` : ''}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {hasSubTabs && !tab.collapsed && renderTabTree(tab.id, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="flex h-full flex-col bg-[#F4F5F7] border-r border-[#E5E7EB]">
      <div className="flex h-12 items-center justify-between px-4 border-b border-[#E5E7EB]">
        <button
          type="button"
          onClick={() => {
            if (rootDoc) onSelectTab(rootDoc.id);
            onCloseMobile();
          }}
          className="font-display text-base font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] rounded-sm"
        >
          {en.app.workingName}
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label={en.nav.closeMenu}
          className="lg:hidden flex h-9 w-9 items-center justify-center rounded-md text-[#4B5563] hover:bg-[#E5E7EB] hover:text-[#111827]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        <button
          type="button"
          onClick={() => {
            onOpenSearch();
            onCloseMobile();
          }}
          className="mb-3 flex w-full items-center justify-between gap-2 rounded-md border border-[#E5E7EB] bg-[#FFFFFF] px-2.5 py-1.5 text-xs text-[#6B7280] hover:border-[#D1D5DB] hover:text-[#111827] transition-colors"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 shrink-0 text-[#9CA3AF]" />
            <span>Search notes...</span>
          </span>
          <kbd className="font-mono text-[10px] text-[#9CA3AF] shrink-0">
            ⌘K
          </kbd>
        </button>

        <div className="flex items-center justify-between px-2 pb-2">
          <span className="text-xs font-medium text-[#6B7280]">
            {en.nav.documentsHeading}
          </span>
          <button
            type="button"
            onClick={() => {
              onAddTab(rootDoc?.id ?? null);
              onCloseMobile();
            }}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#374151] hover:bg-[#E5E7EB] hover:text-[#111827] transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{en.nav.newTab}</span>
          </button>
        </div>

        {renderTabTree(null, 0)}
      </div>

      {/* Pinned active-note actions (always reachable regardless of sidebar scroll depth) */}
      {(() => {
        const activeTab = activeTabId
          ? tabs.find((t) => t.id === activeTabId)
          : null;
        if (!activeTab || activeTab.isRootDoc || tabs.length <= 1) {
          return null;
        }
        const isActiveArchiveRoot = activeTab.id === ARCHIVE_TAB_ID;
        const isActiveCompletedTasks = activeTab.id === COMPLETED_TASKS_TAB_ID;
        const isActiveInsideArchive =
          !isActiveArchiveRoot &&
          !isActiveCompletedTasks &&
          isTabInArchive(tabs, activeTab.id);
        const trashHasChildren = tabs.some(
          (t) => t.parentId === ARCHIVE_TAB_ID,
        );

        return (
          <div className="border-t border-[#E5E7EB] px-3 py-2 flex items-center justify-between gap-2">
            {isActiveInsideArchive ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onRestoreTab(activeTab.id);
                    onCloseMobile();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-[#374151] hover:bg-[#ECEEF2] hover:text-[#1D4ED8] transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                  <span>Restore Note</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteTab(activeTab.id);
                    onCloseMobile();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[#6B7280] hover:bg-[#ECEEF2] hover:text-[#DC2626] transition-colors whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Delete permanently</span>
                </button>
              </>
            ) : isActiveArchiveRoot ? (
              <button
                type="button"
                onClick={() => {
                  onDeleteTab(activeTab.id);
                  onCloseMobile();
                }}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[#6B7280] hover:bg-[#ECEEF2] hover:text-[#DC2626] transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {trashHasChildren ? 'Empty Trash' : 'Remove empty Trash'}
                </span>
              </button>
            ) : isActiveCompletedTasks ? (
              <button
                type="button"
                onClick={() => {
                  onDeleteTab(activeTab.id);
                  onCloseMobile();
                }}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[#6B7280] hover:bg-[#ECEEF2] hover:text-[#DC2626] transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span>Delete permanently</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onArchiveTab(activeTab.id);
                  onCloseMobile();
                }}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[#4B5563] hover:bg-[#ECEEF2] hover:text-[#111827] transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span>{en.nav.deleteTab}</span>
              </button>
            )}
          </div>
        );
      })()}

      {/* Bottom Cloud & Open-Standards Utilities */}
      <div className="border-t border-[#E5E7EB] p-3 space-y-1">
        <button
          type="button"
          onClick={() => {
            onOpenDriveSync();
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#ECEEF2] hover:text-[#111827] transition-colors whitespace-nowrap"
        >
          <Cloud className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8]" />
          <span className="truncate">
            {driveUserLabel ? driveUserLabel : 'Sync & Storage'}
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            onOpenPortability();
            onCloseMobile();
          }}
          className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#ECEEF2] hover:text-[#111827] transition-colors whitespace-nowrap"
        >
          <ArrowDownUp className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
          <span>{en.nav.importExport}</span>
        </button>
        <div className="flex items-center justify-between gap-1 pt-0.5">
          <button
            type="button"
            onClick={onResetSample}
            className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs text-[#6B7280] hover:bg-[#ECEEF2] hover:text-[#111827] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3 shrink-0" />
            <span>{en.nav.resetSample}</span>
          </button>
          <button
            type="button"
            onClick={onClearWorkspace}
            className="rounded-md px-2.5 py-1.5 text-xs text-[#6B7280] hover:bg-[#ECEEF2] hover:text-[#DC2626] transition-colors whitespace-nowrap"
          >
            {en.nav.clearWorkspace}
          </button>
        </div>
      </div>
    </div>
  );
}
