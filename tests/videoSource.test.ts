import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FUTURE_STORAGE_UPLOAD_SPEC,
  isSupabaseStorageVideoUrl,
  parseEmergencyVideoConfig,
  resolveProjectVideoState,
  resolvePublicApiVideoResponse,
  sanitizeHttpsVideoUrl,
  sanitizeSupabaseStorageVideoUrl,
} from '../src/lib/videoSource';

test('sanitizeHttpsVideoUrl accepts strict HTTPS URLs and rejects unsafe or placeholder strings', () => {
  assert.equal(
    sanitizeHttpsVideoUrl('  https://example.supabase.co/storage/v1/object/public/videos/explainer.mp4  '),
    'https://example.supabase.co/storage/v1/object/public/videos/explainer.mp4',
  );

  for (const invalid of [
    '',
    '   ',
    'YOUR_GITHUB_RELEASE_ASSET_URL',
    'http://example.com/video.mp4',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'ftp://files.example.com/video.mp4',
    null,
    undefined,
    42,
  ]) {
    assert.equal(sanitizeHttpsVideoUrl(invalid), '', `Expected empty string for ${String(invalid)}`);
  }
});

test('sanitizeSupabaseStorageVideoUrl accepts only HTTPS URLs inside project-videos bucket', () => {
  const validStorageUrl =
    'https://proj.supabase.co/storage/v1/object/public/project-videos/published/20261201t120000z-a1b2c3.mp4';
  assert.equal(isSupabaseStorageVideoUrl(validStorageUrl), true);
  assert.equal(sanitizeSupabaseStorageVideoUrl(validStorageUrl), validStorageUrl);

  for (const nonStorageOrUnsafe of [
    'https://github.com/org/repo/releases/download/v1/solar-tracker.mp4',
    'https://cdn.example.com/solar-tracker.mp4',
    'https://proj.supabase.co/storage/v1/object/public/other-bucket/published/demo.mp4',
    'http://proj.supabase.co/storage/v1/object/public/project-videos/published/demo.mp4',
    'https://proj.supabase.co/storage/v1/object/public/project-videos/published/../secret.mp4',
    'https://proj.supabase.co/storage/v1/object/public/project-videos/published/clip.webm',
  ]) {
    assert.equal(isSupabaseStorageVideoUrl(nonStorageOrUnsafe), false);
    assert.equal(sanitizeSupabaseStorageVideoUrl(nonStorageOrUnsafe), '');
  }
});

test('parseEmergencyVideoConfig extracts only valid HTTPS videoUrl and mp4DownloadUrl', () => {
  assert.deepEqual(parseEmergencyVideoConfig(null), { videoUrl: '', mp4DownloadUrl: '' });
  assert.deepEqual(
    parseEmergencyVideoConfig({
      videoUrl: 'http://insecure.example.com/video.mp4',
      mp4DownloadUrl: 'https://github.com/org/repo/releases/download/v1/model.mp4',
    }),
    {
      videoUrl: '',
      mp4DownloadUrl: 'https://github.com/org/repo/releases/download/v1/model.mp4',
    },
  );
});

