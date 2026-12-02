export const MAX_PROJECT_VIDEO_BYTES = 45 * 1024 * 1024;
export const ABSOLUTE_REJECT_BYTES = 50 * 1024 * 1024;
export const ACCEPTED_VIDEO_INPUT_ATTR = 'video/mp4,video/x-m4v,.mp4';
export const SOLE_ADMIN_DISPLAY_NAME = 'Aman Alam';

const ALLOWED_MP4_MIME_TYPES = new Set([
  'video/mp4',
  'video/x-m4v',
  'application/octet-stream',
]);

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

export interface Mp4HeaderCheck {
  valid: boolean;
  majorBrand?: string;
  reason?: string;
}

export interface VideoFileDescriptor {
  name: string;
  size: number;
  type: string;
  headerBytes: Uint8Array;
}

export interface ValidatedProjectVideo {
  file: File;
  name: string;
  sizeBytes: number;
  sizeLabel: string;
  majorBrand: string;
  mimeType: string;
}

export type VideoValidationResult =
  | {
      valid: true;
      name: string;
      sizeBytes: number;
      sizeLabel: string;
      majorBrand: string;
      mimeType: string;
    }
  | {
      valid: false;
      code:
        | 'empty-file'
        | 'file-too-large'
        | 'unsupported-type'
        | 'invalid-mp4-signature'
        | 'unreadable-file';
      message: string;
    };

