import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FUTURE_STORAGE_UPLOAD_SPEC,
  parseEmergencyVideoConfig,
  resolveProjectVideoState,
  sanitizeHttpsVideoUrl,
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
  assert.deepEqual(
    parseEmergencyVideoConfig({
      videoUrl: 'https://cdn.example.com/project.mp4',
      mp4DownloadUrl: 'https://cdn.example.com/project.mp4',
    }),
    {
      videoUrl: 'https://cdn.example.com/project.mp4',
      mp4DownloadUrl: 'https://cdn.example.com/project.mp4',
    },
  );
});

test('resolveProjectVideoState stays in clean coming-soon state when unconfigured and activates on HTTPS URL', () => {
  const emptyState = resolveProjectVideoState({
    playbackUrl: '',
    downloadUrl: 'YOUR_GITHUB_RELEASE_ASSET_URL',
    title: 'Dual Axis Solar Tracker project video',
  });
  assert.equal(emptyState.hasPlayableVideo, false);
  assert.equal(emptyState.safePlaybackUrl, '');
  assert.equal(emptyState.safeDownloadUrl, '');

  const configuredState = resolveProjectVideoState({
    playbackUrl: 'https://cdn.example.com/solar-tracker.mp4',
    downloadUrl: 'https://github.com/org/repo/releases/download/v1/solar-tracker.mp4',
    title: 'Dual Axis Solar Tracker project video',
  });
  assert.equal(configuredState.hasPlayableVideo, true);
  assert.equal(configuredState.safePlaybackUrl, 'https://cdn.example.com/solar-tracker.mp4');
  assert.equal(
    configuredState.safeDownloadUrl,
    'https://github.com/org/repo/releases/download/v1/solar-tracker.mp4',
  );
});

test('FUTURE_STORAGE_UPLOAD_SPEC preserves the 45 MB MP4 target for upcoming Supabase Storage work', () => {
  assert.equal(FUTURE_STORAGE_UPLOAD_SPEC.provider, 'supabase-storage');
  assert.equal(FUTURE_STORAGE_UPLOAD_SPEC.maxFileSizeBytes, 45 * 1024 * 1024);
  assert.deepEqual(FUTURE_STORAGE_UPLOAD_SPEC.acceptedMimeTypes, ['video/mp4']);
  assert.equal(FUTURE_STORAGE_UPLOAD_SPEC.clientReencodingEnabled, false);
});