test('resolveProjectVideoState stays in Coming Soon state when unpublished and enforces Supabase Storage exclusivity', () => {
  const emptyWithExternalFallback = resolveProjectVideoState({
    playbackUrl: '',
    downloadUrl: 'https://github.com/org/repo/releases/download/v1/solar-tracker.mp4',
    title: 'Dual Axis Solar Tracker project video',
  });
  assert.equal(emptyWithExternalFallback.hasPlayableVideo, false);
  assert.equal(emptyWithExternalFallback.safePlaybackUrl, '');
  assert.equal(emptyWithExternalFallback.safeDownloadUrl, '');

  const nonStoragePlayback = resolveProjectVideoState({
    playbackUrl: 'https://cdn.example.com/solar-tracker.mp4',
    downloadUrl: 'https://github.com/org/repo/releases/download/v1/solar-tracker.mp4',
    title: 'Dual Axis Solar Tracker project video',
  });
  assert.equal(nonStoragePlayback.hasPlayableVideo, false);
  assert.equal(nonStoragePlayback.safePlaybackUrl, '');
  assert.equal(nonStoragePlayback.safeDownloadUrl, '');

  const storageUrl =
    'https://proj.supabase.co/storage/v1/object/public/project-videos/published/20261201t120000z-a1b2c3.mp4';
  const configuredState = resolveProjectVideoState({
    playbackUrl: storageUrl,
    downloadUrl: 'https://github.com/org/repo/releases/download/v1/ignored-fallback.mp4',
    title: 'Dual Axis Solar Tracker project video',
  });
  assert.equal(configuredState.hasPlayableVideo, true);
  assert.equal(configuredState.safePlaybackUrl, storageUrl);
  assert.equal(configuredState.safeDownloadUrl, storageUrl);
});

test('resolvePublicApiVideoResponse maps public-api config payload for active, replaced, and unpublished videos', () => {
  const firstUrl =
    'https://agltutkeznalftgllmlv.supabase.co/storage/v1/object/public/project-videos/published/20261202t100000z-first0001.mp4';
  const active = resolvePublicApiVideoResponse({
    video_url: firstUrl,
    mp4_url: firstUrl,
    video_metadata: {
      path: 'published/20261202t100000z-first0001.mp4',
      name: 'solar-explainer-v1.mp4',
      size_bytes: 12_500_000,
      updated_at: '2026-12-02T10:00:00.000Z',
    },
  });
  assert.equal(active.hasPlayableVideo, true);
  assert.equal(active.safePlaybackUrl, firstUrl);
  assert.equal(active.safeDownloadUrl, firstUrl);
  assert.deepEqual(active.metadata, {
    path: 'published/20261202t100000z-first0001.mp4',
    name: 'solar-explainer-v1.mp4',
    sizeBytes: 12_500_000,
    updatedAt: '2026-12-02T10:00:00.000Z',
  });

  const replacementUrl =
    'https://agltutkeznalftgllmlv.supabase.co/storage/v1/object/public/project-videos/published/20261202t120000z-second002.mp4';
  const replaced = resolvePublicApiVideoResponse({
    video_url: replacementUrl,
    mp4_url: replacementUrl,
    video_metadata: {
      path: 'published/20261202t120000z-second002.mp4',
      name: 'solar-explainer-v2.mp4',
      size_bytes: 18_400_000,
      updated_at: '2026-12-02T12:00:00.000Z',
    },
  });
  assert.equal(replaced.hasPlayableVideo, true);
  assert.equal(replaced.safePlaybackUrl, replacementUrl);
  assert.notEqual(replaced.safePlaybackUrl, active.safePlaybackUrl);

  const unpublished = resolvePublicApiVideoResponse({
    video_url: '',
    mp4_url: '',
    video_metadata: null,
  });
  assert.equal(unpublished.hasPlayableVideo, false);
  assert.equal(unpublished.safePlaybackUrl, '');
  assert.equal(unpublished.safeDownloadUrl, '');
  assert.equal(unpublished.metadata, null);
});

test('FUTURE_STORAGE_UPLOAD_SPEC preserves the 45 MB MP4 target for Supabase Storage', () => {
  assert.equal(FUTURE_STORAGE_UPLOAD_SPEC.provider, 'supabase-storage');
  assert.equal(FUTURE_STORAGE_UPLOAD_SPEC.maxFileSizeBytes, 45 * 1024 * 1024);
  assert.deepEqual(FUTURE_STORAGE_UPLOAD_SPEC.acceptedMimeTypes, ['video/mp4']);
  assert.equal(FUTURE_STORAGE_UPLOAD_SPEC.clientReencodingEnabled, false);
});
