import type { WorkspaceData } from '../types/doc';
import { clearAccessToken, getAccessToken } from './googleAuth';
import type { StorageAdapter } from './storageAdapter';

export const DRIVE_WORKSPACE_FILENAME = 'draftline-workspace.json';

export interface DriveWorkspaceFileMeta {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export class DriveAuthExpiredError extends Error {
  constructor() {
    super('Your Google Drive session expired. Please sign in again.');
    this.name = 'DriveAuthExpiredError';
  }
}

async function driveFetch(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const token = getAccessToken();
  if (!token) {
    throw new DriveAuthExpiredError();
  }

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, { ...init, headers });

  if (response.status === 401) {
    clearAccessToken();
    throw new DriveAuthExpiredError();
  }

  if (!response.ok) {
    let detail = `Google Drive request failed (${response.status})`;
    try {
      const body = (await response.json()) as {
        error?: { message?: string };
      };
      if (body?.error?.message) {
        detail = body.error.message;
      }
    } catch {
      // Fall back to HTTP status text
    }
    throw new Error(detail);
  }

  return response;
}

/**
 * Searches Google Drive for the app's own `draftline-workspace.json` file (read-only).
 */
export async function findDriveWorkspaceFile(): Promise<DriveWorkspaceFileMeta | null> {
  const query = encodeURIComponent(
    `name = '${DRIVE_WORKSPACE_FILENAME}' and trashed = false`,
  );
  const fields = encodeURIComponent('files(id,name,modifiedTime,webViewLink)');
  const url = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=${fields}&orderBy=modifiedTime%20desc&pageSize=5`;

  const res = await driveFetch(url);
  const json = (await res.json()) as { files?: DriveWorkspaceFileMeta[] };
  return json.files && json.files.length > 0 ? json.files[0] : null;
}

/**
 * Downloads and validates the workspace JSON stored in Google Drive (read-only).
 */
export async function downloadDriveWorkspace(
  fileId: string,
): Promise<WorkspaceData> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const res = await driveFetch(url);
  const parsed = (await res.json()) as WorkspaceData;

  if (!parsed || parsed.version !== 2 || !Array.isArray(parsed.tabs)) {
    throw new Error(
      'The file in Google Drive is not a valid Note Can Do v2 workspace.',
    );
  }

  return parsed;
}

/**
 * Creates a brand-new `draftline-workspace.json` file in the user's Google Drive.
 * Call ONLY after explicit user confirmation.
 */
export async function createDriveWorkspaceFile(
  data: WorkspaceData,
): Promise<DriveWorkspaceFileMeta> {
  const boundary = `draftline_${Date.now().toString(36)}`;
  const metadata = JSON.stringify({
    name: DRIVE_WORKSPACE_FILENAME,
    mimeType: 'application/json',
  });
  const payload = JSON.stringify(data, null, 2);

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${payload}\r\n` +
    `--${boundary}--`;

  const fields = encodeURIComponent('id,name,modifiedTime,webViewLink');
  const url = `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=${fields}`;

  const res = await driveFetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  return (await res.json()) as DriveWorkspaceFileMeta;
}

/**
 * Updates an existing `draftline-workspace.json` file in the user's Google Drive.
 * Call ONLY after explicit user confirmation.
 */
export async function updateDriveWorkspaceFile(
  fileId: string,
  data: WorkspaceData,
): Promise<DriveWorkspaceFileMeta> {
  const fields = encodeURIComponent('id,name,modifiedTime,webViewLink');
  const url = `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=${fields}`;

  const res = await driveFetch(url, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify(data, null, 2),
  });

  return (await res.json()) as DriveWorkspaceFileMeta;
}

/**
 * StorageAdapter implementation backed by the user's Google Drive file.
 * Keeps Draftline's persistence boundary clean for swapping in other cloud or self-hosted backends later.
 */
export class GoogleDriveStorageAdapter implements StorageAdapter {
  readonly id = 'google-drive-file';
  private fileId: string | null = null;

  async load(): Promise<WorkspaceData | null> {
    const file = await findDriveWorkspaceFile();
    if (!file) {
      this.fileId = null;
      return null;
    }
    this.fileId = file.id;
    return downloadDriveWorkspace(file.id);
  }

  async save(data: WorkspaceData): Promise<void> {
    if (!this.fileId) {
      const existing = await findDriveWorkspaceFile();
      this.fileId = existing?.id ?? null;
    }
    const saved = this.fileId
      ? await updateDriveWorkspaceFile(this.fileId, data)
      : await createDriveWorkspaceFile(data);
    this.fileId = saved.id;
  }
}
