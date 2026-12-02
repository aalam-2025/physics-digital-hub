export const WELCOME_GUIDANCE_DELAY_MS = 5000;
export const MEMBERS_GUIDANCE_DELAY_MS = 5000;
export const AUTO_SCREEN_ADVANCE_ENABLED = false;

export type PublicScreen = 'welcome' | 'members' | 'video';
export type GuidanceScreenVariant = 'welcome' | 'members';
export type GuidanceInputMode = 'desktop' | 'touch';
export type GuidancePlacement = 'right' | 'below';

export interface LayoutRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface GuidanceLayoutInput {
  viewportWidth: number;
  viewportHeight: number;
  copyRect: LayoutRect;
  buttonRect: LayoutRect;
  artRect: LayoutRect | null;
  footerRect: LayoutRect | null;
}

export interface MembersGuidanceLayoutInput {
  viewportWidth: number;
  viewportHeight: number;
  stageRect: LayoutRect;
  buttonRect: LayoutRect;
  cardsRect: LayoutRect | null;
  footerRect: LayoutRect | null;
}

export interface GuidancePlacementResult {
  placement: GuidancePlacement;
  maxWidth: number;
  compact: boolean;
}

export interface GuidanceSchedulerState {
  visible: boolean;
  dismissed: boolean;
  pending: boolean;
}

export interface GuidanceScheduler {
  start: () => boolean;
  dismiss: () => void;
  cleanup: () => void;
  getState: () => GuidanceSchedulerState;
}

export interface TimerAdapter {
  setTimeoutFn: (callback: () => void, ms: number) => number;
  clearTimeoutFn: (handle: number) => void;
}

const DEFAULT_TIMER_ADAPTER: TimerAdapter = {
  setTimeoutFn: (callback, ms) => window.setTimeout(callback, ms),
  clearTimeoutFn: (handle) => window.clearTimeout(handle),
};

export function getWelcomeGuidanceMessage(inputMode: GuidanceInputMode): string {
  return inputMode === 'touch'
    ? 'Ready to explore? Tap MEET THE TEAM to continue!'
    : 'Ready to explore? Click MEET THE TEAM to continue!';
}

export function getMembersGuidanceMessage(inputMode: GuidanceInputMode): string {
  return inputMode === 'touch'
    ? 'Want to explore our project? Tap WATCH PROJECT EXPLANATION to continue!'
    : 'Want to explore our project? Click WATCH PROJECT EXPLANATION to continue!';
}

export function getGuidanceMessage(
  screenVariant: GuidanceScreenVariant,
  inputMode: GuidanceInputMode,
): string {
  return screenVariant === 'members'
    ? getMembersGuidanceMessage(inputMode)
    : getWelcomeGuidanceMessage(inputMode);
}

export function detectGuidanceInputMode(
  hasCoarsePointer: boolean,
  viewportWidth: number,
): GuidanceInputMode {
  return hasCoarsePointer || viewportWidth <= 760 ? 'touch' : 'desktop';
}

export function shouldStartMembersGuidance(params: {
  view: 'public' | 'dashboard';
  screen: PublicScreen;
  sequenceComplete: boolean;
  dismissed: boolean;
}): boolean {
  return (
    params.view === 'public' &&
    params.screen === 'members' &&
    params.sequenceComplete &&
    !params.dismissed
  );
}

/**
 * Pure presentation transition guard: automatic screen switching is permanently
 * disabled so visitors advance exclusively via manual controls.
 */
export function resolveNextScreenOnAction(
  current: PublicScreen,
  action: 'manual-meet-team' | 'manual-watch-explanation' | 'timer-elapsed' | 'video-ended',
): PublicScreen {
  if (action === 'manual-meet-team' && current === 'welcome') {
    return 'members';
  }
  if (action === 'manual-watch-explanation' && current === 'members') {
    return 'video';
  }
  return current;
}

/**
 * Checks whether two bounding boxes overlap within an optional safety margin.
 */
export function rectsIntersect(a: LayoutRect, b: LayoutRect, marginPx = 4): boolean {
  return (
    a.left < b.right + marginPx &&
    a.right > b.left - marginPx &&
    a.top < b.bottom + marginPx &&
    a.bottom > b.top - marginPx
  );
}

