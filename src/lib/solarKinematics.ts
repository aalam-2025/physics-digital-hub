export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrackerAngles {
  azimuthRad: number;
  elevationRad: number;
}

export interface SunFrame {
  sunWorldPos: Vec3;
  sunDirection: Vec3;
  visualSunPos: Vec3;
  azimuthRad: number;
  elevationRad: number;
  sunAzimuthDeg: number;
  sunAltitudeDeg: number;
}

export type AlignmentStatus = 'LOCKED' | 'TRACKING' | 'SLEWING';

export interface AlignmentTelemetry {
  azimuthDeg: number;
  panelElevationDeg: number;
  panelTiltDeg: number;
  sunAzimuthDeg: number;
  sunAltitudeDeg: number;
  alignmentErrorDeg: number;
  alignmentDot: number;
  status: AlignmentStatus;
}

export interface RenderProfileInput {
  isSoftwareGl: boolean;
  isCoarsePointer: boolean;
  devicePixelRatio: number;
  viewportWidth: number;
  hardwareConcurrency?: number;
}

export type DetailTier = 'high' | 'medium' | 'lite';

export interface RenderProfile {
  pixelRatio: number;
  antialias: boolean;
  shadows: boolean;
  shadowMapSize: number;
  enableDriftParticles: boolean;
  paceWithAfterDraw: boolean;
  detailTier: DetailTier;
  enableSunRays: boolean;
  enableEnergyPulses: boolean;
  cellTextureSize: 512 | 1024;
}

export const TRACKER_PIVOT_WORLD_Y = 0.52;
export const VISUAL_SUN_ORBIT_DIST = 1.84;
export const MIN_AZIMUTH_RAD = -1.35;
export const MAX_AZIMUTH_RAD = 1.35;
export const MIN_ELEVATION_RAD = 0.18;
export const MAX_ELEVATION_RAD = 1.12;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Computes a smooth, naturally arched solar trajectory above the tracker.
 * `phase` advances continuously; the Sun sweeps across the southern/front sky dome.
 */
export function computeSunPosition(phase: number, radius = 6.2): Vec3 {
  const sweep = Math.sin(phase) * 0.94;
  const zenithArc = Math.cos(sweep * 0.8);
  return {
    x: Math.sin(sweep) * radius,
    y: 2.2 + zenithArc * 2.1,
    z: 2.35 + Math.cos(sweep) * (radius * 0.4),
  };
}

/**
 * Unit direction vector pointing from the tracker elevation axle center toward the simulated Sun.
 */
export function computeSunDirectionFromPivot(sun: Vec3, pivotY = TRACKER_PIVOT_WORLD_Y): Vec3 {
  return normalizeVec3({
    x: sun.x,
    y: Math.max(0.2, sun.y - pivotY),
    z: sun.z,
  });
}

/**
 * Places the rendered 3D Sun orb along the exact same solar direction vector from the pivot
 * so the visible Sun, lighting vector, rays, and panel normal share one source of truth.
 */
export function computeVisualSunPosition(
  sunDirection: Vec3,
  pivotY = TRACKER_PIVOT_WORLD_Y,
  distance = VISUAL_SUN_ORBIT_DIST,
): Vec3 {
  const dir = normalizeVec3(sunDirection);
  return {
    x: dir.x * distance,
    y: pivotY + dir.y * distance,
    z: dir.z * distance,
  };
}

/**
 * Derives independent azimuth (Y-axis yaw) and elevation (X-axis tilt) target angles
 * so the photovoltaic panel normal aligns smoothly toward the simulated Sun vector.
 */
export function computeTrackerAngles(sun: Vec3, pivotY = TRACKER_PIVOT_WORLD_Y): TrackerAngles {
  const dx = sun.x;
  const dy = Math.max(0.2, sun.y - pivotY);
  const dz = sun.z;

  const horizontalDist = Math.hypot(dx, dz) || 0.001;
  // Azimuth rotates the yoke around Y so local +Z faces the Sun's horizontal bearing.
  const rawAzimuth = Math.atan2(dx, dz);
  const azimuthRad = clamp(rawAzimuth, MIN_AZIMUTH_RAD, MAX_AZIMUTH_RAD);

  // Elevation pitches the panel cradle around local +X so panel normal (+Y) tilts toward the Sun.
  // When Sun is directly overhead, tilt is near 0; as Sun lowers toward horizon, tilt increases.
  const sunAltitude = Math.atan2(dy, horizontalDist);
  const targetTilt = Math.PI / 2 - sunAltitude;
  const elevationRad = clamp(targetTilt, MIN_ELEVATION_RAD, MAX_ELEVATION_RAD);

  return { azimuthRad, elevationRad };
}

/**
 * Computes the complete unified solar frame for rendering, tracking, lighting, and HUD readouts.
 */
