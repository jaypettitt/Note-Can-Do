import { Check, Palette } from 'lucide-react';
import {
  TAB_COLOR_PRESETS,
  normalizeHexColor,
  type ResolvedTabColor,
} from '../../domain/tabColors';
import { en } from '../../i18n/en';

interface TabColorSectionProps {
  ownColor?: string;
  resolvedColor: ResolvedTabColor | null;
  hasParentColor: boolean;
  onChangeColor: (nextColor: string | undefined) => void;
}

export function TabColorSection({
  ownColor,
  resolvedColor,
  hasParentColor,
  onChangeColor,
}: TabColorSectionProps) {
  return (
    <section className="space-y-3 border-b border-[#E5E7EB] pb-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Palette className="h-3.5 w-3.5 text-[#6B7280]" />
          <h3 className="text-sm font-semibold text-[#111827]">
            {en.meta.colorHeading}
          </h3>
        </div>
        {ownColor && (
          <button
            type="button"
            onClick={() => onChangeColor(undefined)}
            className="text-xs text-[#6B7280] hover:text-[#111827] underline"
          >
            {hasParentColor ? en.meta.colorResetToInherit : en.meta.colorClear}
          </button>
        )}
      </div>

      <p className="text-xs text-[#6B7280] leading-relaxed">
        {resolvedColor?.isInherited
          ? `Inheriting a lighter shade from ${resolvedColor.inheritedFromTitle}. Pick a colour below to override.`
          : en.meta.colorInheritHint}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {TAB_COLOR_PRESETS.map((preset) => {
          const isSelected = normalizeHexColor(ownColor) === preset.hex;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onChangeColor(preset.hex)}
              aria-label={`Set colour to ${preset.label}`}
              aria-pressed={isSelected}
              title={preset.label}
              style={{ backgroundColor: preset.hex }}
              className={`flex h-7 w-7 items-center justify-center rounded-md transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                isSelected
                  ? 'ring-2 ring-[#111827] ring-offset-2'
                  : 'hover:scale-105'
              }`}
            >
              {isSelected && (
                <Check className="h-3.5 w-3.5 text-white stroke-[2.75]" />
              )}
            </button>
          );
        })}

        <label
          className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-2 text-xs text-[#374151] hover:bg-[#F9FAFB]"
          title="Pick any custom colour"
        >
          <input
            type="color"
            aria-label="Custom note colour"
            value={
              normalizeHexColor(ownColor) ??
              resolvedColor?.barHex ??
              '#2563EB'
            }
            onChange={(e) => onChangeColor(e.target.value.toUpperCase())}
            className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
          />
          <span>{en.meta.colorCustom}</span>
        </label>
      </div>

      {resolvedColor && (
        <div className="space-y-1 pt-1">
          <div
            className="h-1.5 w-full rounded-full"
            style={{ backgroundColor: resolvedColor.barHex }}
          />
          <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
            <span>
              {resolvedColor.isInherited
                ? `Lighter shade (level +${resolvedColor.depthOffset})`
                : 'Top bar preview'}
            </span>
            <span className="font-mono tabular-nums">
              {resolvedColor.barHex}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
