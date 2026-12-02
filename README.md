# PHYSICS DIGITAL HUB — V1.3.0

A React + TypeScript website for the S.K.S Public School Annual Exhibition **Dual Axis Solar Tracker — 3D Working Model**.

## V1.3.0 — Phase 3B visual transformation

This revision keeps the approved three-screen public journey and strengthens the planned member, analytics, video, and reliability features:

- Silent cinematic welcome screen and six-member showcase, with reduced-motion support.
- The approved S.K.S Public School crest and original supplied school logo are included in `public/assets/`.
- Minimal public video experience: one main provider-independent video stage backed by Supabase Storage (`project-videos`, single published MP4 or clean Coming Soon fallback), independent MP4 download, Like/Unlike, anonymous comments, and the small member-access icon. Project explanations belong in the video, not extra public sections.
- Comments open in a desktop side panel and a mobile slide-up panel.
- Viewer / Project Member access choice, shared-password gate, six member cards, and an individual Supabase Auth login for each member.
- Six-member directory inside the private dashboard, showing member codes, names, roles, and account status, with CSV export. Internal sign-in identifiers are not displayed or exported.
- Aman Alam is enforced as the sole administrator by the database role/member-code constraint and server-side checks. The other five accounts remain members.
- All six members can view shared analytics and delete comments. Only Aman Alam (sole administrator) can access the `Project Video Manager` workspace in the private member area to preview, upload, replace, or remove the published `video/mp4` (max 45 MB) in Supabase Storage.
- Server-side SQL aggregation for the selected 7/30/90-day analytics range, recent activity, live-visitor estimate, chart data, and paginated CSV export with an explicit safety-limit warning.
- Admin-only manual JSON backup includes site settings, member directory, active comments, comment-deletion audit entries, hashed analytics identifiers, and hashed Like identifiers. It never exports passwords, access tokens, or Supabase secrets. Large exports report truncation flags.
- Atomic server-side Like toggling, server-side request limits, hashed visitor identifiers, and no invasive device fingerprinting.
- 72-hour comment expiry is enforced in public/member queries. A scheduled `pg_cron` job physically deletes expired comment rows even when no visitors are online.
- The Overview and Analytics dashboards quietly refresh every 60 seconds while visible, keeping recent activity and the estimated active-visitor metric fresher without requiring manual refresh.
- Scene-entry transitions, subtle crest illumination, and title sheen add cinematic polish; all are suppressed by reduced-motion preferences and remain silent.
- SEO metadata, social-preview metadata, a crawlable `robots.txt`, and a no-JavaScript fallback are included for public discovery and resilience.
- A pre-build verification script checks required assets, project files, emergency configuration shape, and the six member names. GitHub Actions runs the production build on pushes and pull requests.
- Supabase Edge Functions, database schema, secure local account bootstrap script, Render Static Site configuration, and emergency video fallback page.



### Phase 3B visual upgrade

- Premium solar-technology visual system with midnight navy, graphite, solar amber/gold, technical blue, and soft-white accents.
- Refined cinematic typography, animated solar-spectrum gradients, light sweeps, orbital details, and polished glass-like surfaces.
- Flagship six-member Team Showcase with responsive premium cards, pointer-following solar highlights, controlled perspective tilt, and a solar information marquee.
- **Solar Signal Resolve:** the Team Showcase heading and each member name resolve cleanly into the exact readable wording. Reduced-motion settings present the final state immediately.
- **Solar Spark:** randomized gold, amber, white, and blue particle bursts on pointer clicks/taps and keyboard activation. The effect is pointer-transparent, short-lived, capped, and disabled for reduced-motion users.
- Refined public welcome/video presentation, Member Access screens, and all five private-dashboard sections.
- Field-level friendly authentication errors. The Supabase client extracts safe JSON error details from Edge Function responses and the UI maps wrong passwords, rate limiting, expired sessions, and service failures to understandable messages instead of showing generic transport errors.
- Responsive pointer effects on suitable devices, mobile-specific layouts, visible keyboard focus, and reduced-motion support.
- Preserved the backend security architecture, accounts, role permissions, and the live shared-gate limit of 20 attempts per 60 seconds, with the controlled six-member roster update.

