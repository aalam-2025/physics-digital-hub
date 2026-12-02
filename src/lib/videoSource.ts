export interface ProjectVideoSource {
  playbackUrl: string;
  downloadUrl: string;
  title: string;
}

export interface EmergencyVideoConfig {
  videoUrl: string;
  mp4DownloadUrl: string;
}

/**
 * Supabase Storage configuration contract for Screen 03 and Project Video Manager.
 */
export interface FutureStorageUploadSpec {
  readonly provider: 'supabase-storage';
  readonly bucketName: 'project-videos';
  readonly maxFileSizeBytes: number;
  readonly acceptedMimeTypes: readonly ['video/mp4'];
  readonly clientReencodingEnabled: false;
}

export const STORAGE_UPLOAD_SPEC: FutureStorageUploadSpec = {
  provider: 'supabase-storage',
  bucketName: 'project-videos',
  maxFileSizeBytes: 45 * 1024 * 1024,
  acceptedMimeTypes: ['video/mp4'],
  clientReencodingEnabled: false,
};

export const FUTURE_STORAGE_UPLOAD_SPEC: FutureStorageUploadSpec = STORAGE_UPLOAD_SPEC;

/**
 * Validates that a dynamic video or download URL uses strict HTTPS and does not
 * carry placeholder text or unsafe schemes.
 */
export function sanitizeHttpsVideoUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || !/^https:\/\//i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    return parsed.href;
  } catch {
    return '';
  }
}

export function parseEmergencyVideoConfig(raw: unknown): EmergencyVideoConfig {
  if (!raw || typeof raw !== 'object') {
    return { videoUrl: '', mp4DownloadUrl: '' };
  }
  const record = raw as Record<string, unknown>;
  return {
    videoUrl: sanitizeHttpsVideoUrl(record.videoUrl),
    mp4DownloadUrl: sanitizeHttpsVideoUrl(record.mp4DownloadUrl),
  };
}

export function resolveProjectVideoState(source: ProjectVideoSource): {
  hasPlayableVideo: boolean;
  safePlaybackUrl: string;
  safeDownloadUrl: string;
} {
  const safePlaybackUrl = sanitizeHttpsVideoUrl(source.playbackUrl);
  const safeDownloadUrl = sanitizeHttpsVideoUrl(source.downloadUrl);
  return {
    hasPlayableVideo: Boolean(safePlaybackUrl),
    safePlaybackUrl,
    safeDownloadUrl,
  };
}
