import type { MemberRevealPhase } from '../lib/memberCinematicDirector';

/**
 * Outer machined chassis wings & stepped aluminum rails mounted directly on 01 Aman Alam's
 * card silhouette. Uses pure CSS 3D transforms with zero layout shift.
 */
export function AmanOuterChassis({ phase }: { phase: MemberRevealPhase }) {
  if (phase === 'waiting') return null;

  return (
    <div className={`aman-outer-chassis phase-${phase}`} aria-hidden="true">
      <span className="aman-chassis-stepped-back" />
      <span className="aman-side-clamp aman-side-clamp-left">
        <i className="aman-clamp-lug lug-top" />
        <i className="aman-clamp-rib" />
        <i className="aman-clamp-lug lug-bottom" />
      </span>
      <span className="aman-side-clamp aman-side-clamp-right">
        <i className="aman-clamp-lug lug-top" />
        <i className="aman-clamp-rib" />
        <i className="aman-clamp-lug lug-bottom" />
      </span>
    </div>
  );
}

/**
 * Permanent precision engineering markings & azimuth optical instrument integrated
 * inside Aman Alam's brushed-platinum architectural card cavity.
 */
export function AmanArchitecturalAccents() {
  return (
    <svg
      className="credit-precision-svg is-aman-tech-crown is-aman-architect-accents"
      viewBox="0 0 360 156"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <g stroke="currentColor">
        {/* Precision machined L-bracket corner housings with calibration ticks */}
        <path d="M12 34V12H36" strokeWidth="1.5" strokeOpacity="0.82" />
        <path d="M16 26V16H28" strokeWidth="0.9" strokeOpacity="0.42" />
        <path d="M348 122V144H324" strokeWidth="1.5" strokeOpacity="0.82" />
        <path d="M344 130V140H332" strokeWidth="0.9" strokeOpacity="0.42" />
        <path d="M12 132V144H24M336 12H348V24" strokeWidth="1.1" strokeOpacity="0.45" />

        {/* Upper azimuth calibration scale along optical bay */}
        <path d="M62 15H228" strokeWidth="0.95" strokeOpacity="0.42" strokeDasharray="16 5 2 5" />
        <path
          d="M78 15V19M98 15V18M118 15V19M138 15V18M158 15V20M178 15V18M198 15V19M218 15V18"
          strokeWidth="0.85"
          strokeOpacity="0.38"
        />

        {/* Lower telemetry rail & machined micro-rivets */}
        <path d="M36 141H220" strokeWidth="0.9" strokeOpacity="0.32" strokeDasharray="24 6 3 6" />
        <circle cx="20" cy="20" r="1.4" fill="currentColor" fillOpacity="0.55" stroke="none" />
        <circle cx="340" cy="136" r="1.4" fill="currentColor" fillOpacity="0.55" stroke="none" />
        <circle cx="20" cy="136" r="1.2" fill="currentColor" fillOpacity="0.35" stroke="none" />

        {/* Integrated dual-ring azimuth crosshair instrument */}
        <circle cx="304" cy="108" r="27" strokeWidth="0.95" strokeOpacity="0.22" strokeDasharray="3 4" />
        <circle cx="304" cy="108" r="17" strokeWidth="0.85" strokeOpacity="0.26" />
        <circle cx="304" cy="108" r="4" strokeWidth="0.9" strokeOpacity="0.35" />
        <path d="M304 75V141M271 108H337" strokeWidth="0.8" strokeOpacity="0.18" />
      </g>
    </svg>
  );
}

/**
 * Multi-act "THE ARCHITECT OF LIGHT" assembly stage rendered inside Aman's card plate:
 * Act I (Awakening cobalt & grid) -> Act II (Spars, rails, conduit trails, reticle lock & bay bloom)
 * -> Act III/IV (Nameplate & TECH LEADER illumination handoff) -> Permanent settled rails.
 */
export function AmanArchitectStage({ phase }: { phase: MemberRevealPhase }) {
  if (phase === 'waiting') return null;

  return (
    <div
      className={`member-cinematic-fx fx-concept-solar-tech-awakening fx-aman-architect phase-${phase}`}
      data-testid="aman-architect-stage"
      aria-hidden="true"
    >
      {/* Act I: Controlled cobalt awakening & directional stage bloom */}
      <span className="fx-aman-awakening-glow" />
      <span className="fx-aman-bay-illuminate" />

      {/* Act II: Internal horizontal lock spars & side clamp seats (persist softly in settled chassis) */}
      <span className="aman-internal-spar aman-internal-spar-top" />
      <span className="aman-internal-spar aman-internal-spar-bottom" />
      <span className="aman-inner-rail aman-inner-rail-left" />
      <span className="aman-inner-rail aman-inner-rail-right" />

      {/* Precision blueprint grid, electric-blue conduit trails & rotating azimuth reticle */}
      <svg className="fx-stage-svg fx-aman-svg" viewBox="0 0 360 156" fill="none" preserveAspectRatio="none">
        {/* Act I Calibration coordinate plane */}
        <path
          className="aman-grid-line"
          d="M16 22H344M16 134H344"
          stroke="#64ddff"
          strokeOpacity="0.44"
          strokeWidth="1"
          strokeDasharray="328"
        />
        <path
          className="aman-grid-vert"
          d="M42 12V144M318 12V144"
          stroke="#4bc2ff"
          strokeOpacity="0.3"
          strokeWidth="1"
          strokeDasharray="132"
        />

        {/* Act II Electric-blue structural conduit light trails */}
        <path
          className="aman-conduit-trail aman-conduit-top"
          d="M18 12H154L168 20H326"
          stroke="#9aefff"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeDasharray="330"
        />
        <path
          className="aman-conduit-trail aman-conduit-bottom"
          d="M342 144H186L172 136H34"
          stroke="#59ceff"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeDasharray="330"
        />

        {/* Act II Mechanical azimuth calibration reticle */}
        <g className="aman-azimuth-reticle" stroke="#92eeff">
          <circle cx="304" cy="108" r="29" strokeWidth="1.2" strokeOpacity="0.72" strokeDasharray="5 4" />
          <circle cx="304" cy="108" r="19" strokeWidth="1" strokeOpacity="0.54" />
          <circle cx="304" cy="108" r="6" strokeWidth="1" strokeOpacity="0.64" />
          <path d="M304 72V144M268 108H340" strokeWidth="0.95" strokeOpacity="0.56" />
        </g>
      </svg>

      {/* Directional light sweep across completed architecture */}
      <span className="fx-aman-sweep" />
    </div>
  );
}

/**
 * Precision alignment micro-reticle synced with TECH LEADER badge arrival on Aman's card.
 */
export function AmanTagDockReticle() {
  return (
    <span className="aman-tag-dock-reticle" aria-hidden="true">
      <svg viewBox="0 0 118 32" fill="none" preserveAspectRatio="none">
        <path d="M2 10V2H14M116 10V2H104M2 22V30H14M116 22V30H104" stroke="#8beaff" strokeWidth="1.2" />
      </svg>
    </span>
  );
}
