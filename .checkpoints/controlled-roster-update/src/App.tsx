import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, FormEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import Player from '@vimeo/player';
import {
  Activity, ArrowDownToLine, ArrowLeft, ArrowRight, BarChart3, Check, Download,
  ExternalLink, Eye, FileSpreadsheet, Heart, LockKeyhole, LogOut, MessageCircle,
  Play, RefreshCw, School, ShieldCheck, Trash2, UserRound, Users, Video, X,
} from 'lucide-react';
import {
  CardPrecisionAccents,
  DesignationTag3D,
  DimensionalMemberName,
  MemberCinematicIntroStage,
  TeamShowcaseAtmosphere,
} from './components/TeamShowcase3D';
import { AmanOuterChassis } from './components/AmanArchitectReveal';
import {
  FloatingCloudGuidance3D,
  WatchExplanationButton3D,
  WelcomeTeamButton3D,
} from './components/WelcomeControls3D';
import { env, isDemoMode } from './lib/config';
import {
  createCinematicScrollDirector,
  type CinematicScrollDirector,
  type ScrollMotionState,
} from './lib/cinematicScrollDirector';
import {
  createInitialSnapshot,
  createMemberCinematicDirector,
  getMemberRevealSpec,
  type CinematicDirectorSnapshot,
} from './lib/memberCinematicDirector';
import { gateFunction, memberFunction, publicFunction, supabase } from './lib/supabase';
import { getCardRevealTiming, getMemberDesignation, getMemberIdentityProfile } from './lib/teamRoster';
import {
  createWelcomeGuidanceScheduler,
  MEMBERS_GUIDANCE_DELAY_MS,
  resolveNextScreenOnAction,
  shouldStartMembersGuidance,
  WELCOME_GUIDANCE_DELAY_MS,
} from './lib/welcomeGuidance';

import type { TrackerTelemetrySnapshot } from './components/SolarTracker3D';

const SolarTracker3D = lazy(() => import('./components/SolarTracker3D'));

class Tracker3DErrorBoundary extends Component<
  { onError: () => void; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

type Screen = 'welcome' | 'members' | 'video';
type Member = { code: string; name: string; emailAlias: string; role: 'admin' | 'member' };
type CommentItem = { id: string; content: string; created_at: string; expires_at?: string };
type DashboardData = {
  profile: { id: string; display_name: string; role: 'admin' | 'member' };
  members: { id: string; member_code: string; display_name: string; role: 'admin' | 'member' }[];
  settings: { active_vimeo_id: string; active_vimeo_hash: string; active_mp4_url: string; announcement: string; exhibition_info: string };
  comments: CommentItem[];
  analytics: { visits: number; uniqueVisitors: number; plays: number; uniqueViewers: number; likes: number; comments: number; liveVisitorsEstimate: number };
  daily: { date: string; visits: number; plays: number }[];
  events: { event_type: string; created_at: string }[];
};

const MEMBERS: Member[] = [
  { code: '01', name: 'Aman Alam', emailAlias: 'aman@physicsdigitalhub.test', role: 'admin' },
  { code: '02', name: 'Abhirup Baru', emailAlias: 'abhirup@physicsdigitalhub.test', role: 'member' },
  { code: '03', name: 'Anik Ghosh', emailAlias: 'anik@physicsdigitalhub.test', role: 'member' },
  { code: '04', name: 'Saheb Mukherjee', emailAlias: 'saheb@physicsdigitalhub.test', role: 'member' },
  { code: '05', name: 'Sandipan Mukherjee', emailAlias: 'sandipan@physicsdigitalhub.test', role: 'member' },
  { code: '06', name: 'Ananya Gope', emailAlias: 'ananya@physicsdigitalhub.test', role: 'member' },
  { code: '07', name: 'Neha Kumari', emailAlias: 'neha@physicsdigitalhub.test', role: 'member' },
  { code: '08', name: 'Khushi Rawani', emailAlias: 'khushi@physicsdigitalhub.test', role: 'member' },
];

const DEMO_COMMENTS_KEY = 'pdh-demo-comments';
const DEMO_LIKE_KEY = 'pdh-demo-liked';
const BROWSER_ID_KEY = 'pdh-browser-id';

function safeStorageGet(storage: Storage, key: string): string | null {
  try { return storage.getItem(key); } catch { return null; }
}
function safeStorageSet(storage: Storage, key: string, value: string): void {
  try { storage.setItem(key, value); } catch { /* Storage may be disabled by browser privacy settings. */ }
}
function safeStorageRemove(storage: Storage, key: string): void {
  try { storage.removeItem(key); } catch { /* Storage may be disabled by browser privacy settings. */ }
}
function createBrowserId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
function getBrowserId(): string {
  try {
    const saved = localStorage.getItem(BROWSER_ID_KEY);
    if (saved) return saved;
    const id = createBrowserId();
    localStorage.setItem(BROWSER_ID_KEY, id);
    return id;
  } catch {
    return createBrowserId();
  }
}

type EmergencyVideoConfig = { vimeoId: string; vimeoHash: string; vimeoUrl: string; mp4DownloadUrl: string };

async function readEmergencyVideoConfig(): Promise<EmergencyVideoConfig> {
  const empty: EmergencyVideoConfig = { vimeoId: '', vimeoHash: '', vimeoUrl: '', mp4DownloadUrl: '' };
  try {
    const response = await fetch('/emergency-links.json', { cache: 'no-store' });
    if (!response.ok) return empty;
    const data = await response.json() as Record<string, unknown>;
    const vimeoUrl = typeof data.vimeoUrl === 'string' && /^https:\/\//i.test(data.vimeoUrl) ? data.vimeoUrl : '';
    const mp4DownloadUrl = typeof data.mp4DownloadUrl === 'string' && /^https:\/\//i.test(data.mp4DownloadUrl) ? data.mp4DownloadUrl : '';
    let vimeoId = typeof data.vimeoId === 'string' && /^\d{5,20}$/.test(data.vimeoId) ? data.vimeoId : '';
    let vimeoHash = typeof data.vimeoHash === 'string' && /^[a-zA-Z0-9]{4,64}$/.test(data.vimeoHash) ? data.vimeoHash : '';
    if (vimeoUrl) {
      const parsed = new URL(vimeoUrl);
      if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(parsed.hostname.toLowerCase())) {
        const pathParts = parsed.pathname.split('/').filter(Boolean);
        const idIndex = pathParts.findIndex((part) => /^\d{5,20}$/.test(part));
        if (!vimeoId && idIndex >= 0) vimeoId = pathParts[idIndex];
        if (!vimeoHash) {
          const pathHash = idIndex >= 0 ? pathParts[idIndex + 1] ?? '' : '';
          const queryHash = parsed.searchParams.get('h') ?? '';
          vimeoHash = /^[a-zA-Z0-9]{4,64}$/.test(queryHash) ? queryHash
            : /^[a-zA-Z0-9]{4,64}$/.test(pathHash) ? pathHash : '';
        }
      }
    }
    return { vimeoId, vimeoHash, vimeoUrl, mp4DownloadUrl };
  } catch {
    return empty;
  }
}

function readDemoComments(): CommentItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(DEMO_COMMENTS_KEY) ?? '[]') as CommentItem[];
    const now = Date.now();
    return parsed.filter((item) => new Date(item.expires_at ?? item.created_at).getTime() > now);
  } catch {
    return [];
  }
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Recently';
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date);
}

function SolarTrackerBlueprint() {
  return (
    <svg className="solar-tracker-blueprint" viewBox="0 0 640 390" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="solarPanel" x1="130" y1="120" x2="450" y2="260" gradientUnits="userSpaceOnUse">
          <stop stopColor="#83F2FF" /><stop offset=".55" stopColor="#299DDE" /><stop offset="1" stopColor="#1754A5" />
        </linearGradient>
        <linearGradient id="solarFrame" x1="190" y1="110" x2="430" y2="335" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F7D58B" /><stop offset="1" stopColor="#C58B38" />
        </linearGradient>
        <radialGradient id="solarSun" cx="0" cy="0" r="1" gradientTransform="translate(485 75) rotate(90) scale(42)" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFF5C2" /><stop offset=".48" stopColor="#FFC75A" /><stop offset="1" stopColor="#E88A2B" stopOpacity=".08" />
        </radialGradient>
        <filter id="solarGlow"><feGaussianBlur stdDeviation="5" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      </defs>
      <g stroke="#3AAEFF" strokeOpacity=".17" strokeWidth="1">
        {Array.from({ length: 12 }, (_, i) => <path key={`sv${i}`} d={`M${35 + i * 51} 18V370`} />)}
        {Array.from({ length: 8 }, (_, i) => <path key={`sh${i}`} d={`M20 ${35 + i * 45}H620`} />)}
      </g>

      <g filter="url(#solarGlow)">
        <circle cx="485" cy="75" r="39" fill="url(#solarSun)" />
        <circle cx="485" cy="75" r="15" fill="#FFD77B" fillOpacity=".9" />
        <g stroke="#FFD27A" strokeWidth="3" strokeLinecap="round" strokeOpacity=".85">
          <path d="M485 20V9M485 141V130M430 75H419M551 75H540M446 36L438 28M532 122L524 114M524 36L532 28M438 122L446 114" />
        </g>
      </g>
      <g stroke="url(#solarFrame)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" filter="url(#solarGlow)">
        <path d="M285 222L315 330M285 222L236 330M285 222L414 330M236 330H438" />
        <path d="M315 330L315 350M236 330L220 348M438 330L455 348M208 350H468" strokeWidth="4" />
        <path d="M250 260L385 286M285 222L385 286" strokeOpacity=".75" />
        <path d="M285 222L285 190M285 190L270 168M285 190L301 168" strokeWidth="4" />
      </g>
      <g transform="rotate(-12 292 174)" filter="url(#solarGlow)">
        <path d="M112 124L342 91L460 174L230 209L112 124Z" fill="url(#solarPanel)" fillOpacity=".82" stroke="#8BEFFF" strokeWidth="4" strokeLinejoin="round" />
        <g stroke="#D0FAFF" strokeOpacity=".68" strokeWidth="1.5">
          <path d="M158 117L276 200M205 110L323 193M252 103L370 186M299 96L417 179" />
          <path d="M146 148L376 113M170 165L400 130M197 184L427 148" />
        </g>
        <path d="M112 124L230 209L460 174" stroke="#C7F9FF" strokeOpacity=".7" strokeWidth="2" />
      </g>
      <g fill="#B8F7FF" filter="url(#solarGlow)"><circle cx="285" cy="222" r="7"/><circle cx="285" cy="190" r="5"/><circle cx="315" cy="330" r="4"/></g>
      <g stroke="#FFD27A" strokeOpacity=".72" strokeWidth="2" strokeLinecap="round">
        <path d="M285 222L285 190M285 190L323 160" strokeDasharray="5 6" />
        <path d="M248 365H430" strokeDasharray="5 7" />
      </g>
      <g fill="#8CF8FF" fillOpacity=".9"><circle cx="95" cy="288" r="2.5"/><circle cx="535" cy="238" r="2.5"/><circle cx="390" cy="48" r="2"/></g>
    </svg>
  );
}

