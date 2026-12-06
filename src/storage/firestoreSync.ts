import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { normalizeHexColor } from '../domain/tabColors';
import {
  MAX_HISTORY_BYTES,
  MAX_VERSION_HISTORY,
  pruneVersionHistory,
  todayIsoDate,
} from '../domain/taskEngine';
import type {
  DocBlock,
  DocTab,
  ReferenceLink,
  TabVersionEntry,
  WorkspaceData,
} from '../types/doc';
import { db, handleFirestoreError, OperationType } from './firebase';

const MAX_TITLE_LEN = 300;
const MAX_TAG_LEN = 64;
const MAX_WORKSPACE_TAGS = 500;
const MAX_TAB_TAGS = 100;
const MAX_TAB_LINKS = 50;
const MAX_TAB_BLOCKS = 1000;
const MAX_DATE_LEN = 32;
const MAX_ARCHIVED_AT_LEN = 40;
const MAX_ARCHIVED_PATH_LEN = 300;
const MAX_ID_LEN = 128;

export const LOCAL_CLIENT_ID = `cli_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, MAX_ID_LEN);
  return cleaned || `id_${Date.now().toString(36)}`;
}

function sanitizeTagList(tags: string[], maxLen: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags) {
    if (typeof tag !== 'string') continue;
    const trimmed = tag.trim().slice(0, MAX_TAG_LEN);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= maxLen) break;
  }
  return out;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function sanitizeLinks(links: ReferenceLink[]): ReferenceLink[] {
  return links
    .slice(0, MAX_TAB_LINKS)
    .map((lnk) => stripUndefinedDeep(lnk));
}

function sanitizeBlocks(blocks: DocBlock[]): DocBlock[] {
  return blocks
    .slice(0, MAX_TAB_BLOCKS)
    .map((blk) => stripUndefinedDeep(blk));
}

function sanitizeVersionHistory(
  history: TabVersionEntry[] | undefined,
): TabVersionEntry[] {
  if (!Array.isArray(history) || history.length === 0) return [];
  const pruned = pruneVersionHistory(history, MAX_VERSION_HISTORY, MAX_HISTORY_BYTES);
  return pruned.map((entry) => stripUndefinedDeep(entry));
}

function buildSanitizedTabMeta(tab: DocTab): Record<string, unknown> {
  const meta: Record<string, unknown> = {
    tags: sanitizeTagList(tab.meta?.tags ?? [], MAX_TAB_TAGS),
    links: sanitizeLinks(tab.meta?.links ?? []),
  };
  const cleanColor = normalizeHexColor(tab.meta?.color);
  if (cleanColor) {
    meta.color = cleanColor;
  }
  if (typeof tab.meta?.archivedAt === 'string' && tab.meta.archivedAt.trim()) {
    meta.archivedAt = tab.meta.archivedAt.trim().slice(0, MAX_ARCHIVED_AT_LEN);
  }
  if (tab.meta?.archivedFromParentId !== undefined) {
    meta.archivedFromParentId =
      typeof tab.meta.archivedFromParentId === 'string' &&
      tab.meta.archivedFromParentId.trim()
        ? sanitizeId(tab.meta.archivedFromParentId)
        : null;
  }
  if (
    typeof tab.meta?.archivedFromPath === 'string' &&
    tab.meta.archivedFromPath.trim()
  ) {
    meta.archivedFromPath = tab.meta.archivedFromPath
      .trim()
      .slice(0, MAX_ARCHIVED_PATH_LEN);
  }
  const cleanHistory = sanitizeVersionHistory(tab.meta?.history);
  if (cleanHistory.length > 0) {
    meta.history = cleanHistory;
  }
  return meta;
}

function tabMutableFields(tab: DocTab, clientId: string): Record<string, unknown> {
  return {
    parentId: tab.parentId ? sanitizeId(tab.parentId) : null,
    title: (tab.title ?? '').slice(0, MAX_TITLE_LEN),
    order: typeof tab.order === 'number' && Number.isFinite(tab.order) ? tab.order : 0,
    isRootDoc: Boolean(tab.isRootDoc),
    isQuickTab: Boolean(tab.isQuickTab),
    collapsed: Boolean(tab.collapsed),
    meta: buildSanitizedTabMeta(tab),
    blocks: sanitizeBlocks(tab.blocks ?? []),
    tabUpdatedAt: (tab.updatedAt || todayIsoDate()).slice(0, MAX_DATE_LEN),
    updatedByClientId: clientId,
    updatedAt: serverTimestamp(),
  };
}

function tabCreateFields(
  tab: DocTab,
  uid: string,
  clientId: string,
): Record<string, unknown> {
  const safeId = sanitizeId(tab.id);
  return {
    id: safeId,
    ownerId: uid,
    tabCreatedAt: (tab.createdAt || todayIsoDate()).slice(0, MAX_DATE_LEN),
    createdAt: serverTimestamp(),
    ...tabMutableFields(tab, clientId),
  };
}

function firestoreDocToTab(docId: string, raw: DocumentData): DocTab {
  const rawMeta = (raw.meta && typeof raw.meta === 'object' ? raw.meta : {}) as Record<
    string,
    unknown
  >;
  const cleanColor =
    typeof rawMeta.color === 'string'
      ? normalizeHexColor(rawMeta.color)
      : undefined;

  const archivedAt =
    typeof rawMeta.archivedAt === 'string' && rawMeta.archivedAt.trim()
      ? rawMeta.archivedAt.trim()
      : undefined;
  const hasArchivedFromParentId = 'archivedFromParentId' in rawMeta;
  const archivedFromParentId =
    typeof rawMeta.archivedFromParentId === 'string'
      ? rawMeta.archivedFromParentId
      : rawMeta.archivedFromParentId === null
        ? null
        : undefined;
  const archivedFromPath =
    typeof rawMeta.archivedFromPath === 'string' && rawMeta.archivedFromPath.trim()
      ? rawMeta.archivedFromPath.trim()
      : undefined;
  const history = Array.isArray(rawMeta.history)
    ? (rawMeta.history as TabVersionEntry[]).filter(
        (entry) => entry && typeof entry === 'object' && typeof entry.id === 'string',
      )
    : undefined;

  return {
    id: typeof raw.id === 'string' ? raw.id : docId,
    parentId: typeof raw.parentId === 'string' ? raw.parentId : null,
    title: typeof raw.title === 'string' ? raw.title : '',
    order: typeof raw.order === 'number' ? raw.order : 0,
    isRootDoc: Boolean(raw.isRootDoc),
    isQuickTab: Boolean(raw.isQuickTab),
    collapsed: Boolean(raw.collapsed),
    meta: {
      tags: Array.isArray(rawMeta.tags)
        ? rawMeta.tags.filter((t): t is string => typeof t === 'string')
        : [],
      links: Array.isArray(rawMeta.links)
        ? (rawMeta.links as ReferenceLink[])
        : [],
      ...(cleanColor ? { color: cleanColor } : {}),
      ...(archivedAt ? { archivedAt } : {}),
      ...(hasArchivedFromParentId && archivedFromParentId !== undefined
        ? { archivedFromParentId }
        : {}),
      ...(archivedFromPath ? { archivedFromPath } : {}),
      ...(history && history.length > 0 ? { history } : {}),
    },
    blocks: Array.isArray(raw.blocks) ? (raw.blocks as DocBlock[]) : [],
    createdAt:
      typeof raw.tabCreatedAt === 'string' ? raw.tabCreatedAt : todayIsoDate(),
    updatedAt:
      typeof raw.tabUpdatedAt === 'string' ? raw.tabUpdatedAt : todayIsoDate(),
  };
}

export function serializeTabForSync(tab: DocTab): string {
  return JSON.stringify({
    id: tab.id,
    parentId: tab.parentId ?? null,
    title: tab.title,
    order: tab.order,
    isRootDoc: Boolean(tab.isRootDoc),
    isQuickTab: Boolean(tab.isQuickTab),
    collapsed: Boolean(tab.collapsed),
    meta: buildSanitizedTabMeta(tab),
    blocks: sanitizeBlocks(tab.blocks),
  });
}

export interface CloudWorkspaceSnapshot {
  hasCloudData: boolean;
  hasMetaDoc: boolean;
  cloudTabIds: Set<string>;
  tabSnapshots: Map<string, string>;
  tagsSerialized: string;
  workspace: WorkspaceData | null;
}

export async function fetchCloudWorkspaceOnce(
  uid: string,
): Promise<CloudWorkspaceSnapshot> {
  const metaPath = `users/${uid}/workspace/meta`;
  const tabsPath = `users/${uid}/tabs`;

  let hasMetaDoc = false;
  let tags: string[] = [];

  try {
    const metaSnap = await getDoc(doc(db, 'users', uid, 'workspace', 'meta'));
    if (metaSnap.exists()) {
      hasMetaDoc = true;
      const metaData = metaSnap.data();
      if (Array.isArray(metaData.tags)) {
        tags = metaData.tags.filter((t): t is string => typeof t === 'string');
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, metaPath);
  }

  let tabs: DocTab[] = [];
  const cloudTabIds = new Set<string>();
  const tabSnapshots = new Map<string, string>();

  try {
    const tabsQuery = query(
      collection(db, 'users', uid, 'tabs'),
      where('ownerId', '==', uid),
    );
    const tabsSnap = await getDocs(tabsQuery);
    tabs = tabsSnap.docs.map((d) => {
      const tab = firestoreDocToTab(d.id, d.data());
      cloudTabIds.add(tab.id);
      tabSnapshots.set(tab.id, serializeTabForSync(tab));
      return tab;
    });
    tabs.sort((a, b) => a.order - b.order);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, tabsPath);
  }

  const hasCloudData = tabs.length > 0;
  const workspace: WorkspaceData | null = hasCloudData
    ? { version: 2, tabs, tags }
    : null;

  return {
    hasCloudData,
    hasMetaDoc,
    cloudTabIds,
    tabSnapshots,
    tagsSerialized: JSON.stringify(sanitizeTagList(tags, MAX_WORKSPACE_TAGS)),
    workspace,
  };
}

export interface CloudSyncTrackState {
  hasMetaDoc: boolean;
  cloudTabIds: Set<string>;
  tabSnapshots: Map<string, string>;
  tagsSerialized: string;
}

export interface PushWorkspaceDiffResult {
  wrote: boolean;
  deletedTabIds: string[];
  nextTrack: CloudSyncTrackState;
}

/**
 * Writes only the changed/created/deleted tabs and workspace tag metadata to Firestore
 * using atomic batches, respecting create vs update security rules cleanly.
 */
export async function pushWorkspaceDiffToCloud(
  uid: string,
  workspace: WorkspaceData,
  track: CloudSyncTrackState,
): Promise<PushWorkspaceDiffResult> {
  const sanitizedTags = sanitizeTagList(workspace.tags, MAX_WORKSPACE_TAGS);
  const nextTagsSerialized = JSON.stringify(sanitizedTags);

  const ops: ((batch: ReturnType<typeof writeBatch>) => void)[] = [];

  const metaRef = doc(db, 'users', uid, 'workspace', 'meta');
  if (!track.hasMetaDoc) {
    ops.push((batch) => {
      batch.set(metaRef, {
        ownerId: uid,
        version: 2,
        tags: sanitizedTags,
        updatedByClientId: LOCAL_CLIENT_ID,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } else if (nextTagsSerialized !== track.tagsSerialized) {
    ops.push((batch) => {
      batch.update(metaRef, {
        tags: sanitizedTags,
        updatedByClientId: LOCAL_CLIENT_ID,
        updatedAt: serverTimestamp(),
      });
    });
  }

  const nextTabIds = new Set<string>();
  const nextTabSnapshots = new Map<string, string>();
  const deletedTabIds: string[] = [];

  for (const tab of workspace.tabs) {
    const safeId = sanitizeId(tab.id);
    nextTabIds.add(safeId);
    const serialized = serializeTabForSync(tab);
    nextTabSnapshots.set(safeId, serialized);

    const prevSerialized = track.tabSnapshots.get(safeId);
    const tabRef = doc(db, 'users', uid, 'tabs', safeId);

    if (!track.cloudTabIds.has(safeId)) {
      ops.push((batch) => {
        batch.set(tabRef, tabCreateFields(tab, uid, LOCAL_CLIENT_ID));
      });
    } else if (prevSerialized !== serialized) {
      ops.push((batch) => {
        batch.update(tabRef, tabMutableFields(tab, LOCAL_CLIENT_ID));
      });
    }
  }

  for (const existingId of track.cloudTabIds) {
    if (!nextTabIds.has(existingId)) {
      deletedTabIds.push(existingId);
      const delRef = doc(db, 'users', uid, 'tabs', existingId);
      ops.push((batch) => {
        batch.delete(delRef);
      });
    }
  }

  if (ops.length === 0) {
    return { wrote: false, deletedTabIds: [], nextTrack: track };
  }

  // Commit in chunks <= 450 ops (below Firestore's 500-op batch ceiling)
  const CHUNK_SIZE = 450;
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const slice = ops.slice(i, i + CHUNK_SIZE);
      for (const applyOp of slice) {
        applyOp(batch);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/tabs`);
  }

  return {
    wrote: true,
    deletedTabIds,
    nextTrack: {
      hasMetaDoc: true,
      cloudTabIds: nextTabIds,
      tabSnapshots: nextTabSnapshots,
      tagsSerialized: nextTagsSerialized,
    },
  };
}

