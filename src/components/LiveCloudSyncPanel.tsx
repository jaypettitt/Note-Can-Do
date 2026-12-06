import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import type { CloudSyncController } from '../hooks/useCloudSync';

interface LiveCloudSyncPanelProps {
  cloudSync: CloudSyncController;
  localTabCount: number;
  localTaskCount: number;
  onSignedOut?: () => void;
}

function formatSyncTime(iso: string | null): string {
  if (!iso) return 'Just now';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Just now';
  return new Intl.DateTimeFormat(undefined, {
    timeStyle: 'short',
  }).format(d);
}

export function LiveCloudSyncPanel({
  cloudSync,
  localTabCount,
  localTaskCount,
  onSignedOut,
}: LiveCloudSyncPanelProps) {
  const {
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
  } = cloudSync;

  if (!user) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-[#4B5563] leading-relaxed">
          Sign in once with Google on your phone and desktop. Every edit, new
          note, and ticked task syncs automatically in real time — with no manual
          Load or Save.
        </p>

        <p className="text-xs text-[#6B7280] leading-relaxed">
          Your workspace stays private to your account and keeps working offline
          in this browser. You can switch back to Local-Only or export standard
          Markdown/JSON at any time.
        </p>

        <div className="pt-1">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void signInForLiveSync()}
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
            </svg>
            <span>
              {isBusy ? 'Signing in…' : 'Sign in with Google for Live Sync'}
            </span>
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-md border border-[#FCA5A5] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]"
          >
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#FAFAFB] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="text-xs font-medium text-[#111827] truncate">
            {user.displayName || 'Google Account'}
          </div>
          {user.email && (
            <div className="text-[11px] text-[#6B7280] truncate">
              {user.email}
            </div>
          )}
        </div>
        <button
          type="button"
          disabled={isBusy}
          onClick={() => {
            void signOutCloud().then(() => onSignedOut?.());
          }}
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[#6B7280] hover:bg-[#ECEEF2] hover:text-[#111827] whitespace-nowrap shrink-0"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Sign out</span>
        </button>
      </div>

      {pendingConflict ? (
        <div className="rounded-lg border border-[#F59E0B]/60 bg-[#FFFBEB] p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706] mt-0.5" />
            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#92400E]">
                Choose which workspace to start syncing from
              </div>
              <p className="text-xs text-[#78350F] leading-relaxed">
                Your cloud account already has{' '}
                <strong>
                  {pendingConflict.cloudTabCount}{' '}
                  {pendingConflict.cloudTabCount === 1 ? 'note' : 'notes'}
                </strong>
                , and this browser has{' '}
                <strong>
                  {pendingConflict.localTabCount}{' '}
                  {pendingConflict.localTabCount === 1 ? 'note' : 'notes'}
                </strong>
                . Pick which one to keep — after this, both devices stay in sync
                automatically.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              disabled={isBusy}
              onClick={resolveConflictUseCloud}
              className="w-full rounded-md bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1E40AF] transition-colors disabled:opacity-50"
            >
              Use Cloud Workspace ({pendingConflict.cloudTabCount}{' '}
              {pendingConflict.cloudTabCount === 1 ? 'note' : 'notes'})
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void resolveConflictUploadLocal()}
              className="w-full rounded-md border border-[#D1D5DB] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#374151] hover:bg-[#F9FAFB] transition-colors disabled:opacity-50"
            >
              Replace Cloud with This Device ({pendingConflict.localTabCount}{' '}
              {pendingConflict.localTabCount === 1 ? 'note' : 'notes'})
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-[#E5E7EB] p-3.5 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium text-[#111827]">
              {isLiveActive ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-[#16A34A] shrink-0" />
                  <span>Live Cloud Sync is active</span>
                </>
              ) : (
                <>
                  <CloudOff className="h-4 w-4 text-[#6B7280] shrink-0" />
                  <span>Paused (Local-Only mode)</span>
                </>
              )}
            </div>
            {isLiveActive && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void syncNow()}
                className="inline-flex items-center gap-1 text-[#6B7280] hover:text-[#111827] disabled:opacity-40"
              >
                <RefreshCw
                  className={`h-3 w-3 ${isBusy ? 'animate-spin' : ''}`}
                />
                <span>Sync now</span>
              </button>
            )}
          </div>

          <p className="text-[#4B5563] leading-relaxed">
            {isLiveActive
              ? `Changes across ${localTabCount} ${localTabCount === 1 ? 'note' : 'notes'} (${localTaskCount} ${localTaskCount === 1 ? 'task' : 'tasks'}) sync automatically to any device signed into this account.${lastSyncedAt ? ` Last synced ${formatSyncTime(lastSyncedAt)}.` : ''}`
              : 'Your edits are currently saved only in this browser. Turn Live Sync back on whenever you want automatic cross-device syncing.'}
          </p>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#F3F4F6]">
            <span className="text-[#6B7280]">Storage mode</span>
            <div className="inline-flex rounded-md border border-[#E5E7EB] bg-[#F9FAFB] p-0.5">
              <button
                type="button"
                onClick={() => setSyncPreference('live-cloud')}
                className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  syncPreference === 'live-cloud'
                    ? 'bg-[#FFFFFF] text-[#1D4ED8] shadow-xs'
                    : 'text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                <Cloud className="h-3 w-3" />
                <span>Live Cloud</span>
              </button>
              <button
                type="button"
                onClick={() => setSyncPreference('local')}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  syncPreference === 'local'
                    ? 'bg-[#FFFFFF] text-[#111827] shadow-xs'
                    : 'text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                Local Only
              </button>
            </div>
          </div>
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
    </div>
  );
}
