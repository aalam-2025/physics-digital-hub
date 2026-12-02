import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AUTO_SCREEN_ADVANCE_ENABLED,
  MEMBERS_GUIDANCE_DELAY_MS,
  WELCOME_GUIDANCE_DELAY_MS,
  computeGuidancePlacement,
  computeMembersGuidancePlacement,
  createWelcomeGuidanceScheduler,
  detectGuidanceInputMode,
  getCompactCloudTargetWidth,
  getGuidanceMessage,
  getMembersGuidanceMessage,
  getWelcomeGuidanceMessage,
  rectsIntersect,
  resolveNextScreenOnAction,
  shouldStartMembersGuidance,
  type LayoutRect,
  type TimerAdapter,
} from '../src/lib/welcomeGuidance.ts';
import {
  createMemberCinematicDirector,
  MEMBER_CINEMATIC_SEQUENCE,
} from '../src/lib/memberCinematicDirector.ts';
import { CLOUD_SILHOUETTE_SPEC } from '../src/components/WelcomeControls3D.tsx';

function createFakeTimerHarness() {
  let nextHandle = 1;
  let nowMs = 0;
  const tasks = new Map<number, { callback: () => void; ms: number; fireAt: number; cleared: boolean }>();

  const timers: TimerAdapter = {
    setTimeoutFn(callback, ms) {
      const id = nextHandle++;
      tasks.set(id, { callback, ms, fireAt: nowMs + ms, cleared: false });
      return id;
    },
    clearTimeoutFn(handle) {
      const entry = tasks.get(handle);
      if (entry) entry.cleared = true;
    },
  };

  const activeTasks = () => Array.from(tasks.entries()).filter(([, task]) => !task.cleared);
  const activeCount = () => activeTasks().length;
  const flushNext = () => {
    let earliest: [number, { callback: () => void; ms: number; fireAt: number; cleared: boolean }] | null = null;
    for (const entry of activeTasks()) {
      if (!earliest || entry[1].fireAt < earliest[1].fireAt) {
        earliest = entry;
      }
    }
    if (!earliest) return null;
    const [id, task] = earliest;
    task.cleared = true;
    tasks.delete(id);
    nowMs = Math.max(nowMs, task.fireAt);
    task.callback();
    return task.ms;
  };

  return { timers, tasks, activeCount, flushNext, getNow: () => nowMs };
}

