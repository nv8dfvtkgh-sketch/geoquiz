// Calendrier de l'Avent (1er → 24 décembre) : 24 cases, un sapin qui perd une boule par jour,
// l'animation d'ouverture (le sapin approche, se balance, la boule tombe et se brise),
// puis le quiz du jour. Classements du jour et général, historique, son désactivable.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ALBUM } from '../../shared/stickers';
import { ADVENT_STEPS, adventToday, casaDay } from '../../shared/advent';
import type { Names } from '../../shared/protocol';
import { savedAuth } from '../account';
import { askAccount } from '../guest';
import { createGame } from '../net';
import { useApp } from '../state';
import { calm } from '../fx';

interface DayRes { ok: number; n: number; ms: number; pts: number; at: number; l?: 1 }
interface Row { rank: number; p: string; av: string; c?: string; pts: number; ms: number; n?: number; ok?: number; me: boolean }
export interface AdventData {
  today: number; day: number; players: number; signedIn: boolean;
  themes: { day: number; e: string; n: Names }[];
  me: { days: Record<string, DayRes>; pts: number; ms: number; rank: number | null; dayRank: number | null; done: number; correct: number } | null;
  general: Row[]; daily: Row[]; steps?: number[];
}

const SOUND_KEY = 'gq.advSound';
const DEMO_KEY = 'gq.advDemo';
/** Mode démonstration (administration) : jour simulé, rien n'est enregistré. */
export function adventDemoDay(): number | null {
  try { const v = Number(sessionStorage.getItem(DEMO_KEY)); return v >= 1 && v <= 24 ? v : null; } catch { return null; }
}
export function setAdventDemo(day: number | null, themes?: { e: string; n: Names }[]) {
  try {
    if (day) { sessionStorage.setItem(DEMO_KEY, String(day)); sessionStorage.setItem(`${DEMO_KEY}.t`, JSON.stringify(themes ?? [])); }
    else { sessionStorage.removeItem(DEMO_KEY); sessionStorage.removeItem(`${DEMO_KEY}.t`); }
  } catch { /* ignoré */ }
}
function demoThemes(): { e: string; n: Names }[] {
  try { return JSON.parse(sessionStorage.getItem(`${DEMO_KEY}.t`) ?? '[]'); } catch { return []; }
}

// ------------------------------------------------------------------ sons (synthétisés, coupés par défaut)
let ctx: AudioContext | null = null;
function tone(freq: number, at: number, dur: number, type: OscillatorType = 'sine', vol = 0.18) {
  try {
    ctx ??= new AudioContext();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, ctx.currentTime + at);
    g.gain.linearRampToValueAtTime(vol, ctx.currentTime + at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + dur);
    o.connect(g).connect(ctx.destination);
    o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + dur + 0.05);
  } catch { /* son indisponible */ }
}
const SFX = {
  bells: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, i * 0.12, 0.6, 'triangle', 0.12)),
  glow: () => tone(1318, 0, 0.8, 'sine', 0.1),
  crash: () => { for (let i = 0; i < 9; i++) tone(2000 + Math.random() * 3000, i * 0.025, 0.25, 'triangle', 0.06); },
  magic: () => [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.1 + i * 0.09, 0.9, 'sine', 0.08)),
  rustle: () => { for (let i = 0; i < 6; i++) tone(300 + Math.random() * 200, i * 0.08, 0.15, 'sawtooth', 0.015); },
  snap: () => tone(2600, 0, 0.05, 'square', 0.05),
};

