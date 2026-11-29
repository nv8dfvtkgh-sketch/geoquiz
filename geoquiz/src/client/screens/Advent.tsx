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
  general: Row[]; daily: Row[];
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
};

// ------------------------------------------------------------------ sapin : position des 24 boules
const ROWS = [2, 3, 4, 5, 5, 5], YS = [92, 140, 190, 240, 290, 336];
const PAL = ['#E8443A', '#F5C451', '#4AA3DF', '#E86FA8', '#F08A24', '#9B6BE0'];
const BALLS = (() => {
  const out: { n: number; x: number; y: number; c: string }[] = [];
  let n = 0;
  ROWS.forEach((k, r) => {
    const w = 18 + (YS[r] - 18) * 0.39 - 22;
    for (let i = 0; i < k; i++) { n++; out.push({ n, x: Math.round(160 - w + (2 * w * i) / (k - 1)), y: YS[r] + (i % 2 ? 6 : 0), c: n === 24 ? '#F5C451' : PAL[n % PAL.length] }); }
  });
  return out;
})();

function Tree({ left, falling, glow }: { left: number; falling?: number; glow?: number }) {
  // Boules encore accrochées : celles des jours à venir (et celle du jour tant qu'elle n'est pas tombée).
  return (
    <div className="adv-tree-art">
      <svg width="320" height="420" viewBox="0 0 320 420" aria-hidden="true">
        <path d="M160 18 L242 130 L208 130 L282 240 L240 240 L316 360 L4 360 L80 240 L38 240 L112 130 L78 130 Z" fill="#1F7A4D" />
        <path d="M160 18 L242 130 L208 130 L282 240 L240 240 L316 360 L160 360 Z" fill="#17643F" />
        <rect x="140" y="360" width="40" height="46" rx="4" fill="#7A4A26" />
        <path d="M160 0 l7 15 16 2 -12 11 3 16 -14 -8 -14 8 3 -16 -12 -11 16 -2z" fill="#F5C451" className={left === 0 ? 'adv-star-on' : ''} />
        <path d="M96 160 Q160 190 228 150 M70 270 Q160 305 254 262" stroke="#F5C451" strokeWidth="3" fill="none" strokeDasharray="2 8" strokeLinecap="round" />
      </svg>
      {BALLS.filter((b) => b.n > 24 - left && b.n !== falling).map((b) => (
        <span key={b.n} className={`adv-ball ${b.n === glow ? 'glow' : ''} ${b.n === 24 ? 'gold' : ''}`} style={{ left: b.x, top: b.y, background: b.c }}>{b.n}</span>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ animation d'ouverture
type Step = 'far' | 'near' | 'sway' | 'glow' | 'fall' | 'drop' | 'burst' | 'reveal';
function Stage({ day, theme, sound, onClose, children }: { day: number; theme?: { e: string; n: Names }; sound: boolean; onClose: () => void; children: React.ReactNode }) {
  const { t, lang } = useApp();
  const [step, setStep] = useState<Step>(calm() ? 'reveal' : 'far');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const gold = day === 24;
  const play = () => {
    timers.current.forEach(clearTimeout); timers.current = [];
    if (calm()) { setStep('reveal'); return; }
    const at = (ms: number, s: Step, fx?: () => void) => timers.current.push(setTimeout(() => { setStep(s); if (sound && fx) fx(); }, ms));
    setStep('far');
    at(60, 'near', SFX.bells); at(1300, 'sway'); at(2200, 'glow', SFX.glow); at(2900, 'fall'); at(2950, 'drop'); at(3650, 'burst', SFX.crash); at(4400, 'reveal', SFX.magic);
  };
  useEffect(() => { play(); return () => timers.current.forEach(clearTimeout); }, [day]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  const me = BALLS[day - 1];
  const fallen = ['fall', 'drop', 'burst', 'reveal'].includes(step);
  const shards = useMemo(() => Array.from({ length: gold ? 26 : 14 }, (_, i) => {
    const a = (i / (gold ? 26 : 14)) * Math.PI * 2, r = 60 + (i % 3) * 30 + (gold ? 30 : 0);
    return { tx: Math.round(Math.cos(a) * r), ty: Math.round(Math.sin(a) * r * 0.8 - 50), rot: i * 47, kind: i % 3 === 0 ? 'star' : 'shard', c: gold ? ['#F5C451', '#FFE08A', '#FFFFFF'][i % 3] : [me.c, '#F5C451', '#FFFFFF'][i % 3] };
  }), [day]);
  const name = theme ? theme.n[lang] ?? theme.n.fr : '';
  return (
    <div className={`adv-stage ${gold ? 'final' : ''}`} role="dialog" aria-modal="true" aria-label={t('adv.dayN', { n: day })}>
      <Snow n={gold ? 50 : 30} />
      <div className={`adv-tree ${step === 'far' ? 'far' : 'near'} ${step === 'sway' ? 'sway' : ''} ${step === 'reveal' ? 'dim' : ''}`}>
        <Tree left={25 - day} falling={fallen ? day : undefined} glow={step === 'glow' ? day : undefined} />
        {(step === 'fall' || step === 'drop') && (
          <span className={`adv-ball falling ${gold ? 'gold' : ''}`} style={{ left: me.x, top: step === 'fall' ? me.y : 440, background: me.c }}>{day}</span>
        )}
        {(step === 'burst' || step === 'reveal') && (
          <div className="adv-burst" style={{ left: me.x, top: 440 }}>
            <span className="adv-flash" />
            {shards.map((s, i) => <span key={i} className={`adv-shard ${s.kind}`} style={{ '--tx': `${s.tx}px`, '--ty': `${s.ty}px`, '--rot': `${s.rot}deg`, background: s.kind === 'star' ? undefined : s.c, color: s.c } as React.CSSProperties}>{s.kind === 'star' ? '✦' : ''}</span>)}
          </div>
        )}
        <div className="adv-gifts" aria-hidden="true">🎁 🎁 🎁</div>
      </div>
      {step !== 'reveal' && <button type="button" className="adv-skip" onClick={() => { timers.current.forEach(clearTimeout); setStep('reveal'); }}>{t('adv.skip')}</button>}
      {step === 'reveal' && (
        <div className={`adv-orb ${gold ? 'gold' : ''}`}>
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
  const nextStep = ADVENT_STEPS.find((x) => (d.me?.done ?? 0) < x.n);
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
          <div className="adv-tree-box"><Tree left={Math.max(0, 25 - Math.max(today, 1))} /></div>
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
