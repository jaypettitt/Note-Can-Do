import type { WorkspaceData } from '../types/doc';

/**
 * Storage boundary separating UI/domain logic from persistence.
 * Uses LocalStorageAdapter for prototyping; swapping in encrypted cloud sync
 * (IndexedDB, Firestore, CouchDB, Postgres, WebDAV) only requires implementing this interface.
 */
export interface StorageAdapter {
  readonly id: string;
  load(): Promise<WorkspaceData | null>;
  save(data: WorkspaceData): Promise<void>;
}

const LOCAL_STORAGE_KEY = 'draftline_proto_v3_doc_hubs';

export class LocalStorageAdapter implements StorageAdapter {
  readonly id = 'local-browser-storage';

  async load(): Promise<WorkspaceData | null> {
    try {
      const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as WorkspaceData;
      if (parsed && parsed.version === 2 && Array.isArray(parsed.tabs)) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  async save(data: WorkspaceData): Promise<void> {
    try {
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Gracefully ignore storage quota / private browsing restrictions
    }
  }
}

export const defaultStorageAdapter: StorageAdapter = new LocalStorageAdapter();
