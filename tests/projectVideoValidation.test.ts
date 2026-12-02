import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ABSOLUTE_REJECT_BYTES,
  canAccessProjectVideoManager,
  createManagedObjectUrl,
  formatFileSize,
  formatVideoDuration,
  hasValidMp4Header,
  MAX_PROJECT_VIDEO_BYTES,
  revokeManagedObjectUrl,
  validateMp4DescriptorAndHeader,
} from '../src/lib/projectVideoValidation';

function makeMp4Header(brand = 'isom', boxSize = 20): Uint8Array {
  const bytes = new Uint8Array(Math.max(16, boxSize));
  bytes[0] = (boxSize >>> 24) & 0xff;
  bytes[1] = (boxSize >>> 16) & 0xff;
  bytes[2] = (boxSize >>> 8) & 0xff;
  bytes[3] = boxSize & 0xff;
  bytes.set([0x66, 0x74, 0x79, 0x70], 4); // 'ftyp'
  for (let i = 0; i < 4; i += 1) {
    bytes[8 + i] = brand.charCodeAt(i);
  }
  return bytes;
}

test('hasValidMp4Header accepts genuine ISO-BMFF MP4 containers and rejects spoofed binaries', () => {
  assert.equal(hasValidMp4Header(makeMp4Header('isom', 20), 1024).valid, true);
  assert.equal(hasValidMp4Header(makeMp4Header('mp42', 24), 4096).valid, true);
  assert.equal(hasValidMp4Header(makeMp4Header('avc1', 20), 2048).valid, true);

  // Spoofed PNG bytes renamed to .mp4
  const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  assert.equal(hasValidMp4Header(pngHeader, 1024).valid, false);

  // Spoofed WebM / MKV EBML bytes
  const webmHeader = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81]);
  assert.equal(hasValidMp4Header(webmHeader, 1024).valid, false);

  // QuickTime MOV-only brand ('qt  ') without MP4 compatible brand
  assert.equal(hasValidMp4Header(makeMp4Header('qt  ', 20), 2048).valid, false);

  // Plain ASCII text disguised as MP4
  const plainText = new TextEncoder().encode('This is plain text pretending to be an MP4 file');
  assert.equal(hasValidMp4Header(plainText, plainText.length).valid, false);
});

