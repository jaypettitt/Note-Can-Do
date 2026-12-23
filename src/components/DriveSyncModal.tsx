import { useEffect, useState } from 'react';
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
import type { CloudSyncController } from '../hooks/useCloudSync';
import {
  DRIVE_WORKSPACE_FILENAME,
  formatDriveTimestamp,
  useGoogleDriveSync,
  type DriveAuthUser,
  type DriveWorkspaceFileMeta,
} from '../hooks/useGoogleDriveSync';
import type { WorkspaceData } from '../types/doc';
import { LiveCloudSyncPanel } from './LiveCloudSyncPanel';

interface DriveSyncModalProps {
  open: boolean;
  data: WorkspaceData;
  user: DriveAuthUser | null;
  hasToken: boolean;
  cloudSync: CloudSyncController;
  lastSyncedSnapshot: string | null;
  lastSyncedModifiedTime: string | null;
  onClose: () => void;
  onAuthChange: (user: DriveAuthUser | null, hasToken: boolean) => void;
  onWorkspaceLoadedFromDrive: (
    loaded: WorkspaceData,
    fileMeta: DriveWorkspaceFileMeta,
  ) => void;
  onWorkspaceSavedToDrive: (
    savedData: WorkspaceData,
    fileMeta: DriveWorkspaceFileMeta,
  ) => void;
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

  useEffect(() => {
    if (open && cloudSync.pendingConflict) {
      setActiveTab('live');
    }
  }, [open, cloudSync.pendingConflict]);

  const drive = useGoogleDriveSync({
    open,
    isDriveTabActive: activeTab === 'drive',
    data,
    user,
    hasToken,
    lastSyncedSnapshot,
    lastSyncedModifiedTime,
    onAuthChange,
    onWorkspaceLoadedFromDrive,
    onWorkspaceSavedToDrive,
  });

  if (!open) return null;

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
        onClick={drive.busy ? undefined : onClose}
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
            disabled={drive.busy || cloudSync.isBusy}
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
              onSignedOut={drive.resetRemoteState}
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
                      disabled={drive.busy}
                      onClick={() => void drive.signIn()}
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
                        {drive.busy
                          ? drive.busyLabel || 'Signing in…'
                          : 'Sign in with Google'}
                      </span>
                    </button>
                  </div>
                </div>
              ) : drive.pendingAction ? (
                /* Explicit User Confirmation Step before any Drive write or local overwrite */
                <div className="space-y-4">
                  {drive.pendingAction.kind === 'save' ? (
                    <>
                      <div className="space-y-2">
                        <h3 className="text-sm font-semibold text-[#111827]">
                          {drive.pendingAction.existingFile
                            ? `Overwrite ${DRIVE_WORKSPACE_FILENAME} in Google Drive?`
                            : `Create ${DRIVE_WORKSPACE_FILENAME} in Google Drive?`}
                        </h3>
                        <p className="text-sm text-[#4B5563] leading-relaxed">
                          {drive.pendingAction.existingFile
                            ? `This will update the existing file in your Google Drive (last saved ${formatDriveTimestamp(drive.pendingAction.existingFile.modifiedTime)}) with your current workspace (${localTabCount} notes, ${localTaskCount} tasks).`
                            : `This will create a new file in your Google Drive containing your current workspace (${localTabCount} notes, ${localTaskCount} tasks).`}
                        </p>
                      </div>

                      {drive.pendingAction.hasRemoteNewer && (
                        <div className="flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/50 bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#D97706]" />
                          <p className="leading-relaxed">
                            Google Drive has a newer copy saved on{' '}
                            <span className="font-medium">
                              {formatDriveTimestamp(
                                drive.pendingAction.existingFile?.modifiedTime,
                              )}
                            </span>
                            . Saving now will overwrite those newer changes.
                            Cancel and load from Drive first if you edited on
                            another device.
                          </p>
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-2">
                        <button
                          type="button"
                          disabled={drive.busy}
                          onClick={drive.cancelPendingAction}
                          className="rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={drive.busy}
                          onClick={() => void drive.confirmSave()}
                          className="inline-flex items-center gap-1.5 rounded-md bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50"
                        >
                          <CloudUpload className="h-3.5 w-3.5" />
                          <span>
                            {drive.busy
                              ? 'Saving…'
                              : drive.pendingAction.existingFile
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
                          browser ({localTabCount} notes, {localTaskCount}{' '}
                          tasks) with{' '}
                          <code className="font-mono text-xs text-[#111827]">
                            {drive.pendingAction.remoteFile.name}
                          </code>{' '}
                          saved on{' '}
                          {formatDriveTimestamp(
                            drive.pendingAction.remoteFile.modifiedTime,
                          )}
                          .
                        </p>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2">
                        <button
                          type="button"
                          disabled={drive.busy}
                          onClick={drive.cancelPendingAction}
                          className="rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={drive.busy}
                          onClick={() => void drive.confirmLoad()}
                          className="inline-flex items-center gap-1.5 rounded-md bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50"
                        >
                          <CloudDownload className="h-3.5 w-3.5" />
                          <span>
                            {drive.busy ? 'Loading…' : 'Confirm & Load'}
                          </span>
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
                      disabled={drive.busy}
                      onClick={() => void drive.signOut()}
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
                        disabled={drive.busy}
                        onClick={() => void drive.refreshRemoteMetadata()}
                        className="inline-flex items-center gap-1 text-xs text-[#6B7280] hover:text-[#111827] disabled:opacity-40"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${drive.busy ? 'animate-spin' : ''}`}
                        />
                        <span>Check Drive</span>
                      </button>
                    </div>

                    {drive.remoteFile ? (
                      <div className="space-y-1 text-xs text-[#6B7280]">
                        <p>
                          Last saved on Drive:{' '}
                          <span className="text-[#111827] font-medium">
                            {formatDriveTimestamp(
                              drive.remoteFile.modifiedTime,
                            )}
                          </span>
                        </p>
                        {drive.remoteFile.webViewLink && (
                          <a
                            href={drive.remoteFile.webViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#1D4ED8] hover:underline"
                          >
                            <span>View in Google Drive</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    ) : drive.hasCheckedRemote ? (
                      <p className="text-xs text-[#6B7280]">
                        No workspace file found in your Google Drive yet. Save
                        your current workspace below to create it.
                      </p>
                    ) : (
                      <p className="text-xs text-[#6B7280]">
                        {drive.busyLabel || 'Checking Google Drive…'}
                      </p>
                    )}

                    {drive.hasUnsavedLocalChanges && (
                      <p className="pt-1 text-xs text-[#B45309]">
                        You have local edits not yet saved to Google Drive.
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={drive.busy}
                      onClick={() => void drive.requestSave()}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      <CloudUpload className="h-3.5 w-3.5 shrink-0" />
                      <span>Save to Drive</span>
                    </button>
                    <button
                      type="button"
                      disabled={drive.busy || !drive.remoteFile}
                      onClick={drive.requestLoad}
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

              {drive.error && (
                <p
                  role="alert"
                  className="rounded-md border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]"
                >
                  {drive.error}
                </p>
              )}

              {drive.notice && !drive.error && (
                <p
                  role="status"
                  className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-xs text-[#166534]"
                >
                  {drive.notice}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
