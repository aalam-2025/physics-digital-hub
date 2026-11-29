import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  computeGuidancePlacement,
  computeMembersGuidancePlacement,
  detectGuidanceInputMode,
  getGuidanceMessage,
  rectsIntersect,
  type GuidanceInputMode,
  type GuidancePlacementResult,
  type GuidanceScreenVariant,
  type LayoutRect,
} from '../lib/welcomeGuidance';

function toLayoutRect(rect: DOMRect): LayoutRect {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

/**
 * Genuine fluffy multi-lobe cumulus cloud silhouette (☁️) with smooth
 * cubic transitions across naturally varied domes and a softly billowing base.
 */
export const CLOUD_SILHOUETTE_SPEC = {
  viewBox: '0 0 360 156',
  lobeCount: 6,
  outerPath:
    'M 66 130 ' +
    'C 34 130 18 110 22 86 ' +
    'C 25 67 45 55 67 58 ' +
    'C 72 34 96 19 125 27 ' +
    'C 141 9 178 7 202 24 ' +
    'C 224 12 260 19 275 43 ' +
    'C 302 39 329 54 336 79 ' +
    'C 343 105 324 129 290 130 ' +
    'C 262 136 236 135 212 131 ' +
    'C 184 138 152 138 126 131 ' +
    'C 100 135 79 134 66 130 Z',
  rimHighlightPaths: {
    leftDome: 'M 74 52 C 81 36 100 26 122 30',
    crownDome: 'M 139 23 C 157 13 185 13 202 25',
    solarCrest: 'M 216 25 C 237 19 258 27 270 43',
  },
} as const;

export interface SolarNavigationButton3DProps {
  label: string;
  descriptionId: string;
  descriptionText: string;
  onActivate: () => void;
  disabled?: boolean;
  buttonRef?: React.RefObject<HTMLButtonElement | null>;
  extraClassName?: string;
  dataTestId?: string;
}

/**
 * Shared 7-layer metallic architectural 3D control used identically on Screen 01
 * ("MEET THE TEAM") and Screen 02 ("WATCH PROJECT EXPLANATION").
 */
export function SolarNavigationButton3D({
  label,
  descriptionId,
  descriptionText,
  onActivate,
  disabled = false,
  buttonRef,
  extraClassName = '',
  dataTestId,
}: SolarNavigationButton3DProps) {
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`intro-continue solar-nav-3d-btn ${extraClassName}`.trim()}
        disabled={disabled}
        aria-describedby={descriptionId}
        data-testid={dataTestId}
        onClick={onActivate}
      >
        <span className="meet-team-extrude" aria-hidden="true" />
        <span className="meet-team-rim" aria-hidden="true" />
        <span className="meet-team-surface" aria-hidden="true">
          <span className="meet-team-sheen" />
          <span className="meet-team-corners" />
        </span>
        <span className="meet-team-content">
          <svg
            className="meet-team-reticle"
            viewBox="0 0 18 18"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="9" cy="9" r="6.25" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.15" />
            <path d="M9 1.5V4.2M9 13.8V16.5M1.5 9H4.2M13.8 9H16.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            <circle cx="9" cy="9" r="2.1" fill="currentColor" />
          </svg>
          <span className="meet-team-label">{label}</span>
          <span className="meet-team-arrow" aria-hidden="true">
            <ArrowRight size={15} />
          </span>
        </span>
      </button>
      <span id={descriptionId} className="sr-only">
        {descriptionText}
      </span>
    </>
  );
}

export interface WelcomeTeamButton3DProps {
  onActivate: () => void;
  disabled?: boolean;
  buttonRef?: React.RefObject<HTMLButtonElement | null>;
}

