import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  computeGuidancePlacement,
  computeMembersGuidancePlacement,
  detectGuidanceInputMode,
  getCompactCloudTargetWidth,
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
 * Compact genuine fluffy multi-lobe cumulus cloud silhouette (☁️) with smooth
 * cubic transitions across 6 rounded domes and a generous central text belly.
 */
export const CLOUD_SILHOUETTE_SPEC = {
  viewBox: '0 0 260 138',
  lobeCount: 6,
  outerPath:
    'M 48 119 ' +
    'C 21 119 10 100 14 77 ' +
    'C 17 56 34 43 54 46 ' +
    'C 57 24 80 14 105 22 ' +
    'C 118 8 148 8 164 22 ' +
    'C 183 12 212 20 220 43 ' +
    'C 240 42 252 60 248 85 ' +
    'C 245 107 228 120 202 120 ' +
    'C 181 126 158 125 138 121 ' +
    'C 116 127 92 127 72 121 ' +
    'C 58 124 52 121 48 119 Z',
  rimHighlightPaths: {
    leftDome: 'M 58 41 C 64 27 80 19 99 23',
    crownDome: 'M 114 18 C 128 11 149 11 163 20',
    solarCrest: 'M 174 21 C 191 16 208 23 216 38',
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
      maxWidth: getCompactCloudTargetWidth(initialWidth),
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
                <linearGradient id={rearShadowId} x1="28" y1="20" x2="232" y2="128" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#9ed7ff" stopOpacity="0.28" />
                  <stop offset="55%" stopColor="#589ad6" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="#091a32" stopOpacity="0.58" />
                </linearGradient>
                <linearGradient id={bodyGradId} x1="126" y1="10" x2="136" y2="125" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.985" />
                  <stop offset="46%" stopColor="#f3f8ff" stopOpacity="0.97" />
                  <stop offset="82%" stopColor="#e3effc" stopOpacity="0.955" />
                  <stop offset="100%" stopColor="#cce1f6" stopOpacity="0.94" />
                </linearGradient>
                <radialGradient id={lobeLeftId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(76 42) rotate(12) scale(46 32)">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
                  <stop offset="58%" stopColor="#eef7ff" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#d9ebfb" stopOpacity="0" />
                </radialGradient>
                <radialGradient id={lobeCrownId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(132 32) rotate(-4) scale(56 36)">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
                  <stop offset="55%" stopColor="#f7fbff" stopOpacity="0.52" />
                  <stop offset="100%" stopColor="#e1f0ff" stopOpacity="0" />
                </radialGradient>
                <radialGradient id={lobeRightId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(192 44) rotate(14) scale(44 31)">
                  <stop offset="0%" stopColor="#fffaf0" stopOpacity="0.88" />
                  <stop offset="54%" stopColor="#eef5fc" stopOpacity="0.4" />
                  <stop offset="100%" stopColor="#dbeaf8" stopOpacity="0" />
                </radialGradient>
                <linearGradient id={undersideShadeId} x1="130" y1="90" x2="130" y2="128" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#b9d4ee" stopOpacity="0" />
                  <stop offset="55%" stopColor="#9abfe4" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#729fce" stopOpacity="0.42" />
                </linearGradient>
                <radialGradient id={centerCalmId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(131 74) scale(86 35)">
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
                  <stop offset="74%" stopColor="#f6faff" stopOpacity="0.72" />
                  <stop offset="100%" stopColor="#eef6fe" stopOpacity="0" />
                </radialGradient>
                <linearGradient id={rimBlueId} x1="22" y1="20" x2="152" y2="82" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#9ce5ff" stopOpacity="0.85" />
                  <stop offset="55%" stopColor="#ffffff" stopOpacity="0.9" />
                  <stop offset="100%" stopColor="#8bd4ff" stopOpacity="0.45" />
                </linearGradient>
                <linearGradient id={rimGoldId} x1="145" y1="14" x2="236" y2="68" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#fff8e3" stopOpacity="0.82" />
                  <stop offset="52%" stopColor="#ffd995" stopOpacity="0.72" />
                  <stop offset="100%" stopColor="#bde6ff" stopOpacity="0.48" />
                </linearGradient>
              </defs>

              {/* Layer 1: Soft dimensional dark-navy & misty-blue atmospheric depth behind cloud */}
              <g transform="translate(0, 6.5)" opacity="0.7">
                <path d={CLOUD_SILHOUETTE_SPEC.outerPath} fill="#041020" fillOpacity="0.44" />
              </g>
              <g transform="translate(0, 3.6)">
                <path
                  d={CLOUD_SILHOUETTE_SPEC.outerPath}
                  fill={`url(#${rearShadowId})`}
                  stroke="#90d6ff"
                  strokeOpacity="0.2"
                  strokeWidth="5"
                  strokeLinejoin="round"
                />
              </g>

              {/* Layer 2: Luminous translucent Pearl White + Silver primary cumulus body */}
              <path
                d={CLOUD_SILHOUETTE_SPEC.outerPath}
                fill={`url(#${bodyGradId})`}
                stroke="rgba(230, 244, 255, 0.92)"
                strokeWidth="1.25"
                strokeLinejoin="round"
              />

              {/* Layer 3-5: Clipped volumetric puff highlights, underside shading & calm text zone */}
              <g clipPath={`url(#${clipId})`}>
                <ellipse cx="76" cy="42" rx="46" ry="32" fill={`url(#${lobeLeftId})`} />
                <ellipse cx="132" cy="32" rx="56" ry="36" fill={`url(#${lobeCrownId})`} />
                <ellipse cx="192" cy="44" rx="44" ry="31" fill={`url(#${lobeRightId})`} />
                <rect x="10" y="90" width="240" height="42" fill={`url(#${undersideShadeId})`} />
                <ellipse cx="131" cy="74" rx="86" ry="35" fill={`url(#${centerCalmId})`} />
              </g>

              {/* Layer 6: Delicate misty electric-blue & subtle solar-gold sunlit lobe rims */}
              <path
                d={CLOUD_SILHOUETTE_SPEC.rimHighlightPaths.leftDome}
                stroke={`url(#${rimBlueId})`}
                strokeWidth="1.75"
                strokeLinecap="round"
              />
              <path
                d={CLOUD_SILHOUETTE_SPEC.rimHighlightPaths.crownDome}
                stroke="#ffffff"
                strokeOpacity="0.92"
                strokeWidth="1.85"
                strokeLinecap="round"
              />
              <path
                d={CLOUD_SILHOUETTE_SPEC.rimHighlightPaths.solarCrest}
                stroke={`url(#${rimGoldId})`}
                strokeWidth="1.7"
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