See `PHASE_3B_PLAN.md` and `PROJECT_STATUS.md` for implementation notes and live acceptance checks.

## Important status

This is the **V1.3.0 Phase 3B source-code package**. It is not itself a live deployment; the included frontend and Edge Function source still need to be uploaded and deployed through your established GitHub/Render/Supabase workflow. The package still needs your Supabase project, six locally provisioned accounts, the shared password hash and server secrets, GitHub Release MP4 URL, Render environment variables, and live tests. No passwords, provider keys, or personal account credentials are included. Video hosting is transitioning to Supabase Storage in a separate future phase.

Synthetic internal sign-in identifiers in the source code are Supabase Auth implementation details, not real contact email addresses. They are never displayed in the member dashboard, API responses, or member-directory exports.

## Public QR visitor experience

The public homepage is the destination for the QR code printed on the physical Dual Axis Solar Tracker 3D working model. A visitor should be able to scan the code with a phone camera and follow this sequence without signing in:

1. **Welcome screen** — a silent cinematic introduction to PHYSICS DIGITAL HUB and S.K.S Public School.
2. **Team showcase** — the six project members are introduced sequentially.
3. **Project explainer** — the main video explains the physical model, its working mechanism, and the relevant physics concepts. The intended final AI-generated explainer is approximately 100 seconds long and should demonstrate the two-axis Sun-tracking mechanism accurately.

The current React application implements the manual welcome → team → video screen sequence. Visitors use the on-screen action buttons (`MEET THE TEAM` / `WATCH PROJECT EXPLANATION`) to move at their own pace. Reduced-motion preferences disable motion styling and render the showcase immediately. Screen 03 currently displays a clean "Project Video Coming Soon" stage while preparing for future Supabase Storage hosting (`video/mp4`, max 45 MB). The QR code must not be printed until the production HTTPS URL is final and has been tested by scanning it from a separate phone.

## 1. Connect the services in this order

1. **GitHub:** Keep the source repository Public, as requested. Connect the repository to Render after the source has been uploaded.
2. **Supabase:** Create the project, run the migrations, provision/update the six accounts locally, set the Edge Function secrets, and deploy the three functions.
3. **GitHub Releases:** Upload the separate MP4 file as a Release asset (optional) and copy its direct HTTPS download URL.
4. **Render:** Create a Static Site from the GitHub repository and add the frontend environment variables.
5. **Live testing:** Test all public flows, all six accounts, permissions, video stage, comments, Likes, analytics, backup, responsive layout, and fallback behaviour before generating the QR code.

The user's selected workflow is to connect the four services and test the deployed website directly. A local preview is optional for troubleshooting, but final acceptance testing must be performed against the live Render URL.

## 2. Render build settings

The included `render.yaml` defines a Static Site. Use:

- Build command: `npm install && npm run build`
- Publish directory: `dist`

The SPA rewrite routes the public paths to `index.html`. The static `/emergency.html` page and `/emergency-links.json` are copied to the published output.

Set these Render environment variables:

```dotenv
VITE_DEMO_MODE=false
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
VITE_GITHUB_DOWNLOAD_URL=YOUR_GITHUB_RELEASE_ASSET_URL
```

Use only the Supabase publishable/anon key in the frontend. **Never** put the Supabase `service_role` key or a Supabase secret key in a `VITE_` variable.

## 3. Supabase database

In the Supabase SQL Editor:

- **Existing 6-member database:** run `supabase/migrations/202612010001_supabase_storage_project_videos.sql` once. It creates the `project-videos` public-read Storage bucket (`video/mp4`, max 45 MB / 47,185,920 bytes), enforces public-read / server-write policies, adds `video_upload_intents`, and updates `site_settings` (`active_video_path`, `active_video_name`, `active_video_size_bytes`, `active_video_updated_at`).
- **New database:** run `supabase/migrations/202611200001_initial_schema.sql`, then `supabase/migrations/202611290001_seven_member_roster_remove_saheb.sql`, then `supabase/migrations/202611300001_six_member_roster_remove_khushi.sql`, then `supabase/migrations/202612010001_supabase_storage_project_videos.sql`.

