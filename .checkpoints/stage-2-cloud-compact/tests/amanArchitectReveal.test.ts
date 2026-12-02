import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AMAN_ARCHITECT_ACTS,
  AMAN_ARCHITECT_CODE,
  AMAN_ARCHITECT_DESIGNATION,
  AMAN_ARCHITECT_NAME,
  AMAN_ARCHITECT_THEME_TITLE,
  getAmanArchitectTimingSummary,
  isAmanArchitectReveal,
} from '../src/lib/amanArchitectSpec';
import { MEMBER_CINEMATIC_SEQUENCE, getMemberRevealSpec } from '../src/lib/memberCinematicDirector';
import { getMemberDesignation, getMemberIdentityProfile } from '../src/lib/teamRoster';

test('Aman Architect reveal defines THE ARCHITECT OF LIGHT five-act choreography inside member 01 window', () => {
  assert.equal(AMAN_ARCHITECT_CODE, '01');
  assert.equal(AMAN_ARCHITECT_NAME, 'Aman Alam');
  assert.equal(AMAN_ARCHITECT_DESIGNATION, 'TECH LEADER');
  assert.equal(AMAN_ARCHITECT_THEME_TITLE, 'THE ARCHITECT OF LIGHT');

  const summary = getAmanArchitectTimingSummary();
  const spec = getMemberRevealSpec('01');

  assert.equal(summary.concept, 'solar-tech-awakening');
  assert.equal(summary.totalDurationMs, spec.durationMs);
  assert.equal(summary.nameRevealOffsetMs, spec.nameRevealOffsetMs);
  assert.equal(summary.tagRevealOffsetMs, spec.tagRevealOffsetMs);
  assert.equal(AMAN_ARCHITECT_ACTS.length, 5);

  const [awakening, assembly, signatureName, techLeader, flagship] = AMAN_ARCHITECT_ACTS;
  assert.equal(awakening.id, 'awakening');
  assert.equal(assembly.id, 'mechanical-assembly');
  assert.equal(signatureName.id, 'signature-name');
  assert.equal(techLeader.id, 'tech-leader-arrival');
  assert.equal(flagship.id, 'flagship-identity');

  // Mechanical assembly starts early, precedes signature name, which precedes TECH LEADER arrival
  assert.ok(awakening.startMs === 0);
  assert.ok(assembly.startMs < signatureName.startMs);
  assert.equal(signatureName.startMs, spec.nameRevealOffsetMs);
  assert.equal(techLeader.startMs, spec.tagRevealOffsetMs);
  assert.ok(techLeader.endMs <= spec.durationMs);
  assert.equal(flagship.startMs, spec.durationMs);
});

test('isAmanArchitectReveal scopes Stage 2 Refinement 4 strictly to 01 Aman Alam', () => {
  assert.equal(isAmanArchitectReveal('01'), true);
  assert.equal(isAmanArchitectReveal('01', 'solar-tech-awakening'), true);
  assert.equal(isAmanArchitectReveal('01', 'golden-solar-crown'), false);

  for (const member of MEMBER_CINEMATIC_SEQUENCE.slice(1)) {
    assert.equal(
      isAmanArchitectReveal(member.code, member.concept),
      false,
      `Member ${member.code} (${member.name}) must keep their original concept`,
    );
  }
});

test('members 02-08 designations, profiles, and sequential order remain untouched', () => {
  assert.equal(getMemberDesignation('01')?.label, 'TECH LEADER');
  assert.equal(getMemberDesignation('02')?.label, 'PROJECT LEADER');
  assert.equal(getMemberDesignation('03')?.label, 'TECH LEADER');

  assert.equal(getMemberIdentityProfile('02').variant, 'abhirup-project-crown');
  assert.equal(getMemberIdentityProfile('03').variant, 'anik-tech-crown');
  assert.equal(getMemberRevealSpec('02').concept, 'golden-solar-crown');
  assert.equal(getMemberRevealSpec('03').concept, 'orbital-emergence');
  assert.equal(getMemberRevealSpec('08').concept, 'particle-finale');
});
