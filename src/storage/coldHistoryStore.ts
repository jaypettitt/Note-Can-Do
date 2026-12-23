import type { DocBlock } from '../types/doc';

export type HistoryRetentionMode = 'keep-all' | 'hot-only';

export interface ColdRevisionRecord {
  id: string;
  tabId: string;
  timestamp: string;
  label?: string;
  manual?: boolean;
  title: string;
  blocks: DocBlock[];
  changedBlockCount: number;
}

const DB_NAME = 'ncd_cold_history_v1';
const DB_VERSION = 1;
const STORE_NAME = 'revisions';
const TAB_INDEX = 'by_tabId';
const RETENTION_STORAGE_KEY = 'ncd_history_retention_mode_v1';

// In-memory fallback used in headless tests or restricted browser contexts
const memoryStore = new Map<string, ColdRevisionRecord>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openColdHistoryDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex(TAB_INDEX, 'tabId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open cold history database'));
    };
  });
  return dbPromise;
}

export function getHistoryRetentionMode(): HistoryRetentionMode {
  try {
    const saved = window.localStorage.getItem(RETENTION_STORAGE_KEY);
    if (saved === 'hot-only' || saved === 'keep-all') {
      return saved;
    }
  } catch {
    // Ignore storage read restrictions
  }
  return 'keep-all';
}

export function setHistoryRetentionMode(mode: HistoryRetentionMode): void {
  try {
    window.localStorage.setItem(RETENTION_STORAGE_KEY, mode);
  } catch {
    // Ignore storage write restrictions
  }
}

/**
 * Persists overflowed historical revision snapshots into IndexedDB cold storage
 * so older revisions never silently vanish when hot note history reaches its cap.
 */
export async function saveColdRevisions(
  records: ColdRevisionRecord[],
): Promise<void> {
  if (records.length === 0) return;

  for (const rec of records) {
    memoryStore.set(rec.id, rec);
  }

  if (!hasIndexedDb()) return;

  try {
    const db = await openColdHistoryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const rec of records) {
        store.put(rec);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed saving cold revisions'));
    });
  } catch {
    // Keep memoryStore copy if IndexedDB is blocked in private mode
  }
}

/**
 * Loads all archived cold revisions for a single note, sorted newest-first.
 */
export async function loadColdRevisionsForTab(
  tabId: string,
): Promise<ColdRevisionRecord[]> {
  if (!tabId) return [];

  const sortNewestFirst = (list: ColdRevisionRecord[]) =>
    [...list].sort((a, b) => {
      const aMs = Date.parse(a.timestamp);
      const bMs = Date.parse(b.timestamp);
      if (!Number.isNaN(aMs) && !Number.isNaN(bMs) && bMs !== aMs) {
        return bMs - aMs;
      }
      return b.id.localeCompare(a.id);
    });

  if (!hasIndexedDb()) {
    return sortNewestFirst(
      Array.from(memoryStore.values()).filter((r) => r.tabId === tabId),
    );
  }

  try {
    const db = await openColdHistoryDb();
    const fromDb = await new Promise<ColdRevisionRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const index = tx.objectStore(STORE_NAME).index(TAB_INDEX);
      const req = index.getAll(IDBKeyRange.only(tabId));
      req.onsuccess = () => resolve((req.result as ColdRevisionRecord[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Failed reading cold revisions'));
    });

    // Merge with any in-flight memoryStore records not yet flushed
    const byId = new Map<string, ColdRevisionRecord>();
    for (const rec of fromDb) byId.set(rec.id, rec);
    for (const rec of memoryStore.values()) {
      if (rec.tabId === tabId && !byId.has(rec.id)) {
        byId.set(rec.id, rec);
      }
    }
    return sortNewestFirst(Array.from(byId.values()));
  } catch {
    return sortNewestFirst(
      Array.from(memoryStore.values()).filter((r) => r.tabId === tabId),
    );
  }
}

/**
 * Permanently deletes all cold revisions belonging to a note (called only on
 * explicit permanent deletion from Trash).
 */
export async function deleteColdRevisionsForTab(tabId: string): Promise<void> {
  if (!tabId) return;

  for (const [id, rec] of memoryStore.entries()) {
    if (rec.tabId === tabId) memoryStore.delete(id);
  }

  if (!hasIndexedDb()) return;

  try {
    const db = await openColdHistoryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index(TAB_INDEX);
      const req = index.getAllKeys(IDBKeyRange.only(tabId));
      req.onsuccess = () => {
        const keys = (req.result as IDBValidKey[]) ?? [];
        for (const key of keys) {
          store.delete(key);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed deleting cold revisions'));
    });
  } catch {
    // Ignore storage errors
  }
}

/**
 * Clears in-memory fallback records (primarily for unit tests).
 */
export function resetColdHistoryMemoryCache(): void {
  memoryStore.clear();
}
