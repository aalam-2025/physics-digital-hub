export const PROJECT_VIDEOS_BUCKET = 'project-videos';
export const MAX_PROJECT_VIDEO_BYTES = 47_185_920; // 45 MiB exact (45 * 1024 * 1024)
export const ABSOLUTE_REJECT_BYTES = 52_428_800; // 50 MiB exact (50 * 1024 * 1024)
export const ALLOWED_VIDEO_MIME_TYPE = 'video/mp4';
export const SOLE_ADMIN_MEMBER_CODE = '01';
export const SOLE_ADMIN_DISPLAY_NAME = 'Aman Alam';
export const SIGNED_UPLOAD_URL_TTL_SECONDS = 7200; // 2 hours (matches Supabase Storage createSignedUploadUrl)
export const UPLOAD_INTENT_TTL_SECONDS = SIGNED_UPLOAD_URL_TTL_SECONDS;

const KNOWN_MP4_BRANDS = new Set([
  'isom',
  'iso2',
  'iso3',
  'iso4',
  'iso5',
  'iso6',
  'mp41',
  'mp42',
  'avc1',
  'hvc1',
  'hev1',
  'M4V ',
  'm4v ',
  'f4v ',
  'dash',
  'MSNV',
  'NDAS',
  'NDSC',
  'NDSH',
  'NDSM',
  'NDSP',
  'NDSS',
  'NDXC',
  'NDXH',
  'NDXM',
  'NDXP',
  'NDXS',
]);

export interface MemberProfileIdentity {
  id: string;
  member_code: string;
  display_name: string;
  role: string;
}

export interface VideoUploadIntentRecord {
  id: string;
  object_path: string;
  requested_by_profile_id: string;
  requested_by_auth_user_id: string;
  expected_file_name: string;
  expected_size_bytes: number;
  created_at?: string;
  expires_at: string;
  consumed_at: string | null;
}

export interface ActiveProjectVideoRecord {
  path: string;
  name: string;
  size_bytes: number;
  updated_at: string | null;
  playback_url: string;
}

export interface StoredVideoObjectInfo {
  sizeBytes: number;
  mimeType: string;
}

export class VideoStorageError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'VideoStorageError';
    this.status = status;
  }
}

export function assertSoleVideoAdminProfile(
  profile: MemberProfileIdentity | null | undefined,
): MemberProfileIdentity {
  if (
    !profile ||
    profile.role !== 'admin' ||
    profile.member_code !== SOLE_ADMIN_MEMBER_CODE ||
    profile.display_name.trim() !== SOLE_ADMIN_DISPLAY_NAME
  ) {
    throw new VideoStorageError(
      'Only Aman Alam (member 01, sole administrator) can upload, replace, or remove the published project video.',
      403,
    );
  }
  return profile;
}

export function sanitizeVideoFileName(rawName: unknown): string {
  const base = typeof rawName === 'string'
    ? rawName.replaceAll('\\', '/').split('/').pop()?.trim() ?? ''
    : '';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._ -]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
  if (!cleaned) return 'project-video.mp4';
  if (/\.mp4$/i.test(cleaned)) return cleaned;
  const stem = cleaned.replace(/\.[^.]+$/, '').trim() || 'project-video';
  return `${stem.slice(0, 136)}.mp4`;
}

export function isValidUniqueVideoObjectPath(objectPath: unknown): objectPath is string {
  if (typeof objectPath !== 'string') return false;
  if (!objectPath.startsWith('published/') || !objectPath.endsWith('.mp4')) return false;
  if (
    objectPath.includes('..') ||
    objectPath.includes('\\') ||
    objectPath.includes('//') ||
    objectPath.includes('?') ||
    objectPath.includes('#') ||
    objectPath.includes('%')
  ) {
    return false;
  }
  return /^published\/[a-z0-9][a-z0-9._-]{8,160}\.mp4$/i.test(objectPath);
}