export function WelcomeTeamButton3D({
  onActivate,
  disabled = false,
  buttonRef,
}: WelcomeTeamButton3DProps) {
  return (
    <SolarNavigationButton3D
      label="MEET THE TEAM"
      descriptionId="welcome-team-cta-desc"
      descriptionText="Team Showcase navigation. Manually advance to the eight-member team showcase and project explanation video."
      onActivate={onActivate}
      disabled={disabled}
      buttonRef={buttonRef}
      extraClassName="meet-team-3d-btn"
      dataTestId="welcome-meet-team-button"
    />
  );
}

export interface WatchExplanationButton3DProps {
  onActivate: () => void;
  disabled?: boolean;
  buttonRef?: React.RefObject<HTMLButtonElement | null>;
}

export function WatchExplanationButton3D({
  onActivate,
  disabled = false,
  buttonRef,
}: WatchExplanationButton3DProps) {
  return (
    <SolarNavigationButton3D
      label="WATCH PROJECT EXPLANATION"
      descriptionId="members-video-cta-desc"
      descriptionText="Project explanation navigation. Manually advance to the Dual Axis Solar Tracker project explanation video."
      onActivate={onActivate}
      disabled={disabled}
      buttonRef={buttonRef}
      extraClassName="members-continue"
      dataTestId="members-watch-explanation-button"
    />
  );
}

export interface FloatingCloudGuidance3DProps {
  screenVariant: GuidanceScreenVariant;
  visible: boolean;
  dismissed: boolean;
  ctaZoneRef: React.RefObject<HTMLDivElement | null>;
  buttonRef: React.RefObject<HTMLButtonElement | null>;
}

/**
 * Shared genuine fluffy 3D cumulus cloud guidance component used on both
 * Screen 01 (Welcome) and Screen 02 (Team Showcase), with layout-aware
 * collision prevention and accessible high-contrast typography.
 */
