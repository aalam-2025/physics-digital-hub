import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAlignmentTelemetry,
  computePanelWorldNormal,
  computeRenderProfile,
  computeSunFrame,
  computeSunPosition,
  computeTrackerAngles,
  TRACKER_PIVOT_WORLD_Y,
} from '../src/lib/solarKinematics';

test('computeSunPosition stays elevated above the tracker horizon', () => {
  for (let i = 0; i < 20; i += 1) {
    const pos = computeSunPosition(i * 0.4);
    assert.ok(pos.y > 2.0, `Expected sun y > 2.0, got ${pos.y}`);
    assert.ok(pos.z > 0.5, `Expected sun z > 0.5, got ${pos.z}`);
  }
});

test('computeTrackerAngles tracks east/west azimuth and clamps elevation safely', () => {
  const east = computeTrackerAngles({ x: 4, y: 3.5, z: 3 });
  const west = computeTrackerAngles({ x: -4, y: 3.5, z: 3 });
  assert.ok(east.azimuthRad > 0.4, 'Positive X sun should produce positive azimuth');
  assert.ok(west.azimuthRad < -0.4, 'Negative X sun should produce negative azimuth');
  assert.ok(east.elevationRad >= 0.18 && east.elevationRad <= 1.12);

  const highNoon = computeTrackerAngles({ x: 0, y: 12, z: 0.2 });
  const lowHorizon = computeTrackerAngles({ x: 0, y: 0.5, z: 12 });
  assert.ok(lowHorizon.elevationRad > highNoon.elevationRad, 'Lower sun requires steeper panel tilt');
});

test('unified Sun frame aligns visual Sun position, sunDirection, and panel world normal', () => {
  for (let i = 0; i < 24; i += 1) {
    const phase = -1.2 + i * 0.12;
    const frame = computeSunFrame(phase, TRACKER_PIVOT_WORLD_Y);

    // Visual Sun must sit along exact same unit ray from tracker pivot
    const vx = frame.visualSunPos.x;
    const vy = frame.visualSunPos.y - TRACKER_PIVOT_WORLD_Y;
    const vz = frame.visualSunPos.z;
    const vLen = Math.hypot(vx, vy, vz);
    const vDot =
      (vx / vLen) * frame.sunDirection.x +
      (vy / vLen) * frame.sunDirection.y +
      (vz / vLen) * frame.sunDirection.z;
    assert.ok(vDot > 0.99999, `Expected visual Sun ray to match sunDirection, dot=${vDot}`);

    // Panel world normal under computed dual-axis angles must lock accurately onto sunDirection
    const normal = computePanelWorldNormal(frame.azimuthRad, frame.elevationRad);
    const telemetry = computeAlignmentTelemetry(
      frame.sunWorldPos,
      frame.azimuthRad,
      frame.elevationRad,
      TRACKER_PIVOT_WORLD_Y,
    );
    assert.ok(normal.y > 0.4, `Panel must remain upward facing, got normal.y=${normal.y}`);
    assert.ok(
      telemetry.alignmentDot > 0.999,
      `Expected dot > 0.999 at phase=${phase.toFixed(2)}, got ${telemetry.alignmentDot}`,
    );
    assert.ok(telemetry.alignmentErrorDeg < 1.5, `Expected error < 1.5 deg, got ${telemetry.alignmentErrorDeg}`);
    assert.equal(telemetry.status, 'LOCKED');
  }
});

test('alignment telemetry distinguishes LOCKED, TRACKING, and SLEWING states cleanly', () => {
  const frame = computeSunFrame(0.65, TRACKER_PIVOT_WORLD_Y);
  const locked = computeAlignmentTelemetry(frame.sunWorldPos, frame.azimuthRad, frame.elevationRad);
  const tracking = computeAlignmentTelemetry(frame.sunWorldPos, frame.azimuthRad + 0.08, frame.elevationRad);
  const slewing = computeAlignmentTelemetry(frame.sunWorldPos, frame.azimuthRad + 0.45, frame.elevationRad - 0.3);

  assert.equal(locked.status, 'LOCKED');
  assert.equal(tracking.status, 'TRACKING');
  assert.equal(slewing.status, 'SLEWING');
  assert.ok(slewing.alignmentErrorDeg > tracking.alignmentErrorDeg);
  assert.ok(tracking.alignmentErrorDeg > locked.alignmentErrorDeg);
});

test('computeRenderProfile clamps resolution and scales effects on mobile and software WebGL', () => {
  const software = computeRenderProfile({
    isSoftwareGl: true,
    isCoarsePointer: false,
    devicePixelRatio: 3,
    viewportWidth: 1440,
  });
  assert.equal(software.pixelRatio, 1);
  assert.equal(software.shadows, false);
  assert.equal(software.paceWithAfterDraw, true);
  assert.equal(software.detailTier, 'lite');
  assert.equal(software.enableSunRays, false);
  assert.equal(software.enableEnergyPulses, false);

  const androidPhone = computeRenderProfile({
    isSoftwareGl: false,
    isCoarsePointer: true,
    devicePixelRatio: 3,
    viewportWidth: 390,
    hardwareConcurrency: 4,
  });
  assert.equal(androidPhone.pixelRatio, 1.5);
  assert.equal(androidPhone.shadows, false);
  assert.equal(androidPhone.enableDriftParticles, false);
  assert.equal(androidPhone.detailTier, 'lite');
  assert.equal(androidPhone.cellTextureSize, 512);

  const desktop = computeRenderProfile({
    isSoftwareGl: false,
    isCoarsePointer: false,
    devicePixelRatio: 2.5,
    viewportWidth: 1440,
    hardwareConcurrency: 12,
  });
  assert.equal(desktop.pixelRatio, 2);
  assert.equal(desktop.shadows, true);
  assert.equal(desktop.shadowMapSize, 1024);
  assert.equal(desktop.detailTier, 'high');
  assert.equal(desktop.enableSunRays, true);
  assert.equal(desktop.enableEnergyPulses, true);
  assert.equal(desktop.cellTextureSize, 1024);
});
