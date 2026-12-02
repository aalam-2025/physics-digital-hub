import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ABSOLUTE_REJECT_BYTES,
  assertSoleVideoAdminProfile,
  buildUniqueVideoObjectPath,
  executeFinalizeProjectVideoUpload,
  executeInitProjectVideoUpload,
  executeRemovePublishedProjectVideo,
  extractSignedUploadTokenExpiryMs,
  hasValidMp4ContainerSignature,
  isValidUniqueVideoObjectPath,
  MAX_PROJECT_VIDEO_BYTES,
  PROJECT_VIDEOS_BUCKET,
  readLimitedHeaderBytesFromResponse,
  resolvePublicStorageVideoConfig,
  SIGNED_UPLOAD_URL_TTL_SECONDS,
  UPLOAD_INTENT_TTL_SECONDS,
  validateUploadInitRequest,
  VideoStorageError,
  type MemberProfileIdentity,
  type VideoUploadIntentRecord,
} from '../supabase/functions/_shared/videoStorage';
import {
  mapVideoUploadError,
  normalizeMp4UploadFile,
  publishProjectVideoFromFile,
  uploadMp4ToSignedUrl,
  VIDEO_UPLOAD_TIMEOUT_MS,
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

function makeJwtWithExp(expSeconds: number): string {
  const encode = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replaceAll('=', '');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ exp: expSeconds })}.sig`;
}

test('13. Phase 4.1: 15-minute boundary & slow uploads stay authorized for full 2-hour Storage TTL and expire cleanly afterwards', async () => {
  assert.equal(SIGNED_UPLOAD_URL_TTL_SECONDS, 7200);
  assert.equal(UPLOAD_INTENT_TTL_SECONDS, 7200);
  assert.equal(VIDEO_UPLOAD_TIMEOUT_MS, 2 * 60 * 60 * 1000);

  const startMs = Date.UTC(2026, 11, 1, 10, 0, 0);
  const jwtExpSeconds = Math.floor(startMs / 1000) + 7200;
  let storedIntent: VideoUploadIntentRecord | null = null;

  const initRes = await executeInitProjectVideoUpload(
    {
      nowMs: () => startMs,
      randomToken: () => 'slowmobile1234',
      createSignedUploadUrl: async (objectPath) => ({
        signedUrl: `https://proj.supabase.co/storage/v1/object/upload/sign/project-videos/${objectPath}?token=jwt`,
        token: makeJwtWithExp(jwtExpSeconds),
      }),
      createIntent: async (intent) => {
        storedIntent = {
          id: '33333333-3333-4333-8333-333333333333',
          ...intent,
          consumed_at: null,
        };
        return storedIntent;
      },
    },
    {
      profile: AMAN_PROFILE,
      authUserId: 'auth-aman',
      file_name: 'slow-mobile.mp4',
      size_bytes: 40_000_000,
      mime_type: 'video/mp4',
    },
  );

  assert.equal(extractSignedUploadTokenExpiryMs(initRes.token, startMs), jwtExpSeconds * 1000);
  assert.equal(Date.parse(initRes.expires_at), startMs + 7200 * 1000);

  // Finalizing after 16 minutes (past old 15m TTL) and 90 minutes succeeds cleanly!
  const after90MinutesMs = startMs + 90 * 60 * 1000;
  let publishedPath = '';
  const slowFinalize = await executeFinalizeProjectVideoUpload(
    {
      nowMs: () => after90MinutesMs,
      getIntent: async () => ({ ...(storedIntent as VideoUploadIntentRecord) }),
      markIntentConsumed: async () => true,
      getObjectInfo: async () => ({ sizeBytes: 40_000_000, mimeType: 'video/mp4' }),
      readObjectHeaderBytes: async () => makeMp4Header('mp42', 24),
      deleteObject: async () => undefined,
      getCurrentActiveVideoPath: async () => publishedPath,
      activatePublishedVideo: async (record) => {
        publishedPath = record.path;
        return true;
      },
      getPublicUrl: (p) => `https://proj.supabase.co/storage/v1/object/public/project-videos/${p}`,
    },
    {
      profile: AMAN_PROFILE,
      authUserId: 'auth-aman',
      intent_id: initRes.intent_id,
      object_path: initRes.object_path,
    },
  );
  assert.equal(slowFinalize.ok, true);
  assert.equal(publishedPath, initRes.object_path);

  // At or past 2 hours (7200s), authorization strictly expires with 410.
  await assert.rejects(
    executeFinalizeProjectVideoUpload(
      {
        nowMs: () => startMs + 7200 * 1000,
        getIntent: async () => ({ ...(storedIntent as VideoUploadIntentRecord) }),
        markIntentConsumed: async () => true,
        getObjectInfo: async () => ({ sizeBytes: 40_000_000, mimeType: 'video/mp4' }),
        readObjectHeaderBytes: async () => makeMp4Header('mp42', 24),
        deleteObject: async () => undefined,
        getCurrentActiveVideoPath: async () => '',
        activatePublishedVideo: async () => true,
        getPublicUrl: (p) => `https://proj.supabase.co/storage/v1/object/public/project-videos/${p}`,
      },
      {
        profile: AMAN_PROFILE,
        authUserId: 'auth-aman',
        intent_id: initRes.intent_id,
        object_path: initRes.object_path,
      },
    ),
    (err: unknown) => err instanceof VideoStorageError && err.status === 410,
  );
});

