import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const requiredFiles = [
  'index.html',
  'package.json',
  'README.md',
  'PROJECT_STATUS.md',
  'PHASE_3B_PLAN.md',
  'src/main.tsx',
  'src/App.tsx',
  'src/styles.css',
  'src/lib/config.ts',
  'src/lib/supabase.ts',
  'src/lib/videoSource.ts',
  'src/lib/projectVideoValidation.ts',
  'src/lib/projectVideoUpload.ts',
  'src/components/ProjectVideoStage.tsx',
  'src/components/admin/ProjectVideoManager.tsx',
  'public/favicon.svg',
  'public/robots.txt',
  'public/emergency.html',
  'public/emergency-links.json',
  'public/assets/sks-school-crest.webp',
  'public/assets/sks-original-logo.png',
  'supabase/config.toml',
  'supabase/migrations/202611200001_initial_schema.sql',
  'supabase/migrations/202611290001_seven_member_roster_remove_saheb.sql',
  'supabase/migrations/202611300001_six_member_roster_remove_khushi.sql',
  'supabase/migrations/202612010001_supabase_storage_project_videos.sql',
  'supabase/maintenance/expire-comments.sql',
  'supabase/functions/_shared/videoStorage.ts',
  'supabase/functions/public-api/index.ts',
  'supabase/functions/verify-shared-gate/index.ts',
  'supabase/functions/member-api/index.ts',
  'scripts/bootstrap-members.mjs',
];

function fail(message) {
  console.error(`Project verification failed: ${message}`);
  process.exit(1);
}

const missing = requiredFiles.filter((file) => !fs.existsSync(path.join(root, file)));
if (missing.length) fail(`missing required files: ${missing.join(', ')}`);

let emergencyConfig;
try {
  emergencyConfig = JSON.parse(fs.readFileSync(path.join(root, 'public/emergency-links.json'), 'utf8'));
} catch {
  fail('public/emergency-links.json is not valid JSON');
}
for (const key of ['videoUrl', 'mp4DownloadUrl']) {
  if (typeof emergencyConfig[key] !== 'string') fail(`emergency-links.json field "${key}" must be a string`);
}

