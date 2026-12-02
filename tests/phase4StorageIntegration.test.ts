import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ABSOLUTE_REJECT_BYTES,
  assertSoleVideoAdminProfile,
  buildUniqueVideoObjectPath,
  executeFinalizeProjectVideoUpload,
  executeInitProjectVideoUpload,
  executeRemovePublishedProjectVideo,
  hasValidMp4ContainerSignature,
  isValidUniqueVideoObjectPath,
  MAX_PROJECT_VIDEO_BYTES,
  PROJECT_VIDEOS_BUCKET,
  validateUploadInitRequest,
  VideoStorageError,
  type MemberProfileIdentity,
  type VideoUploadIntentRecord,
} from '../supabase/functions/_shared/videoStorage';
import {
  mapVideoUploadError,
  publishProjectVideoFromFile,
  uploadMp4ToSignedUrl,
  type SignedUploadXhrLike,
} from '../src/lib/projectVideoUpload';
import { resolveProjectVideoState } from '../src/lib/videoSource';

function makeMp4Header(brand = 'isom', boxSize = 20): Uint8Array {
  const bytes = new Uint8Array(Math.max(24, boxSize));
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

const AMAN_PROFILE: MemberProfileIdentity = {
  id: 'prof-01',
  member_code: '01',
  display_name: 'Aman Alam',
  role: 'admin',
};

const OTHER_MEMBERS: MemberProfileIdentity[] = [
  { id: 'prof-02', member_code: '02', display_name: 'Abhirup Baru', role: 'member' },
  { id: 'prof-03', member_code: '03', display_name: 'Anik Ghosh', role: 'member' },
  { id: 'prof-04', member_code: '04', display_name: 'Sandipan Mukherjee', role: 'member' },
  { id: 'prof-05', member_code: '05', display_name: 'Ananya Gope', role: 'member' },
  { id: 'prof-06', member_code: '06', display_name: 'Neha Kumari', role: 'member' },
  { id: 'prof-spoof', member_code: '02', display_name: 'Abhirup Baru', role: 'admin' },
  { id: 'prof-spoof-2', member_code: '01', display_name: 'Other Person', role: 'admin' },
];

test('1-3. Server upload metadata & MP4 header checks enforce 45 MB limit and reject unsupported or spoofed files', () => {
  assert.equal(PROJECT_VIDEOS_BUCKET, 'project-videos');
  assert.equal(MAX_PROJECT_VIDEO_BYTES, 47_185_920);
  assert.equal(ABSOLUTE_REJECT_BYTES, 52_428_800);

  const ok = validateUploadInitRequest({
    file_name: 'solar-tracker-final.mp4',
    size_bytes: MAX_PROJECT_VIDEO_BYTES,
    mime_type: 'video/mp4',
  });
  assert.equal(ok.fileName, 'solar-tracker-final.mp4');
  assert.equal(ok.sizeBytes, MAX_PROJECT_VIDEO_BYTES);
  assert.equal(ok.mimeType, 'video/mp4');

  assert.throws(
    () => validateUploadInitRequest({ file_name: 'over.mp4', size_bytes: MAX_PROJECT_VIDEO_BYTES + 1, mime_type: 'video/mp4' }),
    (err: unknown) => err instanceof VideoStorageError && err.status === 400,
  );
  assert.throws(
    () => validateUploadInitRequest({ file_name: 'huge.mp4', size_bytes: ABSOLUTE_REJECT_BYTES, mime_type: 'video/mp4' }),
    (err: unknown) => err instanceof VideoStorageError && err.status === 400,
  );
  assert.throws(
    () => validateUploadInitRequest({ file_name: 'clip.mov', size_bytes: 1024, mime_type: 'video/quicktime' }),
    (err: unknown) => err instanceof VideoStorageError && err.status === 400,
  );
  assert.throws(
    () => validateUploadInitRequest({ file_name: 'renamed.mp4', size_bytes: 1024, mime_type: 'video/webm' }),
    (err: unknown) => err instanceof VideoStorageError && err.status === 400,
  );

  assert.equal(hasValidMp4ContainerSignature(makeMp4Header('mp42', 24), 4096).valid, true);
  const pngSpoof = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  assert.equal(hasValidMp4ContainerSignature(pngSpoof, 4096).valid, false);
});

test('4. Authorization allows exclusively Aman Alam (01 / admin) and rejects members 02-06 or mismatched admins', async () => {
  assert.deepEqual(assertSoleVideoAdminProfile(AMAN_PROFILE), AMAN_PROFILE);

  for (const unauthorized of OTHER_MEMBERS) {
    assert.throws(
      () => assertSoleVideoAdminProfile(unauthorized),
      (err: unknown) => err instanceof VideoStorageError && err.status === 403,
    );
    await assert.rejects(
      executeInitProjectVideoUpload(
        {
          createIntent: async () => {
            throw new Error('should not be called');
          },
          createSignedUploadUrl: async () => {
            throw new Error('should not be called');
          },
        },
        {
          profile: unauthorized,
          authUserId: 'auth-other',
          file_name: 'test.mp4',
          size_bytes: 1024,
          mime_type: 'video/mp4',
        },
      ),
      (err: unknown) => err instanceof VideoStorageError && err.status === 403,
    );
  }
});

test('5. Signed upload init generates unique unpredictable paths, rejects path traversal, and stores single-use intent', async () => {
  const uniquePath = buildUniqueVideoObjectPath(Date.UTC(2026, 11, 1, 10, 0, 0), 'a1b2c3d4e5f6');
  assert.equal(uniquePath, 'published/20261201t100000z-a1b2c3d4e5f6.mp4');
  assert.equal(isValidUniqueVideoObjectPath(uniquePath), true);

  for (const badPath of [
    '../secret.mp4',
    '/published/file.mp4',
    'published/../../etc/passwd.mp4',
    'published/file.mov',
    'other-folder/video.mp4',
    'published/file.mp4?token=1',
  ]) {
    assert.equal(isValidUniqueVideoObjectPath(badPath), false);
  }

  let savedIntent: VideoUploadIntentRecord | null = null;
  const initRes = await executeInitProjectVideoUpload(
    {
      nowMs: () => Date.UTC(2026, 11, 1, 12, 0, 0),
      randomToken: () => '9f8e7d6c5b4a',
      createIntent: async (intent) => {
        savedIntent = {
          id: '11111111-1111-4111-8111-111111111111',
          ...intent,
          consumed_at: null,
        };
        return savedIntent;
      },
      createSignedUploadUrl: async (objectPath) => ({
        signedUrl: `https://proj.supabase.co/storage/v1/object/upload/sign/project-videos/${objectPath}?token=sig`,
        token: 'sig-token',
      }),
    },
    {
      profile: AMAN_PROFILE,
      authUserId: 'auth-aman',
      file_name: '../../weird folder/Solar Model Demo.mp4',
      size_bytes: 12_500_000,
      mime_type: 'video/mp4',
    },
  );

  assert.equal(initRes.bucket, 'project-videos');
  assert.equal(initRes.object_path, 'published/20261201t120000z-9f8e7d6c5b4a.mp4');
  assert.equal(savedIntent?.expected_file_name, 'Solar Model Demo.mp4');
  assert.equal(initRes.max_bytes, MAX_PROJECT_VIDEO_BYTES);
});

test('6-7. Client XHR upload and orchestration report progress, handle cancellation/errors, and publish cleanly', async () => {
  const file = new File([makeMp4Header('mp42', 24)], 'tracker-explainer.mp4', { type: 'video/mp4' });
  const observedStages: string[] = [];
  const observedPercents: number[] = [];

  const result = await publishProjectVideoFromFile({
    file,
    gateToken: 'gate-token-123',
    onProgress: (state) => {
      observedStages.push(state.stage);
      observedPercents.push(state.percent);
    },
    transport: {
      initUpload: async () => ({
        intent_id: '11111111-1111-4111-8111-111111111111',
        bucket: 'project-videos',
        object_path: 'published/demo.mp4',
        signed_url: 'https://proj.supabase.co/storage/v1/object/upload/sign/project-videos/published/demo.mp4?token=abc',
        token: 'abc',
        expires_at: new Date(Date.now() + 600_000).toISOString(),
        max_bytes: MAX_PROJECT_VIDEO_BYTES,
      }),
      uploadBinary: async ({ signedUrl, onProgress }) => {
        // Exercise uploadMp4ToSignedUrl directly with a mock XHR implementing FormData + PUT + onprogress
        await uploadMp4ToSignedUrl({
          signedUrl,
          file,
          onProgress,
          createXhr: (): SignedUploadXhrLike => {
            const xhr: SignedUploadXhrLike = {
              upload: { onprogress: null },
              timeout: 0,
              status: 200,
              responseText: '{"Key":"project-videos/published/demo.mp4"}',
              onload: null,
              onerror: null,
              ontimeout: null,
              onabort: null,
              open: (method, url) => {
                assert.equal(method, 'PUT');
                assert.ok(url.startsWith('https://proj.supabase.co/'));
              },
              setRequestHeader: (name, value) => {
                assert.equal(name, 'x-upsert');
                assert.equal(value, 'false');
              },
              send: (body) => {
                assert.ok(body instanceof FormData);
                xhr.upload.onprogress?.({ lengthComputable: true, loaded: file.size / 2, total: file.size });
                xhr.upload.onprogress?.({ lengthComputable: true, loaded: file.size, total: file.size });
                xhr.onload?.();
              },
              abort: () => undefined,
            };
            return xhr;
          },
        });
      },
      finalizeUpload: async () => ({
        ok: true,
        active_video: {
          path: 'published/demo.mp4',
          name: 'tracker-explainer.mp4',
          size_bytes: file.size,
          updated_at: '2026-12-01T12:00:00.000Z',
          playback_url: 'https://proj.supabase.co/storage/v1/object/public/project-videos/published/demo.mp4',
        },
        replaced_previous_path: null,
        cleanup_warning: null,
      }),
    },
  });

  assert.equal(result.active_video.path, 'published/demo.mp4');
  assert.ok(observedStages.includes('initializing'));
  assert.ok(observedStages.includes('uploading'));
  assert.ok(observedStages.includes('verifying'));
  assert.ok(observedStages.includes('publishing'));
  assert.ok(observedPercents.some((pct) => pct >= 40 && pct <= 90));

  // Verify XHR abort cancellation
  const abortController = new AbortController();
  abortController.abort();
  await assert.rejects(
    uploadMp4ToSignedUrl({
      signedUrl: 'https://proj.supabase.co/upload',
      file,
      signal: abortController.signal,
    }),
    /cancelled/i,
  );

  // Verify error mapping
  assert.match(mapVideoUploadError(new Error('Storage bucket "project-videos" not found')), /not configured yet/i);
  assert.match(mapVideoUploadError(new Error('HTTP 413 payload too large')), /45 MB/i);
});

test('8-11. Replacement deletes old video only AFTER DB update, failed upload rolls back candidate, and cleanup failure preserves active DB row', async () => {
  const intentId = '22222222-2222-4222-8222-222222222222';
  const baseIntent: VideoUploadIntentRecord = {
    id: intentId,
    object_path: 'published/new-video.mp4',
    requested_by_profile_id: AMAN_PROFILE.id,
    requested_by_auth_user_id: 'auth-aman',
    expected_file_name: 'new-video.mp4',
    expected_size_bytes: 5_000_000,
    expires_at: new Date(Date.now() + 300_000).toISOString(),
    consumed_at: null,
  };

  // Scenario A: Replace video succeeds; DB updates BEFORE old storage object deletion.
  const callLog: string[] = [];
  let activeDbPath = 'published/old-video.mp4';
  const replaceResult = await executeFinalizeProjectVideoUpload(
    {
      getIntent: async () => ({ ...baseIntent }),
      markIntentConsumed: async () => {
        callLog.push('consume');
        return true;
      },
      getObjectInfo: async () => ({ sizeBytes: 5_000_000, mimeType: 'video/mp4' }),
      readObjectHeaderBytes: async () => makeMp4Header('isom', 20),
      deleteObject: async (objectPath) => {
        callLog.push(`delete:${objectPath}`);
      },
      getCurrentActiveVideoPath: async () => activeDbPath,
      activatePublishedVideo: async (record) => {
        callLog.push(`activate:${record.path}`);
        activeDbPath = record.path;
      },
      getPublicUrl: (objectPath) => `https://proj.supabase.co/storage/v1/object/public/project-videos/${objectPath}`,
    },
    {
      profile: AMAN_PROFILE,
      authUserId: 'auth-aman',
      intent_id: intentId,
      object_path: 'published/new-video.mp4',
    },
  );
  assert.equal(replaceResult.replaced_previous_path, 'published/old-video.mp4');
  assert.equal(replaceResult.cleanup_warning, null);
  assert.deepEqual(callLog, ['consume', 'activate:published/new-video.mp4', 'delete:published/old-video.mp4']);

  // Scenario B: Old storage cleanup fails during replacement -> new video stays published + cleanup_warning emitted.
  let resilientActivePath = 'published/old-video.mp4';
  const resilientResult = await executeFinalizeProjectVideoUpload(
    {
      getIntent: async () => ({ ...baseIntent }),
      markIntentConsumed: async () => true,
      getObjectInfo: async () => ({ sizeBytes: 5_000_000, mimeType: 'video/mp4' }),
      readObjectHeaderBytes: async () => makeMp4Header('mp42', 24),
      deleteObject: async () => {
        throw new Error('Storage delete transient error');
      },
      getCurrentActiveVideoPath: async () => resilientActivePath,
      activatePublishedVideo: async (record) => {
        resilientActivePath = record.path;
      },
      getPublicUrl: (objectPath) => `https://proj.supabase.co/storage/v1/object/public/project-videos/${objectPath}`,
    },
    {
      profile: AMAN_PROFILE,
      authUserId: 'auth-aman',
      intent_id: intentId,
      object_path: 'published/new-video.mp4',
    },
  );
  assert.equal(resilientActivePath, 'published/new-video.mp4');
  assert.equal(resilientResult.replaced_previous_path, null);
  assert.ok(resilientResult.cleanup_warning);

  // Scenario C: Spoofed binary uploaded -> server deletes uploaded spoofed object and keeps previous active video untouched.
  const deletedBadObjects: string[] = [];
  let untouchedPath = 'published/existing-good.mp4';
  await assert.rejects(
    executeFinalizeProjectVideoUpload(
      {
        getIntent: async () => ({ ...baseIntent }),
        markIntentConsumed: async () => true,
        getObjectInfo: async () => ({ sizeBytes: 2048, mimeType: 'video/mp4' }),
        readObjectHeaderBytes: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]),
        deleteObject: async (objectPath) => {
          deletedBadObjects.push(objectPath);
        },
        getCurrentActiveVideoPath: async () => untouchedPath,
        activatePublishedVideo: async (record) => {
          untouchedPath = record.path;
        },
        getPublicUrl: (objectPath) => `https://proj.supabase.co/${objectPath}`,
      },
      {
        profile: AMAN_PROFILE,
        authUserId: 'auth-aman',
        intent_id: intentId,
        object_path: 'published/new-video.mp4',
      },
    ),
    (err: unknown) => err instanceof VideoStorageError && err.status === 400,
  );
  assert.deepEqual(deletedBadObjects, ['published/new-video.mp4']);
  assert.equal(untouchedPath, 'published/existing-good.mp4');

  // Scenario D: Remove published video clears DB row and deletes Storage object (and handles cleanup failure safely).
  let currentPath = 'published/active.mp4';
  const removedObjects: string[] = [];
  const removeRes = await executeRemovePublishedProjectVideo(
    {
      getCurrentActiveVideoPath: async () => currentPath,
      clearActiveVideo: async () => {
        currentPath = '';
      },
      deleteObject: async (objectPath) => {
        removedObjects.push(objectPath);
      },
    },
    { profile: AMAN_PROFILE },
  );
  assert.equal(currentPath, '');
  assert.equal(removeRes.removed_path, 'published/active.mp4');
  assert.deepEqual(removedObjects, ['published/active.mp4']);
});

test('12. Screen 03 stage switches cleanly between Coming Soon empty state and published Supabase Storage MP4 URL', () => {
  const empty = resolveProjectVideoState({
    playbackUrl: '',
    downloadUrl: '',
    title: 'Dual Axis Solar Tracker project video',
  });
  assert.equal(empty.hasPlayableVideo, false);
  assert.equal(empty.safePlaybackUrl, '');

  const liveUrl = 'https://proj.supabase.co/storage/v1/object/public/project-videos/published/20261201t120000z-a1b2c3.mp4';
  const live = resolveProjectVideoState({
    playbackUrl: liveUrl,
    downloadUrl: liveUrl,
    title: 'Dual Axis Solar Tracker project video',
  });
  assert.equal(live.hasPlayableVideo, true);
  assert.equal(live.safePlaybackUrl, liveUrl);
  assert.equal(live.safeDownloadUrl, liveUrl);
});