export function canAccessProjectVideoManager(
  role: string | null | undefined,
  displayName: string | null | undefined,
): boolean {
  return role === 'admin' && displayName?.trim() === SOLE_ADMIN_DISPLAY_NAME;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatVideoDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return 'Determining...';
  }
  const rounded = Math.floor(seconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(secs)}`;
  return `${pad(minutes)}:${pad(secs)}`;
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

/**
 * Inspects ISO Base Media File Format header bytes (`ftyp` box and brands) so
 * non-MP4 files renamed to `.mp4` cannot bypass validation even when mobile file
 * pickers omit MIME metadata.
 */
export function hasValidMp4Header(
  bytes: Uint8Array,
  totalFileSize?: number,
): Mp4HeaderCheck {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) {
    return {
      valid: false,
      reason: 'The selected file is too short or corrupted to be a valid MP4 video.',
    };
  }

  // Explicitly catch common spoofed formats (PNG, JPEG, WebM/MKV, RIFF/AVI, PDF, ZIP).
  const isPng =
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isEbml =
    bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  const isRiff = readAscii(bytes, 0, 4) === 'RIFF';
  const isPdf = readAscii(bytes, 0, 4) === '%PDF';
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  if (isPng || isJpeg || isEbml || isRiff || isPdf || isZip) {
    return {
      valid: false,
      reason: 'File contents do not match an MP4 container even if the filename ends in .mp4.',
    };
  }

  const boxSize = readUint32BE(bytes, 0);
  const boxType = readAscii(bytes, 4, 4);
  if (boxType !== 'ftyp') {
    return {
      valid: false,
      reason: 'Missing MP4 container signature (ftyp). Select a genuine MP4 (H.264/HEVC) video file.',
    };
  }

  if (boxSize < 12 || (typeof totalFileSize === 'number' && totalFileSize > 0 && boxSize > totalFileSize)) {
    return {
      valid: false,
      reason: 'Invalid MP4 box header size.',
    };
  }

  const majorBrand = readAscii(bytes, 8, 4);
  if (KNOWN_MP4_BRANDS.has(majorBrand)) {
    return { valid: true, majorBrand };
  }

  // Check compatible brands list (starts at byte 16 in ftyp box) in case majorBrand is a vendor tag.
  const scanLimit = Math.min(bytes.length, boxSize);
  for (let offset = 16; offset + 4 <= scanLimit; offset += 4) {
    const compatBrand = readAscii(bytes, offset, 4);
    if (KNOWN_MP4_BRANDS.has(compatBrand)) {
      return { valid: true, majorBrand: compatBrand };
    }
  }

  if (majorBrand === 'qt  ') {
    return {
      valid: false,
      reason: 'QuickTime (.mov) containers are not supported. Export or select a standard MP4 file.',
    };
  }

  return {
    valid: false,
    reason: `Unsupported container brand "${majorBrand.trim() || 'unknown'}". Select a standard MP4 video.`,
  };
}

export function validateMp4DescriptorAndHeader(
  descriptor: VideoFileDescriptor,
): VideoValidationResult {
  const { name, size, type, headerBytes } = descriptor;
  if (!Number.isFinite(size) || size <= 0) {
    return {
      valid: false,
      code: 'empty-file',
      message: 'The selected file is empty (0 bytes). Choose a valid MP4 video file.',
    };
  }

  if (size >= ABSOLUTE_REJECT_BYTES || size > MAX_PROJECT_VIDEO_BYTES) {
    return {
      valid: false,
      code: 'file-too-large',
      message: `Selected video is ${formatFileSize(size)}, which exceeds the 45 MB limit (files 50 MB or larger are strictly rejected).`,
    };
  }

  const normalizedMime = type.trim().toLowerCase();
  if (normalizedMime && !ALLOWED_MP4_MIME_TYPES.has(normalizedMime)) {
    return {
      valid: false,
      code: 'unsupported-type',
      message: `Unsupported format (${normalizedMime}). Only MP4 videos (video/mp4) are accepted.`,
    };
  }

  const trimmedName = name.trim();
  const hasExtension = /\.[a-z0-9]+$/i.test(trimmedName);
  const isMp4Extension = /\.mp4$/i.test(trimmedName);
  if (hasExtension && !isMp4Extension) {
    return {
      valid: false,
      code: 'unsupported-type',
      message: `Unsupported file "${trimmedName}". Only .mp4 video files are accepted.`,
    };
  }

  // Require either a compatible MP4/mobile MIME (for extensionless content URIs) or .mp4 filename.
  if (
    !isMp4Extension &&
    normalizedMime !== 'video/mp4' &&
    normalizedMime !== 'video/x-m4v' &&
    normalizedMime !== 'application/octet-stream'
  ) {
    return {
      valid: false,
      code: 'unsupported-type',
      message: 'Could not verify MP4 file extension or video/mp4 type. Choose a valid .mp4 file.',
    };
  }

  const headerCheck = hasValidMp4Header(headerBytes, size);
  if (!headerCheck.valid) {
    return {
      valid: false,
      code: 'invalid-mp4-signature',
      message:
        headerCheck.reason ??
        'The file contents are not a valid MP4 video. Choose an authentic MP4 export.',
    };
  }

  const normalizedName = !trimmedName
    ? 'project-video.mp4'
    : isMp4Extension
      ? trimmedName
      : `${trimmedName.replace(/\.+$/, '') || 'project-video'}.mp4`;

  return {
    valid: true,
    name: normalizedName,
    sizeBytes: size,
    sizeLabel: formatFileSize(size),
    majorBrand: headerCheck.majorBrand ?? 'isom',
    mimeType: 'video/mp4',
  };
}

export async function validateProjectVideoFile(file: File): Promise<VideoValidationResult> {
  try {
    const headerSlice = file.slice(0, 64);
    const buffer = await headerSlice.arrayBuffer();
    return validateMp4DescriptorAndHeader({
      name: file.name,
      size: file.size,
      type: file.type,
      headerBytes: new Uint8Array(buffer),
    });
  } catch {
    return {
      valid: false,
      code: 'unreadable-file',
      message: 'The selected file could not be read by this browser. Please select the MP4 file again.',
    };
  }
}

export function createManagedObjectUrl(
  file: Blob,
  creator: (blob: Blob) => string = (blob) => URL.createObjectURL(blob),
): string {
  return creator(file);
}

export function revokeManagedObjectUrl(
  url: string | null | undefined,
  revoker: (objectUrl: string) => void = (objectUrl) => URL.revokeObjectURL(objectUrl),
): boolean {
  if (!url) return false;
  revoker(url);
  return true;
}