type ScrambleTextProps = { text: string; delay?: number; duration?: number; className?: string; disableScramble?: boolean };

function ScrambleText({ text, delay = 0, duration = 760, className = '', disableScramble = false }: ScrambleTextProps) {
  const characters = Array.from(text);
  const [display, setDisplay] = useState(() =>
    disableScramble ? text : characters.map((character) => /\s/.test(character) ? character : '·').join(''),
  );

  useEffect(() => {
    if (disableScramble) {
      setDisplay(text);
      return;
    }
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (media.matches) {
      setDisplay(text);
      return;
    }

    const glyphs = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789+×·:=';
    let animationFrame = 0;
    let startTimer = 0;
    let startedAt = 0;
    let lastPaint = 0;
    const total = Math.max(1, characters.filter((character) => !/\s/.test(character)).length);

    const animate = (now: number) => {
      if (!startedAt) startedAt = now;
      const progress = Math.min(1, Math.max(0, (now - startedAt) / duration));
      if (now - lastPaint >= 32 || progress >= 1) {
        const resolved = Math.floor(progress * total);
        let count = 0;
        const next = characters.map((character) => {
          if (/\s/.test(character)) return character;
          const position = count++;
          if (position < resolved || progress >= 1) return character;
          return glyphs[Math.floor(Math.random() * glyphs.length)];
        }).join('');
        setDisplay(next);
        lastPaint = now;
      }
      if (progress < 1) animationFrame = window.requestAnimationFrame(animate);
      else setDisplay(text);
    };

    startTimer = window.setTimeout(() => {
      animationFrame = window.requestAnimationFrame(animate);
    }, Math.max(0, delay));

    return () => {
      window.clearTimeout(startTimer);
      window.cancelAnimationFrame(animationFrame);
    };
  }, [text, delay, duration, disableScramble]);

  if (disableScramble) {
    return <span className={`dimensional-reveal-text ${className}`.trim()}>{text}</span>;
  }

  return <span className={`scramble-text ${className}`.trim()} role="text" aria-label={text}><span aria-hidden="true">{display}</span></span>;
}

type SolarParticle = { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; radius: number; color: string; spin: number };

function SolarParticleCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let width = window.innerWidth;
    let height = window.innerHeight;
    let pixelRatio = Math.min(window.devicePixelRatio || 1, 1.65);
    let particles: SolarParticle[] = [];
    let frame = 0;
    let lastTime = 0;
    const palette = ['#ffd27a', '#ffb84d', '#fff0c2', '#76e7ff', '#f5fbff'];

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      pixelRatio = Math.min(window.devicePixelRatio || 1, 1.65);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    };

    const animate = (time: number) => {
      const delta = lastTime ? Math.min(34, time - lastTime) / 16.67 : 1;
      lastTime = time;
      context.clearRect(0, 0, width, height);
      particles = particles.filter((particle) => particle.life > 0);
      for (const particle of particles) {
        particle.life -= delta;
        particle.x += particle.vx * delta;
        particle.y += particle.vy * delta;
        particle.vx *= Math.pow(0.985, delta);
        particle.vy = particle.vy * Math.pow(0.985, delta) + 0.045 * delta;
        const alpha = Math.max(0, particle.life / particle.maxLife);
        context.save();
        context.globalAlpha = alpha;
        context.translate(particle.x, particle.y);
        context.rotate(particle.spin * (1 - alpha));
        context.shadowColor = particle.color;
        context.shadowBlur = 9 * alpha;
        context.fillStyle = particle.color;
        context.beginPath();
        context.arc(0, 0, particle.radius * (0.6 + alpha * 0.4), 0, Math.PI * 2);
        context.fill();
        context.restore();
      }

      if (particles.length) frame = window.requestAnimationFrame(animate);
      else {
        frame = 0;
        lastTime = 0;
        context.clearRect(0, 0, width, height);
      }
    };

    const burst = (event: PointerEvent) => {
      if (motionPreference.matches || document.visibilityState !== 'visible') return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      const count = event.pointerType === 'touch' ? 13 : 16;
      const originX = Math.max(0, Math.min(width, event.clientX));
      const originY = Math.max(0, Math.min(height, event.clientY));
      for (let index = 0; index < count; index += 1) {
        const angle = (Math.PI * 2 * index / count) + (Math.random() - 0.5) * 0.42;
        const speed = 42 + Math.random() * 118;
        const life = 26 + Math.random() * 20;
        particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed / 60,
          vy: Math.sin(angle) * speed / 60,
          life,
          maxLife: life,
          radius: 0.8 + Math.random() * 2.35,
          color: palette[Math.floor(Math.random() * palette.length)],
          spin: (Math.random() - 0.5) * 1.4,
        });
      }
      if (particles.length > 150) particles = particles.slice(-150);
      if (!frame) frame = window.requestAnimationFrame(animate);
    };

    const keyboardActivation = (event: MouseEvent) => {
      if (event.detail !== 0 || motionPreference.matches || document.visibilityState !== 'visible') return;
      const target = event.target instanceof Element ? event.target.closest('button,a,input,textarea,select,[role=button]') : null;
      const bounds = target?.getBoundingClientRect();
      const syntheticPointer = {
        pointerType: 'keyboard',
        button: 0,
        clientX: bounds ? bounds.left + bounds.width / 2 : width / 2,
        clientY: bounds ? bounds.top + bounds.height / 2 : height / 2,
      } as PointerEvent;
      burst(syntheticPointer);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        particles = [];
        if (frame) window.cancelAnimationFrame(frame);
        frame = 0;
        context.clearRect(0, 0, width, height);
      }
    };

    resize();
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointerdown', burst, { passive: true });
    window.addEventListener('click', keyboardActivation, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointerdown', burst);
      window.removeEventListener('click', keyboardActivation);
      document.removeEventListener('visibilitychange', onVisibility);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={canvasRef} className="solar-particle-canvas" aria-hidden="true" />;
}

const PROJECT_LEADER_NAME = 'Abhirup Baru';
function isProjectLeader(name: string | null | undefined): boolean {
  return name?.trim() === PROJECT_LEADER_NAME;
}
function ProjectLeaderBadge() {
  return <span className="project-leader-badge" aria-label="Project Leader"><span aria-hidden="true">✦</span> PROJECT LEADER</span>;
}
function MemberName({
  name,
  scramble = false,
  delay = 0,
  showInlineBadge = true,
}: {
  name: string;
  scramble?: boolean;
  delay?: number;
  showInlineBadge?: boolean;
}) {
  return <span className="member-name-wrap">{scramble ? <ScrambleText text={name} delay={delay} duration={720} /> : <span>{name}</span>}{showInlineBadge && isProjectLeader(name) && <ProjectLeaderBadge />}</span>;
}