export function buildUniqueVideoObjectPath(
  nowMs: number = Date.now(),
  randomToken?: string,
): string {
  const isoStamp = new Date(nowMs)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')
    .toLowerCase();
  const suffix = (randomToken ?? crypto.randomUUID().replaceAll('-', ''))
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 32);
  if (suffix.length < 8) {
    throw new VideoStorageError('Could not generate a unique storage path.', 500);
  }
  return `published/${isoStamp}-${suffix}.mp4`;
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  for (let i = start; i < start + length && i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

export function hasValidMp4ContainerSignature(
  bytes: Uint8Array,
  totalFileSize?: number,
): { valid: boolean; majorBrand?: string; reason?: string } {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) {
    return {
      valid: false,
      reason: 'The uploaded file is too short or corrupted to be a valid MP4 video.',
    };
  }

  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isEbml = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  const isRiff = readAscii(bytes, 0, 4) === 'RIFF';
  const isPdf = readAscii(bytes, 0, 4) === '%PDF';
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  if (isPng || isJpeg || isEbml || isRiff || isPdf || isZip) {
    return {
      valid: false,
      reason: 'Uploaded binary contents do not match an MP4 container.',
    };
  }

  const boxSize = readUint32BE(bytes, 0);
  const boxType = readAscii(bytes, 4, 4);
  if (boxType !== 'ftyp') {
    return {
      valid: false,
      reason: 'Missing MP4 container header signature (ftyp).',
    };
  }

  if (boxSize < 12 || (typeof totalFileSize === 'number' && totalFileSize > 0 && boxSize > totalFileSize)) {
    return {
      valid: false,
      reason: 'Invalid MP4 container header size.',
    };
  }

  const majorBrand = readAscii(bytes, 8, 4);
  if (KNOWN_MP4_BRANDS.has(majorBrand)) {
    return { valid: true, majorBrand };
  }

  const scanLimit = Math.min(bytes.length, boxSize);
  for (let offset = 16; offset + 4 <= scanLimit; offset += 4) {
    const compatBrand = readAscii(bytes, offset, 4);
    if (KNOWN_MP4_BRANDS.has(compatBrand)) {
      return { valid: true, majorBrand: compatBrand };
    }
  }

  return {
    valid: false,
    reason: `Unsupported video container brand "${majorBrand.trim() || 'unknown'}".`,
  };
}

export function validateUploadInitRequest(input: {
  file_name?: unknown;
  size_bytes?: unknown;
  mime_type?: unknown;
}): {
  fileName: string;
  sizeBytes: number;
  mimeType: 'video/mp4';
} {
  const rawName = typeof input.file_name === 'string' ? input.file_name.trim() : '';
  if (!rawName || !/\.mp4$/i.test(rawName)) {
    throw new VideoStorageError('Only .mp4 video files may be uploaded.', 400);
  }
  const fileName = sanitizeVideoFileName(rawName);

  const mimeType = typeof input.mime_type === 'string' ? input.mime_type.trim().toLowerCase() : '';
  if (mimeType !== ALLOWED_VIDEO_MIME_TYPE) {
    throw new VideoStorageError('Only MIME type video/mp4 is allowed for project videos.', 400);
  }

  const sizeBytes = Number(input.size_bytes);
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) {
    throw new VideoStorageError('Video file size must be greater than 0 bytes.', 400);
  }
  if (sizeBytes >= ABSOLUTE_REJECT_BYTES || sizeBytes > MAX_PROJECT_VIDEO_BYTES) {
    throw new VideoStorageError(
      'Video exceeds the maximum allowed size of 45 MB (47,185,920 bytes).',
      400,
    );
  }

  return { fileName, sizeBytes, mimeType: ALLOWED_VIDEO_MIME_TYPE };
}