export function FloatingCloudGuidance3D({
  screenVariant,
  visible,
  dismissed,
  ctaZoneRef,
  buttonRef,
}: FloatingCloudGuidance3DProps) {
  const uid = useId().replace(/:/g, '');
  const cloudSlotRef = useRef<HTMLDivElement>(null);
  const cloudRef = useRef<HTMLDivElement>(null);

  const [inputMode, setInputMode] = useState<GuidanceInputMode>(() =>
    typeof window !== 'undefined'
      ? detectGuidanceInputMode(
          window.matchMedia('(pointer: coarse)').matches,
          window.innerWidth,
        )
      : 'desktop',
  );

  const [isPageHidden, setIsPageHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false,
  );

  const [layout, setLayout] = useState<GuidancePlacementResult>(() => {
    const initialWidth = typeof window !== 'undefined' ? window.innerWidth : 1440;
    const initialHeight = typeof window !== 'undefined' ? window.innerHeight : 900;
    const desktopThreshold = screenVariant === 'members' ? 1040 : 980;
    return {
      placement: initialWidth >= desktopThreshold ? 'right' : 'below',
      maxWidth: initialWidth >= desktopThreshold ? 336 : 334,
      compact: initialWidth <= 420 || initialHeight <= 700,
    };
  });

  const [safeOffset, setSafeOffset] = useState({ x: 0, y: 0 });
  const [rightAnchorLeftPx, setRightAnchorLeftPx] = useState<number | null>(null);

  useEffect(() => {
    const coarseMedia = window.matchMedia('(pointer: coarse)');
    const syncInputMode = () => {
      setInputMode(detectGuidanceInputMode(coarseMedia.matches, window.innerWidth));
    };
    const syncVisibility = () => {
      setIsPageHidden(document.visibilityState === 'hidden');
    };
    syncInputMode();
    syncVisibility();
    coarseMedia.addEventListener('change', syncInputMode);
    window.addEventListener('resize', syncInputMode, { passive: true });
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      coarseMedia.removeEventListener('change', syncInputMode);
      window.removeEventListener('resize', syncInputMode);
      document.removeEventListener('visibilitychange', syncVisibility);
    };
  }, []);

  useLayoutEffect(() => {
    const measureAndGuard = () => {
      const zone = ctaZoneRef.current;
      const btn = buttonRef.current;
      if (!zone || !btn) return;

      const buttonRect = toLayoutRect(btn.getBoundingClientRect());
      const zoneRect = toLayoutRect(zone.getBoundingClientRect());

      if (screenVariant === 'welcome') {
        const copyEl = zone.closest('.welcome-copy');
        const artEl = document.querySelector('.welcome-screen .welcome-art');
        const footerEl = document.querySelector('.welcome-screen .intro-bottom');
        const copyRect = copyEl ? toLayoutRect(copyEl.getBoundingClientRect()) : zoneRect;
        const artRect = artEl ? toLayoutRect(artEl.getBoundingClientRect()) : null;
        const footerRect = footerEl ? toLayoutRect(footerEl.getBoundingClientRect()) : null;

        const nextLayout = computeGuidancePlacement({
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          copyRect,
          buttonRect,
          artRect,
          footerRect,
        });

        setLayout((prev) =>
          prev.placement === nextLayout.placement &&
          prev.maxWidth === nextLayout.maxWidth &&
          prev.compact === nextLayout.compact
            ? prev
            : nextLayout,
        );
        setRightAnchorLeftPx(null);

        const cloudEl = cloudRef.current;
        if (visible && !dismissed && cloudEl) {
          const cloudRect = toLayoutRect(cloudEl.getBoundingClientRect());
          const protectedRects: LayoutRect[] = [buttonRect];
          if (artRect) protectedRects.push(artRect);
          const trackerEl = document.querySelector('.welcome-screen .solar-tracker-3d-stage');
          if (trackerEl) protectedRects.push(toLayoutRect(trackerEl.getBoundingClientRect()));
          if (footerRect) protectedRects.push(footerRect);

          let adjustX = 0;
          let adjustY = 0;

          if (nextLayout.placement === 'right') {
            for (const target of [artRect, trackerEl ? toLayoutRect(trackerEl.getBoundingClientRect()) : null]) {
              if (target && rectsIntersect(cloudRect, target, 12)) {
                const candidateX = Math.round(target.left - 16 - cloudRect.right);
                if (buttonRect.right + 12 <= cloudRect.left + candidateX) {
                  adjustX = Math.min(adjustX, candidateX);
                }
              }
            }
          }
          if (footerRect && rectsIntersect(cloudRect, footerRect, 8)) {
            adjustY = Math.round(footerRect.top - 10 - cloudRect.bottom);
          }
          if (cloudRect.left + adjustX < 8) {
            adjustX = Math.round(8 - cloudRect.left);
          }
          if (cloudRect.right + adjustX > window.innerWidth - 8) {
            adjustX = Math.round(window.innerWidth - 8 - cloudRect.right);
          }

          setSafeOffset((prev) =>
            prev.x === adjustX && prev.y === adjustY ? prev : { x: adjustX, y: adjustY },
          );
        } else {
          setSafeOffset((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
        }
        return;
      }

      // Screen 02 (Team Showcase) collision-guarded placement around centered WATCH PROJECT EXPLANATION
      const stageEl = zone.closest('.members-screen');
      const cardsEl = document.querySelector('.members-screen .credits-list');
      const footerEl = document.querySelector('.members-screen .intro-bottom');
      const taglineEl = document.querySelector('.members-screen .team-tagline');
      const stageRect = stageEl ? toLayoutRect(stageEl.getBoundingClientRect()) : zoneRect;
      const cardsRect = cardsEl ? toLayoutRect(cardsEl.getBoundingClientRect()) : null;
      const footerRect = footerEl ? toLayoutRect(footerEl.getBoundingClientRect()) : null;
      const taglineRect = taglineEl ? toLayoutRect(taglineEl.getBoundingClientRect()) : null;

      const nextLayout = computeMembersGuidancePlacement({
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        stageRect,
        buttonRect,
        cardsRect,
        footerRect,
      });

      setLayout((prev) =>
        prev.placement === nextLayout.placement &&
        prev.maxWidth === nextLayout.maxWidth &&
        prev.compact === nextLayout.compact
          ? prev
          : nextLayout,
      );

      if (nextLayout.placement === 'right') {
        const anchorLeft = Math.round(buttonRect.right - zoneRect.left + 22);
        setRightAnchorLeftPx((prev) => (prev === anchorLeft ? prev : anchorLeft));
      } else {
        setRightAnchorLeftPx((prev) => (prev === null ? prev : null));
      }

      const cloudEl = cloudRef.current;
      if (visible && !dismissed && cloudEl) {
        const cloudRect = toLayoutRect(cloudEl.getBoundingClientRect());
        let adjustX = 0;
        let adjustY = 0;

        if (cloudRect.right > window.innerWidth - 12) {
          adjustX = Math.round(window.innerWidth - 12 - cloudRect.right);
        }
        if (cloudRect.left + adjustX < 12) {
          adjustX = Math.round(12 - cloudRect.left);
        }
        if (nextLayout.placement === 'right' && rectsIntersect(cloudRect, buttonRect, 10)) {
          adjustX = Math.max(adjustX, Math.round(buttonRect.right + 16 - cloudRect.left));
        }

        const upperProtectedRects = [cardsRect, taglineRect].filter(
          (item): item is LayoutRect => Boolean(item),
        );
        for (const upperRect of upperProtectedRects) {
          if (rectsIntersect(cloudRect, upperRect, 8)) {
            adjustY = Math.max(adjustY, Math.round(upperRect.bottom + 10 - cloudRect.top));
          }
        }
        if (footerRect && rectsIntersect(cloudRect, footerRect, 8)) {
          adjustY = Math.min(adjustY, Math.round(footerRect.top - 10 - cloudRect.bottom));
        }

        setSafeOffset((prev) =>
          prev.x === adjustX && prev.y === adjustY ? prev : { x: adjustX, y: adjustY },
        );
      } else {
        setSafeOffset((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
      }
    };

    measureAndGuard();
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measureAndGuard) : null;
    if (ctaZoneRef.current) resizeObserver?.observe(ctaZoneRef.current);
    if (buttonRef.current) resizeObserver?.observe(buttonRef.current);
    if (screenVariant === 'welcome') {
      const artEl = document.querySelector('.welcome-screen .welcome-art');
      if (artEl) resizeObserver?.observe(artEl);
    } else {
      const cardsEl = document.querySelector('.members-screen .credits-list');
      if (cardsEl) resizeObserver?.observe(cardsEl);
    }
    window.addEventListener('resize', measureAndGuard, { passive: true });
    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('resize', measureAndGuard);
    };
  }, [ctaZoneRef, buttonRef, visible, dismissed, inputMode, screenVariant]);

  const message = getGuidanceMessage(screenVariant, inputMode);
  const leadText =
    screenVariant === 'members'
      ? 'Want to explore our project?'
      : 'Ready to explore?';
  const actionVerb = inputMode === 'touch' ? 'Tap' : 'Click';
  const ctaLabel =
    screenVariant === 'members' ? 'WATCH PROJECT EXPLANATION' : 'MEET THE TEAM';

  const slotStyle = {
    '--guidance-max-w': `${layout.maxWidth}px`,
    '--guidance-offset-x': `${safeOffset.x}px`,
    '--guidance-offset-y': `${safeOffset.y}px`,
    '--guidance-right-anchor': rightAnchorLeftPx !== null ? `${rightAnchorLeftPx}px` : undefined,
  } as CSSProperties;

  const isShown = visible && !dismissed;
  const bodyGradId = `cloud-body-${uid}`;
  const rearShadowId = `cloud-rear-${uid}`;
  const undersideShadeId = `cloud-under-${uid}`;
  const lobeLeftId = `cloud-lobe-l-${uid}`;
  const lobeCrownId = `cloud-lobe-c-${uid}`;
  const lobeRightId = `cloud-lobe-r-${uid}`;
  const centerCalmId = `cloud-center-${uid}`;
  const rimBlueId = `cloud-rim-blue-${uid}`;
  const rimGoldId = `cloud-rim-gold-${uid}`;
  const clipId = `cloud-clip-${uid}`;

  return (
    <div
      ref={cloudSlotRef}
      className={`guidance-cloud-slot welcome-guidance-slot is-${screenVariant} is-${layout.placement} ${layout.compact ? 'is-compact' : ''} ${isShown ? 'is-visible' : ''} ${isPageHidden ? 'is-animation-paused' : ''}`.trim()}
      style={slotStyle}
      data-screen-variant={screenVariant}
      data-placement={layout.placement}
      data-input-mode={inputMode}
    >
      {isShown && (
        <div
          ref={cloudRef}
          className={`cloud-guidance-3d welcome-guidance-cloud is-${screenVariant} is-${layout.placement}`}
          role="note"
          aria-label={message}
          data-testid={screenVariant === 'members' ? 'members-guidance-cloud' : 'welcome-guidance-cloud'}
          data-cloud-shape="cumulus-fluffy-3d"
          data-screen-variant={screenVariant}
          data-placement={layout.placement}
          data-input-mode={inputMode}
        >
          <div className="cloud-guidance-float guidance-cloud-float">
            <svg
              className="cloud-guidance-svg"
              viewBox={CLOUD_SILHOUETTE_SPEC.viewBox}
              fill="none"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <clipPath id={clipId}>
                  <path d={CLOUD_SILHOUETTE_SPEC.outerPath} />
                </clipPath>
                <linearGradient id={rearShadowId} x1="40" y1="24" x2="310" y2="146" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#9ed7ff" stopOpacity="0.28" />
                  <stop offset="55%" stopColor="#589ad6" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#091a32" stopOpacity="0.58" />
                </linearGradient>
                <linearGradient id={bodyGradId} x1="168" y1="12" x2="186" y2="138" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.985" />
                  <stop offset="46%" stopColor="#f3f8ff" stopOpacity="0.965" />
                  <stop offset="82%" stopColor="#e2effc" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#cbe0f5" stopOpacity="0.94" />
                </linearGradient>
                <radialGradient id={lobeLeftId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(102 48) rotate(12) scale(64 38)">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
                  <stop offset="58%" stopColor="#eef7ff" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#d9ebfb" stopOpacity="0" />
                </radialGradient>
                <radialGradient id={lobeCrownId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(168 34) rotate(-4) scale(76 42)">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
                  <stop offset="55%" stopColor="#f7fbff" stopOpacity="0.52" />
                  <stop offset="100%" stopColor="#e1f0ff" stopOpacity="0" />
                </radialGradient>
                <radialGradient id={lobeRightId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(254 50) rotate(15) scale(62 38)">
                  <stop offset="0%" stopColor="#fffaf0" stopOpacity="0.88" />
                  <stop offset="54%" stopColor="#eef5fc" stopOpacity="0.4" />
                  <stop offset="100%" stopColor="#dbeaf8" stopOpacity="0" />
                </radialGradient>
                <linearGradient id={undersideShadeId} x1="180" y1="98" x2="180" y2="140" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#b9d4ee" stopOpacity="0" />
                  <stop offset="55%" stopColor="#9abfe4" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#729fce" stopOpacity="0.44" />
                </linearGradient>
                <radialGradient id={centerCalmId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(180 86) scale(112 39)">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.92" />
                  <stop offset="72%" stopColor="#f6faff" stopOpacity="0.65" />
                  <stop offset="100%" stopColor="#eef6fe" stopOpacity="0" />
                </radialGradient>
                <linearGradient id={rimBlueId} x1="30" y1="24" x2="210" y2="96" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#9ce5ff" stopOpacity="0.85" />
                  <stop offset="55%" stopColor="#ffffff" stopOpacity="0.9" />
                  <stop offset="100%" stopColor="#8bd4ff" stopOpacity="0.45" />
                </linearGradient>
                <linearGradient id={rimGoldId} x1="196" y1="16" x2="322" y2="80" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#fff8e3" stopOpacity="0.82" />
                  <stop offset="52%" stopColor="#ffd995" stopOpacity="0.72" />
                  <stop offset="100%" stopColor="#bde6ff" stopOpacity="0.48" />
                </linearGradient>
              </defs>

              {/* Layer 1: Soft dimensional dark-navy & misty-blue atmospheric depth behind cloud */}
              <g transform="translate(0, 8)" opacity="0.72">
                <path d={CLOUD_SILHOUETTE_SPEC.outerPath} fill="#041020" fillOpacity="0.46" />
              </g>
              <g transform="translate(0, 4.5)">
                <path
                  d={CLOUD_SILHOUETTE_SPEC.outerPath}
                  fill={`url(#${rearShadowId})`}
                  stroke="#90d6ff"
                  strokeOpacity="0.22"
                  strokeWidth="7"
                  strokeLinejoin="round"
                />
              </g>

              {/* Layer 2: Luminous translucent Pearl White + Silver primary cumulus body */}
              <path
                d={CLOUD_SILHOUETTE_SPEC.outerPath}
                fill={`url(#${bodyGradId})`}
                stroke="rgba(230, 244, 255, 0.92)"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />

              {/* Layer 3-5: Clipped volumetric puff highlights, underside shading & calm text zone */}
              <g clipPath={`url(#${clipId})`}>
                <ellipse cx="102" cy="48" rx="64" ry="38" fill={`url(#${lobeLeftId})`} />
                <ellipse cx="168" cy="34" rx="76" ry="42" fill={`url(#${lobeCrownId})`} />
                <ellipse cx="254" cy="50" rx="62" ry="38" fill={`url(#${lobeRightId})`} />
                <rect x="16" y="96" width="328" height="46" fill={`url(#${undersideShadeId})`} />
                <ellipse cx="180" cy="86" rx="112" ry="39" fill={`url(#${centerCalmId})`} />
              </g>

              {/* Layer 6: Delicate misty electric-blue & subtle solar-gold sunlit lobe rims */}
              <path
                d={CLOUD_SILHOUETTE_SPEC.rimHighlightPaths.leftDome}
                stroke={`url(#${rimBlueId})`}
                strokeWidth="2.1"
                strokeLinecap="round"
              />
              <path
                d={CLOUD_SILHOUETTE_SPEC.rimHighlightPaths.crownDome}
                stroke="#ffffff"
                strokeOpacity="0.92"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                d={CLOUD_SILHOUETTE_SPEC.rimHighlightPaths.solarCrest}
                stroke={`url(#${rimGoldId})`}
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>

            {/* Layer 7: High-contrast dark-navy typography inside the calm central cloud body */}
            <div className="cloud-guidance-content">
              <p className="cloud-guidance-text guidance-cloud-text" data-action-verb={actionVerb}>
                <span className="cloud-line-lead">{leadText}</span>{' '}
                <span className="cloud-line-action">
                  {actionVerb} <strong className="cloud-cta-ref">{ctaLabel}</strong> to continue!
                </span>
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export interface WelcomeGuidanceCloudProps {
  visible: boolean;
  dismissed: boolean;
  ctaZoneRef: React.RefObject<HTMLDivElement | null>;
  buttonRef: React.RefObject<HTMLButtonElement | null>;
}

export function WelcomeGuidanceCloud(props: WelcomeGuidanceCloudProps) {
  return <FloatingCloudGuidance3D screenVariant="welcome" {...props} />;
}

export interface MembersGuidanceCloudProps {
  visible: boolean;
  dismissed: boolean;
  ctaZoneRef: React.RefObject<HTMLDivElement | null>;
  buttonRef: React.RefObject<HTMLButtonElement | null>;
}

export function MembersGuidanceCloud(props: MembersGuidanceCloudProps) {
  return <FloatingCloudGuidance3D screenVariant="members" {...props} />;
}

