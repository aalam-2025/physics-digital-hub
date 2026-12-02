import { memberFunction } from './supabase';
import { sanitizeHttpsVideoUrl } from './videoSource';

export interface PublishedProjectVideo {
  path: string;
  name: string;
  size_bytes: number;
  updated_at: string | null;
  playback_url: string;
}

export interface VideoUploadInitResponse {
  intent_id: string;
  bucket: string;
  object_path: string;
  signed_url: string;
  token: string;
  expires_at: string;
  max_bytes: number;
}

export interface VideoUploadFinalizeResponse {
  ok: true;
  active_video: PublishedProjectVideo;
  replaced_previous_path: string | null;
  cleanup_warning: string | null;
}

export interface VideoRemoveResponse {
  ok: true;
  removed_path: string | null;
  cleanup_warning: string | null;
}

export type VideoUploadStage =
  | 'idle'
  | 'initializing'
  | 'uploading'
  | 'verifying'
  | 'publishing'
  | 'removing'
  | 'completed'
  | 'error';

export interface VideoUploadProgressState {
  stage: Exclude<VideoUploadStage, 'idle' | 'completed' | 'error'>;
  percent: number;
  loadedBytes: number;
  totalBytes: number;
  label: string;
}

export interface SignedUploadXhrLike {
  upload: {
    onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null;
  };
  timeout: number;
  status: number;
  responseText: string;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  ontimeout: (() => void) | null;
  onabort: (() => void) | null;
  open: (method: string, url: string) => void;
  setRequestHeader: (name: string, value: string) => void;
  send: (body: FormData) => void;
  abort: () => void;
}

export function mapVideoUploadError(error: unknown): string {
  const rawMessage = error instanceof Error ? error.message.trim() : '';
  const normalized = rawMessage.toLowerCase();

  if (
    normalized.includes('bucket') && (normalized.includes('not found') || normalized.includes('not configured'))
  ) {
    return 'Supabase Storage bucket "project-videos" is not configured yet. Apply the Phase 4 migration before publishing.';
  }
  if (
    normalized.includes('demo mode') ||
    normalized.includes('not configured yet')
  ) {
    return 'Supabase Storage upload is unavailable until Supabase configuration and login are active.';
  }
  if (normalized.includes('expired') || normalized.includes('invalid signature') || normalized.includes('token')) {
    return rawMessage || 'Upload authorization expired before transfer completed. Please retry.';
  }
  if (normalized.includes('413') || normalized.includes('quota') || normalized.includes('exceeds the maximum') || normalized.includes('45 mb')) {
    return 'This video exceeds the 45 MB storage limit or project storage quota.';
  }
  if (normalized.includes('timed out') || normalized.includes('timeout')) {
    return 'Upload timed out on a slow connection. Please check your network and retry.';
  }
  if (normalized.includes('aborted') || normalized.includes('cancelled')) {
    return 'Video upload was cancelled.';
  }
  if (normalized.includes('network') || normalized.includes('failed to fetch')) {
    return 'Network interruption during upload. The previously published video (if any) remains unchanged.';
  }
  if (normalized.includes('only aman alam') || normalized.includes('sole administrator')) {
    return 'Only Aman Alam (member 01) can publish, replace, or remove the project video.';
  }
  return rawMessage || 'Video upload could not be completed. Please retry.';
}

export const VIDEO_UPLOAD_TIMEOUT_MS = 2 * 60 * 60 * 1000; // 2 hours, aligned with Supabase signed upload TTL

export function normalizeMp4UploadName(rawName: string | null | undefined): string {
  const trimmed = typeof rawName === 'string' ? rawName.trim() : '';
  if (!trimmed) return 'project-video.mp4';
  if (/\.mp4$/i.test(trimmed)) return trimmed;
  return `${trimmed.replace(/\.+$/, '') || 'project-video'}.mp4`;
}

export function normalizeMp4UploadFile(file: File): File {
  const normalizedName = normalizeMp4UploadName(file.name);
  if (file.type.trim().toLowerCase() === 'video/mp4' && file.name === normalizedName) {
    return file;
  }
  // Wrap the exact File/Blob reference with normalized video/mp4 metadata without modifying bytes.
  return new File([file], normalizedName, {
    type: 'video/mp4',
    lastModified: file.lastModified,
  });
}

export async function requestVideoUploadAuthorization(
  file: Pick<File, 'name' | 'size'>,
  gateToken: string,
): Promise<VideoUploadInitResponse> {
  return await memberFunction<VideoUploadInitResponse>(
    {
      action: 'video_upload_init',
      file_name: normalizeMp4UploadName(file.name),
      size_bytes: file.size,
      mime_type: 'video/mp4',
    },
    gateToken,
  );
}

export async function finalizeProjectVideoUpload(
  intentId: string,
  objectPath: string,
  gateToken: string,
): Promise<VideoUploadFinalizeResponse> {
  return await memberFunction<VideoUploadFinalizeResponse>(
    {
      action: 'video_upload_finalize',
      intent_id: intentId,
      object_path: objectPath,
    },
    gateToken,
  );
}

export async function removePublishedProjectVideo(
  gateToken: string,
): Promise<VideoRemoveResponse> {
  return await memberFunction<VideoRemoveResponse>(
    { action: 'video_remove' },
    gateToken,
  );
}

