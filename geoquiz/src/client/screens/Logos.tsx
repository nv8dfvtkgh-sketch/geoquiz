// Marques du monde · Collection (niveaux de 20 logos, à son rythme) et Par pays.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state';
import { api, savedAuth } from '../account';
import { burst, floatText } from '../fx';
import { sfx } from '../sound';
import { countryName } from './Account';
import { AutoNext, LetterBox } from './Game';

type Names = { fr: string; en: string; es: string };
interface Logo { id: string; n: Names; c: string; w?: 1; co?: string }
interface Prog { f: Record<string, 1 | 2>; s: number; p: Record<string, number> }

const PER_LEVEL = 20;
const UNLOCK = 15;
const PRICE = { fifty: 30, letter: 20, unzoom: 20, domain: 10 } as const;
const KEY = 'gq.logoq';
const FLAG = (code: string) => String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0)));
const hash = (s: string) => { let x = 2166136261; for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return x >>> 0; };
const shuffle = <T,>(xs: T[]) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const words = (name: string) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/['’]/g, '').split(/[^A-Z0-9]+/).filter(Boolean);
const FILL = 'EEEAAAIIOONNRRSSTTLLUDCMPBGHFVKWYZ';
export const coinsOf = (p: Prog) => Object.values(p.f).reduce((a, v) => a + (v === 1 ? 13 : 10), 0) - p.s;
const levelDiff = (n: number) => (n <= 5 ? 'easy' : n <= 12 ? 'medium' : 'hard');
const starsOf = (found: number) => (found >= PER_LEVEL ? 3 : found >= 18 ? 2 : found >= UNLOCK ? 1 : 0);
const paysStars = (best: number) => (best >= 10 ? 3 : best >= 8 ? 2 : best >= 6 ? 1 : 0);

function loadLocal(): Prog {
  try { const p = JSON.parse(localStorage.getItem(KEY) ?? ''); if (p && p.f) return { f: p.f, s: p.s ?? 0, p: p.p ?? {} }; } catch { /* rien */ }
  return { f: {}, s: 0, p: {} };
}
function merge(a: Prog, b: Partial<Prog>): Prog {
  const f = { ...a.f };
  for (const [k, v] of Object.entries(b.f ?? {})) f[k] = f[k] === 1 || v === 1 ? 1 : 2;
  const p = { ...a.p };
  for (const [k, v] of Object.entries(b.p ?? {})) p[k] = Math.max(p[k] ?? 0, v);
  return { f, s: Math.max(a.s, b.s ?? 0), p };
}

type View = { k: 'levels' } | { k: 'level'; n: number } | { k: 'q'; n: number; id: string } | { k: 'pays' } | { k: 'run'; iso: string };

export function LogosScreen() {
  const { t, lang, go, me } = useApp();
  const [logos, setLogos] = useState<Logo[] | null>(null);
  const [err, setErr] = useState(false);
  const [prog, setProg] = useState<Prog>(loadLocal);
  const [view, setView] = useState<View>(() => {
    let pays = false;
    try { pays = sessionStorage.getItem('gq.logoTab') === 'pays'; sessionStorage.removeItem('gq.logoTab'); } catch { /* rien */ }
    return pays ? { k: 'pays' } : { k: 'levels' };
  });
  const saveT = useRef<number>();
  const nm = (n: Names) => (lang === 'en' ? n.en : lang === 'es' ? n.es : n.fr) || n.fr;

  useEffect(() => {
    fetch('/api/brands/collection').then((r) => r.json()).then((j) => setLogos(j.logos ?? [])).catch(() => setErr(true));
  }, []);
  useEffect(() => {
    const tk = savedAuth();
    if (!tk) return;
    api<Prog>('/api/account/logos', { token: tk }).then((r) => { if (r.ok) setProg((p) => merge(p, r.data)); });
  }, [me?.id]);
  const update = (fn: (p: Prog) => Prog) => setProg((p) => {
    const n = fn(p);
    try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* rien */ }
    const tk = savedAuth();
    if (tk) { clearTimeout(saveT.current); saveT.current = window.setTimeout(() => api('/api/account/logos', { method: 'PUT', token: tk, body: n }), 800); }
    return n;
  });

  const levels = useMemo(() => {
    const out: Logo[][] = [];
    for (const [i, l] of (logos ?? []).entries()) (out[Math.floor(i / PER_LEVEL)] ??= []).push(l);
    return out.filter((x) => x.length === PER_LEVEL || out.length === 1);
  }, [logos]);
  const byCountry = useMemo(() => {
    const m: Record<string, Logo[]> = {};
    for (const l of logos ?? []) if (l.co) (m[l.co] ??= []).push(l);
    return Object.entries(m).filter(([, xs]) => xs.length >= 4).sort((a, b) => b[1].length - a[1].length);
  }, [logos]);

  if (err) return <div className="panel"><button type="button" className="link" onClick={() => go('setup')}>← {t('cat.brands')}</button><p className="error" role="alert">{t('err.server')}</p></div>;
  if (!logos) return <div className="loading" />;
  const coins = coinsOf(prog);
  const foundIn = (lv: Logo[]) => lv.filter((l) => prog.f[l.id]).length;
  const open = (n: number) => n === 1 || foundIn(levels[n - 2] ?? []) >= UNLOCK;
  const head = (title: string, back: () => void) => (
    <div className="lq-head">
      <button type="button" className="lq-back" onClick={back}>‹ {t('logo.back')}</button>
      <strong>{title}</strong>
      <span className="lq-coins" aria-label={t('logo.coins', { n: coins })}>🪙 {coins}</span>
    </div>
  );
  const tabs = (
    <div className="seg">
      <button type="button" aria-pressed={view.k === 'levels'} onClick={() => setView({ k: 'levels' })}>🗂️ {t('logo.collection')}</button>
      <button type="button" aria-pressed={view.k === 'pays'} onClick={() => setView({ k: 'pays' })}>🌍 {t('logo.byCountry')}</button>
    </div>
  );

  if (view.k === 'levels') {
    return (
      <div className="panel lq">
        {head(t('cat.brands'), () => go('setup'))}
        {tabs}
        <p className="muted">{t('logo.colIntro', { n: UNLOCK, total: PER_LEVEL })}</p>
        {!savedAuth() && <p className="muted small">{t('logo.guestSave')}</p>}
        <div className="lq-levels">
          {levels.map((lv, i) => {
            const n = i + 1, f = foundIn(lv), ok = open(n), st = starsOf(f);
            return (
              <button type="button" key={n} className={`lq-level ${ok ? '' : 'locked'}`} disabled={!ok} onClick={() => setView({ k: 'level', n })}>
                <b>{ok ? '' : '🔒 '}{t('logo.level', { n })}</b>
                <span className="lq-stars" aria-hidden="true">{ok ? '★'.repeat(st) + '☆'.repeat(3 - st) : t('logo.toOpen', { n: UNLOCK, total: PER_LEVEL })}</span>
                <span className="lq-bar"><i style={{ width: `${(f / lv.length) * 100}%` }} /></span>
                <span className="muted small">{f} / {lv.length} · {t(`logo.d.${levelDiff(n)}`)}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (view.k === 'level') {
    const lv = levels[view.n - 1];
    return (
      <div className="panel lq">
        {head(`${t('logo.level', { n: view.n })} · ${foundIn(lv)} / ${lv.length}`, () => setView({ k: 'levels' }))}
        <div className="lq-grid">
          {lv.map((l) => (
            <button type="button" key={l.id} className={`lq-cell ${prog.f[l.id] ? 'found' : ''}`} onClick={() => setView({ k: 'q', n: view.n, id: l.id })} aria-label={prog.f[l.id] ? nm(l.n) : t('logo.unknown')}>
              <img src={`/api/brand-logo/${l.id}`} alt="" loading="lazy" draggable={false} />
            </button>
          ))}
        </div>
        <p className="muted small">{t('logo.coinRule')}</p>
      </div>
    );
  }

  if (view.k === 'q') {
    const lv = levels[view.n - 1];
    const l = lv.find((x) => x.id === view.id)!;
    const nextId = () => { const i = lv.indexOf(l); return [...lv.slice(i + 1), ...lv.slice(0, i)].find((x) => !prog.f[x.id])?.id; };
    return (
      <div className="panel lq">
        {head(t('logo.level', { n: view.n }), () => setView({ k: 'level', n: view.n }))}
        <LogoQuestion key={l.id} l={l} all={logos} diff={levelDiff(view.n)} found={prog.f[l.id]} coins={coins} nm={nm}
          spend={(c) => update((p) => ({ ...p, s: p.s + c }))}
          win={(first) => update((p) => ({ ...p, f: { ...p.f, [l.id]: p.f[l.id] === 1 || first ? 1 : 2 } }))}
          next={() => { const id = nextId(); setView(id ? { k: 'q', n: view.n, id } : { k: 'level', n: view.n }); }} />
      </div>
    );
  }

  if (view.k === 'pays') {
    return (
      <div className="panel lq">
        {head(t('cat.brands'), () => go('setup'))}
        {tabs}
        <p className="muted">{t('logo.paysIntro')}</p>
        <div className="lq-levels">
          {byCountry.map(([iso, xs]) => {
            const best = prog.p[iso] ?? 0, st = paysStars(best);
            return (
              <button type="button" key={iso} className="lq-level" onClick={() => setView({ k: 'run', iso })}>
                <b><span aria-hidden="true">{FLAG(iso)}</span> {countryName(iso, lang)}</b>
                <span className="lq-stars" aria-hidden="true">{'★'.repeat(st) + '☆'.repeat(3 - st)}</span>
                <span className="muted small">{t('logo.paysBest', { n: best, total: Math.min(10, xs.length) })} · {t('logo.brandsN', { n: xs.length })}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const xs = byCountry.find(([iso]) => iso === view.iso)?.[1] ?? [];
  return (
    <div className="panel lq">
      {head(`${FLAG(view.iso)} ${countryName(view.iso, lang)}`, () => setView({ k: 'pays' }))}
      <PaysRun key={view.iso} iso={view.iso} mine={xs} all={logos} nm={nm}
        done={(score) => update((p) => ({ ...p, p: { ...p.p, [view.iso]: Math.max(p.p[view.iso] ?? 0, score) } }))}
        back={() => setView({ k: 'pays' })} />
    </div>
  );
}

type Form = 'four' | 'letters' | 'zoom' | 'six' | 'country';
/** Une question de la Collection. Essais illimités ; trouvé du premier coup = 13 pièces, sinon 10. */
function LogoQuestion({ l, all, diff, found, coins, nm, spend, win, next }: {
  l: Logo; all: Logo[]; diff: 'easy' | 'medium' | 'hard'; found?: 1 | 2; coins: number; nm: (n: Names) => string;
  spend: (c: number) => void; win: (first: boolean) => void; next: () => void;
}) {
  const { t, lang } = useApp();
  const form: Form = l.w ? 'country' : diff === 'hard' ? (['letters', 'zoom', 'six'] as const)[hash(l.id) % 3] : 'four';
  const opts = useMemo(() => {
    if (form === 'country') {
      const others = shuffle([...new Set(all.map((x) => x.co).filter((c): c is string => !!c && c !== l.co))]);
      return shuffle([l.co!, ...others.slice(0, 3)]).map((c) => ({ id: c, label: countryName(c, lang) }));
    }
    if (form === 'letters') return [];
    const same = shuffle(all.filter((x) => x.id !== l.id && x.c === l.c));
    const other = shuffle(all.filter((x) => x.id !== l.id && x.c !== l.c));
    const pool = diff === 'easy' ? [...other, ...same] : [...same, ...other];
    return shuffle([l, ...pool.slice(0, form === 'six' ? 5 : 3)]).map((x) => ({ id: x.id, label: nm(x.n) }));
  }, [l.id]);
  const right = form === 'country' ? l.co! : l.id;
  const [wrong, setWrong] = useState<string[]>([]);
  const [tries, setTries] = useState(0);
  const [done, setDone] = useState(!!found);
  const [wonNow, setWonNow] = useState(false);
  const [gone, setGone] = useState<string[]>([]);
  const [domain, setDomain] = useState(false);
  const [unzoom, setUnzoom] = useState(false);
  const [given, setGiven] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const ws = words(nm(l.n));
  const letters = useMemo(() => {
    const all = ws.join('').split('');
    const tiles = [...all];
    const total = Math.max(12, Math.ceil((all.length + 6) / 2) * 2);
    while (tiles.length < total) tiles.push(FILL[Math.floor(Math.random() * FILL.length)]);
    return shuffle(tiles);
  }, [l.id]);
  // Indice « une lettre » : les premières lettres sont posées et retirées du jeu.
  const letterSet = useMemo(() => {
    const flat = ws.join('').split('');
    const g = flat.map((c, i) => (i < given ? c : null));
    const tiles = [...letters];
    for (const c of flat.slice(0, given)) tiles.splice(tiles.indexOf(c), 1);
    return { slots: ws.map((w) => w.length), tiles, given: given ? g : undefined };
  }, [given, letters]);
  const ok = () => {
    setDone(true);
    setWonNow(true);
    win(tries === 0);
    sfx.good();
    const el = box.current?.querySelector('.opt.good, .letterbox');
    burst(el);
    floatText(el, `+${tries === 0 ? 13 : 10} 🪙`);
  };
  const pick = (id: string) => {
    if (done || wrong.includes(id)) return;
    if (id === right) ok();
    else { setWrong((w) => [...w, id]); setTries((n) => n + 1); sfx.bad(); }
  };
  const typed = (v: string) => {
    if (done) return;
    if (words(v).join('') === ws.join('')) ok();
    else { setTries((n) => n + 1); sfx.bad(); }
  };
  const buy = (c: number, f: () => void) => { if (coins >= c && !done) { spend(c); f(); } };
  const q = form === 'country' ? t('q.brandCountry') : t('q.brands');
  return (
    <div className="stack lq-q" ref={box}>
      <h2>{q}</h2>
      <div className={`brand-frame fx-${form === 'zoom' && !unzoom && !done ? 'zoom' : 'logo'}`}><img className="brand-logo" src={`/api/brand-logo/${l.id}`} alt="" draggable={false} /></div>
      {domain && <p className="lq-domain">{t('logo.domainIs', { c: t(`logo.c.${l.c}`) })}</p>}
      {!done && (
        <div className="lq-hints">
          {form !== 'letters' && form !== 'country' && <button type="button" className="lq-hint" disabled={coins < PRICE.fifty || gone.length > 0} onClick={() => buy(PRICE.fifty, () => setGone(shuffle(opts.filter((o) => o.id !== right && !wrong.includes(o.id)).map((o) => o.id)).slice(0, form === 'six' ? 3 : 2)))}>✂️ 50/50 · {PRICE.fifty} 🪙</button>}
          {form === 'letters' && <button type="button" className="lq-hint" disabled={coins < PRICE.letter || given >= ws.join('').length - 1} onClick={() => buy(PRICE.letter, () => setGiven((g) => g + 1))}>🔤 {t('logo.hLetter')} · {PRICE.letter} 🪙</button>}
          {form === 'zoom' && <button type="button" className="lq-hint" disabled={coins < PRICE.unzoom || unzoom} onClick={() => buy(PRICE.unzoom, () => setUnzoom(true))}>🔍 {t('logo.hUnzoom')} · {PRICE.unzoom} 🪙</button>}
          {form !== 'country' && <button type="button" className="lq-hint" disabled={coins < PRICE.domain || domain} onClick={() => buy(PRICE.domain, () => setDomain(true))}>🏷️ {t('logo.hDomain')} · {PRICE.domain} 🪙</button>}
        </div>
      )}
      {done && <p className="lq-fb" role="status"><strong>{wonNow ? t('logo.bravo') : t('logo.already')}</strong> {form === 'country' ? `${nm(l.n)} · ${countryName(l.co!, lang)}` : nm(l.n)}</p>}
      {form === 'letters' && !done && <LetterBox key={given} letters={letterSet} disabled={done} wrong={tries} onSubmit={typed} />}
      {form !== 'letters' && (
        <div className="options">
          {opts.map((o, i) => {
            const cls = done && o.id === right ? 'good' : wrong.includes(o.id) ? 'bad' : gone.includes(o.id) ? 'gone' : '';
            return <button type="button" key={o.id} className={`opt ${cls}`} disabled={done || !!cls} onClick={() => pick(o.id)} style={{ '--i': i } as React.CSSProperties}><span dir="auto">{o.label}</span></button>;
          })}
        </div>
      )}
      {done && <AutoNext key={l.id} label={t('logo.next')} onGo={next} seconds={wonNow ? 3 : 0} />}
    </div>
  );
}

/** Par pays : 10 questions « Laquelle de ces marques vient de ce pays ? », quatre logos au choix. */
function PaysRun({ iso, mine, all, nm, done, back }: { iso: string; mine: Logo[]; all: Logo[]; nm: (n: Names) => string; done: (score: number) => void; back: () => void }) {
  const { t, lang } = useApp();
  const qs = useMemo(() => shuffle(mine).slice(0, 10).map((l) => {
    const others = all.filter((x) => x.co && x.co !== iso);
    const same = shuffle(others.filter((x) => x.c === l.c));
    const rest = shuffle(others.filter((x) => x.c !== l.c));
    return { l, opts: shuffle([l, ...[...same, ...rest].slice(0, 3)]) };
  }), [iso]);
  const [i, setI] = useState(0);
  const [score, setScore] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  if (i >= qs.length) {
    const st = paysStars(score);
    return (
      <div className="stack lq-q" style={{ alignItems: 'center', textAlign: 'center' }}>
        <h2>{t('logo.paysDone', { n: score, total: qs.length })}</h2>
        <p className="lq-stars big" aria-hidden="true">{'★'.repeat(st) + '☆'.repeat(3 - st)}</p>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button type="button" className="btn primary" onClick={() => { setI(0); setScore(0); setPicked(null); }}>{t('logo.again')}</button>
          <button type="button" className="btn ghost" onClick={back}>{t('logo.otherCountry')}</button>
        </div>
      </div>
    );
  }
  const q = qs[i];
  const pick = (id: string) => {
    if (picked) return;
    setPicked(id);
    const good = id === q.l.id;
    if (good) { setScore((s) => s + 1); sfx.good(); burst(box.current?.querySelector('.lq-opt.good')); } else sfx.bad();
    window.setTimeout(() => {
      setPicked(null);
      const n = i + 1;
      if (n >= qs.length) done(score + (good ? 1 : 0));
      setI(n);
    }, 3000);
  };
  return (
    <div className="stack lq-q" ref={box}>
      <span className="muted small">{t('play.question', { i: i + 1, n: qs.length })}</span>
      <h2>{t('logo.paysQ')} <span aria-hidden="true">{FLAG(iso)}</span> {countryName(iso, lang)}</h2>
      <div className="lq-optgrid">
        {q.opts.map((o) => {
          const cls = picked ? (o.id === q.l.id ? 'good' : o.id === picked ? 'bad' : '') : '';
          return (
            <button type="button" key={o.id} className={`lq-opt ${cls}`} disabled={!!picked} onClick={() => pick(o.id)} aria-label={nm(o.n)}>
              <img src={`/api/brand-logo/${o.id}`} alt="" draggable={false} />
              {picked && <span className="small">{nm(o.n)}{o.co ? ` · ${FLAG(o.co)}` : ''}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