test('14. Phase 4.1: Exact uploaded byte-size verification rejects mismatches, 0-byte, and >45 MB objects and cleans them up', async () => {
  const intentId = '44444444-4444-4444-8444-444444444444';
  const baseIntent: VideoUploadIntentRecord = {
    id: intentId,
    object_path: 'published/20261201t120000z-sizecheck1.mp4',
    requested_by_profile_id: AMAN_PROFILE.id,
    requested_by_auth_user_id: 'auth-aman',
    expected_file_name: 'tracker.mp4',
    expected_size_bytes: 10_000_000,
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    consumed_at: null,
  };

  for (const actualBytes of [9_999_999, 10_000_001, 0, MAX_PROJECT_VIDEO_BYTES + 1]) {
    const deleted: string[] = [];
    let activated = false;
    await assert.rejects(
      executeFinalizeProjectVideoUpload(
        {
          getIntent: async () => ({ ...baseIntent }),
          markIntentConsumed: async () => true,
          getObjectInfo: async () => ({ sizeBytes: actualBytes, mimeType: 'video/mp4' }),
          readObjectHeaderBytes: async () => makeMp4Header('isom', 20),
          deleteObject: async (p) => {
            deleted.push(p);
          },
          getCurrentActiveVideoPath: async () => 'published/existing-live.mp4',
          activatePublishedVideo: async () => {
            activated = true;
            return true;
          },
          getPublicUrl: (p) => `https://proj.supabase.co/storage/v1/object/public/project-videos/${p}`,
        },
        {
          profile: AMAN_PROFILE,
          authUserId: 'auth-aman',
          intent_id: intentId,
          object_path: baseIntent.object_path,
        },
      ),
      (err: unknown) => err instanceof VideoStorageError && err.status === 400,
    );
    assert.equal(activated, false, `Expected no DB publish for size=${actualBytes}`);
    assert.deepEqual(deleted, [baseIntent.object_path]);
  }
});

test('15. Phase 4.1: Android application/octet-stream and video/x-m4v normalize to video/mp4 upload without modifying bytes', async () => {
  const originalBytes = new Uint8Array([
    ...makeMp4Header('mp42', 24),
    0xde,
    0xad,
    0xbe,
    0xef,
    0x01,
    0x02,
    0x03,
    0x04,
  ]);

  const octetFile = new File([originalBytes], '1000019283', { type: 'application/octet-stream' });
  const m4vFile = new File([originalBytes], 'tracker-mobile.mp4', { type: 'video/x-m4v' });

  for (const [sourceFile, expectedName] of [
    [octetFile, '1000019283.mp4'],
    [m4vFile, 'tracker-mobile.mp4'],
  ] as const) {
    const normalized = normalizeMp4UploadFile(sourceFile);
    assert.equal(normalized.type, 'video/mp4');
    assert.equal(normalized.name, expectedName);
    assert.equal(normalized.size, originalBytes.byteLength);
    assert.deepEqual(new Uint8Array(await normalized.arrayBuffer()), originalBytes);

    let capturedTimeout = 0;
    let uploadedPart: FormDataEntryValue | null = null;
    await uploadMp4ToSignedUrl({
      signedUrl: 'https://proj.supabase.co/storage/v1/object/upload/sign/project-videos/published/a.mp4?token=1',
      file: sourceFile,
      createXhr: (): SignedUploadXhrLike => {
        const xhr: SignedUploadXhrLike = {
          upload: { onprogress: null },
          timeout: 0,
          status: 200,
          responseText: '{}',
          onload: null,
          onerror: null,
          ontimeout: null,
          onabort: null,
          open: () => undefined,
          setRequestHeader: () => undefined,
          send: (body) => {
            capturedTimeout = xhr.timeout;
            uploadedPart = body.get('');
            xhr.onload?.();
          },
          abort: () => undefined,
        };
        return xhr;
      },
    });

    assert.equal(capturedTimeout, VIDEO_UPLOAD_TIMEOUT_MS);
    assert.ok(uploadedPart instanceof File);
    assert.equal(uploadedPart.type, 'video/mp4');
    assert.equal(uploadedPart.name, expectedName);
    assert.deepEqual(new Uint8Array(await uploadedPart.arrayBuffer()), originalBytes);
  }
});

