import { useEffect } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import type { TabDeletionSummary } from '../domain/taskEngine';

interface DeleteTabModalProps {
  summary: TabDeletionSummary | null;
  onCancel: () => void;
  onConfirmDelete: (tabId: string) => void;
}

export function DeleteTabModal({
  summary,
  onCancel,
  onConfirmDelete,
}: DeleteTabModalProps) {
  useEffect(() => {
    if (!summary) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [summary, onCancel]);

  if (!summary) return null;

  const previewSubTabs = summary.subTabTitles.slice(0, 5);
  const extraSubTabCount = Math.max(
    0,
    summary.subTabCount - previewSubTabs.length,
  );
  const isEmptyingTrash = summary.isArchive && summary.subTabCount > 0;
  const isRemovingEmptyTrash = summary.isArchive && summary.subTabCount === 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111827]/35 p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="delete-tab-heading"
      aria-describedby="delete-tab-description"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FEF2F2] text-[#DC2626]">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="delete-tab-heading"
                className="text-base font-semibold text-[#111827] truncate"
              >
                {isEmptyingTrash
                  ? 'Empty Trash?'
                  : isRemovingEmptyTrash
                    ? 'Remove empty Trash?'
                    : `Delete “${summary.tabTitle}” permanently?`}
              </h2>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                {isEmptyingTrash
                  ? 'This permanently deletes all trashed notes and their local revision history.'
                  : isRemovingEmptyTrash
                    ? 'Trash will reappear automatically the next time you delete a note.'
                    : 'This permanently removes this note and its revision history.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel delete"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          id="delete-tab-description"
          className="px-5 py-4 space-y-3 text-sm text-[#374151]"
        >
          {summary.subTabCount > 0 ? (
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2]/70 p-3 space-y-2">
              <p className="text-xs font-semibold text-[#991B1B]">
                {summary.isArchive
                  ? `This will permanently delete ${summary.subTabCount} trashed ${summary.subTabCount === 1 ? 'note' : 'notes'}`
                  : `This will also permanently delete ${summary.subTabCount} nested ${summary.subTabCount === 1 ? 'sub-note' : 'sub-notes'}`}
                {summary.taskCount > 0
                  ? ` and ${summary.taskCount} ${summary.taskCount === 1 ? 'task' : 'tasks'}`
                  : ''}
                :
              </p>
              <ul className="space-y-1 text-xs text-[#7F1D1D] pl-3 list-disc">
                {previewSubTabs.map((title, idx) => (
                  <li key={`${title}-${idx}`} className="truncate">
                    {title}
                  </li>
                ))}
                {extraSubTabCount > 0 && (
                  <li className="list-none -ml-3 text-[#991B1B] font-medium">
                    and {extraSubTabCount} more{' '}
                    {extraSubTabCount === 1 ? 'note' : 'notes'}
                  </li>
                )}
              </ul>
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-[#4B5563]">
              {isRemovingEmptyTrash
                ? 'There are no deleted notes inside Trash.'
                : `This note${
                    summary.taskCount > 0
                      ? ` contains ${summary.taskCount} ${summary.taskCount === 1 ? 'task' : 'tasks'} and`
                      : ''
                  } will be permanently removed from your workspace and local revision log.`}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E5E7EB] px-5 py-3.5">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB] transition-colors"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={() => onConfirmDelete(summary.tabId)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#DC2626] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#B91C1C] transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>
              {isEmptyingTrash
                ? 'Empty Trash'
                : isRemovingEmptyTrash
                  ? 'Remove Trash'
                  : 'Delete permanently'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
