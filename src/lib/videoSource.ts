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

const SUPABASE_PROJECT_VIDEOS_PATH_MARKER = '/storage/v1/object/public/project-videos/';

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

export function isSupabaseStorageVideoUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('\\')) return false;
  const safeHttps = sanitizeHttpsVideoUrl(trimmed);
  if (!safeHttps) return false;
  try {
    const parsed = new URL(safeHttps);
    const pathname = decodeURIComponent(parsed.pathname);
    if (pathname.includes('..') || pathname.includes('\\')) return false;
    if (!pathname.includes(SUPABASE_PROJECT_VIDEOS_PATH_MARKER)) return false;
    if (!pathname.toLowerCase().endsWith('.mp4')) return false;
    const objectSegment = pathname.split(SUPABASE_PROJECT_VIDEOS_PATH_MARKER)[1] ?? '';
    return (
      objectSegment.startsWith('published/') &&
      objectSegment.length > 'published/.mp4'.length &&
      !objectSegment.includes('//')
    );
  } catch {
    return false;
  }
}

export function sanitizeSupabaseStorageVideoUrl(raw: unknown): string {
  const safeHttps = sanitizeHttpsVideoUrl(raw);
  if (!safeHttps || !isSupabaseStorageVideoUrl(safeHttps)) return '';
  return safeHttps;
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

export interface PublicVideoMetadata {
  path: string;
  name: string;
  sizeBytes: number;
  updatedAt: string | null;
}

export interface PublicVideoConfigResponse {
  video_url?: unknown;
  mp4_url?: unknown;
  video_metadata?: {
    path?: unknown;
    name?: unknown;
    size_bytes?: unknown;
    updated_at?: unknown;
  } | null;
}

export function resolveProjectVideoState(source: ProjectVideoSource): {
  hasPlayableVideo: boolean;
  safePlaybackUrl: string;
  safeDownloadUrl: string;
} {
  const safePlaybackUrl = sanitizeSupabaseStorageVideoUrl(source.playbackUrl);
  const safeStorageDownloadUrl = sanitizeSupabaseStorageVideoUrl(source.downloadUrl);
  const safeDownloadUrl = safePlaybackUrl
    ? safeStorageDownloadUrl || safePlaybackUrl
    : '';
  return {
    hasPlayableVideo: Boolean(safePlaybackUrl),
    safePlaybackUrl,
    safeDownloadUrl,
  };
}

export function resolvePublicApiVideoResponse(
  payload: PublicVideoConfigResponse | null | undefined,
  title = 'Dual Axis Solar Tracker project video',
): {
  hasPlayableVideo: boolean;
  safePlaybackUrl: string;
  safeDownloadUrl: string;
  metadata: PublicVideoMetadata | null;
} {
  const resolved = resolveProjectVideoState({
    playbackUrl: typeof payload?.video_url === 'string' ? payload.video_url : '',
    downloadUrl:
      typeof payload?.mp4_url === 'string'
        ? payload.mp4_url
        : typeof payload?.video_url === 'string'
          ? payload.video_url
          : '',
    title,
  });

  if (!resolved.hasPlayableVideo) {
    return {
      ...resolved,
      metadata: null,
    };
  }

  const rawMeta = payload?.video_metadata;
  const rawName = typeof rawMeta?.name === 'string' ? rawMeta.name.trim() : '';
  const rawPath = typeof rawMeta?.path === 'string' ? rawMeta.path.trim() : '';
  const rawSize = Number(rawMeta?.size_bytes ?? 0);
  const rawUpdatedAt =
    typeof rawMeta?.updated_at === 'string' && rawMeta.updated_at.trim()
      ? rawMeta.updated_at.trim()
      : null;

  return {
    ...resolved,
    metadata: rawMeta
      ? {
          path: rawPath,
          name: rawName || 'project-video.mp4',
          sizeBytes: Number.isFinite(rawSize) && rawSize > 0 ? rawSize : 0,
          updatedAt: rawUpdatedAt,
        }
      : null,
  };
}