function rect(left: number, top: number, width: number, height: number): LayoutRect {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

test('Screen 01 Welcome guidance cloud appears strictly after 5,000 ms delay', () => {
  assert.equal(WELCOME_GUIDANCE_DELAY_MS, 5000);
  const harness = createFakeTimerHarness();
  const reveals: boolean[] = [];
  const scheduler = createWelcomeGuidanceScheduler((visible) => reveals.push(visible), WELCOME_GUIDANCE_DELAY_MS, harness.timers);

  assert.deepEqual(scheduler.getState(), { visible: false, dismissed: false, pending: false });
  assert.equal(scheduler.start(), true);
  assert.equal(harness.activeCount(), 1);
  assert.deepEqual(scheduler.getState(), { visible: false, dismissed: false, pending: true });
  assert.deepEqual(reveals, []);

  const firedDelay = harness.flushNext();
  assert.equal(firedDelay, 5000);
  assert.deepEqual(reveals, [true]);
  assert.deepEqual(scheduler.getState(), { visible: true, dismissed: false, pending: false });
});

test('Screen 02 guidance cloud starts its 5,000 ms delay strictly after all 8 member reveals finish (no premature appearance)', () => {
  assert.equal(MEMBERS_GUIDANCE_DELAY_MS, 5000);
  const harness = createFakeTimerHarness();
  const reveals: boolean[] = [];
  let sequenceCompleteAtMs = -1;
  let cloudRevealedAtMs = -1;

  const membersScheduler = createWelcomeGuidanceScheduler(
    (visible) => {
      reveals.push(visible);
      if (visible) cloudRevealedAtMs = harness.getNow();
    },
    MEMBERS_GUIDANCE_DELAY_MS,
    harness.timers,
  );

  let latestComplete = false;
  const director = createMemberCinematicDirector(
    (snapshot) => {
      latestComplete = snapshot.complete;
      // Cloud timer must NEVER start before director reports complete === true
      if (
        shouldStartMembersGuidance({
          view: 'public',
          screen: 'members',
          sequenceComplete: snapshot.complete,
          dismissed: false,
        })
      ) {
        sequenceCompleteAtMs = harness.getNow();
        membersScheduler.start();
      }
    },
    MEMBER_CINEMATIC_SEQUENCE,
    harness.timers,
    harness.getNow,
  );

  assert.equal(
    shouldStartMembersGuidance({ view: 'public', screen: 'members', sequenceComplete: false, dismissed: false }),
    false,
  );
  assert.equal(
    shouldStartMembersGuidance({ view: 'dashboard', screen: 'members', sequenceComplete: true, dismissed: false }),
    false,
  );
  assert.equal(
    shouldStartMembersGuidance({ view: 'public', screen: 'welcome', sequenceComplete: true, dismissed: false }),
    false,
  );

  director.start();

  // Flush all steps/tags while sequence is still running — cloud must remain hidden and unscheduled!
  while (!latestComplete) {
    assert.deepEqual(reveals, []);
    assert.deepEqual(membersScheduler.getState(), { visible: false, dismissed: false, pending: false });
    const stepMs = harness.flushNext();
    assert.notEqual(stepMs, null);
  }

  // Immediately upon 08 Khushi Rawani finishing, sequence is complete, cloud is NOT visible yet, and 5,000 ms timer is pending
  assert.ok(sequenceCompleteAtMs > 0);
  assert.deepEqual(reveals, []);
  assert.deepEqual(membersScheduler.getState(), { visible: false, dismissed: false, pending: true });

  // Fire the 5,000 ms post-completion delay
  const cloudDelay = harness.flushNext();
  assert.equal(cloudDelay, MEMBERS_GUIDANCE_DELAY_MS);
  assert.deepEqual(reveals, [true]);
  assert.equal(cloudRevealedAtMs - sequenceCompleteAtMs, 5000);
  assert.equal(harness.activeCount(), 0);
});

test('guidance timer cancels cleanly on manual navigation or unmount cleanup', () => {
  const harness = createFakeTimerHarness();
  const reveals: boolean[] = [];
  const scheduler = createWelcomeGuidanceScheduler((visible) => reveals.push(visible), 5000, harness.timers);

  scheduler.start();
  assert.equal(harness.activeCount(), 1);
  scheduler.cleanup();
  assert.equal(harness.activeCount(), 0);
  assert.equal(harness.flushNext(), null);
  assert.deepEqual(reveals, []);

  // Re-entering starts fresh cleanly, and manual dismiss cancels pending reveal
  const freshScheduler = createWelcomeGuidanceScheduler((visible) => reveals.push(visible), 5000, harness.timers);
  freshScheduler.start();
  assert.equal(harness.activeCount(), 1);
  freshScheduler.dismiss();
  assert.equal(harness.activeCount(), 0);
  assert.equal(freshScheduler.getState().dismissed, true);
  assert.equal(harness.flushNext(), null);
  assert.deepEqual(reveals, []);
});

test('automatic screen switching is disabled across Welcome, Team Showcase, and Video screens', () => {
  assert.equal(AUTO_SCREEN_ADVANCE_ENABLED, false);
  assert.equal(resolveNextScreenOnAction('welcome', 'timer-elapsed'), 'welcome');
  assert.equal(resolveNextScreenOnAction('members', 'timer-elapsed'), 'members');
  assert.equal(resolveNextScreenOnAction('video', 'timer-elapsed'), 'video');
  assert.equal(resolveNextScreenOnAction('video', 'video-ended'), 'video');
});

test('manual navigation transitions preserve strict user-initiated destinations', () => {
  assert.equal(resolveNextScreenOnAction('welcome', 'manual-meet-team'), 'members');
  assert.equal(resolveNextScreenOnAction('members', 'manual-watch-explanation'), 'video');
  assert.equal(resolveNextScreenOnAction('video', 'manual-meet-team'), 'video');
  assert.equal(resolveNextScreenOnAction('welcome', 'manual-watch-explanation'), 'welcome');
});

test('desktop Click and mobile/touch Tap guidance messages match exact specification on both screens', () => {
  assert.equal(detectGuidanceInputMode(false, 1440), 'desktop');
  assert.equal(detectGuidanceInputMode(true, 1440), 'touch');
  assert.equal(detectGuidanceInputMode(false, 390), 'touch');
  assert.equal(detectGuidanceInputMode(false, 768), 'desktop');

  assert.equal(
    getWelcomeGuidanceMessage('desktop'),
    'Ready to explore? Click MEET THE TEAM to continue!',
  );
  assert.equal(
    getWelcomeGuidanceMessage('touch'),
    'Ready to explore? Tap MEET THE TEAM to continue!',
  );
  assert.equal(
    getMembersGuidanceMessage('desktop'),
    'Want to explore our project? Click WATCH PROJECT EXPLANATION to continue!',
  );
  assert.equal(
    getMembersGuidanceMessage('touch'),
    'Want to explore our project? Tap WATCH PROJECT EXPLANATION to continue!',
  );
  assert.equal(getGuidanceMessage('welcome', 'desktop'), getWelcomeGuidanceMessage('desktop'));
  assert.equal(getGuidanceMessage('members', 'touch'), getMembersGuidanceMessage('touch'));
});

test('activating navigation button dismisses visible guidance permanently for that visit', () => {
  const harness = createFakeTimerHarness();
  const reveals: boolean[] = [];
  const scheduler = createWelcomeGuidanceScheduler((visible) => reveals.push(visible), 5000, harness.timers);

  scheduler.start();
  harness.flushNext();
  assert.deepEqual(reveals, [true]);

  scheduler.dismiss();
  assert.deepEqual(reveals, [true, false]);
  assert.deepEqual(scheduler.getState(), { visible: false, dismissed: true, pending: false });
  assert.equal(scheduler.start(), false);
  assert.equal(harness.activeCount(), 0);
});

test('repeated start calls cannot schedule duplicate guidance timers or duplicate cloud reveals', () => {
  const harness = createFakeTimerHarness();
  const reveals: boolean[] = [];
  const scheduler = createWelcomeGuidanceScheduler((visible) => reveals.push(visible), 5000, harness.timers);

  assert.equal(scheduler.start(), true);
  assert.equal(scheduler.start(), false);
  assert.equal(scheduler.start(), false);
  assert.equal(harness.activeCount(), 1);
  harness.flushNext();
  assert.equal(scheduler.start(), false);
  assert.deepEqual(reveals, [true]);
});

test('responsive compact sizing & placement avoids overlapping 3D Solar Tracker on Screen 01 and cards/tags/footer on Screen 02', () => {
  assert.ok(getCompactCloudTargetWidth(1440) >= 190 && getCompactCloudTargetWidth(1440) <= 220);
  assert.ok(getCompactCloudTargetWidth(768) >= 170 && getCompactCloudTargetWidth(768) <= 190);
  assert.ok(getCompactCloudTargetWidth(390) >= 150 && getCompactCloudTargetWidth(390) <= 175);
  assert.ok(getCompactCloudTargetWidth(360) >= 140 && getCompactCloudTargetWidth(360) <= 160);

  const desktop = computeGuidancePlacement({
    viewportWidth: 1440,
    viewportHeight: 900,
    copyRect: rect(72, 180, 620, 480),
    buttonRect: rect(72, 560, 204, 50),
    artRect: rect(720, 140, 640, 520),
    footerRect: rect(72, 850, 1296, 20),
  });
  assert.equal(desktop.placement, 'right');
  assert.ok(desktop.maxWidth >= 190 && desktop.maxWidth <= 220);

  const tablet = computeGuidancePlacement({
    viewportWidth: 768,
    viewportHeight: 1024,
    copyRect: rect(38, 170, 331, 480),
    buttonRect: rect(38, 560, 204, 50),
    artRect: rect(399, 200, 331, 440),
    footerRect: rect(38, 980, 692, 20),
  });
  assert.equal(tablet.placement, 'below');
  assert.ok(tablet.maxWidth >= 170 && tablet.maxWidth <= 190);

  const mobile = computeGuidancePlacement({
    viewportWidth: 390,
    viewportHeight: 844,
    copyRect: rect(18, 80, 354, 340),
    buttonRect: rect(18, 350, 198, 46),
    artRect: rect(18, 440, 354, 275),
    footerRect: rect(18, 790, 354, 20),
  });
  assert.equal(mobile.placement, 'below');
  assert.equal(mobile.compact, true);
  assert.ok(mobile.maxWidth >= 150 && mobile.maxWidth <= 175);

  const narrowMobile = computeGuidancePlacement({
    viewportWidth: 360,
    viewportHeight: 780,
    copyRect: rect(14, 70, 332, 320),
    buttonRect: rect(14, 330, 198, 46),
    artRect: rect(14, 410, 332, 224),
    footerRect: rect(14, 740, 332, 20),
  });
  assert.equal(narrowMobile.placement, 'below');
  assert.equal(narrowMobile.compact, true);
  assert.ok(narrowMobile.maxWidth >= 140 && narrowMobile.maxWidth <= 160);

  // Screen 02 desktop placement beside centered WATCH PROJECT EXPLANATION button
  const membersDesktop = computeMembersGuidancePlacement({
    viewportWidth: 1440,
    viewportHeight: 900,
    stageRect: rect(72, 30, 1296, 840),
    buttonRect: rect(560, 690, 320, 50),
    cardsRect: rect(160, 240, 1120, 310),
    footerRect: rect(72, 850, 1296, 20),
  });
  assert.equal(membersDesktop.placement, 'right');
  assert.ok(membersDesktop.maxWidth >= 190 && membersDesktop.maxWidth <= 220);

  // Screen 02 tablet (768), mobile (390), and narrow mobile (360) stack cleanly below CTA
  for (const [width, minW, maxW] of [
    [768, 170, 190],
    [390, 150, 175],
    [360, 140, 160],
  ] as const) {
    const membersNarrow = computeMembersGuidancePlacement({
      viewportWidth: width,
      viewportHeight: 844,
      stageRect: rect(18, 20, width - 36, 780),
      buttonRect: rect(36, 600, Math.min(310, width - 72), 46),
      cardsRect: rect(18, 180, width - 36, 360),
      footerRect: rect(18, 790, width - 36, 20),
    });
    assert.equal(membersNarrow.placement, 'below');
    assert.ok(membersNarrow.maxWidth >= minW && membersNarrow.maxWidth <= maxW);
  }

  assert.equal(rectsIntersect(rect(72, 550, 214, 114), rect(720, 140, 640, 520), 12), false);
  assert.equal(rectsIntersect(rect(18, 410, 170, 90), rect(18, 540, 354, 275), 12), false);
});

test('genuine fluffy multi-lobe cumulus cloud silhouette and shared button/cloud components stay wired cleanly', () => {
  assert.equal(CLOUD_SILHOUETTE_SPEC.lobeCount, 6);
  const cubicSegments = CLOUD_SILHOUETTE_SPEC.outerPath.match(/\bC\b/g) ?? [];
  assert.ok(cubicSegments.length >= 9, 'expected continuous multi-lobe cubic cumulus curve path');
  assert.ok(CLOUD_SILHOUETTE_SPEC.rimHighlightPaths.leftDome.length > 0);
  assert.ok(CLOUD_SILHOUETTE_SPEC.rimHighlightPaths.crownDome.length > 0);
  assert.ok(CLOUD_SILHOUETTE_SPEC.rimHighlightPaths.solarCrest.length > 0);

  const controlsSource = fs.readFileSync(path.join(process.cwd(), 'src/components/WelcomeControls3D.tsx'), 'utf8');
  const appSource = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8');
  const cssSource = fs.readFileSync(path.join(process.cwd(), 'src/styles.css'), 'utf8');

  // Shared 3D button component powers both Screen 01 & Screen 02 buttons cleanly
  assert.ok(controlsSource.includes('export function SolarNavigationButton3D('));
  assert.ok(controlsSource.includes('export function WelcomeTeamButton3D('));
  assert.ok(controlsSource.includes('export function WatchExplanationButton3D('));
  assert.equal(controlsSource.match(/className=\{`intro-continue solar-nav-3d-btn/g)?.length, 1);

  // Shared fluffy 3D cloud component renders on both Screen 01 & Screen 02; old rounded-rect box class removed
  assert.ok(controlsSource.includes('export function FloatingCloudGuidance3D('));
  assert.equal(controlsSource.includes('guidance-cloud-glass'), false);
  assert.equal(cssSource.includes('.guidance-cloud-glass'), false);
  assert.ok(appSource.includes('<FloatingCloudGuidance3D\n                screenVariant="welcome"') || appSource.includes('screenVariant="welcome"'));
  assert.ok(appSource.includes('screenVariant="members"'));

  // Reduced-motion preserves 5s timing while rendering static non-floating clouds & static 3D buttons
  assert.ok(cssSource.includes('.cloud-guidance-float'));
  assert.match(cssSource, /@media\(prefers-reduced-motion:reduce\)[\s\S]*?\.cloud-guidance-float[\s\S]*?animation:none!important/);
  assert.match(cssSource, /@media\(prefers-reduced-motion:reduce\)[\s\S]*?\.solar-nav-3d-btn[\s\S]*?transform:none!important/);
});

