import { useEffect } from 'react';
import { X } from 'lucide-react';
import {
  TOOLBAR_GROUPS,
  TOOLBAR_ITEMS,
  getActiveToolbarPreset,
  tEditor,
  type ToolbarItemId,
  type ToolbarPreferences,
  type ToolbarPresetId,
} from '../../../folio-editor';

interface FolioToolbarCustomizeModalProps {
  open: boolean;
  toolbarPrefs: ToolbarPreferences;
  onToggleItem: (id: ToolbarItemId) => void;
  onApplyPreset: (preset: ToolbarPresetId) => void;
  onClose: () => void;
}

/**
 * Modal dialog allowing the user to toggle which Folio formatting buttons appear
 * in the embedded Note Can Do writing toolbar.
 */
export function FolioToolbarCustomizeModal({
  open,
  toolbarPrefs,
  onToggleItem,
  onApplyPreset,
  onClose,
}: FolioToolbarCustomizeModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activePreset = getActiveToolbarPreset(toolbarPrefs);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Customize editor toolbar"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-xl"
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#F3F4F6]">
          <h2 className="text-sm font-semibold text-[#111827]">
            Customize Editor Toolbar
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close toolbar customization"
            className="rounded-md p-1 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 flex items-center gap-2">
          {(['all', 'minimal', 'markdown'] as const).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => onApplyPreset(preset)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                activePreset === preset
                  ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]'
                  : 'border-[#E5E7EB] text-[#4B5563] hover:bg-[#F9FAFB]'
              }`}
            >
              {preset}
            </button>
          ))}
        </div>

        <div className="mt-4 max-h-72 space-y-3 overflow-y-auto pr-1">
          {TOOLBAR_GROUPS.map((group) => {
            const items = TOOLBAR_ITEMS.filter(
              (it) =>
                it.group === group.id &&
                it.id !== 'taskList' &&
                it.id !== 'markdownToggle',
            );
            if (items.length === 0) return null;
            return (
              <div key={group.id}>
                <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-[#6B7280]">
                  {tEditor(group.labelKey)}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {items.map((item) => (
                    <label
                      key={item.id}
                      className="flex cursor-pointer items-center gap-2 rounded-md border border-[#F3F4F6] px-2.5 py-1.5 text-xs text-[#374151] hover:bg-[#F9FAFB]"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(toolbarPrefs[item.id])}
                        onChange={() => onToggleItem(item.id)}
                        className="h-3.5 w-3.5 rounded border-[#D1D5DB] text-[#1D4ED8]"
                      />
                      <span className="truncate">{tEditor(item.labelKey)}</span>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex justify-end border-t border-[#F3F4F6] pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-[#111827] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1F2937]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