export interface RemoteWorkspacePayload {
  trigger: 'meta' | 'tabs';
  isInitialSnapshot: boolean;
  workspace: WorkspaceData;
  hasMetaDoc: boolean;
  cloudTabIds: Set<string>;
  tabSnapshots: Map<string, string>;
  tagsSerialized: string;
  remoteMetaChanged: boolean;
  remoteChangedTabIds: Set<string>;
  remoteRemovedTabIds: Set<string>;
  hasPendingWrites: boolean;
}

/**
 * Subscribes to live Firestore updates for both workspace metadata and all user tabs.
 * Attributes remote changes strictly per triggering snapshot and per document so
 * a previous session's `workspace/meta` clientId can never cause local tab echoes
 * to overwrite in-progress typing.
 */
export function subscribeToCloudWorkspace(
  uid: string,
  onUpdate: (payload: RemoteWorkspacePayload) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  let latestTags: string[] = [];
  let hasMetaDoc = false;
  let latestTabs: DocTab[] = [];
  let tabsLoaded = false;
  let metaLoaded = false;
  let emittedInitial = false;

  const emitSnapshot = (
    trigger: 'meta' | 'tabs',
    remoteMetaChanged: boolean,
    remoteChangedTabIds: Set<string>,
    remoteRemovedTabIds: Set<string>,
    hasPendingWrites: boolean,
  ) => {
    if (!tabsLoaded || !metaLoaded) return;
    if (latestTabs.length === 0) return;

    const isInitialSnapshot = !emittedInitial;
    emittedInitial = true;

    const sortedTabs = [...latestTabs].sort((a, b) => a.order - b.order);
    const cloudTabIds = new Set<string>();
    const tabSnapshots = new Map<string, string>();
    for (const t of sortedTabs) {
      cloudTabIds.add(t.id);
      tabSnapshots.set(t.id, serializeTabForSync(t));
    }

    onUpdate({
      trigger,
      isInitialSnapshot,
      workspace: {
        version: 2,
        tabs: sortedTabs,
        tags: latestTags,
      },
      hasMetaDoc,
      cloudTabIds,
      tabSnapshots,
      tagsSerialized: JSON.stringify(
        sanitizeTagList(latestTags, MAX_WORKSPACE_TAGS),
      ),
      remoteMetaChanged,
      remoteChangedTabIds,
      remoteRemovedTabIds,
      hasPendingWrites,
    });
  };

  const metaPath = `users/${uid}/workspace/meta`;
  const unsubMeta = onSnapshot(
    doc(db, 'users', uid, 'workspace', 'meta'),
    (snap) => {
      const wasLoaded = metaLoaded;
      metaLoaded = true;
      hasMetaDoc = snap.exists();
      let remoteMetaChanged = false;
      if (snap.exists()) {
        const d = snap.data();
        latestTags = Array.isArray(d.tags)
          ? d.tags.filter((t): t is string => typeof t === 'string')
          : [];
        // Only treat meta updates AFTER initial listener attach from a DIFFERENT client as remote
        remoteMetaChanged =
          wasLoaded &&
          !snap.metadata.hasPendingWrites &&
          d.updatedByClientId !== LOCAL_CLIENT_ID;
      } else {
        latestTags = [];
      }
      emitSnapshot(
        'meta',
        remoteMetaChanged,
        new Set<string>(),
        new Set<string>(),
        snap.metadata.hasPendingWrites,
      );
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, metaPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );

  const tabsPath = `users/${uid}/tabs`;
  const tabsQuery = query(
    collection(db, 'users', uid, 'tabs'),
    where('ownerId', '==', uid),
  );
  const unsubTabs = onSnapshot(
    tabsQuery,
    (snap) => {
      const wasLoaded = tabsLoaded;
      tabsLoaded = true;
      latestTabs = snap.docs.map((d) => firestoreDocToTab(d.id, d.data()));

      const remoteChangedTabIds = new Set<string>();
      const remoteRemovedTabIds = new Set<string>();

      // Ignore the initial cached/bootstrap snapshot (already reconciled in fetchCloudWorkspaceOnce)
      // and ignore local optimistic snapshots with pending writes.
      if (wasLoaded && !snap.metadata.hasPendingWrites) {
        for (const change of snap.docChanges()) {
          if (change.type === 'removed') {
            remoteRemovedTabIds.add(change.doc.id);
          } else if (
            !change.doc.metadata.hasPendingWrites &&
            change.doc.data().updatedByClientId !== LOCAL_CLIENT_ID
          ) {
            remoteChangedTabIds.add(change.doc.id);
          }
        }
      }

      emitSnapshot(
        'tabs',
        false,
        remoteChangedTabIds,
        remoteRemovedTabIds,
        snap.metadata.hasPendingWrites,
      );
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, tabsPath);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );

  return () => {
    unsubMeta();
    unsubTabs();
  };
}