test('16. Phase 4.1: Public config resolves exclusively from Supabase Storage and returns empty state when unpublished', () => {
  const makePublicUrl = (p: string) =>
    `https://proj.supabase.co/storage/v1/object/public/project-videos/${p}`;

  // Empty active_video_path ignores any legacy active_mp4_url column value
  const emptyConfig = resolvePublicStorageVideoConfig(
    {
      active_video_path: '',
      active_video_name: '',
      active_video_size_bytes: 0,
      active_video_updated_at: null,
      active_mp4_url: 'https://github.com/org/repo/releases/download/v1/legacy.mp4',
    } as Record<string, unknown>,
    makePublicUrl,
  );
  assert.equal(emptyConfig.video_url, '');
  assert.equal(emptyConfig.mp4_url, '');
  assert.equal(emptyConfig.video_metadata, null);

  const liveConfig = resolvePublicStorageVideoConfig(
    {
      active_video_path: 'published/20261201t140000z-abc123def456.mp4',
      active_video_name: 'dual-axis-final.mp4',
      active_video_size_bytes: 18_432_000,
      active_video_updated_at: '2026-12-01T14:00:00.000Z',
    },
    makePublicUrl,
  );
  const expectedUrl =
    'https://proj.supabase.co/storage/v1/object/public/project-videos/published/20261201t140000z-abc123def456.mp4';
  assert.equal(liveConfig.video_url, expectedUrl);
  assert.equal(liveConfig.mp4_url, expectedUrl);
  assert.equal(liveConfig.video_metadata?.name, 'dual-axis-final.mp4');
});

test('17. Phase 4.1: Failed DB activation releases intent consumption, deletes unpublished object, preserves prior video, and absorbs cleanup errors', async () => {
  const intentId = '55555555-5555-4555-8555-555555555555';
  const intentRecord: VideoUploadIntentRecord = {
    id: intentId,
    object_path: 'published/20261201t150000z-candidate01.mp4',
    requested_by_profile_id: AMAN_PROFILE.id,
    requested_by_auth_user_id: 'auth-aman',
    expected_file_name: 'candidate.mp4',
    expected_size_bytes: 8_000_000,
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    consumed_at: null,
  };

  let previousActive = 'published/20261201t100000z-previouslive.mp4';
  const deletedPaths: string[] = [];

  await assert.rejects(
    executeFinalizeProjectVideoUpload(
      {
        getIntent: async () => ({ ...intentRecord }),
        markIntentConsumed: async (_id, consumedIso) => {
          intentRecord.consumed_at = consumedIso;
          return true;
        },
        releaseIntentConsumption: async (_id, consumedIso) => {
          if (intentRecord.consumed_at === consumedIso) {
            intentRecord.consumed_at = null;
          }
        },
        getObjectInfo: async () => ({ sizeBytes: 8_000_000, mimeType: 'video/mp4' }),
        readObjectHeaderBytes: async () => makeMp4Header('isom', 20),
        deleteObject: async (p) => {
          deletedPaths.push(p);
          throw new Error('Storage delete transient error must not mask DB activation error');
        },
        getCurrentActiveVideoPath: async () => previousActive,
        activatePublishedVideo: async () => {
          throw new VideoStorageError('Could not publish the verified video.', 500);
        },
        getPublicUrl: (p) => `https://proj.supabase.co/storage/v1/object/public/project-videos/${p}`,
      },
      {
        profile: AMAN_PROFILE,
        authUserId: 'auth-aman',
        intent_id: intentId,
        object_path: intentRecord.object_path,
      },
    ),
    (err: unknown) => err instanceof VideoStorageError && err.status === 500,
  );

  // Intent is NOT permanently stuck consumed, cleanup was attempted on candidate only, and previous live video stayed intact.
  assert.equal(intentRecord.consumed_at, null);
  assert.deepEqual(deletedPaths, ['published/20261201t150000z-candidate01.mp4']);
  assert.equal(previousActive, 'published/20261201t100000z-previouslive.mp4');
});

