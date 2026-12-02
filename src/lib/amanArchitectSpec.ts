import { getMemberRevealSpec, type MemberRevealConcept } from './memberCinematicDirector';

export type AmanRevealActId =
  | 'awakening'
  | 'mechanical-assembly'
  | 'signature-name'
  | 'tech-leader-arrival'
  | 'flagship-identity';

export interface AmanRevealActSpec {
  id: AmanRevealActId;
  title: string;
  startMs: number;
  endMs: number;
}

export const AMAN_ARCHITECT_CODE = '01';
export const AMAN_ARCHITECT_NAME = 'Aman Alam';
export const AMAN_ARCHITECT_DESIGNATION = 'AI & TECH LEADER';
export const AMAN_ARCHITECT_THEME_TITLE = 'THE ARCHITECT OF LIGHT';

/**
 * Pure choreography specification for 01 — Aman Alam ("THE ARCHITECT OF LIGHT").
 * All act windows align deterministically inside MEMBER_CINEMATIC_SEQUENCE[0] (2,650ms)
 * without introducing competing timers or changing sequential timing for members 02–06.
 */
export const AMAN_ARCHITECT_ACTS: readonly AmanRevealActSpec[] = [
  {
    id: 'awakening',
    title: 'ACT I · THE AWAKENING',
    startMs: 0,
    endMs: 650,
  },
  {
    id: 'mechanical-assembly',
    title: 'ACT II · THE MECHANICAL ASSEMBLY',
    startMs: 260,
    endMs: 1240,
  },
  {
    id: 'signature-name',
    title: 'ACT III · THE SIGNATURE NAME REVEAL',
    startMs: 1050,
    endMs: 1860,
  },
  {
    id: 'tech-leader-arrival',
    title: 'ACT IV · TECH LEADER ARRIVAL',
    startMs: 1620,
    endMs: 2380,
  },
  {
    id: 'flagship-identity',
    title: 'ACT V · PERMANENT FLAGSHIP IDENTITY',
    startMs: 2650,
    endMs: 2650,
  },
] as const;

export function isAmanArchitectReveal(code: string, concept?: MemberRevealConcept | null): boolean {
  if (code !== AMAN_ARCHITECT_CODE) return false;
  if (!concept) return true;
  return concept === getMemberRevealSpec(AMAN_ARCHITECT_CODE).concept;
}

export function getAmanArchitectTimingSummary() {
  const spec = getMemberRevealSpec(AMAN_ARCHITECT_CODE);
  return {
    themeTitle: AMAN_ARCHITECT_THEME_TITLE,
    concept: spec.concept,
    totalDurationMs: spec.durationMs,
    nameRevealOffsetMs: spec.nameRevealOffsetMs,
    tagRevealOffsetMs: spec.tagRevealOffsetMs,
    acts: AMAN_ARCHITECT_ACTS,
  };
}