// ------------------------------------------------------------------ sapin : 6 étages, neige, guirlande, 24 boules
const TIERS = Array.from({ length: 6 }, (_, i) => { const top = 30 + i * 50; return { top, bottom: top + 92, hw: 40 + i * 21 }; });
const ROWS = [2, 3, 4, 5, 5, 5];
const PAL = ['#E8443A', '#F5C451', '#4AA3DF', '#E86FA8', '#F08A24', '#9B6BE0'];
const BALLS = (() => {
  const out: { n: number; x: number; y: number; c: string }[] = [];
  let n = 0;
  ROWS.forEach((k, r) => {
    const t = TIERS[r], w = t.hw * 0.72, y = t.bottom - 26;
    for (let i = 0; i < k; i++) { n++; out.push({ n, x: Math.round(160 - w + (2 * w * i) / (k - 1)), y: y + (i % 2 ? 7 : 0), c: n === 24 ? '#F5C451' : PAL[n % PAL.length] }); }
  });
  return out;
})();
/** Un étage : bord inférieur en festons (branches), côté gauche éclairé, côté droit dans l'ombre. */
function tierPath(t: { top: number; bottom: number; hw: number }, side?: 'right') {
  const n = 5, step = (2 * t.hw) / n;
  let d = `M160 ${t.top} Q${160 - t.hw * 0.45} ${t.top + 48} ${160 - t.hw} ${t.bottom}`;
  for (let i = 0; i < n; i++) { const x0 = 160 - t.hw + i * step; d += ` Q${x0 + step / 2} ${t.bottom - 14} ${x0 + step} ${t.bottom}`; }
  d += ` Q${160 + t.hw * 0.45} ${t.top + 48} 160 ${t.top} Z`;
  if (side === 'right') {
    d = `M160 ${t.top} L160 ${t.bottom - 6}`;
    for (let i = Math.ceil(n / 2); i < n; i++) { const x0 = 160 - t.hw + i * step; d += ` L${x0} ${t.bottom} Q${x0 + step / 2} ${t.bottom - 14} ${x0 + step} ${t.bottom}`; }
    d += ` Q${160 + t.hw * 0.45} ${t.top + 48} 160 ${t.top} Z`;
  }
  return d;
}
function snowPath(t: { top: number; bottom: number; hw: number }) {
  const n = 5, step = (2 * t.hw) / n;
  let d = `M${160 - t.hw} ${t.bottom}`;
  for (let i = 0; i < n; i++) { const x0 = 160 - t.hw + i * step; d += ` Q${x0 + step / 2} ${t.bottom - 14} ${x0 + step} ${t.bottom}`; }
  for (let i = n - 1; i >= 0; i--) { const x0 = 160 - t.hw + i * step; d += ` Q${x0 + step / 2} ${t.bottom - 24} ${x0} ${t.bottom - 7}`; }
  return d + ' Z';
}
const LIGHTS = TIERS.slice(1).flatMap((t, r) => {
  const a = { x: 160 - t.hw * 0.86, y: t.bottom - 52 }, b = { x: 160 + t.hw * 0.86, y: t.bottom - 40 }, c = { x: 160, y: t.bottom - 22 };
  const pts = [];
  for (let k = 1; k < 7 + r; k++) { const u = k / (7 + r); pts.push({ x: (1 - u) ** 2 * a.x + 2 * (1 - u) * u * c.x + u * u * b.x, y: (1 - u) ** 2 * a.y + 2 * (1 - u) * u * c.y + u * u * b.y }); }
  return [{ path: `M${a.x} ${a.y} Q${c.x} ${c.y} ${b.x} ${b.y}`, pts }];
});
const BULB = ['#FFD966', '#FF6B6B', '#7FD1FF', '#9BFFA8', '#FFB3E6'];