test('validateMp4DescriptorAndHeader enforces 45 MB limit, strictly rejects 50+ MB, and handles mobile pickers safely', () => {
  const validResult = validateMp4DescriptorAndHeader({
    name: 'solar-tracker-demo.mp4',
    size: 12 * 1024 * 1024,
    type: 'video/mp4',
    headerBytes: makeMp4Header('mp42', 24),
  });
  assert.equal(validResult.valid, true);
  if (validResult.valid) {
    assert.equal(validResult.name, 'solar-tracker-demo.mp4');
    assert.equal(validResult.sizeLabel, '12.00 MB');
  }

  // Mobile media picker omitting MIME type with genuine MP4 header
  const mobileEmptyMime = validateMp4DescriptorAndHeader({
    name: 'VID_20261130.MP4',
    size: 1024 * 1024,
    type: '',
    headerBytes: makeMp4Header('isom', 20),
  });
  assert.equal(mobileEmptyMime.valid, true);

  // Android file picker reporting application/octet-stream with valid MP4 header (with .mp4 name or extensionless URI)
  const androidOctetMp4 = validateMp4DescriptorAndHeader({
    name: 'VID_android_20261201.mp4',
    size: 2 * 1024 * 1024,
    type: 'application/octet-stream',
    headerBytes: makeMp4Header('isom', 20),
  });
  assert.equal(androidOctetMp4.valid, true);
  if (androidOctetMp4.valid) {
    assert.equal(androidOctetMp4.mimeType, 'video/mp4');
    assert.equal(androidOctetMp4.name, 'VID_android_20261201.mp4');
  }

  const androidExtensionlessOctet = validateMp4DescriptorAndHeader({
    name: '1000019283',
    size: 3 * 1024 * 1024,
    type: 'application/octet-stream',
    headerBytes: makeMp4Header('mp42', 24),
  });
  assert.equal(androidExtensionlessOctet.valid, true);
  if (androidExtensionlessOctet.valid) {
    assert.equal(androidExtensionlessOctet.mimeType, 'video/mp4');
    assert.equal(androidExtensionlessOctet.name, '1000019283.mp4');
  }

  // Android / iOS picker reporting video/x-m4v normalizes strictly to video/mp4
  const m4vMimeValid = validateMp4DescriptorAndHeader({
    name: 'solar-clip.mp4',
    size: 4 * 1024 * 1024,
    type: 'video/x-m4v',
    headerBytes: makeMp4Header('mp42', 24),
  });
  assert.equal(m4vMimeValid.valid, true);
  if (m4vMimeValid.valid) {
    assert.equal(m4vMimeValid.mimeType, 'video/mp4');
  }

  // Boundary: exact 45 MB allowed
  const exactMax = validateMp4DescriptorAndHeader({
    name: 'exact-45mb.mp4',
    size: MAX_PROJECT_VIDEO_BYTES,
    type: 'video/mp4',
    headerBytes: makeMp4Header('isom', 20),
  });
  assert.equal(exactMax.valid, true);

  // Rejected: 45 MB + 1 byte
  const justOver45 = validateMp4DescriptorAndHeader({
    name: 'too-big-45.mp4',
    size: MAX_PROJECT_VIDEO_BYTES + 1,
    type: 'video/mp4',
    headerBytes: makeMp4Header('isom', 20),
  });
  assert.equal(justOver45.valid, false);
  if (!justOver45.valid) assert.equal(justOver45.code, 'file-too-large');

  // Strictly rejected: 50 MB
  const fiftyMb = validateMp4DescriptorAndHeader({
    name: 'fifty-mb.mp4',
    size: ABSOLUTE_REJECT_BYTES,
    type: 'video/mp4',
    headerBytes: makeMp4Header('isom', 20),
  });
  assert.equal(fiftyMb.valid, false);
  if (!fiftyMb.valid) assert.equal(fiftyMb.code, 'file-too-large');

  // Rejected: empty file
  const emptyFile = validateMp4DescriptorAndHeader({
    name: 'empty.mp4',
    size: 0,
    type: 'video/mp4',
    headerBytes: makeMp4Header('isom', 20),
  });
  assert.equal(emptyFile.valid, false);
  if (!emptyFile.valid) assert.equal(emptyFile.code, 'empty-file');

  // Rejected: unsupported MIME/extension (.mov / video/quicktime / video/webm)
  const unsupportedMov = validateMp4DescriptorAndHeader({
    name: 'clip.mov',
    size: 2048,
    type: 'video/quicktime',
    headerBytes: makeMp4Header('qt  ', 20),
  });
  assert.equal(unsupportedMov.valid, false);
  if (!unsupportedMov.valid) assert.equal(unsupportedMov.code, 'unsupported-type');

  // Rejected: file claiming .mp4 or application/octet-stream but containing PNG bytes
  const fakeRenamedMp4 = validateMp4DescriptorAndHeader({
    name: 'malicious.mp4',
    size: 4096,
    type: 'application/octet-stream',
    headerBytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]),
  });
  assert.equal(fakeRenamedMp4.valid, false);
  if (!fakeRenamedMp4.valid) assert.equal(fakeRenamedMp4.code, 'invalid-mp4-signature');
});

test('canAccessProjectVideoManager restricts access exclusively to sole administrator Aman Alam', () => {
  assert.equal(canAccessProjectVideoManager('admin', 'Aman Alam'), true);
  assert.equal(canAccessProjectVideoManager('member', 'Aman Alam'), false);
  assert.equal(canAccessProjectVideoManager('admin', 'Abhirup Baru'), false);
  assert.equal(canAccessProjectVideoManager('member', 'Abhirup Baru'), false);
  assert.equal(canAccessProjectVideoManager('member', 'Anik Ghosh'), false);
  assert.equal(canAccessProjectVideoManager('member', 'Sandipan Mukherjee'), false);
  assert.equal(canAccessProjectVideoManager('member', 'Ananya Gope'), false);
  assert.equal(canAccessProjectVideoManager('member', 'Neha Kumari'), false);
});

test('formatFileSize, formatVideoDuration, and object URL lifecycle helpers behave deterministically', () => {
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(256 * 1024), '256.0 KB');
  assert.equal(formatFileSize(14.5 * 1024 * 1024), '14.50 MB');

  assert.equal(formatVideoDuration(98), '01:38');
  assert.equal(formatVideoDuration(3665), '1:01:05');
  assert.equal(formatVideoDuration(null), 'Determining...');
  assert.equal(formatVideoDuration(Number.NaN), 'Determining...');

  const revoked: string[] = [];
  const fakeBlob = new Blob(['test'], { type: 'video/mp4' });
  const createdUrl = createManagedObjectUrl(fakeBlob, () => 'blob:https://localhost/mock-1');
  assert.equal(createdUrl, 'blob:https://localhost/mock-1');
  assert.equal(revokeManagedObjectUrl(createdUrl, (u) => revoked.push(u)), true);
  assert.equal(revokeManagedObjectUrl(null, (u) => revoked.push(u)), false);
  assert.deepEqual(revoked, ['blob:https://localhost/mock-1']);
});