It creates:

- Six-member profile directory and single-admin enforcement.
- Video download link, announcement, and exhibition settings (`site_settings`).
- Anonymous comments and deletion audit.
- Hashed analytics events, Like records, and request-rate buckets.
- Atomic Like toggle, rate-limit, and analytics-summary SQL functions.
- RLS on application tables and revoked direct access for browser roles. Application operations are routed through the Edge Functions.

In Supabase Authentication settings:

- Enable Email sign-in.
- Disable public new-user signups; only the six prepared project accounts should exist.
- No password-reset/recovery flow is included, per the project decision.
- The website uses synthetic `.test` identifiers only for internal Supabase password authentication. These are not real email addresses, and members never see or enter them. If Supabase rejects these identifiers during account setup, stop and resolve the issue before creating accounts. Never use anyone's real email address without permission.

## 4. Provision the six member accounts securely

After `npm install` on a trusted computer:

1. Copy `scripts/.env.admin.example` to `scripts/.env.admin.local`.
2. Add your Supabase URL and server-only Supabase Secret API key (`SUPABASE_SECRET_KEY`) locally.
3. Run `node scripts/bootstrap-members.mjs` from the project root.
4. Enter the shared website password and each member's individual password in the local terminal. The minimum is 9 characters; unique passwords of 12 or more characters are recommended. The script updates the passwords of existing accounts too, so coordinate the new credentials with each member.
5. The script creates or updates the six Auth accounts and matching profile records (and removes any retired Saheb Mukherjee or Khushi Rawani Auth/profile records). It writes only a PBKDF2 hash of the shared password and random server secrets to `supabase/functions/.env`.

The six fixed project identities are:

| Code | Member | Role / designation |
|---|---|---|
| 01 | Aman Alam | Sole administrator · Tech Leader |
| 02 | Abhirup Baru | Project Member · **Project Leader** |
| 03 | Anik Ghosh | Project Member · **Sponsor** |
| 04 | Sandipan Mukherjee | Project Member |
| 05 | Ananya Gope | Project Member |
| 06 | Neha Kumari | Project Member |

Abhirup Baru receives a visible **PROJECT LEADER** badge and Anik Ghosh receives a visible **SPONSOR** badge wherever their names or designations appear in the website. These designations are separate from access permissions: both remain Project Members; Aman Alam remains the sole administrator.

Do not paste passwords into chat, GitHub, or source files. Keep `scripts/.env.admin.local` and `supabase/functions/.env` private; both are ignored by Git.

## 5. Deploy Supabase Edge Functions

