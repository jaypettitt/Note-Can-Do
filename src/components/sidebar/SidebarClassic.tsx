import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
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
import type { SidebarVariantProps } from './types';
import { useSidebarDragDrop } from './useSidebarDragDrop';

/**
 * Sidebar Variant: Classic
 * Baseline snapshot from right after the focus-management update:
 * - Arrow-only expand/collapse; clicking a note title selects it directly.
 * - Flush colored row edges with inner padding indentation.
 * - Archive Note / Delete Note actions inside the scrolling notes list.
 */
export function SidebarClassic({
  tabs,
  collatedTasks,
  activeTabId,
  onCloseMobile,
  onSelectTab,
  onJumpToHeading,
  onAddTab,
  onRenameTab,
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
  variantSwitcher,
}: SidebarVariantProps) {
  const {
    draggingTabId,
    dropIndicator,
    handleTabDragStart,
    handleTabDragEnd,
    handleTabDragOver,
    handleTabDragLeave,
    handleTabDrop,
  } = useSidebarDragDrop({ tabs, onReorderTabs, onMoveBlockToTab });

  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const originalTitleRef = useRef<string>('');
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editingTabId) return;
    const input = renameInputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, [editingTabId]);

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
          const isEditing = editingTabId === tab.id;
          const isDropTarget = dropIndicator?.targetTabId === tab.id;
          const dropPos = isDropTarget ? dropIndicator.position : null;
          const isNestHighlight = isDropTarget && dropPos === 'inside';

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
                  style={{ left: `${depth * 14 + 6}px` }}
                  className="pointer-events-none absolute -top-[2px] right-1.5 z-20 h-[2px] rounded-full bg-[#1D4ED8]"
                />
              )}

              <div
                draggable={!isEditing && !isSystemArchiveNode}
                onDragStart={(e) => {
                  if (isEditing || isSystemArchiveNode) {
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
                  paddingLeft: `${depth * 14 + 6}px`,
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
                className={`group flex items-center gap-1 rounded-md pr-1.5 py-1.5 text-sm transition-all duration-150 ${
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
                      onToggleCollapse(tab.id);
                    }}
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
                      <Archive className="h-3.5 w-3.5 text-[#6B7280]" />
                    ) : isCompletedTasks ? (
                      <ListChecks className="h-3.5 w-3.5 text-[#6B7280]" />
                    ) : (
                      <FileText className="h-3.5 w-3.5" />
                    )}
                  </span>
                )}

                {isEditing ? (
                  <div className="flex-1 flex items-center gap-1.5 min-w-0">
                    {isRoot && hasSubTabs && (
                      <Home className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
                    )}
                    <input
                      ref={renameInputRef}
                      type="text"
                      value={tab.title}
                      placeholder={en.editor.untitledTab}
                      aria-label="Rename note"
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onChange={(e) => onRenameTab(tab.id, e.target.value)}
                      onBlur={() => setEditingTabId(null)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          setEditingTabId(null);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          onRenameTab(tab.id, originalTitleRef.current);
                          setEditingTabId(null);
                        }
                      }}
                      className="w-full min-w-0 rounded bg-[#FFFFFF] px-1.5 py-0.5 text-sm font-medium text-[#111827] ring-1 ring-[#1D4ED8] focus:outline-none"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTab(tab.id);
                      onCloseMobile();
                    }}
                    onDoubleClick={(e) => {
                      if (isSystemArchiveNode) return;
                      e.stopPropagation();
                      originalTitleRef.current = tab.title;
                      setEditingTabId(tab.id);
                    }}
                    title={
                      isArchive
                        ? 'Archived notes and completed tasks'
                        : isCompletedTasks
                          ? 'Archived one-off completed tasks'
                          : 'Double-click to rename'
                    }
                    className={`flex-1 flex items-center gap-1.5 truncate text-left py-0.5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8] rounded-sm ${
                      isSystemArchiveNode && !isActive ? 'text-[#6B7280]' : ''
                    }`}
                  >
                    {isRoot && hasSubTabs && (
                      <Home className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
                    )}
                    {isArchive && hasSubTabs && (
                      <Archive className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
                    )}
                    <span className="truncate">
                      {tab.title || en.editor.untitledTab}
                    </span>
                  </button>
                )}

                {isEditing ? null : isNestHighlight ? (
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
                  style={{ left: `${depth * 14 + 6}px` }}
                  className="pointer-events-none absolute -bottom-[2px] right-1.5 z-20 h-[2px] rounded-full bg-[#1D4ED8]"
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
                          paddingLeft: `${depth * 14 + 28 + (h.level - 1) * 10}px`,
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

          return (
            <div className="mt-4 px-2 pt-3 border-t border-[#E5E7EB]/80 flex flex-wrap items-center gap-x-4 gap-y-2">
              {isActiveInsideArchive ? (
                <button
                  type="button"
                  onClick={() => onRestoreTab(activeTab.id)}
                  className="inline-flex items-center gap-1.5 text-xs text-[#374151] hover:text-[#1D4ED8] transition-colors"
                >
                  <ArchiveRestore className="h-3.5 w-3.5" />
                  <span>Restore Note</span>
                </button>
              ) : !isActiveArchiveRoot && !isActiveCompletedTasks ? (
                <button
                  type="button"
                  onClick={() => onArchiveTab(activeTab.id)}
                  className="inline-flex items-center gap-1.5 text-xs text-[#6B7280] hover:text-[#111827] transition-colors"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>Archive Note</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => onDeleteTab(activeTab.id)}
                className="inline-flex items-center gap-1.5 text-xs text-[#6B7280] hover:text-[#DC2626] transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>
                  {isActiveArchiveRoot ? 'Delete Archive' : en.nav.deleteTab}
                </span>
              </button>
            </div>
          );
        })()}
      </div>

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

        {variantSwitcher}
      </div>
    </div>
  );
}
