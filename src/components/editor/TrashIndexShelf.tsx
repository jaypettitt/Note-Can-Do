import { useMemo } from 'react';
import { ArrowUpRight, ListChecks, RotateCcw, Trash2 } from 'lucide-react';
import {
  ARCHIVE_TAB_ID,
  COMPLETED_TASKS_TAB_ID,
} from '../../domain/taskEngine';
import { en, formatLocaleDateTime } from '../../i18n/en';
import type { DocTab } from '../../types/doc';

interface TrashIndexShelfProps {
  allTabs: DocTab[];
  onJumpToTab: (tabId: string) => void;
  onRestoreArchivedNote: (tabId: string) => void;
  onDeleteTab?: (tabId: string) => void;
}

/**
 * Timestamped Trash index shelf rendered inside the root Trash note.
 * Keeps DocumentEditor focused on the active note header & writing stream.
 */
export function TrashIndexShelf({
  allTabs,
  onJumpToTab,
  onRestoreArchivedNote,
  onDeleteTab,
}: TrashIndexShelfProps) {
  const archivedNotesIndex = useMemo(
    () =>
      allTabs
        .filter(
          (t) =>
            t.parentId === ARCHIVE_TAB_ID && t.id !== COMPLETED_TASKS_TAB_ID,
        )
        .sort((a, b) => {
          const aTime = a.meta.archivedAt ? Date.parse(a.meta.archivedAt) : NaN;
          const bTime = b.meta.archivedAt ? Date.parse(b.meta.archivedAt) : NaN;
          if (!Number.isNaN(aTime) && !Number.isNaN(bTime) && bTime !== aTime) {
            return bTime - aTime;
          }
          return a.order - b.order;
        }),
    [allTabs],
  );

  const completedTasksNote = useMemo(
    () => allTabs.find((t) => t.id === COMPLETED_TASKS_TAB_ID) ?? null,
    [allTabs],
  );

  return (
    <div className="mb-8 space-y-5">
      {completedTasksNote && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ListChecks className="h-4 w-4 shrink-0 text-[#4B5563]" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#111827]">
                Completed Tasks (Legacy)
              </div>
              <p className="text-xs text-[#6B7280] tabular-nums">
                {
                  completedTasksNote.blocks.filter((b) => b.type === 'task')
                    .length
                }{' '}
                previously archived tasks. Newly cleared tasks are saved directly in each note’s Version History.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onJumpToTab(completedTasksNote.id)}
            className="inline-flex items-center gap-1 rounded border border-[#D1D5DB] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827] whitespace-nowrap shrink-0"
          >
            <span>Open</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs text-[#6B7280]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#374151]">Deleted Notes</span>
            <span className="font-mono tabular-nums">
              {archivedNotesIndex.length}
            </span>
          </div>
          {onDeleteTab &&
            (archivedNotesIndex.length > 0 || completedTasksNote) && (
              <button
                type="button"
                onClick={() => onDeleteTab(ARCHIVE_TAB_ID)}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[#6B7280] hover:bg-[#FEF2F2] hover:text-[#DC2626] transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Empty Trash</span>
              </button>
            )}
        </div>

        {archivedNotesIndex.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#E5E7EB] px-4 py-5 text-xs text-[#6B7280]">
            No deleted notes. Notes you move to Trash stay here indefinitely until you restore or permanently delete them.
          </p>
        ) : (
          <ul className="divide-y divide-[#E5E7EB] rounded-lg border border-[#E5E7EB] bg-[#FFFFFF]">
            {archivedNotesIndex.map((archivedNote) => (
              <li
                key={archivedNote.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onJumpToTab(archivedNote.id)}
                    className="text-left text-sm font-medium text-[#111827] hover:text-[#1D4ED8] hover:underline truncate block max-w-full"
                  >
                    {archivedNote.title || en.editor.untitledTab}
                  </button>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-[#6B7280]">
                    {archivedNote.meta.archivedAt && (
                      <span className="font-mono tabular-nums">
                        {formatLocaleDateTime(archivedNote.meta.archivedAt)}
                      </span>
                    )}
                    {archivedNote.meta.archivedFromPath && (
                      <>
                        {archivedNote.meta.archivedAt && (
                          <span aria-hidden="true">·</span>
                        )}
                        <span className="truncate">
                          From {archivedNote.meta.archivedFromPath}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onJumpToTab(archivedNote.id)}
                    className="rounded border border-[#E5E7EB] px-2.5 py-1 text-xs text-[#4B5563] hover:bg-[#F9FAFB] hover:text-[#111827] whitespace-nowrap"
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    onClick={() => onRestoreArchivedNote(archivedNote.id)}
                    className="inline-flex items-center gap-1 rounded border border-[#D1D5DB] bg-[#FAFAFB] px-2.5 py-1 text-xs font-medium text-[#111827] hover:border-[#9CA3AF] hover:bg-[#F3F4F6] whitespace-nowrap"
                  >
                    <RotateCcw className="h-3 w-3 text-[#1D4ED8]" />
                    <span>Restore</span>
                  </button>
                  {onDeleteTab && (
                    <button
                      type="button"
                      onClick={() => onDeleteTab(archivedNote.id)}
                      title="Delete permanently"
                      aria-label={`Delete ${archivedNote.title || en.editor.untitledTab} permanently`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-transparent text-[#9CA3AF] hover:border-[#FECACA] hover:bg-[#FEF2F2] hover:text-[#DC2626] transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
