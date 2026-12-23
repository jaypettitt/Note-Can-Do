import {
  TOOLBAR_STORAGE_KEY,
  parseToolbarPreferences,
  type ToolbarPreferences,
} from '../folio-editor';

const NCD_TOOLBAR_STORAGE_KEY = `ncd_${TOOLBAR_STORAGE_KEY}`;

/**
 * Local browser UI preference persistence for Note Can Do's editor chrome.
 * Keeps raw `localStorage` access inside `src/storage/` rather than UI components.
 */
export function loadFolioToolbarPrefs(): ToolbarPreferences {
  try {
    const raw = localStorage.getItem(NCD_TOOLBAR_STORAGE_KEY);
    return parseToolbarPreferences(raw);
  } catch {
    return parseToolbarPreferences(null);
  }
}

export function saveFolioToolbarPrefs(prefs: ToolbarPreferences): void {
  try {
    localStorage.setItem(NCD_TOOLBAR_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / private mode errors
  }
}