Install/use the Supabase CLI through `npx`:

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase secrets set --env-file supabase/functions/.env
npx supabase functions deploy public-api
npx supabase functions deploy verify-shared-gate
npx supabase functions deploy member-api
```

`public-api` and `verify-shared-gate` have JWT verification disabled because they serve public visitors and the shared-password gate. Both have server-side rate limiting. `member-api` keeps JWT verification enabled and additionally requires the valid shared-password gate token. All member actions verify the signed-in user's profile and role on the server.

## 6. Activate automatic comment deletion

The public and member APIs stop returning expired comments at their `expires_at` time and perform opportunistic cleanup. To physically delete comments without waiting for a visitor request:

1. Enable the `pg_cron` extension in the Supabase Dashboard under Database → Extensions.
2. Run `supabase/maintenance/expire-comments.sql` once in the SQL Editor.

The scheduled job runs every minute. Comments disappear from the app at 72 hours; physical row deletion follows on the next scheduled run (normally within about one minute).

## 7. Configure the project video and MP4 download

- Screen 03 is decoupled behind `ProjectVideoStage` and currently shows a clean **"Project Video Coming Soon"** stage until the upcoming Supabase Storage MP4 hosting integration is connected (`video/mp4`, 45 MB upload target).
- Upload an MP4 as a GitHub Release asset if you want an independent download button, and use its direct HTTPS asset URL.
- In the admin dashboard, Aman Alam (`01`) can inspect local MP4 candidates inside `Project Video Manager` ahead of Supabase Storage publishing (the legacy Video & Updates URL editor has been removed).
- Also update `public/emergency-links.json` in GitHub with any public HTTPS `videoUrl` and `mp4DownloadUrl`, then redeploy. This static file is read before Supabase configuration so first-time visitors can still reach emergency video/download resources during a Supabase outage.

Do not stream large MP4 binaries directly from Render static hosting. Render serves only the static website, future video streaming will use Supabase Storage, and GitHub Releases can provide an independent MP4 download.

## 8. Launch and test checklist

- [ ] Render production build succeeds and HTTPS URL opens.
- [ ] Scan the final production QR code from a separate phone and confirm it opens the public experience without login.
- [ ] Welcome screen renders cleanly with manual `MEET THE TEAM` button; no sound plays.
- [ ] Members showcase reveals the exact six names (`01`–`06`) in order with manual `WATCH PROJECT EXPLANATION` button.
- [ ] Reduced-motion mode does not leave the visitor stuck.
- [ ] Public QR/viewer route needs no login.
- [ ] Person icon offers Viewer and Project Member.
- [ ] Viewer returns to the public three-screen journey.
- [ ] Project Member must pass the shared-password gate before selecting a profile.
- [ ] Each of the six individual passwords opens only its matching account.
- [ ] Aman is the only administrator; the other five accounts remain members.
- [ ] All six can view the shared analytics and delete public comments.
- [ ] Only Aman can access `Project Video Manager` in the administrator dashboard.
- [ ] Screen 03 displays the clean "Project Video Coming Soon" stage cleanly across desktop, tablet, and mobile without broken embeds.
- [ ] GitHub Release MP4 downloads correctly when configured.
- [ ] Likes toggle and counts remain consistent across browsers.
- [ ] Anonymous comments publish immediately and are hidden after 72 hours.
- [ ] `pg_cron` physically deletes expired comments.
- [ ] Analytics date ranges, daily charts, recent activity, visitor estimates, and CSV export work.
- [ ] Manual JSON backup downloads; no credentials or passwords appear in it.
- [ ] Simulate Supabase/API failures: comments/Like/analytics show graceful error handling and emergency fallback assets remain reachable.
- [ ] Test mobile comments as a bottom drawer and desktop comments as a side panel.
- [ ] Test multiple phones, desktop browsers, Wi-Fi, and mobile data.
- [ ] Keep the QR code postponed until all above tests pass.

## Privacy and operational notes

- The visitor browser stores a random identifier; the server hashes it before storing analytics and Like state. This is not device fingerprinting and cannot prove one unique human being. Clearing browser data, private browsing, or using another device can change estimated uniqueness.
- Anonymous comment forms do not ask for names, emails, or phone numbers. Rate limiting also uses a salted hash of the request IP; this is a security measure, not a visitor identity profile.
- Analytics are retained until Aman manually clears the analytics event history. The public Like tally and active comments are separate records and remain unchanged when event history is cleared.
- Backup and analytics export have explicit safety caps and return truncation indicators if those caps are reached; very large projects may require a paginated export job.
- A Render-hosted `/emergency.html` fallback helps when the app's data services fail while Render remains available. It cannot guarantee access during a complete Render hosting outage; a true independent-host emergency page would need a second hosting provider.
- Provider free-plan limits and Supabase project inactivity policies must be checked before the exhibition. Do not assume free-plan quotas guarantee continuous availability.

## Project structure

```text
physics-digital-hub/
├── public/assets/                  # Approved WebP crest and original PNG logo
├── public/emergency.html           # Static fallback page
├── public/emergency-links.json     # Public video/download fallback URLs
├── src/                            # React + TypeScript frontend
├── supabase/migrations/            # Database schema, security and analytics RPC
├── supabase/functions/             # Public, shared-gate and member APIs
├── supabase/maintenance/           # Scheduled 72-hour comment cleanup
├── scripts/                        # Local secure six-account bootstrap and project verifier
├── .env.example                    # Frontend configuration template
├── .github/workflows/build.yml     # Production build verification
├── render.yaml                     # Render Static Site configuration
└── README.md
```
