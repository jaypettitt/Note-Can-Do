import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { BLANK_WORKSPACE, SAMPLE_WORKSPACE } from '../data/sampleWorkspace';
import { signInWithGoogleBasic } from '../storage/firebase';
import {
  fetchCloudWorkspaceOnce,
  pushWorkspaceDiffToCloud,
  serializeTabForSync,
  subscribeToCloudWorkspace,
  type CloudSyncTrackState,
} from '../storage/firestoreSync';
import { logout } from '../storage/googleAuth';
import type { DocTab, WorkspaceData } from '../types/doc';

export type SyncPreference = 'live-cloud' | 'local';

export interface CloudSyncConflict {
  cloudWorkspace: WorkspaceData;
  cloudTabCount: number;
  localTabCount: number;
}

export interface CloudSyncController {
  user: User | null;
  syncPreference: SyncPreference;
  isLiveActive: boolean;
  isBusy: boolean;
  pendingConflict: CloudSyncConflict | null;
  error: string | null;
  lastSyncedAt: string | null;
  signInForLiveSync: () => Promise<void>;
  signOutCloud: () => Promise<void>;
  setSyncPreference: (pref: SyncPreference) => void;
  resolveConflictUseCloud: () => void;
  resolveConflictUploadLocal: () => Promise<void>;
  syncNow: () => Promise<void>;
  clearError: () => void;
}

const PREF_STORAGE_KEY = 'draftline.syncPreference.v1';
const LINKED_UID_STORAGE_KEY = 'draftline.cloudLinkedUid.v1';
const CLOUD_PUSH_DEBOUNCE_MS = 1000;
const LOCAL_DELETE_ECHO_TTL_MS = 15000;
const BACKGROUND_PAUSE_DELAY_MS = 60000;

const SAMPLE_FINGERPRINT = JSON.stringify(
  SAMPLE_WORKSPACE.tabs.map((t) => serializeTabForSync(t)),
);
const BLANK_FINGERPRINT = JSON.stringify(
  BLANK_WORKSPACE.tabs.map((t) => serializeTabForSync(t)),
);

function getWorkspaceFingerprint(data: WorkspaceData): string {
  return JSON.stringify(data.tabs.map((t) => serializeTabForSync(t)));
}

function isDefaultSeedWorkspace(data: WorkspaceData): boolean {
  const fp = getWorkspaceFingerprint(data);
  return fp === SAMPLE_FINGERPRINT || fp === BLANK_FINGERPRINT;
}

function readStoredPreference(): SyncPreference {
  try {
    const raw = window.localStorage.getItem(PREF_STORAGE_KEY);
    if (raw === 'local' || raw === 'live-cloud') return raw;
  } catch {
    // ignore
  }
  return 'live-cloud';
}

function formatFriendlyCloudError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (
    raw.includes(
      "Quota exceeded for quota metric 'Free daily read units per project",
    )
  ) {
    const consoleUrl = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
    return `Daily free cloud read limit reached (resets tomorrow). You can keep working locally or review quota at ${consoleUrl}`;
  }
  if (raw.toLowerCase().includes('quota exceeded')) {
    return 'Cloud sync daily free-tier quota reached (resets tomorrow). Your changes remain saved locally in this browser.';
  }
  if (raw.toLowerCase().includes('popup-closed-by-user')) {
    return 'Google sign-in was closed before completing.';
  }
  if (raw.toLowerCase().includes('missing or insufficient permissions')) {
    return 'Cloud sync permissions check failed. Please sign out and sign back in with Google.';
  }
  return 'Could not sync with cloud right now. Your changes are still safely saved locally.';
}

interface UseCloudSyncOptions {
  user: User | null;
  data: WorkspaceData;
  loaded: boolean;
  onApplyRemoteWorkspace: (remote: WorkspaceData) => void;
}