export function computeSunFrame(
  phase: number,
  pivotY = TRACKER_PIVOT_WORLD_Y,
  visualDistance = VISUAL_SUN_ORBIT_DIST,
  orbitRadius = 6.2,
): SunFrame {
  const sunWorldPos = computeSunPosition(phase, orbitRadius);
  const sunDirection = computeSunDirectionFromPivot(sunWorldPos, pivotY);
  const visualSunPos = computeVisualSunPosition(sunDirection, pivotY, visualDistance);
  const { azimuthRad, elevationRad } = computeTrackerAngles(sunWorldPos, pivotY);

  const horiz = Math.hypot(sunDirection.x, sunDirection.z) || 0.001;
  const sunAzimuthDeg = Math.round((Math.atan2(sunDirection.x, sunDirection.z) * 180) / Math.PI);
  const sunAltitudeDeg = Math.round((Math.atan2(sunDirection.y, horiz) * 180) / Math.PI);

  return {
    sunWorldPos,
    sunDirection,
    visualSunPos,
    azimuthRad,
    elevationRad,
    sunAzimuthDeg,
    sunAltitudeDeg,
  };
}

/**
 * Exact world-space normal of the PV panel front face after applying:
 *   1) elevationPivot.rotation.x = elevationRad (tilts local +Y toward +Z)
 *   2) azimuthPivot.rotation.y = azimuthRad (rotates around +Y)
 */
export function computePanelWorldNormal(azimuthRad: number, elevationRad: number): Vec3 {
  const sinEl = Math.sin(elevationRad);
  const cosEl = Math.cos(elevationRad);
  const sinAz = Math.sin(azimuthRad);
  const cosAz = Math.cos(azimuthRad);

  return normalizeVec3({
    x: sinAz * sinEl,
    y: cosEl,
    z: cosAz * sinEl,
  });
}

/**
 * Computes real angular alignment error and instrument telemetry from current damped servo angles
 * and the live simulated Sun position.
 */
export function computeAlignmentTelemetry(
  sun: Vec3,
  currentAzimuthRad: number,
  currentElevationRad: number,
  pivotY = TRACKER_PIVOT_WORLD_Y,
): AlignmentTelemetry {
  const sunDir = computeSunDirectionFromPivot(sun, pivotY);
  const panelNormal = computePanelWorldNormal(currentAzimuthRad, currentElevationRad);

  const alignmentDot = clamp(
    panelNormal.x * sunDir.x + panelNormal.y * sunDir.y + panelNormal.z * sunDir.z,
    -1,
    1,
  );
  const alignmentErrorDeg = Number(((Math.acos(alignmentDot) * 180) / Math.PI).toFixed(1));

  const panelTiltDeg = Math.round((currentElevationRad * 180) / Math.PI);
  const panelElevationDeg = Math.max(0, Math.min(90, 90 - panelTiltDeg));
  const azimuthDeg = Math.round((currentAzimuthRad * 180) / Math.PI);

  const horiz = Math.hypot(sunDir.x, sunDir.z) || 0.001;
  const sunAzimuthDeg = Math.round((Math.atan2(sunDir.x, sunDir.z) * 180) / Math.PI);
  const sunAltitudeDeg = Math.round((Math.atan2(sunDir.y, horiz) * 180) / Math.PI);

  const status: AlignmentStatus =
    alignmentErrorDeg <= 2.5 ? 'LOCKED' : alignmentErrorDeg <= 7.5 ? 'TRACKING' : 'SLEWING';

  return {
    azimuthDeg,
    panelElevationDeg,
    panelTiltDeg,
    sunAzimuthDeg,
    sunAltitudeDeg,
    alignmentErrorDeg,
    alignmentDot,
    status,
  };
}

/**
 * Chooses safe resolution clamping, texture size, and visual effect tiers for ordinary
 * Android phones, desktop GPUs, and software-WebGL environments.
 */
export function computeRenderProfile(input: RenderProfileInput): RenderProfile {
  const safeDpr = Number.isFinite(input.devicePixelRatio) && input.devicePixelRatio > 0
    ? input.devicePixelRatio
    : 1;

  if (input.isSoftwareGl) {
    return {
      pixelRatio: 1,
      antialias: false,
      shadows: false,
      shadowMapSize: 512,
      enableDriftParticles: false,
      paceWithAfterDraw: true,
      detailTier: 'lite',
      enableSunRays: false,
      enableEnergyPulses: false,
      cellTextureSize: 512,
    };
  }

  const isMobileViewport = input.isCoarsePointer || input.viewportWidth < 768;
  const cores = input.hardwareConcurrency ?? 8;
  const isLowTierDevice = isMobileViewport && cores <= 4;

  if (isMobileViewport) {
    return {
      pixelRatio: Math.min(safeDpr, 1.5),
      antialias: true,
      shadows: false,
      shadowMapSize: 512,
      enableDriftParticles: !isLowTierDevice,
      paceWithAfterDraw: false,
      detailTier: isLowTierDevice ? 'lite' : 'medium',
      enableSunRays: !isLowTierDevice,
      enableEnergyPulses: !isLowTierDevice,
      cellTextureSize: isLowTierDevice ? 512 : 1024,
    };
  }

  return {
    pixelRatio: Math.min(safeDpr, 2),
    antialias: true,
    shadows: true,
    shadowMapSize: 1024,
    enableDriftParticles: true,
    paceWithAfterDraw: false,
    detailTier: 'high',
    enableSunRays: true,
    enableEnergyPulses: true,
    cellTextureSize: 1024,
  };
}