test('18. Phase 4.1: Concurrent replacements serialize via CAS without leaving dual active pointers, and header reader cancels stream after 64 bytes', async () => {
  // Part A: Bounded stream header read cancels immediately after 64 bytes on a large 200 OK stream.
  let chunksPulled = 0;
  let streamCancelled = false;
  const headerPayload = new Uint8Array(256);
  headerPayload.set(makeMp4Header('mp42', 24), 0);

  const largeStream = new ReadableStream<Uint8Array>({
    pull(controller) {
      chunksPulled += 1;
      controller.enqueue(headerPayload.slice(0, 64));
    },
    cancel() {
      streamCancelled = true;
    },
  });
  const fakeLargeResponse = new Response(largeStream, { status: 200 });
  const readBytes = await readLimitedHeaderBytesFromResponse(fakeLargeResponse, 64);
  assert.equal(readBytes.byteLength, 64);
  assert.equal(chunksPulled, 1);
  assert.equal(streamCancelled, true);
  assert.equal(hasValidMp4ContainerSignature(readBytes, 40_000_000).valid, true);

  // Part B: Two different concurrent finalize requests race against site_settings.active_video_path CAS.
  const intentA: VideoUploadIntentRecord = {
    id: '66666666-6666-4666-8666-666666666666',
    object_path: 'published/20261201t160000z-concurrenta.mp4',
    requested_by_profile_id: AMAN_PROFILE.id,
    requested_by_auth_user_id: 'auth-aman',
    expected_file_name: 'video-a.mp4',
    expected_size_bytes: 6_000_000,
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    consumed_at: null,
  };
  const intentB: VideoUploadIntentRecord = {
    id: '77777777-7777-4777-8777-777777777777',
    object_path: 'published/20261201t160000z-concurrentb.mp4',
    requested_by_profile_id: AMAN_PROFILE.id,
    requested_by_auth_user_id: 'auth-aman',
    expected_file_name: 'video-b.mp4',
    expected_size_bytes: 6_000_000,
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    consumed_at: null,
  };

  let dbActivePath = 'published/20261201t100000z-baseline01.mp4';
  const deletedInCasRace: string[] = [];
  let releaseBarrier: (() => void) | null = null;
  const bothReadBaseline = new Promise<void>((resolve) => {
    let reads = 0;
    releaseBarrier = () => {
      reads += 1;
      if (reads === 2) resolve();
    };
  });

  const makeDeps = (intentRef: VideoUploadIntentRecord) => ({
    getIntent: async () => ({ ...intentRef }),
    markIntentConsumed: async (_id: string, iso: string) => {
      if (intentRef.consumed_at) return false;
      intentRef.consumed_at = iso;
      return true;
    },
    releaseIntentConsumption: async (_id: string, iso: string) => {
      if (intentRef.consumed_at === iso) intentRef.consumed_at = null;
    },
    getObjectInfo: async () => ({ sizeBytes: 6_000_000, mimeType: 'video/mp4' }),
    readObjectHeaderBytes: async () => makeMp4Header('isom', 20),
    deleteObject: async (p: string) => {
      deletedInCasRace.push(p);
    },
    getCurrentActiveVideoPath: async () => {
      const snapshot = dbActivePath;
      releaseBarrier?.();
      await bothReadBaseline;
      return snapshot;
    },
    activatePublishedVideo: async (record: { path: string; expectedPreviousPath: string }) => {
      if (dbActivePath !== record.expectedPreviousPath) {
        return false;
      }
      dbActivePath = record.path;
      return true;
    },
    getPublicUrl: (p: string) => `https://proj.supabase.co/storage/v1/object/public/project-videos/${p}`,
  });

  const [resA, resB] = await Promise.allSettled([
    executeFinalizeProjectVideoUpload(makeDeps(intentA), {
      profile: AMAN_PROFILE,
      authUserId: 'auth-aman',
      intent_id: intentA.id,
      object_path: intentA.object_path,
    }),
    executeFinalizeProjectVideoUpload(makeDeps(intentB), {
      profile: AMAN_PROFILE,
      authUserId: 'auth-aman',
      intent_id: intentB.id,
      object_path: intentB.object_path,
    }),
  ]);

  assert.equal(resA.status, 'fulfilled');
  assert.equal(resB.status, 'rejected');
  if (resB.status === 'rejected') {
    assert.ok(resB.reason instanceof VideoStorageError);
    assert.equal(resB.reason.status, 409);
  }
  assert.equal(dbActivePath, intentA.object_path);
  assert.equal(intentB.consumed_at, null);
  assert.ok(deletedInCasRace.includes('published/20261201t100000z-baseline01.mp4'));
  assert.ok(deletedInCasRace.includes(intentB.object_path));
});