export async function uploadMp4ToSignedUrl(options: {
  signedUrl: string;
  file: File;
  onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
  createXhr?: () => SignedUploadXhrLike;
}): Promise<void> {
  const {
    signedUrl,
    file: rawFile,
    onProgress,
    signal,
    timeoutMs = VIDEO_UPLOAD_TIMEOUT_MS,
    createXhr = () => new XMLHttpRequest() as unknown as SignedUploadXhrLike,
  } = options;
  const file = normalizeMp4UploadFile(rawFile);

  const safeUrl = sanitizeHttpsVideoUrl(signedUrl);
  if (!safeUrl) {
    throw new Error('Supabase Storage returned an invalid upload URL.');
  }

  if (signal?.aborted) {
    throw new Error('Upload cancelled.');
  }

  await new Promise<void>((resolve, reject) => {
    const xhr = createXhr();
    let settled = false;

    const cleanup = () => {
      if (signal && onAbortSignal) {
        signal.removeEventListener('abort', onAbortSignal);
      }
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };

    const onAbortSignal = () => {
      try {
        xhr.abort();
      } catch {
        // Ignore secondary abort errors during teardown.
      }
      fail('Upload cancelled.');
    };

    if (signal) {
      signal.addEventListener('abort', onAbortSignal, { once: true });
    }

    xhr.timeout = timeoutMs;

    xhr.upload.onprogress = (event) => {
      const total = event.lengthComputable && event.total > 0 ? event.total : file.size;
      const loaded = Math.min(total, Math.max(0, event.loaded));
      const pct = total > 0 ? Math.min(100, Math.max(0, Math.round((loaded / total) * 100))) : 0;
      onProgress?.(pct, loaded, total);
    };

    xhr.onload = () => {
      if (settled) return;
      if (xhr.status >= 200 && xhr.status < 300) {
        settled = true;
        cleanup();
        onProgress?.(100, file.size, file.size);
        resolve();
        return;
      }

      let serverMessage = '';
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as { message?: string; error?: string };
        serverMessage = parsed.message || parsed.error || '';
      } catch {
        serverMessage = '';
      }

      if (xhr.status === 413) {
        fail('Uploaded file exceeds the 45 MB Supabase Storage limit.');
        return;
      }
      if (xhr.status === 401 || xhr.status === 403) {
        fail(serverMessage || 'Signed upload token expired or access was denied.');
        return;
      }
      fail(serverMessage || `Storage upload failed with status ${xhr.status}.`);
    };

    xhr.onerror = () => {
      fail('Network error while uploading MP4 to Supabase Storage.');
    };

    xhr.ontimeout = () => {
      fail('Storage upload timed out.');
    };

    xhr.onabort = () => {
      fail('Upload aborted.');
    };

    // Match @supabase/storage-js uploadToSignedUrl wire protocol (`PUT` + `FormData` + `x-upsert: false`).
    const formData = new FormData();
    formData.append('cacheControl', '3600');
    formData.append('', file);

    xhr.open('PUT', safeUrl);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.send(formData);
  });
}

export interface ProjectVideoUploadTransport {
  initUpload: (
    file: Pick<File, 'name' | 'size'>,
    gateToken: string,
  ) => Promise<VideoUploadInitResponse>;
  uploadBinary: (options: {
    signedUrl: string;
    file: File;
    onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void;
    signal?: AbortSignal;
  }) => Promise<void>;
  finalizeUpload: (
    intentId: string,
    objectPath: string,
    gateToken: string,
  ) => Promise<VideoUploadFinalizeResponse>;
}

const DEFAULT_UPLOAD_TRANSPORT: ProjectVideoUploadTransport = {
  initUpload: requestVideoUploadAuthorization,
  uploadBinary: (options) => uploadMp4ToSignedUrl(options),
  finalizeUpload: finalizeProjectVideoUpload,
};

export async function publishProjectVideoFromFile(options: {
  file: File;
  gateToken: string;
  onProgress?: (state: VideoUploadProgressState) => void;
  signal?: AbortSignal;
  transport?: ProjectVideoUploadTransport;
}): Promise<VideoUploadFinalizeResponse> {
  const {
    file,
    gateToken,
    onProgress,
    signal,
    transport = DEFAULT_UPLOAD_TRANSPORT,
  } = options;

  const uploadFile = normalizeMp4UploadFile(file);

  onProgress?.({
    stage: 'initializing',
    percent: 4,
    loadedBytes: 0,
    totalBytes: uploadFile.size,
    label: 'Authorizing secure upload...',
  });

  const init = await transport.initUpload(uploadFile, gateToken);

  onProgress?.({
    stage: 'uploading',
    percent: 8,
    loadedBytes: 0,
    totalBytes: uploadFile.size,
    label: 'Uploading MP4 to Supabase Storage...',
  });

  await transport.uploadBinary({
    signedUrl: init.signed_url,
    file: uploadFile,
    signal,
    onProgress: (rawPct, loadedBytes, totalBytes) => {
      const scaledPercent = Math.min(88, Math.max(8, Math.round(8 + (rawPct / 100) * 80)));
      onProgress?.({
        stage: 'uploading',
        percent: scaledPercent,
        loadedBytes,
        totalBytes,
        label: `Uploading MP4 to Supabase Storage (${rawPct}%)...`,
      });
    },
  });

  onProgress?.({
    stage: 'verifying',
    percent: 92,
    loadedBytes: file.size,
    totalBytes: file.size,
    label: 'Verifying uploaded MP4 on server...',
  });

  onProgress?.({
    stage: 'publishing',
    percent: 96,
    loadedBytes: file.size,
    totalBytes: file.size,
    label: 'Publishing video to Screen 03...',
  });

  return await transport.finalizeUpload(init.intent_id, init.object_path, gateToken);
}