function handleCardPointerMove(event: ReactPointerEvent<HTMLElement>) {
  if (event.pointerType === 'touch') return;
  const element = event.currentTarget;
  const bounds = element.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
  const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
  element.style.setProperty('--card-x', `${x * 100}%`);
  element.style.setProperty('--card-y', `${y * 100}%`);
  if (element.classList.contains('is-waiting') || element.classList.contains('is-introducing')) {
    return;
  }
  const rotateX = (0.5 - y) * 4.2;
  const rotateY = (x - 0.5) * 5.2;
  element.style.transform = `perspective(900px) translateY(-3px) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
}

function handleCardPointerLeave(event: ReactPointerEvent<HTMLElement>) {
  event.currentTarget.style.transform = '';
  event.currentTarget.style.removeProperty('--card-x');
  event.currentTarget.style.removeProperty('--card-y');
}

function friendlyAuthenticationMessage(error: unknown, kind: 'shared' | 'individual'): string {
  const message = error instanceof Error ? error.message : '';
  const normalized = message.toLowerCase();
  if (normalized.includes('too many attempts') || normalized.includes('rate limit') || normalized.includes('429') || normalized === 'rate_limited') {
    return 'There have been too many attempts in a short time. Please wait briefly and try again.';
  }
  if (normalized.includes('session expired') || normalized.includes('shared-password session') || normalized === 'access_session_expired') {
    return 'Your access session has expired. Please verify the shared website password again.';
  }
  if (normalized.includes('shared website password was not accepted') || normalized.includes('invalid shared password') || normalized.includes('shared_password_not_accepted')) {
    return 'That shared password could not be verified. Please check it and try again.';
  }
  if (normalized.includes('invalid_member_credentials') || normalized.includes('invalid login credentials') || normalized.includes('individual password was not accepted')) {
    return 'That individual password was not accepted. Please check it and try again.';
  }
  if (normalized.includes('failed to fetch') || normalized.includes('network') || normalized.includes('temporarily unavailable') || normalized.includes('service unavailable') || normalized.includes('shared_gate_unavailable') || normalized.includes('member_service_unavailable') || normalized.includes('auth_service_unavailable')) {
    return kind === 'shared'
      ? 'Shared access is temporarily unavailable. Please try again in a moment.'
      : 'We could not reach the member service. Please try again in a moment.';
  }
  return kind === 'shared'
    ? 'We could not verify the shared password. Please try again.'
    : 'We could not complete sign-in. Please check your password and try again.';
}

function App() {
  const [screen, setScreen] = useState<Screen>('welcome');
  const [memberPortalOpen, setMemberPortalOpen] = useState(false);
  const [view, setView] = useState<'public' | 'dashboard'>('public');
  const [memberStage, setMemberStage] = useState<'access' | 'shared' | 'choose' | 'individual'>('access');
  const [sharedPassword, setSharedPassword] = useState('');
  const [individualPassword, setIndividualPassword] = useState('');
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [gateToken, setGateToken] = useState(safeStorageGet(sessionStorage, 'pdh-gate-token') ?? '');
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [toast, setToast] = useState('');
  const [vimeoId, setVimeoId] = useState(env.initialVimeoId);
  const [vimeoHash, setVimeoHash] = useState(env.initialVimeoHash);
  const [videoError, setVideoError] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState(env.initialDownloadUrl);
  const [comments, setComments] = useState<CommentItem[]>(isDemoMode ? readDemoComments() : []);
  const [commentText, setCommentText] = useState('');
  const [commentsError, setCommentsError] = useState('');
  const [liked, setLiked] = useState(safeStorageGet(localStorage, DEMO_LIKE_KEY) === 'true');
  const [likeCount, setLikeCount] = useState(0);
  const [commentPanelOpen, setCommentPanelOpen] = useState(false);
  const [analyticsDays, setAnalyticsDays] = useState(30);
  const [settingsDraft, setSettingsDraft] = useState({ active_vimeo_id: '', active_vimeo_hash: '', active_mp4_url: '', announcement: '', exhibition_info: '' });
  const [profileTab, setProfileTab] = useState<'overview' | 'comments' | 'video' | 'analytics' | 'members'>('overview');
  const [tracker3dStatus, setTracker3dStatus] = useState<'loading' | 'ready' | 'fallback'>(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'fallback' : 'loading',
  );
  const [trackerTelemetry, setTrackerTelemetry] = useState<TrackerTelemetrySnapshot>({
    azimuthDeg: 32,
    panelElevationDeg: 51,
    sunAzimuthDeg: 32,
    sunAltitudeDeg: 51,
    alignmentErrorDeg: 0.4,
    status: 'LOCKED',
    sunHighlighted: false,
    sunLabelPos: null,
  });
  const [guidanceVisible, setGuidanceVisible] = useState(false);
  const [guidanceDismissed, setGuidanceDismissed] = useState(false);
  const [membersGuidanceVisible, setMembersGuidanceVisible] = useState(false);
  const [membersGuidanceDismissed, setMembersGuidanceDismissed] = useState(false);
  const [teamRevealState, setTeamRevealState] = useState<CinematicDirectorSnapshot>(() => createInitialSnapshot());
  const [scrollFollowState, setScrollFollowState] = useState<ScrollMotionState>('idle');
  const guidanceSchedulerRef = useRef<ReturnType<typeof createWelcomeGuidanceScheduler> | null>(null);
  const welcomeNavigatingRef = useRef(false);
  const welcomeCtaZoneRef = useRef<HTMLDivElement>(null);
  const meetTeamBtnRef = useRef<HTMLButtonElement>(null);
  const membersGuidanceSchedulerRef = useRef<ReturnType<typeof createWelcomeGuidanceScheduler> | null>(null);
  const membersNavigatingRef = useRef(false);
  const membersCtaZoneRef = useRef<HTMLDivElement>(null);
  const watchExplanationBtnRef = useRef<HTMLButtonElement>(null);
  const teamScreenRef = useRef<HTMLElement>(null);
  const scrollDirectorRef = useRef<CinematicScrollDirector | null>(null);
  const stageLightFrameRef = useRef<number>(0);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const pageVisitTrackedRef = useRef(false);
  const [reloadCommentsTick, setReloadCommentsTick] = useState(0);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3600);
  }, []);

  // Screen navigation is strictly manual across all three presentation screens.
  // While Screen 01 is active, reveal only the non-navigating visual guidance cloud
  // after 5,000 ms if the visitor has not activated MEET THE TEAM yet.
  useEffect(() => {
    if (view !== 'public' || screen !== 'welcome') {
      guidanceSchedulerRef.current?.cleanup();
      guidanceSchedulerRef.current = null;
      setGuidanceVisible(false);
      return;
    }

    welcomeNavigatingRef.current = false;
    setGuidanceDismissed(false);
    setGuidanceVisible(false);

    const scheduler = createWelcomeGuidanceScheduler(
      (visible) => setGuidanceVisible(visible),
      WELCOME_GUIDANCE_DELAY_MS,
    );
    guidanceSchedulerRef.current = scheduler;
    scheduler.start();

    return () => {
      scheduler.cleanup();
      if (guidanceSchedulerRef.current === scheduler) {
        guidanceSchedulerRef.current = null;
      }
    };
  }, [screen, view]);

  // Reset Screen 02 guidance cloud state whenever leaving or freshly entering Screen 02.
  useEffect(() => {
    if (view !== 'public' || screen !== 'members') {
      membersGuidanceSchedulerRef.current?.cleanup();
      membersGuidanceSchedulerRef.current = null;
      membersNavigatingRef.current = false;
      setMembersGuidanceVisible(false);
      setMembersGuidanceDismissed(false);
      return;
    }

    membersNavigatingRef.current = false;
    setMembersGuidanceVisible(false);
    setMembersGuidanceDismissed(false);

    return () => {
      membersGuidanceSchedulerRef.current?.cleanup();
      membersGuidanceSchedulerRef.current = null;
    };
  }, [screen, view]);

  // Reveal Screen 02 guidance cloud strictly 5,000 ms AFTER all eight member reveals complete.
  useEffect(() => {
    if (
      !shouldStartMembersGuidance({
        view,
        screen,
        sequenceComplete: teamRevealState.complete,
        dismissed: membersGuidanceDismissed,
      })
    ) {
      return;
    }
    if (membersGuidanceSchedulerRef.current) {
      return;
    }

    const scheduler = createWelcomeGuidanceScheduler(
      (visible) => setMembersGuidanceVisible(visible),
      MEMBERS_GUIDANCE_DELAY_MS,
    );
    membersGuidanceSchedulerRef.current = scheduler;
    scheduler.start();

    return () => {
      scheduler.cleanup();
      if (membersGuidanceSchedulerRef.current === scheduler) {
        membersGuidanceSchedulerRef.current = null;
      }
    };
  }, [screen, view, teamRevealState.complete, membersGuidanceDismissed]);

  // Sequential cinematic member reveal director + coordinated camera scroll director on Screen 02.
  useEffect(() => {
    if (view !== 'public' || screen !== 'members') {
      scrollDirectorRef.current?.cleanup();
      scrollDirectorRef.current = null;
      setScrollFollowState('idle');
      setTeamRevealState(createInitialSnapshot());
      return;
    }

    if (window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }

    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const getRowPeerCodes = (memberCode: string, viewportWidth: number): string[] => {
      if (viewportWidth > 1100) {
        return ['01', '02', '03'].includes(memberCode)
          ? ['01', '02', '03']
          : ['04', '05', '06', '07', '08'];
      }
      if (viewportWidth > 760) {
        if (['01', '02'].includes(memberCode)) return ['01', '02'];
        if (['03', '04'].includes(memberCode)) return ['03', '04'];
        if (['05', '06'].includes(memberCode)) return ['05', '06'];
        return ['07', '08'];
      }
      if (viewportWidth > 380) {
        if (['04', '05'].includes(memberCode)) return ['04', '05'];
        if (['06', '07'].includes(memberCode)) return ['06', '07'];
        return [memberCode];
      }
      return [memberCode];
    };

    const getCardElement = (code: string): HTMLElement | null =>
      teamScreenRef.current?.querySelector<HTMLElement>(`[data-member-code="${code}"]`) ?? null;

    const scrollDirector = createCinematicScrollDirector({
      reducedMotion: motionPreference.matches,
      getCardElement,
      getRowGroupElements: (code, viewportWidth) =>
        getRowPeerCodes(code, viewportWidth)
          .map((peer) => getCardElement(peer))
          .filter((el): el is HTMLElement => Boolean(el)),
      onStateChange: setScrollFollowState,
    });
    scrollDirectorRef.current = scrollDirector;
    setScrollFollowState(scrollDirector.getState());

    let resizeObserver: ResizeObserver | null = null;
    const stageEl = teamScreenRef.current;
    if (stageEl && typeof ResizeObserver !== 'undefined' && !motionPreference.matches) {
      let lastWidth = Math.round(stageEl.getBoundingClientRect().width);
      let lastHeight = Math.round(stageEl.getBoundingClientRect().height);
      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const nextWidth = Math.round(entry.contentRect.width);
        const nextHeight = Math.round(entry.contentRect.height);
        if (nextWidth === lastWidth && nextHeight === lastHeight) return;
        lastWidth = nextWidth;
        lastHeight = nextHeight;
        scrollDirector.recheckLayout();
      });
      resizeObserver.observe(stageEl);
    }

    const director = createMemberCinematicDirector((snapshot) => {
      setTeamRevealState(snapshot);
    });

    if (motionPreference.matches) {
      director.completeImmediately();
    } else {
      director.start();
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        director.setPaused(true);
      } else if (!motionPreference.matches) {
        director.setPaused(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      resizeObserver?.disconnect();
      director.cleanup();
      scrollDirector.cleanup();
      if (scrollDirectorRef.current === scrollDirector) {
        scrollDirectorRef.current = null;
      }
    };
  }, [screen, view]);

  // Synchronize CinematicScrollDirector cleanly with active member transitions from memberCinematicDirector.
  useEffect(() => {
    if (view !== 'public' || screen !== 'members') return;
    const scrollDirector = scrollDirectorRef.current;
    if (!scrollDirector) return;

    if (teamRevealState.complete) {
      scrollDirector.markSequenceComplete();
      return;
    }

    if (teamRevealState.paused) {
      scrollDirector.setPaused(true);
      return;
    }

    scrollDirector.setPaused(false);
    if (teamRevealState.activeIndex >= 0 && teamRevealState.activeIndex < MEMBERS.length) {
      const member = MEMBERS[teamRevealState.activeIndex];
      const spec = getMemberRevealSpec(member.code);
      const hasDesignation = Boolean(getMemberDesignation(member.code));
      scrollDirector.followMember(teamRevealState.activeIndex, spec, hasDesignation);
    }
  }, [screen, view, teamRevealState.activeIndex, teamRevealState.complete, teamRevealState.paused]);

  useEffect(() => () => {
    if (stageLightFrameRef.current) {
      window.cancelAnimationFrame(stageLightFrameRef.current);
    }
  }, []);

  const handleTeamStagePointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'touch') return;
    const target = teamScreenRef.current;
    if (!target || stageLightFrameRef.current) return;
    const clientX = event.clientX;
    const clientY = event.clientY;
    stageLightFrameRef.current = window.requestAnimationFrame(() => {
      stageLightFrameRef.current = 0;
      const bounds = target.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const x = Math.max(0, Math.min(100, ((clientX - bounds.left) / bounds.width) * 100));
      const y = Math.max(0, Math.min(100, ((clientY - bounds.top) / bounds.height) * 100));
      target.style.setProperty('--stage-light-x', `${x.toFixed(1)}%`);
      target.style.setProperty('--stage-light-y', `${y.toFixed(1)}%`);
    });
  }, []);

  const handleTeamStagePointerLeave = useCallback(() => {
    if (stageLightFrameRef.current) {
      window.cancelAnimationFrame(stageLightFrameRef.current);
      stageLightFrameRef.current = 0;
    }
    const target = teamScreenRef.current;
    if (!target) return;
    target.style.removeProperty('--stage-light-x');
    target.style.removeProperty('--stage-light-y');
  }, []);

  const handleMeetTeamClick = useCallback(() => {
    if (welcomeNavigatingRef.current || view !== 'public' || screen !== 'welcome') return;
    welcomeNavigatingRef.current = true;
    guidanceSchedulerRef.current?.dismiss();
    setGuidanceDismissed(true);
    setGuidanceVisible(false);
    setScreen((current) => resolveNextScreenOnAction(current, 'manual-meet-team'));
  }, [screen, view]);

  const handleWatchExplanationClick = useCallback(() => {
    if (membersNavigatingRef.current || view !== 'public' || screen !== 'members') return;
    membersNavigatingRef.current = true;
    membersGuidanceSchedulerRef.current?.dismiss();
    setMembersGuidanceDismissed(true);
    setMembersGuidanceVisible(false);
    setScreen((current) => resolveNextScreenOnAction(current, 'manual-watch-explanation'));
  }, [screen, view]);

  useEffect(() => {
    if (view !== 'public' || screen !== 'video') return;
    let cancelled = false;
    const load = async () => {
      // This same-origin static file is independent of Supabase. It supplies a video
      // fallback for first-time visitors when the database or Edge Functions are down.
      const fallback = await readEmergencyVideoConfig();
      if (cancelled) return;
      if (fallback.vimeoId) setVimeoId(fallback.vimeoId);
      if (fallback.vimeoHash) setVimeoHash(fallback.vimeoHash);
      if (fallback.mp4DownloadUrl) setDownloadUrl(fallback.mp4DownloadUrl);
      if (isDemoMode) {
        setComments(readDemoComments());
        setLiked(safeStorageGet(localStorage, DEMO_LIKE_KEY) === 'true');
        return;
      }
      try {
        const result = await publicFunction<{
          vimeo_id?: string; vimeo_hash?: string; mp4_url?: string; likes?: number; has_liked?: boolean; comments?: CommentItem[];
        }>({ action: 'config', browser_id: getBrowserId() });
        if (cancelled) return;
        if (result.vimeo_id) {
          setVimeoId(result.vimeo_id);
          setVimeoHash(result.vimeo_hash ?? '');
        }
        if (result.mp4_url) setDownloadUrl(result.mp4_url);
        setLikeCount(result.likes ?? 0);
        setLiked(Boolean(result.has_liked));
        setComments(result.comments ?? []);
      } catch {
        if (!cancelled) setCommentsError('Community features are temporarily unavailable. The video can still be watched.');
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [screen, view, reloadCommentsTick]);

  useEffect(() => {
    if (view !== 'public' || screen !== 'welcome' || isDemoMode || pageVisitTrackedRef.current) return;
    pageVisitTrackedRef.current = true;
    void publicFunction({ action: 'track', event_type: 'page_visit', browser_id: getBrowserId(), page: 'welcome' }).catch(() => undefined);
  }, [screen, view]);

  useEffect(() => {
    if (view !== 'public' || screen !== 'video' || isDemoMode) return;
    const browserId = getBrowserId();
    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void publicFunction({ action: 'track', event_type: 'page_heartbeat', browser_id: browserId, page: 'video' }).catch(() => undefined);
      }
    }, 120_000);
    return () => window.clearInterval(heartbeat);
  }, [screen, view]);

  useEffect(() => { setVideoError(false); }, [vimeoId]);

  useEffect(() => {
    if (!vimeoId || screen !== 'video' || view !== 'public' || !iframeRef.current) return;
    const player = new Player(iframeRef.current);
    const onPlay = () => {
      if (!isDemoMode) void publicFunction({ action: 'track', event_type: 'video_play', browser_id: getBrowserId(), page: 'video' }).catch(() => undefined);
    };
    const onPlayerError = () => setVideoError(true);
    player.on('play', onPlay);
    player.on('error', onPlayerError);
    let ready = false;
    const watchdog = window.setTimeout(() => { if (!ready) onPlayerError(); }, 12_000);
    player.ready().then(() => { ready = true; window.clearTimeout(watchdog); }).catch(() => { ready = true; window.clearTimeout(watchdog); onPlayerError(); });
    return () => { window.clearTimeout(watchdog); player.off('play', onPlay); player.off('error', onPlayerError); player.destroy().catch(() => undefined); };
  }, [vimeoId, screen, view]);

  const submitComment = async (event: FormEvent) => {
    event.preventDefault();
    const content = commentText.trim();
    if (content.length < 2 || content.length > 500) {
      showToast('Comments must contain 2–500 characters.');
      return;
    }
    setBusy(true);
    setCommentsError('');
    try {
      if (isDemoMode) {
        const now = new Date().toISOString();
        const next = [{ id: crypto.randomUUID(), content, created_at: now, expires_at: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString() }, ...readDemoComments()];
        safeStorageSet(localStorage, DEMO_COMMENTS_KEY, JSON.stringify(next));
        setComments(next);
      } else {
        const result = await publicFunction<{ comment: CommentItem }>({ action: 'comment_add', browser_id: getBrowserId(), content });
        if (result.comment) setComments((current) => [result.comment, ...current].slice(0, 50));
      }
      setCommentText('');
      showToast('Comment published.');
    } catch (error) {
      setCommentsError(error instanceof Error ? error.message : 'Comment could not be published. Please retry.');
    } finally { setBusy(false); }
  };

  const toggleLike = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (isDemoMode) {
        const next = !liked;
        setLiked(next);
        safeStorageSet(localStorage, DEMO_LIKE_KEY, String(next));
        setLikeCount((count) => Math.max(0, count + (next ? 1 : -1)));
      } else {
        const result = await publicFunction<{ liked: boolean; total_likes: number }>({ action: 'like_toggle', browser_id: getBrowserId() });
        setLiked(result.liked);
        setLikeCount(result.total_likes);
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Like could not be updated. Please retry.');
    } finally { setBusy(false); }
  };

  const verifySharedPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (!sharedPassword.trim()) return;
    setAuthError('');
    setBusy(true);
    try {
      if (isDemoMode) throw new Error('Member login activates after the Supabase setup is completed.');
      const result = await gateFunction<{ gate_token: string }>({ password: sharedPassword });
      setGateToken(result.gate_token);
      safeStorageSet(sessionStorage, 'pdh-gate-token', result.gate_token);
      setMemberStage('choose');
      setSharedPassword('');
    } catch (error) {
      setAuthError(friendlyAuthenticationMessage(error, 'shared'));
    } finally { setBusy(false); }
  };

  const signInMember = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedMember || !supabase || !gateToken) return;
    setAuthError('');
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: selectedMember.emailAlias, password: individualPassword });
      if (error) {
        if (/invalid login credentials/i.test(error.message)) throw new Error('INVALID_MEMBER_CREDENTIALS');
        throw new Error('AUTH_SERVICE_UNAVAILABLE');
      }
      const data = await memberFunction<DashboardData>({ action: 'dashboard', days: analyticsDays }, gateToken);
      setDashboard(data);
      setSettingsDraft(data.settings);
      setIndividualPassword('');
      setMemberPortalOpen(false);
      setView('dashboard');
      setProfileTab('overview');
    } catch (error) {
      await supabase.auth.signOut().catch(() => undefined);
      setAuthError(friendlyAuthenticationMessage(error, 'individual'));
    } finally { setBusy(false); }
  };

  const refreshDashboard = useCallback(async () => {
    if (!gateToken) return;
    setDashboardLoading(true);
    try {
      const data = await memberFunction<DashboardData>({ action: 'dashboard', days: analyticsDays }, gateToken);
      setDashboard(data);
      setSettingsDraft(data.settings);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Dashboard could not be refreshed.');
    } finally { setDashboardLoading(false); }
  }, [gateToken, analyticsDays, showToast]);

  useEffect(() => {
    if (view === 'dashboard') void refreshDashboard();
  }, [view, refreshDashboard]);

  // Keep the shared activity feed and live-visitor estimate fresh while a member
  // is actively viewing Overview or Analytics. This interval stays silent and
  // pauses automatically when the user switches to another tab or signs out.
  useEffect(() => {
    if (view !== 'dashboard' || !['overview', 'analytics'].includes(profileTab)) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshDashboard();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [view, profileTab, refreshDashboard]);

  useEffect(() => {
    if (screen !== 'video' || view !== 'public') setCommentPanelOpen(false);
  }, [screen, view]);

  const deleteComment = async (id: string) => {
    if (!dashboard) return;
    try {
      await memberFunction({ action: 'delete_comment', comment_id: id }, gateToken);
      setDashboard({ ...dashboard, comments: dashboard.comments.filter((comment) => comment.id !== id) });
      showToast('Comment deleted.');
    } catch (error) { showToast(error instanceof Error ? error.message : 'Comment could not be deleted.'); }
  };

  const saveSettings = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await memberFunction({ action: 'update_settings', settings: settingsDraft }, gateToken);
      showToast('Website settings saved.');
      await refreshDashboard();
    } catch (error) { showToast(error instanceof Error ? error.message : 'Settings could not be saved.'); }
  };

  const clearAnalytics = async () => {
    const confirmed = window.confirm('Clear all analytics event history? This cannot be undone. The public Like tally and active comments will remain unchanged.');
    if (!confirmed) return;
    try {
      await memberFunction({ action: 'clear_analytics' }, gateToken);
      showToast('Analytics cleared.');
      await refreshDashboard();
    } catch (error) { showToast(error instanceof Error ? error.message : 'Analytics could not be cleared.'); }
  };

  const exportAnalytics = async () => {
    try {
      const result = await memberFunction<{ events: { event_type: string; page: string; created_at: string }[]; truncated: boolean }>({ action: 'export_analytics', days: analyticsDays }, gateToken);
      const rows = [['Date', 'Event', 'Page'], ...result.events.map((event) => [event.created_at, event.event_type, event.page])];
      const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `physics-digital-hub-analytics-${analyticsDays}days.csv`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (result.truncated) showToast('Export reached the 100,000-event safety limit. Please export a shorter date range.');
    } catch (error) { showToast(error instanceof Error ? error.message : 'Export could not be created.'); }
  };

  const downloadMemberDirectory = () => {
    if (!dashboard) return;
    const rows = [
      ['Member code', 'Member name', 'Role', 'Designation'],
      ...dashboard.members.map((member) => [member.member_code, member.display_name, member.role, isProjectLeader(member.display_name) ? 'PROJECT LEADER' : '']),
    ];
    const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'physics-digital-hub-member-directory.csv';
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadProjectBackup = async () => {
    try {
      const backup = await memberFunction<Record<string, unknown>>({ action: 'project_backup' }, gateToken);
      const payload = JSON.stringify(backup, null, 2);
      const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `physics-digital-hub-backup-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Project backup downloaded.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Project backup could not be created.');
    }
  };

  const logout = async () => {
    await supabase?.auth.signOut();
    safeStorageRemove(sessionStorage, 'pdh-gate-token');
    setGateToken(''); setDashboard(null); setView('public'); setScreen('video');
    showToast('Signed out.');
  };

  const openMemberPortal = () => {
    setMemberStage('access'); setSelectedMember(null); setSharedPassword(''); setIndividualPassword(''); setAuthError('');
    setMemberPortalOpen(true);
  };

  const vimeoEmbedUrl = useMemo(() => {
    if (!vimeoId) return '';
    const params = new URLSearchParams({ dnt: '1', title: '0', byline: '0', portrait: '0', badge: '0' });
    if (vimeoHash) params.set('h', vimeoHash);
    return `https://player.vimeo.com/video/${encodeURIComponent(vimeoId)}?${params.toString()}`;
  }, [vimeoId, vimeoHash]);

  if (view === 'dashboard' && dashboard) {
    return (
      <div className="dashboard-shell">
        <SolarParticleCanvas />
        <header className="dash-topbar">
          <div className="dash-brand"><img src="/assets/sks-school-crest.webp" alt="S.K.S Public School crest" /><div><strong>PHYSICS DIGITAL HUB</strong><span>MEMBER CONTROL CENTRE</span></div></div>
          <div className="dash-user"><span className="role-pill"><ShieldCheck size={13}/>{dashboard.profile.role === 'admin' ? 'ADMINISTRATOR' : 'PROJECT MEMBER'}</span><span className="dash-user-name"><MemberName name={dashboard.profile.display_name}/></span><button className="icon-button" onClick={logout} aria-label="Sign out"><LogOut size={18}/></button></div>
        </header>
        <main className="dashboard-main">
          <div className="dash-heading"><div><p className="eyebrow">PRIVATE PROJECT AREA</p><h1 className="dash-welcome-title">Welcome, {dashboard.profile.display_name.split(' ')[0]}{isProjectLeader(dashboard.profile.display_name) && <> <ProjectLeaderBadge/></>}.</h1><p>Shared project workspace · S.K.S Public School</p></div><div className="dash-heading-actions">{dashboard.profile.role === 'admin' && <button className="secondary-button" onClick={() => void downloadProjectBackup()}><Download size={15}/> Backup</button>}<button className="secondary-button" onClick={() => void refreshDashboard()} disabled={dashboardLoading}><RefreshCw size={15} className={dashboardLoading ? 'spin' : ''}/> Refresh</button></div></div>
          <div className="dash-tabs">
            {[
              { id: 'overview', label: 'Overview', icon: Activity },
              { id: 'comments', label: 'Comments', icon: MessageCircle },
              { id: 'video', label: 'Video & updates', icon: Video },
              { id: 'analytics', label: 'Analytics', icon: BarChart3 },
              { id: 'members', label: 'Members', icon: Users },
            ].map((tab) => {
              const TabIcon = tab.icon;
              return <button key={tab.id} className={profileTab === tab.id ? 'dash-tab active' : 'dash-tab'} onClick={() => setProfileTab(tab.id as typeof profileTab)}><TabIcon size={16}/>{tab.label}</button>;
            })}
          </div>
          {profileTab === 'overview' && <>
            <div className="metric-grid">
              <Metric label="Page visits" value={dashboard.analytics.visits} icon={<Eye/>}/>
              <Metric label="Estimated visitors" value={dashboard.analytics.uniqueVisitors} icon={<Users/>}/>
              <Metric label="Video plays" value={dashboard.analytics.plays} icon={<Play/>}/>
              <Metric label="Likes" value={dashboard.analytics.likes} icon={<Heart/>}/>
            </div>
            <div className="dashboard-columns">
              <section className="panel-card" onPointerMove={handleCardPointerMove} onPointerLeave={handleCardPointerLeave}><div className="panel-title"><h2>Recent activity</h2><span>Latest events</span></div>{dashboard.events.slice(0, 7).length ? dashboard.events.slice(0, 7).map((event, index) => <div className="activity-row" key={`${event.created_at}-${index}`}><span className="activity-dot"/><div><strong>{event.event_type === 'page_visit' ? 'Project page visit' : event.event_type === 'video_play' ? 'Project video playback started' : 'Anonymous comment posted'}</strong><small>{formatTime(event.created_at)}</small></div></div>) : <EmptyState text="Analytics activity will appear here."/>}</section>
              <section className="panel-card" onPointerMove={handleCardPointerMove} onPointerLeave={handleCardPointerLeave}><div className="panel-title"><h2>Project team</h2><span>{dashboard.members.length} members</span></div>{dashboard.members.map((member) => <div className="team-row" key={member.id}><span className="avatar-mini">{member.display_name.slice(0,1)}</span><div><strong><MemberName name={member.display_name}/></strong><small>{member.role === 'admin' ? 'Administrator' : 'Project member'}</small></div>{member.role === 'admin' && <span className="tiny-tag">ADMIN</span>}</div>)}</section>
            </div>
            <p className="dash-footnote">All analytics are estimates based on privacy-friendly browser identifiers. They do not verify unique people.</p>
          </>}
          {profileTab === 'comments' && <section className="panel-card" onPointerMove={handleCardPointerMove} onPointerLeave={handleCardPointerLeave}><div className="panel-title"><div><h2>Community comments</h2><p>Anonymous comments expire after 72 hours. All eight members can delete them.</p></div><span>{dashboard.comments.length} active</span></div>{dashboard.comments.length ? dashboard.comments.map((comment) => <div className="moderation-row" key={comment.id}><div><p>{comment.content}</p><small>Published {formatTime(comment.created_at)}</small></div><button className="danger-icon" aria-label="Delete comment" onClick={() => void deleteComment(comment.id)}><Trash2 size={16}/></button></div>) : <EmptyState text="There are no active comments right now."/>}</section>}
          {profileTab === 'video' && <div className="dashboard-columns"><section className="panel-card" onPointerMove={handleCardPointerMove} onPointerLeave={handleCardPointerLeave}><div className="panel-title"><h2>Active project video</h2><span>{dashboard.profile.role === 'admin' ? 'ADMIN CONTROL' : 'READ ONLY'}</span></div><form className="settings-form" onSubmit={saveSettings}><label>Vimeo video ID<input value={settingsDraft.active_vimeo_id} onChange={(e) => setSettingsDraft({ ...settingsDraft, active_vimeo_id: e.target.value.replace(/[^0-9]/g, '') })} placeholder="Example: 123456789" disabled={dashboard.profile.role !== 'admin'}/></label><label>Vimeo privacy hash (only for unlisted videos)<input value={settingsDraft.active_vimeo_hash} onChange={(e) => setSettingsDraft({ ...settingsDraft, active_vimeo_hash: e.target.value.replace(/[^a-zA-Z0-9]/g, '') })} placeholder="Leave blank for public videos" disabled={dashboard.profile.role !== 'admin'}/></label><label>MP4 download URL<input type="url" value={settingsDraft.active_mp4_url} onChange={(e) => setSettingsDraft({ ...settingsDraft, active_mp4_url: e.target.value })} placeholder="https://..." disabled={dashboard.profile.role !== 'admin'}/></label>{dashboard.profile.role === 'admin' ? <><button className="primary-button" type="submit">Save video details</button><p className="permission-note"><LockKeyhole size={14}/> After replacing the video, update <code>public/emergency-links.json</code> in GitHub with the same Vimeo ID and public MP4 URL, then redeploy. This keeps the video fallback available if Supabase is unavailable.</p></> : <p className="permission-note"><LockKeyhole size={14}/> Only Aman Alam can upload, replace, or publish the active video.</p>}</form></section><section className="panel-card" onPointerMove={handleCardPointerMove} onPointerLeave={handleCardPointerLeave}><div className="panel-title"><h2>Website announcements</h2><span>{dashboard.profile.role === 'admin' ? 'ADMIN CONTROL' : 'READ ONLY'}</span></div><form className="settings-form" onSubmit={saveSettings}><label>Announcement<textarea rows={3} value={settingsDraft.announcement} onChange={(e) => setSettingsDraft({ ...settingsDraft, announcement: e.target.value })} disabled={dashboard.profile.role !== 'admin'} placeholder="Internal project announcement"/></label><label>Exhibition information<textarea rows={3} value={settingsDraft.exhibition_info} onChange={(e) => setSettingsDraft({ ...settingsDraft, exhibition_info: e.target.value })} disabled={dashboard.profile.role !== 'admin'} placeholder="Internal exhibition notes"/></label>{dashboard.profile.role === 'admin' ? <button className="primary-button" type="submit">Save project updates</button> : <p className="permission-note"><LockKeyhole size={14}/> These management fields are administrator-controlled.</p>}</form></section></div>}
          {profileTab === 'analytics' && <section className="panel-card" onPointerMove={handleCardPointerMove} onPointerLeave={handleCardPointerLeave}><div className="panel-title"><div><h2>Project analytics</h2><p>Stored until the administrator manually clears them.</p></div><select value={analyticsDays} onChange={(e) => setAnalyticsDays(Number(e.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select></div><div className="metric-grid compact"><Metric label="Visits" value={dashboard.analytics.visits} icon={<Eye/>}/><Metric label="Unique visitors*" value={dashboard.analytics.uniqueVisitors} icon={<Users/>}/><Metric label="Video plays" value={dashboard.analytics.plays} icon={<Play/>}/><Metric label="Unique viewers*" value={dashboard.analytics.uniqueViewers} icon={<Video/>}/><Metric label="Estimated active (5m)" value={dashboard.analytics.liveVisitorsEstimate} icon={<Activity/>}/><Metric label="Likes" value={dashboard.analytics.likes} icon={<Heart/>}/><Metric label="Comments" value={dashboard.analytics.comments} icon={<MessageCircle/>}/></div><AnalyticsChart data={dashboard.daily}/><div className="analytics-actions"><button className="secondary-button" onClick={() => void exportAnalytics()}><FileSpreadsheet size={16}/> Export CSV</button>{dashboard.profile.role === 'admin' && <button className="danger-button" onClick={() => void clearAnalytics()}><Trash2 size={15}/> Clear analytics history</button>}</div><p className="dash-footnote">*Unique visitor and viewer figures are estimates, not verified people. Browser storage changes or multiple devices may affect them.</p></section>}
          {profileTab === 'members' && <section className="panel-card" onPointerMove={handleCardPointerMove} onPointerLeave={handleCardPointerLeave}><div className="panel-title"><div><h2>Project member accounts</h2><p>Eight individual accounts · one administrator · no password recovery</p></div><button className="secondary-button" onClick={downloadMemberDirectory}><FileSpreadsheet size={15}/> Export directory</button></div><div className="member-directory">{dashboard.members.map((member) => <div className="member-directory-card" key={member.id}><span className="avatar-mini">{member.member_code}</span><div className="member-directory-main"><strong><MemberName name={member.display_name}/></strong><small>Account status: Provisioned</small></div><span className={member.role === 'admin' ? 'tiny-tag' : 'member-tag'}>{member.role === 'admin' ? 'ADMIN' : 'MEMBER'}</span></div>)}</div><p className="permission-note"><LockKeyhole size={14}/> This directory never displays passwords. Passwords are entered locally during account setup. No password-reset feature is enabled. Aman remains the sole administrator.</p></section>}
        </main>
        <footer className="dashboard-footer">PHYSICS DIGITAL HUB <span>·</span> DUAL AXIS SOLAR TRACKER <span>·</span> PRIVATE MEMBER AREA</footer>
        {toast && <div className="toast"><Check size={16}/>{toast}</div>}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <SolarParticleCanvas />
      <div className="ambient ambient-one"/><div className="ambient ambient-two"/>
      {screen === 'welcome' && <main className="intro-screen welcome-screen">
        <div className="top-meta"><span className="school-lockup"><img src="/assets/sks-school-crest.webp" alt=""/><School size={14}/> S.K.S PUBLIC SCHOOL</span><span>ANNUAL EXHIBITION · PHYSICS</span></div>
        <div className="welcome-layout">
          <div className="welcome-copy">
            <div className="live-label"><span/> SCHOOL PROJECT PRESENTATION</div>
            <p className="pretitle">PROUDLY PRESENTS</p>
            <h1>WELCOME TO<br/><span>PHYSICS DIGITAL HUB</span></h1>
            <p className="welcome-subtitle">Explore how a solar panel follows the Sun across two axes.</p>
            <div className="welcome-rule"><span/><small>A SCHOOL ANNUAL EXHIBITION PROJECT</small></div>
            <div className="welcome-cta-zone" ref={welcomeCtaZoneRef}>
              <WelcomeTeamButton3D buttonRef={meetTeamBtnRef} onActivate={handleMeetTeamClick} />
              <FloatingCloudGuidance3D
                screenVariant="welcome"
                visible={guidanceVisible}
                dismissed={guidanceDismissed}
                ctaZoneRef={welcomeCtaZoneRef}
                buttonRef={meetTeamBtnRef}
              />
            </div>
          </div>
          <div className="welcome-art">
            <div className="art-orbit orbit-a"/><div className="art-orbit orbit-b"/>
            <aside
              className="tracker-telemetry-hud"
              data-testid="tracker-telemetry-hud"
              data-tracker-status={tracker3dStatus}
              data-alignment-status={trackerTelemetry.status}
              aria-label="Simulated Dual Axis Solar Tracker telemetry"
            >
              <div className="tracker-hud-head">
                <span className="tracker-hud-demo">SIMULATED DEMONSTRATION</span>
                <span className={`tracker-hud-active ${tracker3dStatus === 'fallback' ? 'is-static' : ''}`}>
                  <i className="tracker-hud-dot" aria-hidden="true" />
                  {tracker3dStatus === 'fallback' ? 'STATIC VIEW' : 'DUAL AXIS ACTIVE'}
                </span>
              </div>
              <div className="tracker-hud-metrics">
                <div className="tracker-hud-cell">
                  <span>AZIMUTH</span>
                  <strong>{trackerTelemetry.azimuthDeg >= 0 ? `+${trackerTelemetry.azimuthDeg}°` : `${trackerTelemetry.azimuthDeg}°`}</strong>
                </div>
                <div className="tracker-hud-cell">
                  <span>ELEVATION</span>
                  <strong>{trackerTelemetry.panelElevationDeg}°</strong>
                </div>
                <div className="tracker-hud-cell">
                  <span>SUN POS</span>
                  <strong>
                    {trackerTelemetry.sunAzimuthDeg >= 0 ? `+${trackerTelemetry.sunAzimuthDeg}°` : `${trackerTelemetry.sunAzimuthDeg}°`} · {trackerTelemetry.sunAltitudeDeg}°
                  </strong>
                </div>
                <div className="tracker-hud-cell">
                  <span>ALIGNMENT</span>
                  <strong className={`is-${trackerTelemetry.status.toLowerCase()}`}>
                    {trackerTelemetry.status} · {trackerTelemetry.alignmentErrorDeg.toFixed(1)}°
                  </strong>
                </div>
              </div>
            </aside>
            <div className={`solar-tracker-3d-stage ${tracker3dStatus === 'ready' ? 'is-ready' : ''}`}>
              {tracker3dStatus !== 'fallback' && (
                <Tracker3DErrorBoundary onError={() => setTracker3dStatus('fallback')}>
                  <Suspense fallback={null}>
                    <SolarTracker3D
                      onReady={() => setTracker3dStatus('ready')}
                      onUnavailable={() => setTracker3dStatus('fallback')}
                      onTelemetryChange={setTrackerTelemetry}
                    />
                  </Suspense>
                </Tracker3DErrorBoundary>
              )}
              {tracker3dStatus === 'ready' && trackerTelemetry.sunHighlighted && trackerTelemetry.sunLabelPos && (
                <div
                  className="sun-callout-badge"
                  data-testid="sun-callout-badge"
                  style={{
                    left: `${trackerTelemetry.sunLabelPos.xPct}%`,
                    top: `${trackerTelemetry.sunLabelPos.yPct}%`,
                  }}
                >
                  <span>SIMULATED SUN</span>
                  <small>ALT {trackerTelemetry.sunAltitudeDeg}°</small>
                </div>
              )}
              <div className="solar-tracker-fallback" aria-hidden={tracker3dStatus === 'ready'}>
                <SolarTrackerBlueprint/>
              </div>
            </div>
            <div className="crest-medallion"><img src="/assets/sks-school-crest.webp" alt="S.K.S Public School emblem with the motto Knowledge, Wisdom, Success"/></div>
            {tracker3dStatus === 'ready' && <span className="tracker-hint">DRAG TO INSPECT · TAP OR HOVER SUN</span>}
            <div className="art-corner corner-one"/><div className="art-corner corner-two"/>
          </div>
        </div>
        <div className="intro-bottom"><span>DUAL AXIS SOLAR TRACKER</span><span className="intro-progress intro-progress-stage1"><i/></span><span>01 / 03</span></div>
      </main>}

      {screen === 'members' && (
        <main
          ref={teamScreenRef}
          className={`intro-screen members-screen is-orchestrated ${teamRevealState.complete ? 'is-sequence-complete' : 'is-choreographing'}`}
          data-testid="team-showcase"
          data-active-concept={teamRevealState.activeConcept ?? 'complete'}
          data-auto-follow-state={scrollFollowState}
          onPointerMove={handleTeamStagePointerMove}
          onPointerLeave={handleTeamStagePointerLeave}
        >
          <TeamShowcaseAtmosphere
            activeConcept={teamRevealState.activeConcept}
            sequenceComplete={teamRevealState.complete}
          />
          <div className="members-header">
            <p className="eyebrow">THE TEAM BEHIND THE MODEL · S.K.S PUBLIC SCHOOL</p>
            <h1>
              <ScrambleText text="BUILT BY" disableScramble className="hero-reveal-line hero-reveal-1" />
              <br/>
              <span><ScrambleText text="EIGHT." disableScramble className="hero-reveal-line hero-reveal-2" /></span>
              <br/>
              <span className="hero-reveal-line hero-reveal-3">DRIVEN BY ONE VISION.</span>
            </h1>
            <p>Meet the project team of S.K.S Public School.</p>
          </div>
          <div className="credits-list" role="list">
            {MEMBERS.map((member, index) => {
              const designation = getMemberDesignation(member.code);
              const identity = getMemberIdentityProfile(member.code);
              const timing = getCardRevealTiming(index);
              const revealSpec = getMemberRevealSpec(member.code);
              const phase = teamRevealState.phases[index] ?? 'settled';
              const isTagVisible = Boolean(designation && teamRevealState.tagVisible[index]);
              return (
                <article
                  className={`credit-line is-${identity.tier} is-${identity.variant} is-${phase} reveal-concept-${revealSpec.concept} ${designation ? `has-designation is-${designation.kind}` : ''}`.trim()}
                  key={member.code}
                  role="listitem"
                  tabIndex={phase === 'waiting' ? -1 : 0}
                  data-member-code={member.code}
                  data-reveal-phase={phase}
                  data-reveal-concept={revealSpec.concept}
                  data-aman-architect-reveal={member.code === '01' ? 'the-architect-of-light' : undefined}
                  aria-label={`${member.code} ${member.name}${designation ? `, ${designation.label}` : ''}`}
                  onPointerMove={handleCardPointerMove}
                  onPointerLeave={handleCardPointerLeave}
                  style={{
                    animationDelay: `${index * 300}ms`,
                    '--sheen-delay': `${timing.sheenDelayMs}ms`,
                    '--name-extrusion': `${identity.extrusionDepthPx}px`,
                    '--name-elevation': `${identity.elevationZPx}px`,
                  } as CSSProperties}
                >
                  {designation && (
                    <DesignationTag3D
                      designation={designation}
                      revealConcept={revealSpec.concept}
                      visible={isTagVisible}
                    />
                  )}
                  {member.code === '01' && <AmanOuterChassis phase={phase} />}
                  <span className="credit-chassis-extrude" aria-hidden="true" />
                  <div className="credit-plate">
                    <div className="credit-plate-cavity" aria-hidden="true" />
                    <span className="credit-name-halo" aria-hidden="true" />
                    <CardPrecisionAccents variant={identity.variant} />
                    <MemberCinematicIntroStage concept={revealSpec.concept} phase={phase} />
                    <div className="credit-plate-head">
                      <span className="credit-number">{member.code}</span>
                      <span className="credit-axis-mark" aria-hidden="true"><i /></span>
                    </div>
                    <div className="credit-name">
                      <DimensionalMemberName
                        nameText={member.name}
                        revealDelayMs={revealSpec.nameRevealOffsetMs}
                        concept={revealSpec.concept}
                        phase={phase}
                      >
                        <MemberName name={member.name} showInlineBadge={false} />
                      </DimensionalMemberName>
                    </div>
                    <div className="credit-plate-foot" aria-hidden="true">
                      <span className="credit-rule" />
                      <span className="credit-mark" />
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          <div className="team-solar-marquee" aria-hidden="true"><div className="team-solar-marquee-track"><span>DUAL AXIS TRACKING</span><i>✦</i><span>SOLAR ENERGY</span><i>✦</i><span>PHYSICS IN ACTION</span><i>✦</i><span>RENEWABLE TECHNOLOGY</span><i>✦</i><span>DUAL AXIS TRACKING</span><i>✦</i><span>SOLAR ENERGY</span><i>✦</i><span>PHYSICS IN ACTION</span><i>✦</i><span>RENEWABLE TECHNOLOGY</span><i>✦</i></div></div>
          <div className="team-tagline"><span/> EIGHT MEMBERS. ONE VISION.</div>
          <div className="members-cta-zone" ref={membersCtaZoneRef}>
            <WatchExplanationButton3D
              buttonRef={watchExplanationBtnRef}
              onActivate={handleWatchExplanationClick}
            />
            <FloatingCloudGuidance3D
              screenVariant="members"
              visible={membersGuidanceVisible}
              dismissed={membersGuidanceDismissed}
              ctaZoneRef={membersCtaZoneRef}
              buttonRef={watchExplanationBtnRef}
            />
          </div>
          <div className="intro-bottom"><span>PROJECT CREDITS</span><span className="intro-progress intro-progress-stage2"><i className="progress-two"/></span><span>02 / 03</span></div>
        </main>
      )}

      {screen === 'video' && <main className="video-experience">
        <header className="public-header"><div className="public-brand"><img src="/assets/sks-school-crest.webp" alt="S.K.S Public School logo"/><div><strong>PHYSICS DIGITAL HUB</strong><span>S.K.S PUBLIC SCHOOL · ANNUAL EXHIBITION</span></div></div><div className="public-header-right"><span className="project-chip"><span/> PROJECT LIVE</span><button className="icon-button member-entry" onClick={openMemberPortal} aria-label="Open member access" title="Member access"><UserRound size={19}/></button></div></header>
        <div className="video-heading"><div><p className="eyebrow">THE PROJECT FILM · PRESENTATION 03</p><h1>FOLLOW THE SUN.<br/><span>ACROSS TWO AXES.</span></h1></div><div className="video-heading-mark"><i/> DUAL AXIS SOLAR TRACKER <i/></div></div>
        <section className={`video-grid ${commentPanelOpen ? 'comments-open' : ''}`}>
          <div className="video-column"><div className="player-shell"><div className="player-topline"><span><i/> MAIN PROJECT FILM</span><span>PHYSICS DIGITAL HUB / 001</span></div>{vimeoEmbedUrl ? <><iframe ref={iframeRef} src={vimeoEmbedUrl} title="Dual Axis Solar Tracker project video" loading="eager" allow="fullscreen; picture-in-picture; clipboard-write; encrypted-media; web-share" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" onError={() => setVideoError(true)}/>{videoError && <div className="video-error-overlay"><p>Embedded playback is unavailable right now.</p><div>{vimeoId && <a href={`https://vimeo.com/${encodeURIComponent(vimeoId)}${vimeoHash ? `/${encodeURIComponent(vimeoHash)}` : ''}`} target="_blank" rel="noreferrer">OPEN VIDEO ON VIMEO <ExternalLink size={13}/></a>}{downloadUrl && <a href={downloadUrl} target="_blank" rel="noreferrer">DOWNLOAD MP4 <Download size={13}/></a>}<a href="/emergency.html">OPEN EMERGENCY VIDEO PAGE <ExternalLink size={13}/></a></div></div>}</> : <div className="video-placeholder"><div className="placeholder-rings"><div><Play size={28}/></div></div><p className="eyebrow">PROJECT VIDEO</p><h2>THE EXPLAINER FILM<br/><span>WILL APPEAR HERE</span></h2><p>The video player activates when the Vimeo video ID is configured.</p><span className="placeholder-code">VIDEO MODULE · READY FOR CONTENT</span></div>}</div>
            <div className="video-actions"><button className={liked ? 'like-button is-liked' : 'like-button'} onClick={() => void toggleLike()} disabled={busy}><Heart size={18} fill={liked ? 'currentColor' : 'none'}/><span>{liked ? 'LIKED' : 'LIKE'}</span><b>{likeCount.toLocaleString('en-IN')}</b></button><button className="comment-open" onClick={() => setCommentPanelOpen(!commentPanelOpen)} aria-expanded={commentPanelOpen} aria-controls="public-comments-panel"><MessageCircle size={18}/><span>COMMENTS</span><b>{comments.length}</b></button>{downloadUrl ? <a className="download-button" href={downloadUrl} target="_blank" rel="noreferrer"><Download size={17}/> DOWNLOAD MP4 <ExternalLink size={12}/></a> : <span className="download-pending"><ArrowDownToLine size={16}/> DOWNLOAD AVAILABLE SOON</span>}</div>
          </div>
          {commentPanelOpen && <section id="public-comments-panel" className="comments-panel" aria-label="Anonymous project comments" aria-live="polite"><div className="comments-heading"><div><p className="eyebrow">COMMUNITY</p><h2>Project comments</h2></div><button className="icon-button" onClick={() => setCommentPanelOpen(false)} aria-label="Close comments"><X size={18}/></button></div><form className="comment-form" onSubmit={submitComment}><textarea rows={2} value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder="Write an anonymous comment..." maxLength={500}/><div><small>Anonymous · Automatically removed after 72 hours</small><button className="primary-button" disabled={busy || !commentText.trim()} type="submit">Publish <ArrowRight size={15}/></button></div></form>{commentsError && <div className="inline-error"><span>{commentsError}</span><button onClick={() => setReloadCommentsTick((tick) => tick + 1)}><RefreshCw size={13}/> Retry</button></div>}<div className="comment-list">{comments.length ? comments.map((comment) => <article className="comment-card" key={comment.id}><div className="comment-avatar"><MessageCircle size={14}/></div><div><p>{comment.content}</p><small>ANONYMOUS · {formatTime(comment.created_at)}</small></div></article>) : <div className="empty-comments"><MessageCircle size={22}/><span>No comments yet. Start the conversation.</span></div>}</div></section>}
        </section>
        <footer className="public-footer compact-public-footer"><span>S.K.S PUBLIC SCHOOL</span><span>DUAL AXIS SOLAR TRACKER</span></footer>
      </main>}

      {memberPortalOpen && <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setMemberPortalOpen(false); }}><section className="access-modal"><button className="modal-close icon-button" onClick={() => setMemberPortalOpen(false)} aria-label="Close access panel"><X size={18}/></button><div className="modal-logo"><img src="/assets/sks-school-crest.webp" alt="S.K.S School crest"/></div><p className="eyebrow">PHYSICS DIGITAL HUB</p><h2>{memberStage === 'access' ? 'Choose your access' : memberStage === 'shared' ? 'Project member access' : memberStage === 'choose' ? 'Select your profile' : 'Member verification'}</h2><p className="modal-subtitle">{memberStage === 'access' ? 'Continue as a visitor or enter the private project area.' : memberStage === 'shared' ? 'Enter the shared website password to continue.' : memberStage === 'choose' ? 'Select your own name to continue.' : <>Enter the individual password for {selectedMember && <MemberName name={selectedMember.name}/>}.</>}</p>
            {memberStage === 'access' && <div className="access-choices"><button className="access-choice" onPointerMove={handleCardPointerMove} onPointerLeave={handleCardPointerLeave} onClick={() => { setMemberPortalOpen(false); setView('public'); setScreen('welcome'); }}><span className="choice-icon"><Eye size={20}/></span><span><strong>Viewer</strong><small>Open the public project experience</small></span><ArrowRight size={17}/></button><button className="access-choice" onPointerMove={handleCardPointerMove} onPointerLeave={handleCardPointerLeave} onClick={() => { setAuthError(''); setMemberStage('shared'); }}><span className="choice-icon"><LockKeyhole size={20}/></span><span><strong>Project Member</strong><small>Access your private member profile</small></span><ArrowRight size={17}/></button></div>}
            {memberStage === 'shared' && <form className="modal-form" onSubmit={verifySharedPassword}><label>Shared website password<input autoComplete="current-password" type="password" value={sharedPassword} onChange={(e) => { setSharedPassword(e.target.value); setAuthError(''); }} placeholder="Enter shared password" required/></label>{authError && <p className="auth-feedback" role="alert"><ShieldCheck size={15}/>{authError}</p>}<button className="primary-button full-button" type="submit" disabled={busy || isDemoMode}>{busy ? 'VERIFYING…' : 'VERIFY & CONTINUE'} <ArrowRight size={15}/></button>{isDemoMode && <small className="setup-note"><LockKeyhole size={13}/> Member login activates after Supabase setup.</small>}<button className="text-back" type="button" onClick={() => { setAuthError(''); setMemberStage('access'); }}><ArrowLeft size={14}/> Back to access choices</button></form>}
            {memberStage === 'choose' && <div className="member-picker"><div className="member-card-grid">{MEMBERS.map((member) => <button className="member-card" key={member.code} onPointerMove={handleCardPointerMove} onPointerLeave={handleCardPointerLeave} onClick={() => { setAuthError(''); setSelectedMember(member); setMemberStage('individual'); }}><span>{member.code}</span><strong><MemberName name={member.name}/></strong><small>{member.role === 'admin' ? 'ADMINISTRATOR' : 'PROJECT MEMBER'}</small></button>)}</div><button className="text-back" onClick={() => setMemberStage('shared')}><ArrowLeft size={14}/> Back</button></div>}
            {memberStage === 'individual' && <form className="modal-form" onSubmit={signInMember}><div className="selected-member"><span>{selectedMember?.code}</span><strong>{selectedMember && <MemberName name={selectedMember.name}/>}</strong><small>{selectedMember?.role === 'admin' ? 'ADMINISTRATOR' : 'PROJECT MEMBER'}</small></div><label>Individual password<input type="password" autoComplete="current-password" value={individualPassword} onChange={(e) => { setIndividualPassword(e.target.value); setAuthError(''); }} placeholder="Enter your individual password" required/></label>{authError && <p className="auth-feedback" role="alert"><ShieldCheck size={15}/>{authError}</p>}<button className="primary-button full-button" type="submit" disabled={busy}>{busy ? 'SIGNING IN…' : 'OPEN PERSONAL PROFILE'} <ArrowRight size={15}/></button><button className="text-back" type="button" onClick={() => { setAuthError(''); setMemberStage('choose'); }}><ArrowLeft size={14}/> Choose another member</button></form>}
            <div className="modal-security"><ShieldCheck size={14}/> Secure member access · Individual accounts</div>
          </section></div>}
      {toast && view === 'public' && <div className="toast"><Check size={16}/>{toast}</div>}
    </div>
  );
}

function Metric({ label, value, icon }: { label: string; value: number; icon: ReactNode }) {
  return <div className="metric-card" onPointerMove={handleCardPointerMove} onPointerLeave={handleCardPointerLeave}><span className="metric-icon">{icon}</span><div><small>{label}</small><strong>{value.toLocaleString('en-IN')}</strong></div></div>;
}

function AnalyticsChart({ data }: { data: { date: string; visits: number; plays: number }[] }) {
  const maxValue = Math.max(1, ...data.flatMap((item) => [item.visits, item.plays]));
  const labelEvery = Math.max(1, Math.ceil(data.length / 10));
  return <section className="analytics-chart"><div className="chart-heading"><strong>Daily activity</strong><div className="chart-legend"><span><i className="legend-visits"/> Page visits</span><span><i className="legend-plays"/> Video plays</span></div></div><div className="chart-bars">{data.map((item, index) => <div className="chart-day" key={item.date} title={`${item.date} · ${item.visits} visits · ${item.plays} plays`}><div className="chart-column"><i className="chart-visit-bar" style={{ height: `${Math.max(item.visits ? 3 : 0, item.visits / maxValue * 100)}%` }}/><i className="chart-play-bar" style={{ height: `${Math.max(item.plays ? 3 : 0, item.plays / maxValue * 100)}%` }}/></div><small>{index % labelEvery === 0 || index === data.length - 1 ? new Date(`${item.date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}</small></div>)}</div><p className="chart-footnote">Daily counts are grouped by date. Hover or tap a bar to inspect its totals.</p></section>;
}

function EmptyState({ text }: { text: string }) {
  return <div className="empty-state"><Activity size={20}/><span>{text}</span></div>;
}

export default App;
