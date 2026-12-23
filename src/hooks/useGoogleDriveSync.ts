import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  logout,
} from '../storage/googleAuth';
import {
  createDriveWorkspaceFile,
  DRIVE_WORKSPACE_FILENAME,
  downloadDriveWorkspace,
  DriveAuthExpiredError,
  findDriveWorkspaceFile,
  updateDriveWorkspaceFile,
  type DriveWorkspaceFileMeta,
} from '../storage/googleDriveSync';
import type { WorkspaceData } from '../types/doc';

export type DriveAuthUser = User;
export { DRIVE_WORKSPACE_FILENAME, type DriveWorkspaceFileMeta };

export type DrivePendingAction =
  | {
      kind: 'save';
      existingFile: DriveWorkspaceFileMeta | null;
      hasRemoteNewer: boolean;
    }
  | {
      kind: 'load';
      remoteFile: DriveWorkspaceFileMeta;
    };

export function formatDriveTimestamp(iso?: string): string {
  if (!iso) return 'Unknown time';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

interface UseGoogleDriveSyncParams {
  open: boolean;
  isDriveTabActive: boolean;
  data: WorkspaceData;
  user: User | null;
  hasToken: boolean;
  lastSyncedSnapshot: string | null;
  lastSyncedModifiedTime: string | null;
  onAuthChange: (user: User | null, hasToken: boolean) => void;
  onWorkspaceLoadedFromDrive: (
    loaded: WorkspaceData,
    fileMeta: DriveWorkspaceFileMeta,
  ) => void;
  onWorkspaceSavedToDrive: (
    savedData: WorkspaceData,
    fileMeta: DriveWorkspaceFileMeta,
  ) => void;
}

/**
 * Encapsulates Google Drive single-file sync & OAuth actions so modal UI
 * components never call storage or auth SDK modules directly.
 */
export function useGoogleDriveSync({
  open,
  isDriveTabActive,
  data,
  user,
  hasToken,
  lastSyncedSnapshot,
  lastSyncedModifiedTime,
  onAuthChange,
  onWorkspaceLoadedFromDrive,
  onWorkspaceSavedToDrive,
}: UseGoogleDriveSyncParams) {
  const [remoteFile, setRemoteFile] = useState<DriveWorkspaceFileMeta | null>(
    null,
  );
  const [hasCheckedRemote, setHasCheckedRemote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingAction, setPendingAction] =
    useState<DrivePendingAction | null>(null);

  const localSerialized = JSON.stringify(data);
  const hasUnsavedLocalChanges =
    lastSyncedSnapshot !== null && lastSyncedSnapshot !== localSerialized;

  const refreshRemoteMetadata = useCallback(async () => {
    if (!getAccessToken()) return;
    setBusy(true);
    setBusyLabel('Checking Google Drive…');
    setError(null);
    try {
      const found = await findDriveWorkspaceFile();
      setRemoteFile(found);
      setHasCheckedRemote(true);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        onAuthChange(user, false);
        setError(err.message);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Could not check Google Drive.',
        );
      }
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  }, [onAuthChange, user]);

  useEffect(() => {
    if (!open) {
      setPendingAction(null);
      setError(null);
      setNotice(null);
      return;
    }
    if (isDriveTabActive && hasToken && getAccessToken()) {
      void refreshRemoteMetadata();
    }
  }, [open, isDriveTabActive, hasToken, refreshRemoteMetadata]);

  const signIn = useCallback(async () => {
    setBusy(true);
    setBusyLabel('Signing in with Google…');
    setError(null);
    setNotice(null);
    try {
      const result = await googleSignIn();
      onAuthChange(result.user, true);
      const found = await findDriveWorkspaceFile();
      setRemoteFile(found);
      setHasCheckedRemote(true);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or failed.';
      setError(message);
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  }, [onAuthChange]);

  const signOut = useCallback(async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    setPendingAction(null);
    try {
      await logout();
      setRemoteFile(null);
      setHasCheckedRemote(false);
      onAuthChange(null, false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not sign out cleanly.',
      );
    } finally {
      setBusy(false);
    }
  }, [onAuthChange]);

  const requestSave = useCallback(async () => {
    setBusy(true);
    setBusyLabel('Checking latest Drive copy…');
    setError(null);
    setNotice(null);
    try {
      const latestRemote = await findDriveWorkspaceFile();
      setRemoteFile(latestRemote);
      setHasCheckedRemote(true);

      const hasRemoteNewer = Boolean(
        latestRemote?.modifiedTime &&
          lastSyncedModifiedTime &&
          latestRemote.modifiedTime > lastSyncedModifiedTime,
      );

      setPendingAction({
        kind: 'save',
        existingFile: latestRemote,
        hasRemoteNewer,
      });
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        onAuthChange(user, false);
        setError(err.message);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Could not reach Google Drive.',
        );
      }
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  }, [lastSyncedModifiedTime, onAuthChange, user]);

  const confirmSave = useCallback(async () => {
    if (!pendingAction || pendingAction.kind !== 'save') return;
    setBusy(true);
    setBusyLabel('Saving workspace to Google Drive…');
    setError(null);
    setNotice(null);
    try {
      const savedMeta = pendingAction.existingFile
        ? await updateDriveWorkspaceFile(pendingAction.existingFile.id, data)
        : await createDriveWorkspaceFile(data);
      setRemoteFile(savedMeta);
      setHasCheckedRemote(true);
      setPendingAction(null);
      onWorkspaceSavedToDrive(data, savedMeta);
      setNotice(
        `Saved ${DRIVE_WORKSPACE_FILENAME} to Google Drive (${formatDriveTimestamp(savedMeta.modifiedTime)}).`,
      );
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearAccessToken();
        onAuthChange(user, false);
        setPendingAction(null);
        setError(err.message);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to save workspace to Google Drive.',
        );
      }
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  }, [data, onAuthChange, onWorkspaceSavedToDrive, pendingAction, user]);

  const requestLoad = useCallback(() => {
    if (!remoteFile) return;
    setError(null);
    setNotice(null);
    setPendingAction({ kind: 'load', remoteFile });
  }, [remoteFile]);

  const confirmLoad = useCallback(async () => {
    if (!pendingAction || pendingAction.kind !== 'load') return;
    setBusy(true);
    setBusyLabel('Loading workspace from Google Drive…');
    setError(null);
    setNotice(null);
    try {
      const downloaded = await downloadDriveWorkspace(
        pendingAction.remoteFile.id,
      );
      onWorkspaceLoadedFromDrive(downloaded, pendingAction.remoteFile);
      setPendingAction(null);
      setNotice(`Loaded ${downloaded.tabs.length} notes from Google Drive.`);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearAccessToken();
        onAuthChange(user, false);
        setPendingAction(null);
        setError(err.message);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to load workspace from Google Drive.',
        );
      }
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  }, [onAuthChange, onWorkspaceLoadedFromDrive, pendingAction, user]);

  const cancelPendingAction = useCallback(() => {
    setPendingAction(null);
  }, []);

  const resetRemoteState = useCallback(() => {
    setRemoteFile(null);
    setHasCheckedRemote(false);
    onAuthChange(null, false);
  }, [onAuthChange]);

  return {
    remoteFile,
    hasCheckedRemote,
    busy,
    busyLabel,
    error,
    notice,
    pendingAction,
    hasUnsavedLocalChanges,
    refreshRemoteMetadata,
    signIn,
    signOut,
    requestSave,
    confirmSave,
    requestLoad,
    confirmLoad,
    cancelPendingAction,
    resetRemoteState,
  };
}