export function useCloudSync({
  user,
  data,
  loaded,
  onApplyRemoteWorkspace,
}: UseCloudSyncOptions): CloudSyncController {
  const [syncPreference, setSyncPreferenceState] =
    useState<SyncPreference>(readStoredPreference);
  const [isLiveActive, setIsLiveActive] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [pendingConflict, setPendingConflict] =
    useState<CloudSyncConflict | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const dataRef = useRef<WorkspaceData>(data);
  dataRef.current = data;

  const onApplyRemoteRef = useRef(onApplyRemoteWorkspace);
  onApplyRemoteRef.current = onApplyRemoteWorkspace;

  const trackRef = useRef<CloudSyncTrackState>({
    hasMetaDoc: false,
    cloudTabIds: new Set<string>(),
    tabSnapshots: new Map<string, string>(),
    tagsSerialized: '[]',
  });

  const liveUnsubRef = useRef<(() => void) | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const backgroundPauseTimerRef = useRef<number | null>(null);
  const isBackgroundPausedRef = useRef(false);
  const lastAppliedRemoteDataRef = useRef<WorkspaceData | null>(null);
  const isPushingRef = useRef(false);
  const needsRepushRef = useRef(false);
  const recentlyDeletedTabsRef = useRef<Map<string, number>>(new Map());

  const detachLiveListener = useCallback(() => {
    if (liveUnsubRef.current) {
      liveUnsubRef.current();
      liveUnsubRef.current = null;
    }
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (backgroundPauseTimerRef.current !== null) {
      window.clearTimeout(backgroundPauseTimerRef.current);
      backgroundPauseTimerRef.current = null;
    }
    isBackgroundPausedRef.current = false;
    needsRepushRef.current = false;
    setIsLiveActive(false);
  }, []);

  const attachLiveListener = useCallback(
    (uid: string, options?: { reconcileInitial?: boolean }) => {
      if (liveUnsubRef.current) {
        liveUnsubRef.current();
        liveUnsubRef.current = null;
      }
      if (backgroundPauseTimerRef.current !== null) {
        window.clearTimeout(backgroundPauseTimerRef.current);
        backgroundPauseTimerRef.current = null;
      }
      isBackgroundPausedRef.current = false;
      setIsLiveActive(true);

      const shouldReconcileInitial = Boolean(options?.reconcileInitial);

      liveUnsubRef.current = subscribeToCloudWorkspace(
        uid,
        (payload) => {
          // Prune expired local-delete echo guards
          const now = Date.now();
          for (const [id, expiry] of recentlyDeletedTabsRef.current.entries()) {
            if (expiry <= now) {
              recentlyDeletedTabsRef.current.delete(id);
            }
          }

          const prevTrack = trackRef.current;

          // Update server-known track state only for confirmed (non-pending) snapshots
          // when we are not mid-push, so create-vs-update stays accurate without racing.
          if (!payload.hasPendingWrites && !isPushingRef.current) {
            trackRef.current = {
              hasMetaDoc: payload.hasMetaDoc,
              cloudTabIds: payload.cloudTabIds,
              tabSnapshots: payload.tabSnapshots,
              tagsSerialized: payload.tagsSerialized,
            };
          }

          const remoteChangedTabIds = new Set(payload.remoteChangedTabIds);
          const remoteRemovedTabIds = new Set(payload.remoteRemovedTabIds);
          let remoteMetaChanged = payload.remoteMetaChanged;

          // When resuming after a background pause, diff the fresh cloud snapshot against
          // what we last synced before sleeping so edits made on other devices merge cleanly.
          if (
            payload.isInitialSnapshot &&
            shouldReconcileInitial &&
            !payload.hasPendingWrites
          ) {
            if (payload.tagsSerialized !== prevTrack.tagsSerialized) {
              remoteMetaChanged = true;
            }
            for (const [tabId, snapStr] of payload.tabSnapshots.entries()) {
              if (prevTrack.tabSnapshots.get(tabId) !== snapStr) {
                remoteChangedTabIds.add(tabId);
              }
            }
            for (const prevId of prevTrack.cloudTabIds) {
              if (!payload.cloudTabIds.has(prevId)) {
                remoteRemovedTabIds.add(prevId);
              }
            }
          }

          // Filter out removals that were caused by this client's own delete
          const genuineRemoteRemovals = new Set<string>();
          for (const removedId of remoteRemovedTabIds) {
            if (!recentlyDeletedTabsRef.current.has(removedId)) {
              genuineRemoteRemovals.add(removedId);
            }
          }

          const hasGenuineRemoteUpdate =
            remoteMetaChanged ||
            remoteChangedTabIds.size > 0 ||
            genuineRemoteRemovals.size > 0;

          if (!hasGenuineRemoteUpdate) {
            return;
          }

          // Surgical per-tab merge: apply only genuinely remote-changed tabs/removals
          // while preserving any locally-edited tabs that haven't been pushed yet.
          const currentLocal = dataRef.current;
          const hasLocalPending =
            debounceTimerRef.current !== null || isPushingRef.current;

          const remoteById = new Map<string, DocTab>(
            payload.workspace.tabs.map((t) => [t.id, t]),
          );
          const localById = new Map<string, DocTab>(
            currentLocal.tabs.map((t) => [t.id, t]),
          );

          const mergedTabs: DocTab[] = [];
          const seenIds = new Set<string>();

          // Keep/update existing local tabs in order, applying remote updates where safe
          for (const localTab of currentLocal.tabs) {
            if (genuineRemoteRemovals.has(localTab.id)) {
              continue;
            }
            seenIds.add(localTab.id);

            const remoteTab = remoteById.get(localTab.id);
            if (remoteTab && remoteChangedTabIds.has(localTab.id)) {
              const prevSyncedSerialized = prevTrack.tabSnapshots.get(
                localTab.id,
              );
              const isLocallyDirty =
                hasLocalPending &&
                serializeTabForSync(localTab) !== prevSyncedSerialized;

              mergedTabs.push(isLocallyDirty ? localTab : remoteTab);
            } else {
              mergedTabs.push(localTab);
            }
          }

          // Add newly created remote tabs that don't exist locally yet
          for (const remoteTab of payload.workspace.tabs) {
            if (
              !seenIds.has(remoteTab.id) &&
              remoteChangedTabIds.has(remoteTab.id) &&
              !localById.has(remoteTab.id)
            ) {
              mergedTabs.push(remoteTab);
              seenIds.add(remoteTab.id);
            }
          }

          mergedTabs.sort((a, b) => a.order - b.order);

          const nextTags = remoteMetaChanged
            ? payload.workspace.tags
            : currentLocal.tags;

          const nextWorkspace: WorkspaceData = {
            version: 2,
            tabs: mergedTabs.length > 0 ? mergedTabs : payload.workspace.tabs,
            tags: nextTags,
          };

          lastAppliedRemoteDataRef.current = nextWorkspace;
          onApplyRemoteRef.current(nextWorkspace);
          setLastSyncedAt(new Date().toISOString());
        },
        (err) => {
          setError(formatFriendlyCloudError(err));
        },
      );
    },
    [],
  );

  const pushNowInternal = useCallback(async (uid: string) => {
    if (isPushingRef.current) {
      needsRepushRef.current = true;
      return;
    }

    isPushingRef.current = true;
    try {
      let keepPushing = true;
      while (keepPushing) {
        keepPushing = false;
        needsRepushRef.current = false;

        const snapshotToPush = dataRef.current;
        const result = await pushWorkspaceDiffToCloud(
          uid,
          snapshotToPush,
          trackRef.current,
        );

        if (result.deletedTabIds.length > 0) {
          const expiry = Date.now() + LOCAL_DELETE_ECHO_TTL_MS;
          for (const deletedId of result.deletedTabIds) {
            recentlyDeletedTabsRef.current.set(deletedId, expiry);
          }
        }

        if (result.wrote) {
          trackRef.current = result.nextTrack;
          setLastSyncedAt(new Date().toISOString());
        }
        setError(null);

        // If the user kept typing while the batch was in flight, push the latest edits too
        if (needsRepushRef.current || dataRef.current !== snapshotToPush) {
          keepPushing = true;
        }
      }
    } catch (err) {
      setError(formatFriendlyCloudError(err));
    } finally {
      isPushingRef.current = false;
    }
  }, []);

  // Bootstrap live cloud sync automatically whenever signed in & live-cloud preference is enabled
  useEffect(() => {
    if (!loaded || !user || syncPreference !== 'live-cloud') {
      detachLiveListener();
      setPendingConflict(null);
      return;
    }

    let cancelled = false;

    const bootstrap = async () => {
      setIsBusy(true);
      setError(null);
      try {
        const cloudSnap = await fetchCloudWorkspaceOnce(user.uid);
        if (cancelled) return;

        trackRef.current = {
          hasMetaDoc: cloudSnap.hasMetaDoc,
          cloudTabIds: cloudSnap.cloudTabIds,
          tabSnapshots: cloudSnap.tabSnapshots,
          tagsSerialized: cloudSnap.tagsSerialized,
        };

        const currentLocal = dataRef.current;

        // Case 1: Empty cloud workspace -> seed cloud from this device automatically
        if (!cloudSnap.hasCloudData || !cloudSnap.workspace) {
          const pushResult = await pushWorkspaceDiffToCloud(
            user.uid,
            currentLocal,
            trackRef.current,
          );
          if (cancelled) return;
          if (pushResult.wrote) {
            trackRef.current = pushResult.nextTrack;
          }
          try {
            window.localStorage.setItem(LINKED_UID_STORAGE_KEY, user.uid);
          } catch {
            // ignore
          }
          setLastSyncedAt(new Date().toISOString());
          attachLiveListener(user.uid);
          return;
        }

        // Case 2: Already linked on this browser, or local is untouched seed/blank, or identical -> seamless cloud load
        let previouslyLinkedUid: string | null = null;
        try {
          previouslyLinkedUid = window.localStorage.getItem(
            LINKED_UID_STORAGE_KEY,
          );
        } catch {
          // ignore
        }

        const cloudFingerprint = getWorkspaceFingerprint(cloudSnap.workspace);
        const localFingerprint = getWorkspaceFingerprint(currentLocal);
        const canAdoptSilently =
          previouslyLinkedUid === user.uid ||
          isDefaultSeedWorkspace(currentLocal) ||
          cloudFingerprint === localFingerprint;

        if (canAdoptSilently) {
          if (
            cloudFingerprint !== localFingerprint ||
            JSON.stringify(cloudSnap.workspace.tags) !==
              JSON.stringify(currentLocal.tags)
          ) {
            lastAppliedRemoteDataRef.current = cloudSnap.workspace;
            onApplyRemoteRef.current(cloudSnap.workspace);
          }
          try {
            window.localStorage.setItem(LINKED_UID_STORAGE_KEY, user.uid);
          } catch {
            // ignore
          }
          setLastSyncedAt(new Date().toISOString());
          attachLiveListener(user.uid);
          return;
        }

        // Case 3: First-time link on a browser that already has custom local notes AND cloud already has notes
        setPendingConflict({
          cloudWorkspace: cloudSnap.workspace,
          cloudTabCount: cloudSnap.workspace.tabs.length,
          localTabCount: currentLocal.tabs.length,
        });
      } catch (err) {
        if (!cancelled) {
          setError(formatFriendlyCloudError(err));
        }
      } finally {
        if (!cancelled) {
          setIsBusy(false);
        }
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
      detachLiveListener();
    };
  }, [user, loaded, syncPreference, attachLiveListener, detachLiveListener]);

  // Debounced automatic push on every local edit once live sync is active (O(1) ref check, no per-keystroke stringify)
  useEffect(() => {
    if (!isLiveActive || !user || pendingConflict) return;

    if (lastAppliedRemoteDataRef.current === data) {
      lastAppliedRemoteDataRef.current = null;
      return;
    }

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void pushNowInternal(user.uid);
    }, CLOUD_PUSH_DEBOUNCE_MS);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, [data, isLiveActive, user, pendingConflict, pushNowInternal]);

  // Flush edits on hide, politely pause listeners after prolonged backgrounding, and resume cleanly on wake
  useEffect(() => {
    if (!isLiveActive || !user || pendingConflict) return;

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (debounceTimerRef.current !== null) {
          window.clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
          void pushNowInternal(user.uid);
        }

        if (backgroundPauseTimerRef.current !== null) {
          window.clearTimeout(backgroundPauseTimerRef.current);
        }
        backgroundPauseTimerRef.current = window.setTimeout(() => {
          backgroundPauseTimerRef.current = null;
          if (document.visibilityState === 'hidden' && liveUnsubRef.current) {
            liveUnsubRef.current();
            liveUnsubRef.current = null;
            isBackgroundPausedRef.current = true;
          }
        }, BACKGROUND_PAUSE_DELAY_MS);
      } else if (document.visibilityState === 'visible') {
        if (backgroundPauseTimerRef.current !== null) {
          window.clearTimeout(backgroundPauseTimerRef.current);
          backgroundPauseTimerRef.current = null;
        }
        if (isBackgroundPausedRef.current) {
          isBackgroundPausedRef.current = false;
          attachLiveListener(user.uid, { reconcileInitial: true });
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (backgroundPauseTimerRef.current !== null) {
        window.clearTimeout(backgroundPauseTimerRef.current);
        backgroundPauseTimerRef.current = null;
      }
    };
  }, [isLiveActive, user, pendingConflict, pushNowInternal, attachLiveListener]);

  const setSyncPreference = useCallback((pref: SyncPreference) => {
    setSyncPreferenceState(pref);
    try {
      window.localStorage.setItem(PREF_STORAGE_KEY, pref);
    } catch {
      // ignore
    }
  }, []);

  const signInForLiveSync = useCallback(async () => {
    setIsBusy(true);
    setError(null);
    try {
      setSyncPreference('live-cloud');
      await signInWithGoogleBasic();
    } catch (err) {
      setError(formatFriendlyCloudError(err));
    } finally {
      setIsBusy(false);
    }
  }, [setSyncPreference]);

  const signOutCloud = useCallback(async () => {
    detachLiveListener();
    setPendingConflict(null);
    setError(null);
    try {
      window.localStorage.removeItem(LINKED_UID_STORAGE_KEY);
    } catch {
      // ignore
    }
    await logout();
  }, [detachLiveListener]);

  const resolveConflictUseCloud = useCallback(() => {
    if (!pendingConflict || !user) return;
    const remote = pendingConflict.cloudWorkspace;
    lastAppliedRemoteDataRef.current = remote;
    onApplyRemoteRef.current(remote);
    try {
      window.localStorage.setItem(LINKED_UID_STORAGE_KEY, user.uid);
    } catch {
      // ignore
    }
    setPendingConflict(null);
    setLastSyncedAt(new Date().toISOString());
    attachLiveListener(user.uid);
  }, [pendingConflict, user, attachLiveListener]);

  const resolveConflictUploadLocal = useCallback(async () => {
    if (!pendingConflict || !user) return;
    setIsBusy(true);
    setError(null);
    try {
      const pushResult = await pushWorkspaceDiffToCloud(
        user.uid,
        dataRef.current,
        trackRef.current,
      );
      if (pushResult.wrote) {
        trackRef.current = pushResult.nextTrack;
      }
      try {
        window.localStorage.setItem(LINKED_UID_STORAGE_KEY, user.uid);
      } catch {
        // ignore
      }
      setPendingConflict(null);
      setLastSyncedAt(new Date().toISOString());
      attachLiveListener(user.uid);
    } catch (err) {
      setError(formatFriendlyCloudError(err));
    } finally {
      setIsBusy(false);
    }
  }, [pendingConflict, user, attachLiveListener]);

  const syncNow = useCallback(async () => {
    if (!user || !isLiveActive) return;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    setIsBusy(true);
    try {
      await pushNowInternal(user.uid);
    } finally {
      setIsBusy(false);
    }
  }, [user, isLiveActive, pushNowInternal]);

  return {
    user,
    syncPreference,
    isLiveActive,
    isBusy,
    pendingConflict,
    error,
    lastSyncedAt,
    signInForLiveSync,
    signOutCloud,
    setSyncPreference,
    resolveConflictUseCloud,
    resolveConflictUploadLocal,
    syncNow,
    clearError: () => setError(null),
  };
}
