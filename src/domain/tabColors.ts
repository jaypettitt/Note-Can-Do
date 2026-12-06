import type { DocTab } from '../types/doc';
import { getTabAncestors } from './taskEngine';

export interface TabColorPreset {
  id: string;
  label: string;
  hex: string;
}

/**
 * Curated, calm architectural palette for document branches.
 * Users can also choose any custom hex colour via the colour picker.
 */
export const TAB_COLOR_PRESETS: TabColorPreset[] = [
  { id: 'cobalt', label: 'Cobalt', hex: '#2563EB' },
  { id: 'teal', label: 'Teal', hex: '#0D9488' },
  { id: 'sage', label: 'Sage', hex: '#15803D' },
  { id: 'amber', label: 'Ochre', hex: '#D97706' },
  { id: 'terracotta', label: 'Terracotta', hex: '#C2410C' },
  { id: 'rose', label: 'Rose', hex: '#BE123C' },
  { id: 'plum', label: 'Plum', hex: '#7E22CE' },
  { id: 'slate', label: 'Slate', hex: '#475569' },
];

export function normalizeHexColor(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const match = trimmed.match(/^#?([0-9a-fA-F]{6})$/);
  if (!match) return undefined;
  return `#${match[1].toUpperCase()}`;
}

/**
 * Blends a 6-digit hex colour toward pure white (#FFFFFF) by `whiteRatio` (0..1).
 * 0 = original colour, 0.5 = 50% lighter tint, 0.92 = subtle background wash.
 */
export function mixHexWithWhite(hex: string, whiteRatio: number): string {
  const clean = normalizeHexColor(hex);
  if (!clean) return '#6B7280';
  const clamped = Math.max(0, Math.min(1, whiteRatio));
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);

  const mix = (channel: number) =>
    Math.round(channel + (255 - channel) * clamped)
      .toString(16)
      .padStart(2, '0');

  return `#${mix(r)}${mix(g)}${mix(b)}`.toUpperCase();
}

export interface ResolvedTabColor {
  /** Original hex set on this tab or its nearest coloured ancestor */
  baseHex: string;
  /** Shade for the top bar of the document canvas (progressively lighter for sub-tabs) */
  barHex: string;
  /** Readable icon tint for the sidebar */
  iconHex: string;
  /** Tonal surface tint for sidebar rows (high contrast with dark text) */
  surfaceHex: string;
  /** Slightly richer tonal tint for the active tab row in the sidebar */
  activeSurfaceHex: string;
  /** Crisp border tint for the active tab row in the sidebar */
  borderHex: string;
  /** True when inherited from an ancestor tab rather than set directly on this tab */
  isInherited: boolean;
  /** Title of the ancestor tab that supplied the colour, if inherited */
  inheritedFromTitle: string | null;
  /** 0 for direct colour, 1 for direct child, 2 for grandchild, etc. */
  depthOffset: number;
}

const BAR_LIGHTEN_BY_DEPTH = [0, 0.34, 0.56, 0.72];
const ICON_LIGHTEN_BY_DEPTH = [0, 0.16, 0.32, 0.46];
const SURFACE_LIGHTEN_BY_DEPTH = [0.72, 0.83, 0.9, 0.94];
const ACTIVE_SURFACE_LIGHTEN_BY_DEPTH = [0.6, 0.74, 0.83, 0.89];
const BORDER_LIGHTEN_BY_DEPTH = [0.18, 0.4, 0.58, 0.72];

/**
 * Resolves the effective colour of `tabId`:
 * - If the tab itself defines `meta.color`, it uses depth 0 (full shade).
 * - Otherwise it walks up ancestors to the nearest tab with `meta.color`,
 *   returning progressively lighter shades based on distance down the tree.
 */
export function resolveTabColor(
  tabs: DocTab[],
  tabId: string,
): ResolvedTabColor | null {
  const ancestors = getTabAncestors(tabs, tabId);
  if (ancestors.length === 0) return null;

  for (let i = ancestors.length - 1; i >= 0; i -= 1) {
    const candidate = ancestors[i];
    const hex = normalizeHexColor(candidate.meta.color);
    if (hex) {
      const depthOffset = ancestors.length - 1 - i;
      const step = Math.min(depthOffset, BAR_LIGHTEN_BY_DEPTH.length - 1);
      return {
        baseHex: hex,
        barHex: mixHexWithWhite(hex, BAR_LIGHTEN_BY_DEPTH[step]),
        iconHex: mixHexWithWhite(hex, ICON_LIGHTEN_BY_DEPTH[step]),
        surfaceHex: mixHexWithWhite(hex, SURFACE_LIGHTEN_BY_DEPTH[step]),
        activeSurfaceHex: mixHexWithWhite(
          hex,
          ACTIVE_SURFACE_LIGHTEN_BY_DEPTH[step],
        ),
        borderHex: mixHexWithWhite(hex, BORDER_LIGHTEN_BY_DEPTH[step]),
        isInherited: depthOffset > 0,
        inheritedFromTitle: depthOffset > 0 ? candidate.title || 'Untitled' : null,
        depthOffset,
      };
    }
  }

  return null;
}

/**
 * Picks a colour from `TAB_COLOR_PRESETS` for a newly created tab that does not
 * inherit a colour from its parent (e.g. a new top-level project under the plain white Home tab).
 * Prefers palette colours least used among sibling tabs, then picks randomly among those
 * candidates so adjacent projects feel visually distinct.
 * Returns `undefined` when the parent already resolves to a colour so sub-tabs keep inheriting lighter shades.
 */
export function pickNewTabColor(
  tabs: DocTab[],
  parentId: string | null,
  randomFn: () => number = Math.random,
): string | undefined {
  if (parentId && resolveTabColor(tabs, parentId)) {
    return undefined;
  }

  const siblingCounts = new Map<string, number>();
  const globalCounts = new Map<string, number>();
  for (const preset of TAB_COLOR_PRESETS) {
    siblingCounts.set(preset.hex, 0);
    globalCounts.set(preset.hex, 0);
  }

  for (const tab of tabs) {
    const hex = normalizeHexColor(tab.meta.color);
    if (!hex || !globalCounts.has(hex)) continue;
    globalCounts.set(hex, (globalCounts.get(hex) ?? 0) + 1);
    if (tab.parentId === parentId) {
      siblingCounts.set(hex, (siblingCounts.get(hex) ?? 0) + 1);
    }
  }

  const minSiblingCount = Math.min(...siblingCounts.values());
  const leastUsedBySiblings = TAB_COLOR_PRESETS.filter(
    (p) => (siblingCounts.get(p.hex) ?? 0) === minSiblingCount,
  );
  const minGlobalCount = Math.min(
    ...leastUsedBySiblings.map((p) => globalCounts.get(p.hex) ?? 0),
  );
  const candidates = leastUsedBySiblings.filter(
    (p) => (globalCounts.get(p.hex) ?? 0) === minGlobalCount,
  );

  const safeRand = Math.max(0, Math.min(0.999999, randomFn()));
  const chosen =
    candidates[Math.floor(safeRand * candidates.length)] ??
    TAB_COLOR_PRESETS[0];

  return chosen.hex;
}