/**
 * Returns the compact target width (px) for the fluffy guidance cloud across
 * desktop, tablet, mobile, and narrow mobile breakpoints while maintaining
 * crisp multi-line text legibility.
 */
export function getCompactCloudTargetWidth(viewportWidth: number): number {
  if (viewportWidth >= 980) return 214;
  if (viewportWidth >= 640) return 186;
  if (viewportWidth >= 381) return 170;
  return 158;
}

/**
 * Computes responsive, overlap-free guidance cloud placement on Screen 01 using
 * real element measurements so the fluffy cloud never encroaches on the
 * 3D Solar Tracker, Sun, heading, button, or bottom stage bar.
 */
export function computeGuidancePlacement(input: GuidanceLayoutInput): GuidancePlacementResult {
  const gapPx = 18;
  const artSafetyGap = 24;
  const artLeftBound = input.artRect ? input.artRect.left - artSafetyGap : input.viewportWidth - 24;
  const rightUpperBound = Math.min(input.copyRect.right, artLeftBound);
  const availableRightWidth = rightUpperBound - (input.buttonRect.right + gapPx);
  const compact = input.viewportWidth <= 420 || input.viewportHeight <= 700;
  const targetWidth = getCompactCloudTargetWidth(input.viewportWidth);

  if (input.viewportWidth >= 980 && availableRightWidth >= 190) {
    return {
      placement: 'right',
      maxWidth: Math.min(targetWidth, Math.floor(availableRightWidth)),
      compact,
    };
  }

  const maxBelowWidth = Math.min(
    targetWidth,
    Math.max(148, Math.floor(input.copyRect.width)),
  );
  return {
    placement: 'below',
    maxWidth: maxBelowWidth,
    compact,
  };
}

/**
 * Computes responsive, overlap-free guidance cloud placement on Screen 02 around
 * WATCH PROJECT EXPLANATION so the centered button never shifts sideways and the
 * fluffy cloud never obscures any member card, designation tag, or footer.
 */
export function computeMembersGuidancePlacement(
  input: MembersGuidanceLayoutInput,
): GuidancePlacementResult {
  const gapPx = 20;
  const stageSafetyMargin = 16;
  const rightBoundary = Math.min(
    input.stageRect.right - stageSafetyMargin,
    input.viewportWidth - stageSafetyMargin,
  );
  const availableRightWidth = rightBoundary - (input.buttonRect.right + gapPx);
  const compact = input.viewportWidth <= 420 || input.viewportHeight <= 700;
  const targetWidth = getCompactCloudTargetWidth(input.viewportWidth);

  if (input.viewportWidth >= 1040 && availableRightWidth >= 190) {
    return {
      placement: 'right',
      maxWidth: Math.min(targetWidth, Math.floor(availableRightWidth)),
      compact,
    };
  }

  const maxBelowWidth = Math.min(
    targetWidth,
    Math.max(148, Math.floor(input.stageRect.width)),
  );
  return {
    placement: 'below',
    maxWidth: maxBelowWidth,
    compact,
  };
}

/**
 * Deterministic 5-second visual hint scheduler shared cleanly across Screen 01
 * and post-completion Screen 02. Guarantees no duplicate timers, immediate
 * cancellation on activation/unmount, and zero automatic screen transitions.
 */
export function createWelcomeGuidanceScheduler(
  onRevealChange: (visible: boolean) => void,
  delayMs = WELCOME_GUIDANCE_DELAY_MS,
  timers: TimerAdapter = DEFAULT_TIMER_ADAPTER,
): GuidanceScheduler {
  let timerId: number | null = null;
  let visible = false;
  let dismissed = false;

  const clearPendingTimer = () => {
    if (timerId !== null) {
      timers.clearTimeoutFn(timerId);
      timerId = null;
    }
  };

  return {
    start() {
      if (dismissed || visible || timerId !== null) {
        return false;
      }
      timerId = timers.setTimeoutFn(() => {
        timerId = null;
        if (dismissed) return;
        visible = true;
        onRevealChange(true);
      }, delayMs);
      return true;
    },
    dismiss() {
      clearPendingTimer();
      dismissed = true;
      if (visible) {
        visible = false;
        onRevealChange(false);
      }
    },
    cleanup() {
      clearPendingTimer();
    },
    getState() {
      return {
        visible,
        dismissed,
        pending: timerId !== null,
      };
    },
  };
}