export function extractSignedUploadTokenExpiryMs(
  token: string | null | undefined,
  fallbackNowMs: number = Date.now(),
): number {
  const fallbackExpiryMs = fallbackNowMs + UPLOAD_INTENT_TTL_SECONDS * 1000;
  if (typeof token !== 'string' || !token.includes('.')) {
    return fallbackExpiryMs;
  }

  try {
    const parts = token.split('.');
    if (parts.length < 2 || !parts[1]) return fallbackExpiryMs;
    const base64 = parts[1].replaceAll('-', '+').replaceAll('_', '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const decoded = atob(padded);
    const payload = JSON.parse(decoded) as { exp?: unknown };
    const expSeconds = Number(payload.exp);
    if (Number.isFinite(expSeconds) && expSeconds * 1000 > fallbackNowMs) {
      return Math.floor(expSeconds * 1000);
    }
  } catch {
    // Non-JWT test tokens or malformed tokens safely fall back to the 2-hour Storage TTL.
  }
  return fallbackExpiryMs;
}

export async function readLimitedHeaderBytesFromResponse(
  response: Response,
  maxBytes = 64,
): Promise<Uint8Array> {
  const limit = Math.max(1, Math.min(4096, Math.floor(maxBytes)));
  if (!response.body) {
    const buffer = await response.arrayBuffer();
    return new Uint8Array(buffer).slice(0, limit);
  }

  const reader = response.body.getReader();
  const collected = new Uint8Array(limit);
  let offset = 0;

  try {
    while (offset < limit) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      const remaining = limit - offset;
      const take = Math.min(remaining, value.byteLength);
      collected.set(value.subarray(0, take), offset);
      offset += take;
      if (offset >= limit) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    try {
      reader.releaseLock();
    } catch {
      // Ignore release errors when the stream is already closed/cancelled.
    }
  }

  return collected.slice(0, offset);
}

export function resolvePublicStorageVideoConfig(
  settings: {
    active_video_path?: string | null;
    active_video_name?: string | null;
    active_video_size_bytes?: number | null;
    active_video_updated_at?: string | null;
  } | null | undefined,
  getPublicUrl: (objectPath: string) => string,
): {
  video_url: string;
  mp4_url: string;
  video_metadata: {
    path: string;
    name: string;
    size_bytes: number;
    updated_at: string | null;
  } | null;
} {
  const rawPath =
    typeof settings?.active_video_path === 'string' ? settings.active_video_path.trim() : '';
  if (!rawPath || !rawPath.startsWith('published/') || !/\.mp4$/i.test(rawPath) || rawPath.includes('..')) {
    return {
      video_url: '',
      mp4_url: '',
      video_metadata: null,
    };
  }

  const publicUrl = getPublicUrl(rawPath).trim();
  if (!publicUrl || !/^https:\/\//i.test(publicUrl)) {
    return {
      video_url: '',
      mp4_url: '',
      video_metadata: null,
    };
  }

  return {
    video_url: publicUrl,
    mp4_url: publicUrl,
    video_metadata: {
      path: rawPath,
      name:
        typeof settings?.active_video_name === 'string' && settings.active_video_name.trim()
          ? settings.active_video_name.trim()
          : 'project-video.mp4',
      size_bytes: Number(settings?.active_video_size_bytes ?? 0),
      updated_at: settings?.active_video_updated_at ?? null,
    },
  };
}

export interface VideoUploadInitDeps {
  createIntent: (intent: {
    object_path: string;
    requested_by_profile_id: string;
    requested_by_auth_user_id: string;
    expected_file_name: string;
    expected_size_bytes: number;
    expires_at: string;
  }) => Promise<VideoUploadIntentRecord>;
  createSignedUploadUrl: (
    objectPath: string,
  ) => Promise<{ signedUrl: string; token: string }>;
  deleteIntent?: (intentId: string) => Promise<void>;
  nowMs?: () => number;
  randomToken?: () => string;
}

export async function executeInitProjectVideoUpload(
  deps: VideoUploadInitDeps,
  input: {
    profile: MemberProfileIdentity | null | undefined;
    authUserId: string;
    file_name: unknown;
    size_bytes: unknown;
    mime_type: unknown;
  },
): Promise<{
  intent_id: string;
  bucket: string;
  object_path: string;
  signed_url: string;
  token: string;
  expires_at: string;
  max_bytes: number;
}> {
  const adminProfile = assertSoleVideoAdminProfile(input.profile);
  if (!input.authUserId) {
    throw new VideoStorageError('Authenticated user identity is required.', 401);
  }

  const validated = validateUploadInitRequest({
    file_name: input.file_name,
    size_bytes: input.size_bytes,
    mime_type: input.mime_type,
  });

  const nowMs = deps.nowMs ? deps.nowMs() : Date.now();
  const objectPath = buildUniqueVideoObjectPath(nowMs, deps.randomToken?.());
  const signed = await deps.createSignedUploadUrl(objectPath);
  const expiresAt = new Date(
    extractSignedUploadTokenExpiryMs(signed.token, nowMs),
  ).toISOString();

  const intent = await deps.createIntent({
    object_path: objectPath,
    requested_by_profile_id: adminProfile.id,
    requested_by_auth_user_id: input.authUserId,
    expected_file_name: validated.fileName,
    expected_size_bytes: validated.sizeBytes,
    expires_at: expiresAt,
  });

  return {
    intent_id: intent.id,
    bucket: PROJECT_VIDEOS_BUCKET,
    object_path: objectPath,
    signed_url: signed.signedUrl,
    token: signed.token,
    expires_at: expiresAt,
    max_bytes: MAX_PROJECT_VIDEO_BYTES,
  };
}

export interface VideoUploadFinalizeDeps {
  getIntent: (intentId: string) => Promise<VideoUploadIntentRecord | null>;
  markIntentConsumed: (intentId: string, consumedAtIso: string) => Promise<boolean>;
  releaseIntentConsumption?: (intentId: string, consumedAtIso: string) => Promise<void>;
  getObjectInfo: (objectPath: string) => Promise<StoredVideoObjectInfo | null>;
  readObjectHeaderBytes: (objectPath: string) => Promise<Uint8Array>;
  deleteObject: (objectPath: string) => Promise<void>;
  getCurrentActiveVideoPath: () => Promise<string>;
  activatePublishedVideo: (record: {
    path: string;
    name: string;
    size_bytes: number;
    updated_at: string;
    expectedPreviousPath: string;
  }) => Promise<boolean | void>;
  getPublicUrl: (objectPath: string) => string;
  nowMs?: () => number;
}

export async function executeFinalizeProjectVideoUpload(
  deps: VideoUploadFinalizeDeps,
  input: {
    profile: MemberProfileIdentity | null | undefined;
    authUserId: string;
    intent_id: unknown;
    object_path: unknown;
  },
): Promise<{
  ok: true;
  active_video: ActiveProjectVideoRecord;
  replaced_previous_path: string | null;
  cleanup_warning: string | null;
}> {
  const adminProfile = assertSoleVideoAdminProfile(input.profile);
  const intentId = typeof input.intent_id === 'string' ? input.intent_id.trim() : '';
  const objectPath = typeof input.object_path === 'string' ? input.object_path.trim() : '';

  if (!/^[0-9a-f-]{36}$/i.test(intentId)) {
    throw new VideoStorageError('Invalid upload authorization identifier.', 400);
  }
  if (!isValidUniqueVideoObjectPath(objectPath)) {
    throw new VideoStorageError('Invalid video storage path.', 400);
  }

  const intent = await deps.getIntent(intentId);
  if (
    !intent ||
    intent.object_path !== objectPath ||
    intent.requested_by_profile_id !== adminProfile.id ||
    intent.requested_by_auth_user_id !== input.authUserId
  ) {
    throw new VideoStorageError('Matching upload authorization was not found.', 403);
  }

  if (intent.consumed_at) {
    throw new VideoStorageError('This upload authorization has already been used.', 409);
  }

  const nowMs = deps.nowMs ? deps.nowMs() : Date.now();
  const expiresMs = Date.parse(intent.expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    throw new VideoStorageError('Upload authorization expired. Please start the upload again.', 410);
  }

  const objectInfo = await deps.getObjectInfo(objectPath);
  if (!objectInfo) {
    throw new VideoStorageError(
      'Uploaded video file could not be verified in Supabase Storage. Please retry.',
      400,
    );
  }

  const normalizedMime = objectInfo.mimeType.trim().toLowerCase();
  const hasValidRange =
    Number.isSafeInteger(objectInfo.sizeBytes) &&
    objectInfo.sizeBytes > 0 &&
    objectInfo.sizeBytes < ABSOLUTE_REJECT_BYTES &&
    objectInfo.sizeBytes <= MAX_PROJECT_VIDEO_BYTES;
  const matchesAuthorizedSize = objectInfo.sizeBytes === intent.expected_size_bytes;

  if (normalizedMime !== ALLOWED_VIDEO_MIME_TYPE || !hasValidRange || !matchesAuthorizedSize) {
    await deps.deleteObject(objectPath).catch(() => undefined);
    await deps.markIntentConsumed(intent.id, new Date(nowMs).toISOString()).catch(() => undefined);
    const errorMessage =
      normalizedMime !== ALLOWED_VIDEO_MIME_TYPE
        ? 'Uploaded file failed server MP4 MIME verification and was rejected.'
        : !hasValidRange
          ? 'Uploaded file failed server size verification and was rejected.'
          : `Uploaded file size (${objectInfo.sizeBytes} bytes) does not match authorized size (${intent.expected_size_bytes} bytes) and was rejected.`;
    throw new VideoStorageError(errorMessage, 400);
  }

  let headerBytes: Uint8Array;
  try {
    headerBytes = await deps.readObjectHeaderBytes(objectPath);
  } catch (error) {
    await deps.deleteObject(objectPath).catch(() => undefined);
    throw error;
  }

  const signature = hasValidMp4ContainerSignature(headerBytes, objectInfo.sizeBytes);
  if (!signature.valid) {
    await deps.deleteObject(objectPath).catch(() => undefined);
    await deps.markIntentConsumed(intent.id, new Date(nowMs).toISOString()).catch(() => undefined);
    throw new VideoStorageError(
      signature.reason ?? 'Uploaded file is not a valid MP4 container and was rejected.',
      400,
    );
  }

  const updatedAtIso = new Date(nowMs).toISOString();
  const claimed = await deps.markIntentConsumed(intent.id, updatedAtIso);
  if (!claimed) {
    throw new VideoStorageError('This upload authorization has already been consumed.', 409);
  }

  let previousPath = '';
  try {
    previousPath = await deps.getCurrentActiveVideoPath();
    const activated = await deps.activatePublishedVideo({
      path: objectPath,
      name: intent.expected_file_name,
      size_bytes: objectInfo.sizeBytes,
      updated_at: updatedAtIso,
      expectedPreviousPath: previousPath,
    });
    if (activated === false) {
      throw new VideoStorageError(
        'Another video publication completed concurrently. Please retry publishing this video.',
        409,
      );
    }
  } catch (error) {
    // Release the consumed lock when DB activation did not commit, and clean up the unpublished object safely.
    if (deps.releaseIntentConsumption) {
      await deps.releaseIntentConsumption(intent.id, updatedAtIso).catch(() => undefined);
    }
    await deps.deleteObject(objectPath).catch(() => undefined);
    throw error;
  }

  let replacedPreviousPath: string | null = null;
  let cleanupWarning: string | null = null;
  if (previousPath && previousPath !== objectPath) {
    try {
      await deps.deleteObject(previousPath);
      replacedPreviousPath = previousPath;
    } catch {
      // Never revert or hide the newly activated video if stale storage cleanup fails.
      cleanupWarning = 'New video is published, but the previous video file could not be deleted from storage.';
    }
  }

  return {
    ok: true,
    active_video: {
      path: objectPath,
      name: intent.expected_file_name,
      size_bytes: objectInfo.sizeBytes,
      updated_at: updatedAtIso,
      playback_url: deps.getPublicUrl(objectPath),
    },
    replaced_previous_path: replacedPreviousPath,
    cleanup_warning: cleanupWarning,
  };
}

export interface VideoRemoveDeps {
  getCurrentActiveVideoPath: () => Promise<string>;
  clearActiveVideo: (updatedAtIso: string) => Promise<void>;
  deleteObject: (objectPath: string) => Promise<void>;
  nowMs?: () => number;
}

export async function executeRemovePublishedProjectVideo(
  deps: VideoRemoveDeps,
  input: {
    profile: MemberProfileIdentity | null | undefined;
  },
): Promise<{
  ok: true;
  removed_path: string | null;
  cleanup_warning: string | null;
}> {
  assertSoleVideoAdminProfile(input.profile);
  const nowIso = new Date(deps.nowMs ? deps.nowMs() : Date.now()).toISOString();
  const previousPath = await deps.getCurrentActiveVideoPath();
  await deps.clearActiveVideo(nowIso);

  let cleanupWarning: string | null = null;
  if (previousPath) {
    try {
      await deps.deleteObject(previousPath);
    } catch {
      cleanupWarning = 'Published video was unpublished from the site, but its storage file could not be deleted automatically.';
    }
  }

  return {
    ok: true,
    removed_path: previousPath || null,
    cleanup_warning: cleanupWarning,
  };
}
