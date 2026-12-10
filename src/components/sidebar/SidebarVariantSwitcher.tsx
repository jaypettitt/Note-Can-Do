import {
  EDITOR_VARIANTS,
  SIDEBAR_VARIANTS,
  type EditorVariantId,
  type SidebarVariantId,
} from './types';

interface SidebarVariantSwitcherProps {
  activeVariant: SidebarVariantId;
  onSelectVariant: (variant: SidebarVariantId) => void;
  editorVariant?: EditorVariantId;
  onSelectEditorVariant?: (variant: EditorVariantId) => void;
}

/**
 * Quiet, temporary prototype switcher tucked into the sidebar footer so
 * sidebar layouts and editor engines can be compared live against real notes.
 */
export function SidebarVariantSwitcher({
  activeVariant,
  onSelectVariant,
  editorVariant,
  onSelectEditorVariant,
}: SidebarVariantSwitcherProps) {
  const useSelect = SIDEBAR_VARIANTS.length > 3;

  return (
    <div className="pt-2 mt-1 border-t border-[#E5E7EB]/80 space-y-1.5 px-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-[#6B7280] whitespace-nowrap shrink-0">
          Sidebar style
        </span>

        {useSelect ? (
          <select
            aria-label="Sidebar style"
            value={activeVariant}
            onChange={(e) => onSelectVariant(e.target.value as SidebarVariantId)}
            className="rounded border border-[#D1D5DB] bg-[#FFFFFF] px-2 py-0.5 text-[11px] font-medium text-[#111827] focus:outline-none focus:ring-1 focus:ring-[#1D4ED8]"
          >
            {SIDEBAR_VARIANTS.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        ) : (
          <div
            role="radiogroup"
            aria-label="Sidebar style"
            className="inline-flex items-center gap-0.5 rounded-md bg-[#E5E7EB]/70 p-0.5 shrink-0"
          >
            {SIDEBAR_VARIANTS.map((variant) => {
              const selected = variant.id === activeVariant;
              return (
                <button
                  key={variant.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  title={variant.description}
                  onClick={() => onSelectVariant(variant.id)}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    selected
                      ? 'bg-[#FFFFFF] text-[#111827] shadow-xs'
                      : 'text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  {variant.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {editorVariant && onSelectEditorVariant && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#6B7280] whitespace-nowrap shrink-0">
            Editor
          </span>
          <div
            role="radiogroup"
            aria-label="Editor engine"
            className="inline-flex items-center gap-0.5 rounded-md bg-[#E5E7EB]/70 p-0.5 shrink-0"
          >
            {EDITOR_VARIANTS.map((variant) => {
              const selected = variant.id === editorVariant;
              return (
                <button
                  key={variant.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  title={variant.description}
                  onClick={() => onSelectEditorVariant(variant.id)}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    selected
                      ? 'bg-[#FFFFFF] text-[#111827] shadow-xs'
                      : 'text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  {variant.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
