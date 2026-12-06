import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Cloud,
  CloudDownload,
  CloudUpload,
  ExternalLink,
  LogOut,
  RefreshCw,
  X,
} from 'lucide-react';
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
import type { CloudSyncController } from '../hooks/useCloudSync';
import type { WorkspaceData } from '../types/doc';
import { LiveCloudSyncPanel } from './LiveCloudSyncPanel';

interface DriveSyncModalProps {
  open: boolean;
  data: WorkspaceData;
  user: User | null;
  hasToken: boolean;
  cloudSync: CloudSyncController;
  lastSyncedSnapshot: string | null;
  lastSyncedModifiedTime: string | null;
  onClose: () => void;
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

type PendingAction =
  | {
      kind: 'save';
      existingFile: DriveWorkspaceFileMeta | null;
      hasRemoteNewer: boolean;
    }
  | {
      kind: 'load';
      remoteFile: DriveWorkspaceFileMeta;
    };

function formatDriveTimestamp(iso?: string): string {
  if (!iso) return 'Unknown time';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

function countTasksInWorkspace(data: WorkspaceData): number {
  return data.tabs.reduce(
    (sum, tab) => sum + tab.blocks.filter((b) => b.type === 'task').length,
    0,
  );
}

export function DriveSyncModal({
  open,
  data,
  user,
  hasToken,
  cloudSync,
  lastSyncedSnapshot,
  lastSyncedModifiedTime,
  onClose,
  onAuthChange,
  onWorkspaceLoadedFromDrive,
  onWorkspaceSavedToDrive,
}: DriveSyncModalProps) {
  const [activeTab, setActiveTab] = useState<'live' | 'drive'>('live');
  const [remoteFile, setRemoteFile] = useState<DriveWorkspaceFileMeta | null>(
    null,
  );
  const [hasCheckedRemote, setHasCheckedRemote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(
    null,
  );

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
    if (cloudSync.pendingConflict) {
      setActiveTab('live');
    }
    if (activeTab === 'drive' && hasToken && getAccessToken()) {
      void refreshRemoteMetadata();
    }
  }, [
    open,
    activeTab,
    hasToken,
    cloudSync.pendingConflict,
    refreshRemoteMetadata,
  ]);

  if (!open) return null;

  const handleSignIn = async () => {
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
  };

  const handleSignOut = async () => {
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
  };

  const handleRequestSave = async () => {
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
  };

  const handleConfirmSave = async () => {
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
  };

  const handleRequestLoad = () => {
    if (!remoteFile) return;
    setError(null);
    setNotice(null);
    setPendingAction({ kind: 'load', remoteFile });
  };

  const handleConfirmLoad = async () => {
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
      setNotice(
        `Loaded ${downloaded.tabs.length} notes from Google Drive.`,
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
            : 'Failed to load workspace from Google Drive.',
        );
      }
    } finally {
      setBusy(false);
      setBusyLabel('');
    }
  };

  const localTabCount = data.tabs.length;
  const localTaskCount = countTasksInWorkspace(data);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Google Drive Sync"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="fixed inset-0 bg-[#111827]/35"
        onClick={busy ? undefined : onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-md rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-xl">
        <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] px-6 py-4">
          <div className="flex items-center gap-2 min-w-0">
            <Cloud className="h-4 w-4 text-[#1D4ED8] shrink-0" />
            <h2 className="font-display text-base font-bold text-[#111827] truncate">
              Sync &amp; Storage
            </h2>
          </div>
          <button
            type="button"
            disabled={busy || cloudSync.isBusy}
            onClick={onClose}
            aria-label="Close sync and storage"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[#E5E7EB] bg-[#FAFAFB] px-6 py-2.5">
          <div
            role="tablist"
            aria-label="Sync backend options"
            className="grid grid-cols-2 gap-1 rounded-lg border border-[#E5E7EB] bg-[#F3F4F6] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'live'}
              onClick={() => setActiveTab('live')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'live'
                  ? 'bg-[#FFFFFF] text-[#111827] shadow-xs'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              Live Cloud Sync
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'drive'}
              onClick={() => setActiveTab('drive')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'drive'
                  ? 'bg-[#FFFFFF] text-[#111827] shadow-xs'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              Google Drive File
            </button>
          </div>
        </div>

        <div className="px-6 py-5 space-y-4">
          {activeTab === 'live' ? (
            <LiveCloudSyncPanel
              cloudSync={cloudSync}
              localTabCount={localTabCount}
              localTaskCount={localTaskCount}
              onSignedOut={() => {
                setRemoteFile(null);
                setHasCheckedRemote(false);
                onAuthChange(null, false);
              }}
            />
          ) : (
            <>
              {!hasToken ? (
            <div className="space-y-4">
              <p className="text-sm text-[#4B5563] leading-relaxed">
                {user
                  ? `Reconnect as ${user.email || user.displayName} to sync your workspace with Google Drive.`
                  : 'Sign in with Google to save and load your Note Can Do workspace from a single file in your Google Drive across devices.'}
              </p>

              <p className="text-xs text-[#6B7280] leading-relaxed">
                Note Can Do only accesses its own{' '}
                <code className="font-mono text-[#374151]">
                  {DRIVE_WORKSPACE_FILENAME}
                </code>{' '}
                file — never any other files in your Drive.
              </p>

              <div className="pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSignIn}
                  className="inline-flex w-full items-center justify-center gap-3 rounded-md border border-[#DADCE0] bg-[#FFFFFF] px-4 py-2.5 text-sm font-medium text-[#3C4043] shadow-xs hover:bg-[#F8FAFF] hover:border-[#D2E3FC] active:bg-[#ECF3FE] transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                >
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    className="h-[18px] w-[18px] shrink-0"
                    aria-hidden="true"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                  <span>
                    {busy ? busyLabel || 'Signing in…' : 'Sign in with Google'}
                  </span>
                </button>
              </div>
            </div>
          ) : pendingAction ? (
            /* Explicit User Confirmation Step before any Drive write or local overwrite */
            <div className="space-y-4">
              {pendingAction.kind === 'save' ? (
                <>
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-[#111827]">
                      {pendingAction.existingFile
                        ? `Overwrite ${DRIVE_WORKSPACE_FILENAME} in Google Drive?`
                        : `Create ${DRIVE_WORKSPACE_FILENAME} in Google Drive?`}
                    </h3>
                    <p className="text-sm text-[#4B5563] leading-relaxed">
                      {pendingAction.existingFile
                        ? `This will update the existing file in your Google Drive (last saved ${formatDriveTimestamp(pendingAction.existingFile.modifiedTime)}) with your current workspace (${localTabCount} notes, ${localTaskCount} tasks).`
                        : `This will create a new file in your Google Drive containing your current workspace (${localTabCount} notes, ${localTaskCount} tasks).`}
                    </p>
                  </div>

                  {pendingAction.hasRemoteNewer && (
                    <div className="flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/50 bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#D97706]" />
                      <p className="leading-relaxed">
                        Google Drive has a newer copy saved on{' '}
                        <span className="font-medium">
                          {formatDriveTimestamp(
                            pendingAction.existingFile?.modifiedTime,
                          )}
                        </span>
                        . Saving now will overwrite those newer changes. Cancel
                        and load from Drive first if you edited on another
                        device.
                      </p>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setPendingAction(null)}
                      className="rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleConfirmSave}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50"
                    >
                      <CloudUpload className="h-3.5 w-3.5" />
                      <span>
                        {busy
                          ? 'Saving…'
                          : pendingAction.existingFile
                            ? 'Confirm & Overwrite'
                            : 'Confirm & Save'}
                      </span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-[#111827]">
                      Load workspace from Google Drive?
                    </h3>
                    <p className="text-sm text-[#4B5563] leading-relaxed">
                      This will replace the workspace currently open in this
                      browser ({localTabCount} notes, {localTaskCount} tasks)
                      with{' '}
                      <code className="font-mono text-xs text-[#111827]">
                        {pendingAction.remoteFile.name}
                      </code>{' '}
                      saved on{' '}
                      {formatDriveTimestamp(
                        pendingAction.remoteFile.modifiedTime,
                      )}
                      .
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setPendingAction(null)}
                      className="rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleConfirmLoad}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50"
                    >
                      <CloudDownload className="h-3.5 w-3.5" />
                      <span>{busy ? 'Loading…' : 'Confirm & Load'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            /* Connected View */
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#111827] truncate">
                    {user?.displayName || 'Google Account'}
                  </p>
                  {user?.email && (
                    <p className="text-xs text-[#6B7280] truncate">
                      {user.email}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[#6B7280] hover:bg-[#E5E7EB] hover:text-[#111827] shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign out</span>
                </button>
              </div>

              <div className="rounded-lg border border-[#E5E7EB] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-medium text-[#111827]">
                    {DRIVE_WORKSPACE_FILENAME}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void refreshRemoteMetadata()}
                    className="inline-flex items-center gap-1 text-xs text-[#6B7280] hover:text-[#111827] disabled:opacity-40"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`}
                    />
                    <span>Check Drive</span>
                  </button>
                </div>

                {remoteFile ? (
                  <div className="space-y-1 text-xs text-[#6B7280]">
                    <p>
                      Last saved on Drive:{' '}
                      <span className="text-[#111827] font-medium">
                        {formatDriveTimestamp(remoteFile.modifiedTime)}
                      </span>
                    </p>
                    {remoteFile.webViewLink && (
                      <a
                        href={remoteFile.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#1D4ED8] hover:underline"
                      >
                        <span>View in Google Drive</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                ) : hasCheckedRemote ? (
                  <p className="text-xs text-[#6B7280]">
                    No workspace file found in your Google Drive yet. Save your
                    current workspace below to create it.
                  </p>
                ) : (
                  <p className="text-xs text-[#6B7280]">
                    {busyLabel || 'Checking Google Drive…'}
                  </p>
                )}

                {hasUnsavedLocalChanges && (
                  <p className="pt-1 text-xs text-[#B45309]">
                    You have local edits not yet saved to Google Drive.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRequestSave()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <CloudUpload className="h-3.5 w-3.5 shrink-0" />
                  <span>Save to Drive</span>
                </button>
                <button
                  type="button"
                  disabled={busy || !remoteFile}
                  onClick={handleRequestLoad}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition-colors disabled:opacity-40 whitespace-nowrap"
                >
                  <CloudDownload className="h-3.5 w-3.5 shrink-0" />
                  <span>Load from Drive</span>
                </button>
              </div>

              <p className="text-[11px] text-[#6B7280] leading-relaxed">
                Local browser storage continues auto-saving every keystroke.
                Use Save / Load whenever you switch devices.
              </p>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-md border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]"
            >
              {error}
            </p>
          )}

              {notice && !error && (
                <p
                  role="status"
                  className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-xs text-[#166534]"
                >
                  {notice}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
