# PHYSICS DIGITAL HUB — V1.4.1 · Phase 4 & 4.1

**Project:** Dual Axis Solar Tracker — 3D Working Model  
**Base checkpoint:** V1.3.0 · Phase 3B visual transformation and provider-independent `ProjectVideoStage`  
**Phase:** 4 & 4.1 — Supabase Storage Exclusive Video Hosting, Hardening & Verification  
**Package status:** Source implementation verified locally via unit, build, lint, and mocked E2E tests; pending manual owner Supabase migration + Edge Function deployment for live storage testing.

## Phase 4 & 4.1 implementation included

### Exclusive Supabase Storage video architecture (`project-videos`)
- Bucket `project-videos` (`supabase/migrations/202612010001_supabase_storage_project_videos.sql`): public-read, server-only upload/delete, `video/mp4`, exact 45 MB (`47,185,920` bytes) limit.
- `supabase/functions/public-api/index.ts` and `src/App.tsx` derive both `video_url` and `mp4_url` exclusively from the active published `project-videos` Storage object (`site_settings.active_video_path`). All legacy `active_mp4_url`, `emergency-links.json`, and `VITE_GITHUB_DOWNLOAD_URL` fallbacks are removed from Screen 03 video resolution.
- When no video is published, Screen 03 displays the clean `Project Video Coming Soon` state and `DOWNLOAD AVAILABLE SOON`.

### Phase 4.1 upload & finalisation hardening
- **Consistent 2-hour expiry**: Aligned `video_upload_intents.expires_at`, JWT `exp` parsing (`extractSignedUploadTokenExpiryMs`), and client XHR timeout (`VIDEO_UPLOAD_TIMEOUT_MS = 2 hours`) with Supabase Storage's 2-hour signed upload lifetime (`7200s`), supporting slow mobile uploads taking longer than 15 minutes while preserving single-use and sole-admin ownership checks.
- **Exact uploaded byte-size verification**: `executeFinalizeProjectVideoUpload` rejects 0-byte objects, objects `> 47,185,920` bytes, and any mismatch (`objectInfo.sizeBytes !== intent.expected_size_bytes`), deletes rejected objects, and never publishes unverified files.
- **Android MIME compatibility without re-encoding**: Accepts genuine MP4s (`ftyp` signature) when mobile pickers report `application/octet-stream`, `video/x-m4v`, or empty MIME (`''`), normalizes upload `File` metadata to `video/mp4` (`.mp4`) via `normalizeMp4UploadFile` without modifying binary video bytes.
- **Resilient DB activation, cleanup & concurrency CAS**:
  - Releases `consumed_at` (`releaseIntentConsumption`) and cleans up newly uploaded unpublished objects if DB activation fails or conflicts, preserving the previously published video untouched.
  - Compares-And-Swaps `site_settings.active_video_path` (`expectedPreviousPath`) so concurrent replacement requests cannot leave inconsistent active pointers.
  - Emits `cleanup_warning` without hiding the newly published video if stale previous-object deletion fails.
  - Uses bounded stream reading (`readLimitedHeaderBytesFromResponse`) canceling after 64 bytes so MP4 header inspection never buffers a full 45 MB video into Edge Function memory.

### Preserved features & roster
- Six-member roster (`01` Aman Alam sole admin · `AI & TECH LEADER`, `02` Abhirup Baru · `PROJECT LEADER`, `03` Anik Ghosh · `SPONSOR`, `04` Sandipan Mukherjee, `05` Ananya Gope, `06` Neha Kumari).
- Existing authentication, shared-gate `20 / 60` rate limit, 3-screen public presentation, Team Showcase cinematic director, 3D Solar Tracker, Likes, anonymous 72-hour comments, analytics, exports, and backups.

## Main files updated in Phase 4 / 4.1

- `supabase/migrations/202612010001_supabase_storage_project_videos.sql`
- `supabase/functions/_shared/videoStorage.ts`
- `supabase/functions/member-api/index.ts`
- `supabase/functions/public-api/index.ts`
- `src/lib/videoSource.ts`
- `src/lib/projectVideoValidation.ts`
- `src/lib/projectVideoUpload.ts`
- `src/lib/config.ts`
- `src/components/ProjectVideoStage.tsx`
- `src/components/admin/ProjectVideoManager.tsx`
- `src/App.tsx`
- `tests/videoSource.test.ts`, `tests/projectVideoValidation.test.ts`, `tests/phase4StorageIntegration.test.ts`
- `scripts/verify-project.mjs`, `package.json` (`1.4.1`), `README.md`, `PROJECT_STATUS.md`

## Owner deployment prerequisites (not run automatically)

1. Apply `supabase/migrations/202612010001_supabase_storage_project_videos.sql` in Supabase SQL Editor.
2. Deploy updated Edge Functions:
   - `npx supabase functions deploy public-api`
   - `npx supabase functions deploy member-api`
3. Deploy the built frontend (`dist`) on Render without `VITE_GITHUB_DOWNLOAD_URL`.
4. Run live acceptance tests in the deployed environment (Aman login → Project Video Manager upload/replace/remove → public Screen 03 playback & download).