const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
const bootstrap = fs.readFileSync(path.join(root, 'scripts/bootstrap-members.mjs'), 'utf8');
const initialSchema = fs.readFileSync(path.join(root, 'supabase/migrations/202611200001_initial_schema.sql'), 'utf8');
const rosterMigration = fs.readFileSync(path.join(root, 'supabase/migrations/202611290001_seven_member_roster_remove_saheb.sql'), 'utf8');
const sixMemberMigration = fs.readFileSync(path.join(root, 'supabase/migrations/202611300001_six_member_roster_remove_khushi.sql'), 'utf8');
const memberApiSource = fs.readFileSync(path.join(root, 'supabase/functions/member-api/index.ts'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const expectedMembers = [
  { code: '01', name: 'Aman Alam', email: 'aman@physicsdigitalhub.test', role: 'admin' },
  { code: '02', name: 'Abhirup Baru', email: 'abhirup@physicsdigitalhub.test', role: 'member' },
  { code: '03', name: 'Anik Ghosh', email: 'anik@physicsdigitalhub.test', role: 'member' },
  { code: '04', name: 'Sandipan Mukherjee', email: 'sandipan@physicsdigitalhub.test', role: 'member' },
  { code: '05', name: 'Ananya Gope', email: 'ananya@physicsdigitalhub.test', role: 'member' },
  { code: '06', name: 'Neha Kumari', email: 'neha@physicsdigitalhub.test', role: 'member' },
];

function extractRoster(source, marker, endMarker, label) {
  const start = source.indexOf(marker);
  if (start < 0) fail(`${label} roster declaration is missing`);
  const end = source.indexOf(endMarker, start);
  if (end < 0) fail(`${label} roster declaration is unterminated`);
  return source.slice(start, end);
}

const frontendRoster = extractRoster(app, 'const MEMBERS: Member[] = [', '\n];', 'frontend');
const bootstrapRoster = extractRoster(bootstrap, 'const members = [', '\n];', 'bootstrap');

for (const [label, block, shape] of [
  ['frontend', frontendRoster, { codeKey: 'code', nameKey: 'name', emailKey: 'emailAlias' }],
  ['bootstrap', bootstrapRoster, { codeKey: 'member_code', nameKey: 'display_name', emailKey: 'email_alias' }],
]) {
  let previousIndex = -1;
  for (const member of expectedMembers) {
    const line = label === 'frontend'
      ? `{ code: '${member.code}', name: '${member.name}', emailAlias: '${member.email}', role: '${member.role}' }`
      : `{ member_code: '${member.code}', display_name: '${member.name}', email_alias: '${member.email}', role: '${member.role}' }`;
    const currentIndex = block.indexOf(line);
    if (currentIndex < 0) fail(`${label} roster is missing or has incorrect details for ${member.code} ${member.name}`);
    if (currentIndex <= previousIndex) fail(`${label} roster is not in the approved six-member order`);
    previousIndex = currentIndex;
  }
  const rosterLines = block.split('\n').filter((line) => /\{\s*(?:code|member_code):/.test(line));
  if (rosterLines.length !== 6) fail(`${label} roster must contain exactly six entries (found ${rosterLines.length})`);
}

if (!app.includes("const PROJECT_LEADER_NAME = 'Abhirup Baru'")) fail('Abhirup Baru Project Leader identity constant is missing');
if (!app.includes("const SPONSOR_NAME = 'Anik Ghosh'")) fail('Anik Ghosh Sponsor identity constant is missing');
if (!app.includes('function ProjectLeaderBadge()') || !styles.includes('.project-leader-badge')) fail('Project Leader badge component or styling is missing');
if (!app.includes('function SponsorBadge()') || !styles.includes('.sponsor-badge')) fail('Sponsor badge component or styling is missing');
if (!app.includes("role: 'member' }")) fail('Project Leader and Sponsor must remain normal members, not administrators');
for (const surface of [
  '<MemberName name={member.name}',
  '<MemberName name={member.display_name}/>',
  '<MemberName name={dashboard.profile.display_name}/>',
  '<MemberName name={selectedMember.name}/>',
  "'PROJECT LEADER' : ''",
  "'SPONSOR' : ''",
]) {
  if (!app.includes(surface)) fail(`Project Leader or Sponsor badge is not wired into the expected name/export surface: ${surface}`);
}
if (!app.includes('selectedMember && <MemberName name={selectedMember.name}/>')) fail('Selected-profile confirmation does not show the Project Leader / Sponsor badge');
if (!app.includes('isProjectLeader(dashboard.profile.display_name) && <> <ProjectLeaderBadge/>') || !app.includes('isSponsor(dashboard.profile.display_name) && <> <SponsorBadge/>')) fail('Dashboard welcome heading does not show the Project Leader or Sponsor badge');

// Protect manual-only visitor navigation across all presentation screens and the 5-second visual guidance clouds.
const controls3dSource = fs.readFileSync(path.join(root, 'src/components/WelcomeControls3D.tsx'), 'utf8');
const visitorJourneyChecks = [
  ['welcome-to-team manual navigation component', /<WelcomeTeamButton3D\b[^>]*onActivate=\{handleMeetTeamClick\}/],
  ['welcome manual-only transition guard', /resolveNextScreenOnAction\(current,\s*'manual-meet-team'\)/],
  ['team-to-video manual navigation component', /<WatchExplanationButton3D\b[^>]*onActivate=\{handleWatchExplanationClick\}/],
  ['team-to-video manual-only transition guard', /resolveNextScreenOnAction\(current,\s*'manual-watch-explanation'\)/],
  ['Screen 01 five-second visual-only guidance cloud scheduler', /createWelcomeGuidanceScheduler\([\s\S]*WELCOME_GUIDANCE_DELAY_MS/],
  ['Screen 02 completion-gated five-second visual-only guidance cloud scheduler', /shouldStartMembersGuidance\([\s\S]*sequenceComplete:\s*teamRevealState\.complete[\s\S]*createWelcomeGuidanceScheduler\([\s\S]*MEMBERS_GUIDANCE_DELAY_MS/],
  ['shared fluffy 3D guidance cloud across Screen 01 and Screen 02', /<FloatingCloudGuidance3D\b[^>]*screenVariant="welcome"[\s\S]*<FloatingCloudGuidance3D\b[^>]*screenVariant="members"/],
  ['staggered team reveals complete early enough to read', /animationDelay: `\$\{index \* 300\}ms`/],
];
const forbiddenAutoAdvancePatterns = [
  ['obsolete 4s/5s auto-advance timer', /screen === 'welcome' \? 4000|screen === 'members' \? 5000/],
  ['forbidden video ended screen switch', /\.on\(\s*['"]ended['"]/],
];
const missingJourneyFeatures = visitorJourneyChecks.filter(([, pattern]) => !pattern.test(app)).map(([label]) => label);
if (missingJourneyFeatures.length) fail(`visitor journey checks missing: ${missingJourneyFeatures.join(', ')}`);
if (
  !controls3dSource.includes('SolarNavigationButton3D') ||
  !controls3dSource.includes('MEET THE TEAM') ||
  !controls3dSource.includes('WATCH PROJECT EXPLANATION') ||
  !controls3dSource.includes('CLOUD_SILHOUETTE_SPEC')
) {
  fail('shared SolarNavigationButton3D or fluffy CLOUD_SILHOUETTE_SPEC is missing in WelcomeControls3D.tsx');
}
const forbiddenHits = forbiddenAutoAdvancePatterns.filter(([, pattern]) => pattern.test(app)).map(([label]) => label);
if (forbiddenHits.length) fail(`forbidden automatic screen transition detected: ${forbiddenHits.join(', ')}`);
if (!/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.credit-line\{opacity:1;transform:none/.test(styles)) {
  fail('reduced-motion styles must reveal all team names without staggered animation');
}

if (!app.includes('function SolarTrackerBlueprint()') || !styles.includes('.solar-tracker-blueprint')) fail('solar tracker artwork or its stylesheet class is missing');
if (!app.includes('ScrambleText text="BUILT BY"') || !app.includes('ScrambleText text="SIX."') || !app.includes('SIX MEMBERS. ONE VISION.')) fail('public team page is missing the Solar Signal Resolve heading and six-member label');
if (!app.includes('function ScrambleText(') || !app.includes('prefers-reduced-motion: reduce')) fail('Team Showcase text-scramble component or reduced-motion handling is missing');
if (!app.includes('function SolarParticleCanvas()') || !app.includes("window.addEventListener('pointerdown', burst") || !app.includes("window.addEventListener('click', keyboardActivation")) fail('Solar Spark particle interaction is missing pointer or keyboard activation support');
if (!styles.includes('.solar-particle-canvas') || !styles.includes('.team-solar-marquee') || !styles.includes('.credit-line:hover')) fail('Phase 3B solar particle, team marquee, or premium team-card styles are missing');
if (!app.includes('handleCardPointerMove') || !app.includes('perspective(900px)')) fail('pointer-responsive spotlight/3D card interaction is missing');
if (!app.includes('auth-feedback') || !app.includes('friendlyAuthenticationMessage')) fail('friendly inline authentication feedback is missing');
const supabaseClient = fs.readFileSync(path.join(root, 'src/lib/supabase.ts'), 'utf8');
if (!supabaseClient.includes('context.clone().json()') || !supabaseClient.includes('safeFunctionError')) fail('Supabase Edge Function response bodies are not parsed for friendly errors');
const gateFunction = fs.readFileSync(path.join(root, 'supabase/functions/verify-shared-gate/index.ts'), 'utf8');
if (!gateFunction.includes("enforceLimit(admin, request, 'shared-gate', 20, 60)")) fail('latest live shared-gate rate-limit setting 20/60 was not preserved');
if (!app.includes('Six individual accounts') || !app.includes('All six members can delete them.')) fail('member counts in dashboard copy are not updated');
if (!app.includes('DUAL AXIS SOLAR TRACKER') || !app.includes('Dual Axis Solar Tracker project video') || !app.includes('FOLLOW THE SUN.') || !app.includes('ACROSS TWO AXES.')) fail('public project identity/video title is incomplete');
const videoStageSource = fs.readFileSync(path.join(root, 'src/components/ProjectVideoStage.tsx'), 'utf8');
if (!app.includes('<ProjectVideoStage') || !videoStageSource.includes('COMING SOON') || !videoStageSource.includes('The project explanation video will appear here soon.')) {
  fail('Screen 03 provider-independent ProjectVideoStage or empty state is incomplete');
}
const videoManagerSource = fs.readFileSync(path.join(root, 'src/components/admin/ProjectVideoManager.tsx'), 'utf8');
if (
  app.includes('Video & updates') ||
  app.includes('saveSettings') ||
  app.includes('settingsDraft') ||
  app.includes("id: 'video'")
) {
  fail('Old Video & Updates tab or state remnants still exist in App.tsx');
}
if (
  !app.includes('ProjectVideoManager') ||
  !app.includes('canAccessProjectVideoManager') ||
  !videoManagerSource.includes('LOCAL PREVIEW — NOT UPLOADED') ||
  !videoManagerSource.includes('PROJECT VIDEO MANAGER')
) {
  fail('New admin-only ProjectVideoManager integration is incomplete');
}

// Anti-Vimeo guardrails across frontend, public config, Edge Functions, dependencies, and env template.
if (packageJson.dependencies?.['@vimeo/player'] || packageJson.devDependencies?.['@vimeo/player']) {
  fail('@vimeo/player must not be listed in package.json');
}
const envExample = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
if (/VITE_VIMEO_VIDEO_ID|VITE_VIMEO_VIDEO_HASH/i.test(envExample)) {
  fail('VITE_VIMEO_VIDEO_ID or VITE_VIMEO_VIDEO_HASH must not remain in .env.example');
}
function collectFilesRecursive(dir, ignoreDirs = new Set()) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!ignoreDirs.has(path.relative(root, fullPath))) {
        results.push(...collectFilesRecursive(fullPath, ignoreDirs));
      }
    } else {
      results.push(fullPath);
    }
  }
  return results;
}
const antiVimeoPaths = [
  ...collectFilesRecursive(path.join(root, 'src')),
  ...collectFilesRecursive(path.join(root, 'public'), new Set(['public/assets/aistudio'])),
  ...collectFilesRecursive(path.join(root, 'supabase/functions')),
  path.join(root, 'package.json'),
  path.join(root, '.env.example'),
];
for (const filePath of antiVimeoPaths) {
  const text = fs.readFileSync(filePath, 'utf8');
  if (/vimeo/i.test(text)) {
    fail(`Vimeo reference detected in ${path.relative(root, filePath)}`);
  }
}

const allowedSevenCodes = "member_code in ('01','02','03','04','05','06','07')";
if (!rosterMigration.includes('saheb@physicsdigitalhub.test') || !rosterMigration.includes('drop constraint if exists profiles_member_code_check') || !rosterMigration.includes('MIG-')) {
  fail('seven-member migration does not remove Saheb Mukherjee or handle code remapping safely');
}
if (!rosterMigration.includes(allowedSevenCodes)) fail('seven-member migration does not finish with the seven-code constraint');

const allowedSixCodes = "member_code in ('01','02','03','04','05','06')";
if (!sixMemberMigration.includes('khushi@physicsdigitalhub.test') || !sixMemberMigration.includes('drop constraint if exists profiles_member_code_check') || !sixMemberMigration.includes('MIG-')) {
  fail('six-member migration does not remove Khushi Rawani or handle code constraint safely');
}
if (!sixMemberMigration.includes(allowedSixCodes)) fail('six-member migration does not finish with the six-code constraint');
if (
  !memberApiSource.includes('saheb@physicsdigitalhub.test') ||
  !memberApiSource.includes('khushi@physicsdigitalhub.test') ||
  !memberApiSource.includes('Saheb Mukherjee') ||
  !memberApiSource.includes('Khushi Rawani')
) {
  fail('member-api Edge Function must explicitly reject retired member accounts');
}
if (packageJson.version !== '1.4.1') fail('package version must be 1.4.1 for the Phase 4.1 checkpoint');

const phase4Migration = fs.readFileSync(path.join(root, 'supabase/migrations/202612010001_supabase_storage_project_videos.sql'), 'utf8');
const publicApiSource = fs.readFileSync(path.join(root, 'supabase/functions/public-api/index.ts'), 'utf8');
const videoStorageShared = fs.readFileSync(path.join(root, 'supabase/functions/_shared/videoStorage.ts'), 'utf8');
const videoSourceLib = fs.readFileSync(path.join(root, 'src/lib/videoSource.ts'), 'utf8');
const videoUploadLib = fs.readFileSync(path.join(root, 'src/lib/projectVideoUpload.ts'), 'utf8');
if (
  !phase4Migration.includes("'project-videos'") ||
  !phase4Migration.includes('47185920') ||
  !phase4Migration.includes("array['video/mp4']::text[]") ||
  !phase4Migration.includes('active_video_path') ||
  !phase4Migration.includes('video_upload_intents')
) {
  fail('Phase 4 Supabase Storage migration is missing required bucket or schema definitions');
}
if (
  !memberApiSource.includes("action === 'video_upload_init'") ||
  !memberApiSource.includes("action === 'video_upload_finalize'") ||
  !memberApiSource.includes("action === 'video_remove'") ||
  !videoStorageShared.includes('assertSoleVideoAdminProfile') ||
  !publicApiSource.includes('resolvePublicStorageVideoConfig')
) {
  fail('Phase 4 Supabase Storage Edge Function handlers or sole-admin enforcement are incomplete');
}
if (
  !videoStorageShared.includes('SIGNED_UPLOAD_URL_TTL_SECONDS = 7200') ||
  !videoStorageShared.includes('intent.expected_size_bytes') ||
  !videoStorageShared.includes('readLimitedHeaderBytesFromResponse') ||
  !videoStorageShared.includes('releaseIntentConsumption') ||
  !memberApiSource.includes("eq('active_video_path', record.expectedPreviousPath ?? '')") ||
  publicApiSource.includes('active_mp4_url') ||
  app.includes('initialDownloadUrl') ||
  app.includes('readEmergencyVideoConfig') ||
  !videoSourceLib.includes('sanitizeSupabaseStorageVideoUrl') ||
  !videoUploadLib.includes('normalizeMp4UploadFile') ||
  !videoUploadLib.includes('VIDEO_UPLOAD_TIMEOUT_MS')
) {
  fail('Phase 4.1 upload hardening, size/CAS guards, Android MIME normalization, or Storage-only guarantees are incomplete');
}

const identityFiles = [
  'src/App.tsx', 'src/styles.css', 'README.md', 'PROJECT_STATUS.md', 'index.html',
  'public/emergency.html', 'public/favicon.svg', 'package.json',
];
const retiredIdentity = /hydraulic|crane|pascal's law|powered by aman alam ai/i;
for (const file of identityFiles) {
  const content = fs.readFileSync(path.join(root, file), 'utf8');
  if (retiredIdentity.test(content)) fail(`superseded project identity remains in ${file}`);
}

const cinematicDirectorSource = fs.readFileSync(path.join(root, 'src/lib/memberCinematicDirector.ts'), 'utf8');
for (const concept of [
  'solar-tech-awakening',
  'golden-solar-crown',
  'orbital-emergence',
  'chrome-light-trail',
  'floating-platinum',
  'radiant-precision',
]) {
  if (!cinematicDirectorSource.includes(concept) || !styles.includes(concept)) {
    fail(`Reveal concept "${concept}" is missing from director or stylesheet`);
  }
}
if (cinematicDirectorSource.includes('particle-finale') || styles.includes('particle-finale')) {
  fail('Removed member reveal concept "particle-finale" must not remain in director or stylesheet');
}
if (!app.includes('createMemberCinematicDirector(') || !app.includes('MemberCinematicIntroStage')) {
  fail('Team Showcase sequential cinematic director or intro stage component is not wired in App.tsx');
}
const scrollDirectorSource = fs.readFileSync(path.join(root, 'src/lib/cinematicScrollDirector.ts'), 'utf8');
if (!scrollDirectorSource.includes('createCinematicScrollDirector') || !app.includes('createCinematicScrollDirector(')) {
  fail('CinematicScrollDirector is missing or not wired in App.tsx');
}
const amanComponentSource = fs.readFileSync(path.join(root, 'src/components/AmanArchitectReveal.tsx'), 'utf8');
if (
  !amanComponentSource.includes('AmanArchitectStage') ||
  !app.includes('AmanOuterChassis') ||
  !styles.includes('aman-side-clamp')
) {
  fail('Aman Architect of Light reveal is missing or not wired');
}

console.log(`Project verification passed: ${requiredFiles.length} required files, exact six-member order/codes, Project Leader and Sponsor badges, solar identity, Phase 3B particle and scramble effects, six-member sequential cinematic director and auto-follow scroll director, Aman Architect reveal, friendly authentication feedback, 20/60 shared-gate limit, responsive/reduced-motion styles, database upgrade path, QR navigation, emergency configuration, and secret-file checks.`);
console.log('Note: this check does not replace TypeScript compilation, Supabase migration execution, secure account provisioning, Edge Function deployment, or live service tests.');