function Tree({ left, falling, glow, gifts = 3 }: { left: number; falling?: number; glow?: number; gifts?: number }) {
  // Boules encore accrochées : celles des jours à venir (et celle du jour tant qu'elle n'est pas tombée).
  return (
    <div className="adv-tree-art">
      <svg width="320" height="440" viewBox="0 0 320 440" aria-hidden="true">
        <defs>
          <linearGradient id="advG" x1="0" x2="1"><stop offset="0" stopColor="#2FA567" /><stop offset=".55" stopColor="#1C7F4C" /><stop offset="1" stopColor="#0F5A34" /></linearGradient>
          <radialGradient id="advStar"><stop offset="0" stopColor="#FFF6C8" stopOpacity=".95" /><stop offset="1" stopColor="#F5C451" stopOpacity="0" /></radialGradient>
          <linearGradient id="advPot" x1="0" x2="1"><stop offset="0" stopColor="#D8433A" /><stop offset="1" stopColor="#9E2A22" /></linearGradient>
        </defs>
        <rect x="148" y="376" width="24" height="30" rx="3" fill="#6E4122" />
        <path d="M120 402 h80 l-8 34 h-64 z" fill="url(#advPot)" />
        <rect x="116" y="398" width="88" height="10" rx="3" fill="#F5C451" />
        {TIERS.slice().reverse().map((t, i) => (
          <g key={i}>
            <path d={tierPath(t)} fill="url(#advG)" />
            <path d={tierPath(t, 'right')} fill="#0B4A2B" opacity=".35" />
            <path d={snowPath(t)} fill="#F4F8FF" opacity=".92" />
          </g>
        ))}
        {LIGHTS.map((l, i) => (
          <g key={i}>
            <path d={l.path} stroke="#2B2B2B" strokeWidth="1.2" fill="none" opacity=".55" />
            {l.pts.map((p, k) => <circle key={k} className="adv-bulb" cx={p.x} cy={p.y} r="3.2" fill={BULB[(i + k) % BULB.length]} style={{ animationDelay: `${((i * 3 + k) % 7) * 0.23}s` }} />)}
          </g>
        ))}
        <circle cx="160" cy="24" r={left === 0 ? 40 : 26} fill="url(#advStar)" className="adv-star-glow" />
        <path d="M160 2 l7.5 15.5 17 2.4 -12.3 12 2.9 17 -15.1-8 -15.1 8 2.9-17 -12.3-12 17-2.4z" fill="#F5C451" stroke="#FFE9A8" strokeWidth="1.5" className={left === 0 ? 'adv-star-on' : ''} />
        {gifts > 0 && (
          <g className="adv-gifts-svg">
            {[[52, 404, 34, '#E8443A', '#F5C451'], [230, 408, 30, '#4AA3DF', '#FFFFFF'], [86, 414, 24, '#9B6BE0', '#F5C451'], [262, 418, 20, '#F5C451', '#E8443A'], [24, 418, 22, '#2FA567', '#FFFFFF']].slice(0, gifts).map(([x, y, s, c, r], i) => (
              <g key={i}>
                <rect x={x as number} y={y as number} width={s as number} height={(s as number) * 0.85} rx="3" fill={c as string} />
                <rect x={(x as number) + (s as number) / 2 - 3} y={y as number} width="6" height={(s as number) * 0.85} fill={r as string} />
                <rect x={x as number} y={(y as number) + (s as number) * 0.32} width={s as number} height="5" fill={r as string} />
                <path d={`M${(x as number) + (s as number) / 2} ${y} q-9 -10 -12 -2 q4 6 12 2 q9 -10 12 -2 q-4 6 -12 2`} fill={r as string} />
              </g>
            ))}
          </g>
        )}
      </svg>
      {BALLS.filter((b) => b.n > 24 - left && b.n !== falling).map((b) => (
        <span key={b.n} className={`adv-ball ${b.n === glow ? 'glow' : ''} ${b.n === 24 ? 'gold' : ''}`} style={{ left: b.x, top: b.y, '--c': b.c, animationDelay: `${(b.n % 6) * -0.5}s` } as React.CSSProperties}><i>{b.n}</i></span>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ éclats : petit moteur de particules (canvas)
interface Part { x: number; y: number; vx: number; vy: number; r: number; rot: number; vr: number; life: number; max: number; c: string; kind: 'shard' | 'spark' | 'conf' | 'ring' | 'flash' }
function burstAt(canvas: HTMLCanvasElement, x: number, y: number, color: string, gold: boolean) {
  const g = canvas.getContext('2d');
  if (!g) return () => {};
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr; canvas.height = H * dpr; g.scale(dpr, dpr);
  const ps: Part[] = [];
  const shade = (hex: string, k: number) => { const n = parseInt(hex.slice(1), 16); const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
  ps.push({ x, y, vx: 0, vy: 0, r: 10, rot: 0, vr: 0, life: 0, max: 0.6, c: '#FFF6C8', kind: 'flash' });
  ps.push({ x, y, vx: 0, vy: 0, r: 6, rot: 0, vr: 0, life: 0, max: 0.8, c: gold ? '#FFE08A' : '#FFFFFF', kind: 'ring' });
  for (let i = 0; i < (gold ? 46 : 34); i++) {
    const a = -Math.PI * (0.05 + 0.9 * Math.random()), s = 180 + Math.random() * 360;
    ps.push({ x, y, vx: Math.cos(a) * s * (Math.random() < 0.5 ? -1 : 1), vy: Math.sin(a) * s, r: 4 + Math.random() * 9, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 18, life: 0, max: 1 + Math.random() * 0.6, c: shade(gold ? '#F5C451' : color, 0.7 + Math.random() * 0.7), kind: 'shard' });
  }
  for (let i = 0; i < (gold ? 50 : 26); i++) {
    const a = Math.random() * Math.PI * 2, s = 60 + Math.random() * 220;
    ps.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 120, r: 1.5 + Math.random() * 3, rot: 0, vr: 0, life: 0, max: 1.2 + Math.random() * 1.2, c: ['#FFE08A', '#FFFFFF', '#F5C451'][i % 3], kind: 'spark' });
  }
  if (gold) for (let i = 0; i < 120; i++) {
    ps.push({ x: Math.random() * W, y: -20 - Math.random() * H * 0.8, vx: (Math.random() - 0.5) * 60, vy: 120 + Math.random() * 160, r: 4 + Math.random() * 4, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10, life: 0, max: 3.6, c: ['#F5C451', '#E8443A', '#2FA567', '#FFFFFF', '#4AA3DF'][i % 5], kind: 'conf' });
  }
  let raf = 0, last = performance.now();
  const star = (cx: number, cy: number, r: number) => { g.beginPath(); for (let k = 0; k < 8; k++) { const rr = k % 2 ? r * 0.35 : r, a = (k * Math.PI) / 4; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.closePath(); g.fill(); };
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    g.clearRect(0, 0, W, H);
    let alive = 0;
    for (const p of ps) {
      p.life += dt;
      if (p.life > p.max) continue;
      alive++;
      const k = 1 - p.life / p.max;
      if (p.kind === 'flash') { const rad = 30 + 260 * (1 - k); const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad); gr.addColorStop(0, `rgba(255,246,200,${0.9 * k})`); gr.addColorStop(1, 'rgba(255,246,200,0)'); g.fillStyle = gr; g.fillRect(p.x - rad, p.y - rad, rad * 2, rad * 2); continue; }
      if (p.kind === 'ring') { g.strokeStyle = p.c; g.globalAlpha = k; g.lineWidth = 3 * k + 0.5; g.beginPath(); g.ellipse(p.x, p.y, 20 + 200 * (1 - k), 8 + 60 * (1 - k), 0, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1; continue; }
      p.vy += (p.kind === 'spark' ? 160 : p.kind === 'conf' ? 20 : 900) * dt;
      if (p.kind === 'shard' && p.y > y + 6 && p.vy > 0) { p.vy *= -0.35; p.vx *= 0.6; p.vr *= 0.5; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      g.globalAlpha = Math.min(1, k * 1.6);
      g.fillStyle = p.c;
      if (p.kind === 'spark') { star(p.x, p.y, p.r * (0.6 + 0.4 * Math.sin(p.life * 20))); }
      else {
        g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
        if (p.kind === 'conf') g.fillRect(-p.r / 2, -p.r, p.r, p.r * 2 * Math.abs(Math.cos(p.life * 6)));
        else { g.beginPath(); g.moveTo(-p.r, -p.r * 0.4); g.lineTo(p.r, -p.r * 0.1); g.lineTo(-p.r * 0.2, p.r * 0.7); g.closePath(); g.fill(); g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(-p.r * 0.5, -p.r * 0.3, p.r * 0.5, 1.4); }
        g.restore();
      }
      g.globalAlpha = 1;
    }
    if (alive) raf = requestAnimationFrame(frame); else g.clearRect(0, 0, W, H);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}

// ------------------------------------------------------------------ animation d'ouverture
type Step = 'far' | 'near' | 'sway' | 'glow' | 'snap' | 'fall' | 'burst' | 'reveal';
const GROUND = 432;
function Stage({ day, theme, sound, onClose, children }: { day: number; theme?: { e: string; n: Names }; sound: boolean; onClose: () => void; children: React.ReactNode }) {
  const { t, lang } = useApp();
  const [step, setStep] = useState<Step>(calm() ? 'reveal' : 'far');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const impact = useRef<HTMLSpanElement>(null);
  const stopBurst = useRef<() => void>(() => {});
  const gold = day === 24;
  const me = BALLS[day - 1];
  const play = () => {
    timers.current.forEach(clearTimeout); timers.current = []; stopBurst.current();
    if (calm()) { setStep('reveal'); return; }
    const at = (ms: number, s: Step, fx?: () => void) => timers.current.push(setTimeout(() => { setStep(s); if (sound && fx) fx(); }, ms));
    setStep('far');
    at(80, 'near', SFX.bells); at(1500, 'sway', SFX.rustle); at(2500, 'glow', SFX.glow); at(3500, 'snap', SFX.snap); at(3700, 'fall'); at(4550, 'burst', SFX.crash); at(5500, 'reveal', SFX.magic);
  };
  useEffect(() => { play(); return () => { timers.current.forEach(clearTimeout); stopBurst.current(); }; }, [day]);
  useEffect(() => {
    if (step !== 'burst' || !canvas.current || !impact.current) return;
    const c = canvas.current.getBoundingClientRect(), r = impact.current.getBoundingClientRect();
    stopBurst.current = burstAt(canvas.current, r.left - c.left, r.top - c.top, me.c, gold);
  }, [step]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  const fallen = ['snap', 'fall', 'burst', 'reveal'].includes(step);
  const shed = useMemo(() => Array.from({ length: 16 }, (_, i) => { const tt = TIERS[1 + (i % 5)]; return { x: 160 + (((i * 37) % 100) / 100 - 0.5) * 1.6 * tt.hw, y: tt.bottom - 8, d: (i % 6) * 0.08 }; }), []);
  const name = theme ? theme.n[lang] ?? theme.n.fr : '';
  const cam = step === 'glow' || step === 'snap' ? 'focus' : step === 'far' ? 'far' : 'near';
  return (
    <div className={`adv-stage ${gold ? 'final' : ''} step-${step}`} role="dialog" aria-modal="true" aria-label={t('adv.dayN', { n: day })}>
      <div className="adv-sky" aria-hidden="true"><span className="adv-moon" /></div>
      <Snow n={gold ? 50 : 32} />
      <div className="adv-ground" aria-hidden="true" />
      <div className={`adv-tree cam-${cam} ${step === 'sway' ? 'sway' : ''}`} style={{ transformOrigin: `${me.x}px ${me.y}px` }}>
        <Tree left={gold && (step === 'burst' || step === 'reveal') ? 0 : 25 - day} falling={fallen ? day : undefined} glow={step === 'glow' ? day : undefined} gifts={day >= 17 ? 5 : day >= 9 ? 4 : 3} />
        {step === 'sway' && shed.map((s, i) => <span key={i} className="adv-shed" style={{ left: s.x, top: s.y, animationDelay: `${s.d}s` }} />)}
        {step === 'glow' && <span className="adv-halo" style={{ left: me.x, top: me.y }} />}
        {(step === 'snap' || step === 'fall') && (
          <span className={`adv-ball adv-drop ${step} ${gold ? 'gold' : ''}`} style={{ left: me.x, top: me.y, '--c': me.c, '--fall': `${GROUND - me.y}px` } as React.CSSProperties}><i>{day}</i></span>
        )}
        <span ref={impact} className="adv-impact" style={{ left: me.x, top: GROUND }} />
      </div>
      <canvas ref={canvas} className="adv-canvas" aria-hidden="true" />
      {step !== 'reveal' && <button type="button" className="adv-skip" onClick={() => { timers.current.forEach(clearTimeout); setStep('reveal'); }}>{t('adv.skip')}</button>}
      {step === 'reveal' && (
        <div className={`adv-orb ${gold ? 'gold' : ''}`} style={{ '--c': me.c } as React.CSSProperties}>
          <span className="adv-rays" aria-hidden="true" />
          <span className="adv-orb-cap" aria-hidden="true" />
          <span className="adv-orb-day">{t('adv.dayN', { n: day })}</span>
          {theme && <span className="adv-orb-e" aria-hidden="true">{theme.e}</span>}
          <h2>{name || t('adv.surprise')}</h2>
          {children}
          <div className="adv-orb-links">
            <button type="button" className="btn ghost small" onClick={play}>{t('adv.replayAnim')}</button>
            <button type="button" className="btn ghost small" onClick={onClose}>{t('adv.back')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Snow({ n }: { n: number }) {
  const flakes = useMemo(() => Array.from({ length: n }, (_, i) => ({ x: (i * 47) % 100, r: 3 + (i % 3) * 2, t: 7 + (i % 5), d: -(i * 0.7) })), [n]);
  if (calm()) return null;
  return (
    <div className="adv-snow" aria-hidden="true">
      {flakes.map((f, i) => <span key={i} style={{ left: `${f.x}%`, width: f.r, height: f.r, animationDuration: `${f.t}s`, animationDelay: `${f.d}s` }} />)}
    </div>
  );
}

// ------------------------------------------------------------------ écran
export function AdventScreen() {
  const { t, lang, name, fail, go, me: account } = useApp();
  const [d, setD] = useState<AdventData | null>(null);
  const [err, setErr] = useState(false);
  const [tab, setTab] = useState<'day' | 'general' | 'me'>('day');
  const [open, setOpen] = useState<number | null>(null);
  const [sound, setSound] = useState(() => { try { return localStorage.getItem(SOUND_KEY) === '1'; } catch { return false; } });
  const [rankDay, setRankDay] = useState<number | null>(null);
  const demo = adventDemoDay();
  const load = (day?: number | null) => {
    const tk = savedAuth();
    fetch(`/api/advent${day ? `?day=${day}` : ''}`, { headers: tk ? { Authorization: `Bearer ${tk}` } : {} })
      .then((r) => r.json()).then((j) => { setD(j); setErr(false); }).catch(() => setErr(true));
  };
  useEffect(() => { load(rankDay); }, [rankDay, account?.id]);
  const toggleSound = () => { const v = !sound; setSound(v); try { localStorage.setItem(SOUND_KEY, v ? '1' : '0'); } catch { /* ignoré */ } if (v) SFX.bells(); };

  if (err && !d) return <div className="panel"><button type="button" className="link" onClick={() => go('home')}>← {t('nav.home')}</button><p className="error" role="alert">{t('err.server')}</p></div>;
  if (!d) return <div className="loading" />;

  const today = demo ?? d.today;
  const open24 = Math.min(Math.max(today, 0), 24);
  const phase = today <= 8 ? 1 : today <= 16 ? 2 : today <= 23 ? 3 : 4;
  const dThemes = demo ? demoThemes() : [];
  const themeOf = (day: number) => (demo ? (dThemes[day - 1] ? { day, ...dThemes[day - 1] } : undefined) : d.themes.find((x) => x.day === day));
  const mine = demo ? {} as Record<string, DayRes> : d.me?.days ?? {};
  const loc = lang;
  const sec = (ms: number) => `${Math.round(ms / 100) / 10} s`;
  const start = (day: number) => {
    if (demo) return;
    if (!savedAuth()) { askAccount('advent'); return; }
    createGame({ kind: 'solo', settings: { category: 'advent', zone: 'world', difficulty: 'medium', qtype: 'mcq', count: 10, timeLimit: 20, soloMode: 'training', advent: day } as any }, name, lang).then(fail);
  };
  const daysLeft = Math.max(0, Math.round((Date.parse('2026-12-01T00:00:00Z') - Date.parse(`${casaDay()}T00:00:00Z`)) / 864e5));

  const doorState = (day: number) => {
    const r = mine[day];
    if (day > open24) return 'locked';
    if (r) return r.l ? 'late' : 'done';
    if (day === today) return 'today';
    return 'missed';
  };
  const openDoor = (day: number) => {
    const st = doorState(day);
    if (st === 'locked') return;
    setOpen(day);
  };
  const stage = open && (() => {
    const st = doorState(open);
    const r = mine[open];
    const theme = themeOf(open);
    return (
      <Stage day={open} theme={theme} sound={sound} onClose={() => { setOpen(null); load(rankDay); }}>
        {!d.signedIn && !demo ? (
          <div className="adv-guest">
            <p>{t('adv.guestPitch')}</p>
            <button type="button" className="btn primary wide" onClick={() => go('signin')}>{t('adv.createAccount')}</button>
          </div>
        ) : demo ? (
          <p className="adv-note">{t('adv.demoNote')}</p>
        ) : d.today > 24 ? (
          <p className="adv-note">{r ? t('adv.yourScore', { ok: r.ok, n: r.n }) : t('adv.over')}</p>
        ) : st === 'done' || st === 'late' ? (
          <>
            <p className="adv-note">{t('adv.yourScore', { ok: r!.ok, n: r!.n })}{st === 'done' ? ` · ${r!.pts} ${t('adv.pts')}` : ` · ${t('adv.offBoard')}`}</p>
            <button type="button" className="btn primary wide" onClick={() => start(open)}>{t('adv.replay')}</button>
            <p className="muted small">{t('adv.replayNote')}</p>
          </>
        ) : (
          <>
            {st === 'missed' && <p className="adv-note">{t('adv.lateNote')}</p>}
            <button type="button" className="btn primary wide" onClick={() => start(open)}>{t('adv.start')}</button>
          </>
        )}
      </Stage>
    );
  })();

  const board = tab === 'general' ? d.general : d.daily;
  const podium = board.slice(0, 3);
  const steps = ADVENT_STEPS.map((x, i) => ({ ...x, n: d.steps?.[i] ?? x.n }));
  const nextStep = steps.find((x) => (d.me?.done ?? 0) < x.n);
  const noel = ALBUM.find((p) => p.id === 'noel')!;
  const stepSticker = nextStep ? noel.stickers.find((x) => x.id === nextStep.id) : undefined;

  return (
    <div className={`adv phase-${phase}`}>
      <Snow n={[0, 14, 24, 36, 48][phase]} />
      <div className="adv-garland" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <span key={i} style={{ animationDelay: `${(i % 4) * 0.4}s` }} className={`c${i % 4}`} />)}</div>
      <header className="adv-head">
        <button type="button" className="adv-back" onClick={() => { setAdventDemo(null); go('home'); }} aria-label={t('nav.home')}>←</button>
        <div>
          <span className="adv-brand">Quizellige</span>
          <h1>{t('adv.title')}</h1>
        </div>
        <button type="button" className="adv-sound" onClick={toggleSound} aria-pressed={sound} aria-label={sound ? t('adv.soundOff') : t('adv.soundOn')}>{sound ? '🔔' : '🔕'}</button>
      </header>
      {demo && <p className="adv-demo">{t('adv.demoBanner', { n: demo })} <button type="button" className="link" onClick={() => { setAdventDemo(null); go('admin'); }}>{t('adv.demoExit')}</button></p>}

      <div className="adv-layout">
        <aside className="adv-side">
          <div className="adv-tree-box"><Tree left={Math.max(0, 25 - Math.max(today, 1))} gifts={phase === 1 ? 2 : phase === 2 ? 3 : 5} /></div>
          {phase >= 2 && <div className="adv-gifts-row" aria-hidden="true">{'🎁'.repeat(phase === 2 ? 3 : phase === 3 ? 5 : 8)}</div>}
        </aside>
        <div className="adv-main">
          {d.today < 1 && !demo ? (
            <p className="adv-count">{t('adv.opensIn', { n: daysLeft })}</p>
          ) : d.me ? (
            <div className="adv-stats">
              <div><small>{t('adv.statDone')}</small><strong>{d.me.done} / 24</strong></div>
              <div><small>{t('adv.statCorrect')}</small><strong>{d.me.correct}</strong></div>
              <div><small>{t('adv.statPts')}</small><strong>{d.me.pts.toLocaleString(loc)}</strong></div>
              <div><small>{t('adv.statRank')}</small><strong>{d.me.rank ? `${d.me.rank}${t('adv.rankSuffix')}` : '—'}</strong></div>
            </div>
          ) : (
            <button type="button" className="adv-guest-banner" onClick={() => go('signin')}>{t('adv.guestPitch')}</button>
          )}
          {d.me && stepSticker && <p className="adv-next">{t('adv.nextStep', { n: nextStep!.n - d.me.done, e: stepSticker.e, name: stepSticker.n[lang] ?? stepSticker.n.fr })}</p>}

          <div className="adv-grid">
            {Array.from({ length: 24 }, (_, i) => {
              const day = i + 1, st = doorState(day), r = mine[day];
              return (
                <button key={day} type="button" className={`adv-door ${st}`} disabled={st === 'locked'} onClick={() => openDoor(day)}
                  aria-label={t(`adv.door.${st}`, { n: day })}>
                  <span className="adv-door-n">{day}</span>
                  {st === 'locked' && <span className="adv-door-i" aria-hidden="true">🔒</span>}
                  {(st === 'done' || st === 'late') && <span className="adv-door-s">{r!.ok}/{r!.n}</span>}
                  {st === 'late' && <span className="adv-door-tag">{t('adv.offBoardShort')}</span>}
                  {st === 'missed' && <span className="adv-door-tag">{t('adv.catchUp')}</span>}
                </button>
              );
            })}
          </div>
          {today >= 1 && today <= 24 && !mine[today] && <p className="adv-hint">{t('adv.tapToday')}</p>}

          <section className="adv-board" aria-label={t('adv.rankings')}>
            <div className="seg adv-tabs" role="tablist">
              {(['day', 'general', 'me'] as const).map((x) => <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)}>{t(`adv.tab.${x}`)}</button>)}
            </div>
            {tab === 'day' && d.today >= 1 && (
              <label className="adv-dayPick">{t('adv.dayOf')}{' '}
                <select value={d.day} onChange={(e) => setRankDay(Number(e.target.value))}>
                  {Array.from({ length: open24 }, (_, i) => <option key={i} value={i + 1}>{t('adv.dayN', { n: i + 1 })}</option>)}
                </select>
              </label>
            )}
            {tab !== 'me' ? (
              board.length ? (
                <>
                  <ol className="adv-podium">
                    {podium.map((r) => <li key={r.rank} className={`p${r.rank} ${r.me ? 'me' : ''}`}><span className="adv-medal" aria-hidden="true">{['🥇', '🥈', '🥉'][r.rank - 1]}</span><strong>{r.p}</strong><small>{r.pts.toLocaleString(loc)} {t('adv.pts')}</small></li>)}
                  </ol>
                  <ol className="adv-list" start={4}>
                    {board.slice(3).map((r) => <li key={r.rank} className={r.me ? 'me' : ''}><span>{r.rank}</span><span>{r.p}</span><span>{r.pts.toLocaleString(loc)}</span><span className="muted">{sec(r.ms)}</span></li>)}
                  </ol>
                  {tab === 'general' && d.me?.rank && d.me.rank > 50 && <p className="muted small">{t('adv.yourRank', { n: d.me.rank })}</p>}
                  {tab === 'day' && d.me?.dayRank && d.me.dayRank > 30 && <p className="muted small">{t('adv.yourRank', { n: d.me.dayRank })}</p>}
                </>
              ) : <p className="muted">{t('adv.noRanking')}</p>
            ) : !d.me ? (
              <p className="muted">{t('adv.historyGuest')}</p>
            ) : Object.keys(mine).length === 0 ? (
              <p className="muted">{t('adv.historyEmpty')}</p>
            ) : (
              <div className="adv-history">
                <table>
                  <thead><tr><th>{t('adv.h.day')}</th><th>{t('adv.h.theme')}</th><th>{t('adv.h.score')}</th><th>{t('adv.h.pts')}</th><th>{t('adv.h.time')}</th></tr></thead>
                  <tbody>
                    {Object.entries(mine).sort((a, b) => +a[0] - +b[0]).map(([k, r]) => {
                      const th = themeOf(+k);
                      return <tr key={k}><td>{k}</td><td>{th ? `${th.e} ${th.n[lang] ?? th.n.fr}` : '—'}</td><td>{r.ok}/{r.n}</td><td>{r.l ? t('adv.offBoardShort') : r.pts}</td><td>{sec(r.ms)}</td></tr>;
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <p className="muted small adv-rules">{t('adv.rules')}</p>
        </div>
      </div>
      {stage}
    </div>
  );
}

/** Carte d'accueil : visible du 28 novembre au 6 janvier. */
export function AdventCard({ compact }: { compact?: boolean }) {
  const { t, go } = useApp();
  const today = adventToday();
  return (
    <button type="button" className={`adv-card ${compact ? 'compact' : ''}`} onClick={() => go('advent')}>
      <span className="adv-card-e" aria-hidden="true">🎄</span>
      <span className="adv-card-t">
        <strong>{t('adv.title')}</strong>
        <small>{today < 1 ? t('adv.cardSoon') : today > 24 ? t('adv.cardOver') : t('adv.cardToday', { n: today })}</small>
      </span>
      <span className="adv-card-go" aria-hidden="true">›</span>
    </button>
  );
}
