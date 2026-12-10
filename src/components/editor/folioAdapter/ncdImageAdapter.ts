import {
  createLocalImageStore,
  type LocalImageStore,
} from '../../../folio-editor';

const IDB_NAME = 'ncd_folio_assets_v1';
const IDB_STORE = 'images';

function openAssetDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'path' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveAssetToIdb(path: string, dataUrl: string): Promise<void> {
  const db = await openAssetDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({ path, dataUrl });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function loadAllAssetsFromIdb(): Promise<
  Array<{ path: string; dataUrl: string }>
> {
  const db = await openAssetDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        resolve(
          rows.filter(
            (r): r is { path: string; dataUrl: string } =>
              Boolean(r) &&
              typeof r.path === 'string' &&
              typeof r.dataUrl === 'string',
          ),
        );
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

/**
 * Shared Note Can Do image store adapter plugged into FolioEditor's
 * `imageAdapter` prop. Persists uploaded/pasted images cleanly in IndexedDB
 * so they survive reloads without bloating localStorage or Firestore.
 */
export const ncdImageStore: LocalImageStore = createLocalImageStore();

ncdImageStore.setPersistenceHandler((path, dataUrl) => {
  void saveAssetToIdb(path, dataUrl);
});

let hydrationPromise: Promise<boolean> | null = null;

/**
 * Hydrates any previously persisted Note Can Do images from IndexedDB into
 * memory once per session. Resolves to `true` if at least one asset was loaded.
 */
export function ensureNcdImagesHydrated(): Promise<boolean> {
  if (!hydrationPromise) {
    hydrationPromise = loadAllAssetsFromIdb().then((entries) => {
      if (entries.length > 0) {
        ncdImageStore.hydrateCache(entries);
        return true;
      }
      return false;
    });
  }
  return hydrationPromise;
}
