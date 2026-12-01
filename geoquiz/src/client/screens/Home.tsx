import { useEffect, useMemo, useState } from 'react';
import { placementOffered, skipPlacement, startExpress, startPlacement } from '../level';
import { useBrands, useCineCount } from '../brands';
import { AdventCard } from './Advent';
import { adventVisible } from '../../shared/advent';
import { FAMILIES, findGame, Icon, type GameDef } from '../games';
import { createGame, joinGame, lastGame } from '../net';
import { HomeworkCard } from './School';
import { liveFor, monthFor, useEvents, weekFor } from '../events';
import { LiveBlock } from './Events';
import { Lock } from './Gate';
import { ACCOUNT_GAMES, askAccount } from '../guest';
import { loadPopular } from '../stats';
import { cameFrom } from './Puzzles';
import { chooseDuel } from './Duels';
import { chooseSystem } from './Revision';
import { dailyDoneHere, dailyStreak } from '../dailyLock';
import { hideInstall, installNow, installOffer } from '../install';
import type { BoardGame } from '../../shared/boards';

import { useApp } from '../state';
import { COLLECTORS } from '../../shared/stickers';
import { loadAlbum } from '../album';
import { Stars } from './Account';
import { starsOf } from '../account';


export function Home() {
  const { look } = useApp();
  return look ? <Games /> : <Welcome />;
}

/** Premier passage : on choisit son âge (pour le style) et on joue tout de suite ; le compte vient après. */
function Welcome() {
  const { t, setLook, go, name, setName } = useApp();
  const pick = (age: 'u13' | '13-17' | '18+') => {
    try { localStorage.setItem('gq.age', age); } catch { /* ignoré */ }
    // Un pseudo d'invité pour jouer tout de suite (modifiable, et remplacé par le compte).
    if (!name.trim()) setName(t('home.guestName', { n: 100 + Math.floor(Math.random() * 900) }));
    setLook(age === 'u13' ? 'kids' : 'classic');
    window.scrollTo(0, 0);
  };
  return (
    <div className="welcome">
      <div className="welcome-head">
        <img className="welcome-logo" src="/logo.svg" width="88" height="88" alt="" />
        <h1>{t('welcome.title')}</h1>
        <p>{t('welcome.pitch')}</p>
      </div>
      <h2 className="welcome-q">{t('welcome.age')}</h2>
      <div className="age-picks">
        <button type="button" onClick={() => pick('u13')}><span aria-hidden="true">🧒</span>{t('account.age.u13')}</button>
        <button type="button" onClick={() => pick('13-17')}><span aria-hidden="true">🧑</span>{t('account.age.13-17')}</button>
        <button type="button" onClick={() => pick('18+')}><span aria-hidden="true">🧑‍💼</span>{t('account.age.18+')}</button>
      </div>
      <p className="muted welcome-later">{t('welcome.already')} <button type="button" className="text-btn" onClick={() => { setLook('classic'); go('signin'); }}>{t('welcome.signin')}</button></p>
    </div>
  );
}

/** 13 ans et plus (âge donné à l'accueil) : Séries mystère. */
const teen = () => { try { const a = localStorage.getItem('gq.age'); return a === '13-17' || a === '18+'; } catch { return false; } };
type Filter = 'short' | 'friends' | 'kids' | 'guest' | 'new';
const SHORT = new Set(['globle', 'capword', 'compass', 'connex', 'intrus', 'topten', 'borders', 'cards', 'colorflag', 'trivia', 'daily']);
const PARTY = new Set(['bac', 'trivia', 'pin', 'higher', 'emoji', 'cinema', 'football', 'flags', 'capitals']);
const KIDS = new Set(['animals', 'food', 'flags', 'countries', 'emoji', 'dinos', 'space', 'body', 'tables', 'calc', 'vocab', 'roadsigns', 'cards', 'colorflag', 'memory', 'ttt', 'hello', 'monuments', 'silhouettes', 'truefalse', 'c4', 'dots', 'nature', 'sounds']);
/** Filtres rapides de l'accueil. */
const FILTERS: Record<Filter, (g: GameDef, family: string, signedIn: boolean) => boolean> = {
  short: (g) => SHORT.has(g.id) || (!g.screen && !['review', 'survival', 'whereami'].includes(g.id)),
  friends: (g, f) => f === 'duels' || PARTY.has(g.id),
  kids: (g) => KIDS.has(g.id),
  guest: (g, _f, signedIn) => signedIn || !ACCOUNT_GAMES.has(g.id),
  new: (g) => isFresh(g),
};
const FAM_EMOJI: Record<string, string> = { geo: '🌍', duels: '🎉', world: '🧭', culture: '🎨', screens: '🎬', school: '🎓', sport: '⚽' };

/** Pastille « Nouveau » : seulement pendant les 14 jours qui suivent la sortie. */
const isFresh = (g: GameDef) => !!g.fresh && Date.now() < Date.parse(g.fresh) + 7 * 864e5;
const fold = (x: string) => x.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

function Games() {
  const { t, s, name, setName, lang, fail, openGame, openQuiz, me, go, catalog } = useApp();
  const [code, setCode] = useState(s.joinCode ?? '');
  const [joinOpen, setJoinOpen] = useState(!!s.joinCode);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter | null>(null);
  const [fam, setFam] = useState<string | null>(null);
  const [placement, setPlacement] = useState(placementOffered);
  const last = useMemo(() => lastGame(), []);
  // Ancien joueur sans pseudo : un pseudo d'invité, modifiable dans les réglages.
  useEffect(() => { if (!name.trim()) setName(t('home.guestName', { n: 100 + Math.floor(Math.random() * 900) })); }, []);

  const join = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length === 6) joinGame(code, name, lang).then(fail);
  };
  const pick = (g: GameDef) => {
    if (g.soon) return;
    if (g.screen) { cameFrom('home'); if (g.screen === 'duel') chooseDuel(g.id as BoardGame); if (g.screen === 'revision') chooseSystem(g.id === 'rev_us' ? 'us' : 'fr'); go(g.screen); window.scrollTo(0, 0); return; }
    openGame(g.id);
  };
  const lastDef = last ? findGame(last.category) : undefined;
  const zone = last && catalog?.zones.find((z) => z.id === last.zone);
  const zoneLabel = !zone || zone.id === 'world' ? '' : zone.kind === 'regions' ? zone.names?.[lang] ?? '' : t(`zone.${zone.id.replace(':', '.')}`);
  // Jeux les plus joués cette semaine : une rangée en tête, et en premier dans chaque famille.
  const [popular, setPopular] = useState<string[]>([]);
  const brands = useBrands();
  const cineN = useCineCount();
  const seriesN = useCineCount('series');
  useEffect(() => { loadPopular().then(setPopular); }, []);
  const rank = (id: string) => { const i = popular.indexOf(id); return i < 0 ? 999 : i; };
  const families = FAMILIES.filter((f) => f.id !== 'today').map((f) => ({ ...f, games: f.games.filter((g) => (g.id !== 'cine' || (cineN ?? 0) >= 5) && (g.id !== 'series' || ((seriesN ?? 0) >= 5 && teen()))).map((g, i) => ({ g, i })).sort((a, b) => rank(a.g.id) - rank(b.g.id) || a.i - b.i).map((x) => x.g) }));
  const tintOf = new Map(families.flatMap((f) => f.games.map((g) => [g.id, f.tint] as const)).reverse());
  const top = popular.map((id) => families.flatMap((f) => f.games).find((g) => g.id === id && !g.soon)).filter((g): g is GameDef => !!g).filter((g, i, a) => a.indexOf(g) === i).slice(0, 8);
  const q = fold(query.trim());
  const seen = new Set<string>();
  const found = q || filter ? families.flatMap((f) => f.games.filter((g) => !g.soon && (!q || fold(`${t(`cat.${g.id}`)} ${t(`game.${g.id}`)}`).includes(q)) && (!filter || FILTERS[filter](g, f.id, !!me))).map((g) => ({ g, tint: f.tint }))).filter(({ g }) => !seen.has(g.id) && !!seen.add(g.id)) : [];
  const famOpen = fam ? families.find((f) => f.id === fam) : undefined;

  const tile = (g: GameDef, tint: string) => (
    <button type="button" key={g.id} className={`tile ${tint} ${g.soon ? 'soon' : ''}`} onClick={() => pick(g)} aria-disabled={g.soon || undefined} title={t(`game.${g.id}`)}>
      {brands?.tiles[g.id] ? <img className="tile-logo" src={`/api/brand-logo/${brands.tiles[g.id].id}`} alt="" /> : <Icon name={g.icon} />}
      <span className="tile-name">{t(`cat.${g.id}`)}</span>
      {g.soon && <span className="tile-soon">{t('home.soon')}</span>}
      {isFresh(g) && !g.soon && !starsOf(me, g.id)?.some(Boolean) && <span className="tile-dot" aria-label={t('home.new')} />}
      {!g.soon && <Stars list={starsOf(me, g.id)} />}
      {!me && ACCOUNT_GAMES.has(g.id) && <Lock title={t('lock.badge')} />}
    </button>
  );

  // Série de défis du jour joués d'affilée (sur cet appareil).
  const streak = dailyStreak();
  const evs = useEvents();
  const live = liveFor(evs);
  // Le défi de la semaine est rangé dans le bloc « En direct » quand il en fait partie.
  const week = live.some((l) => l.game === 'week') ? null : weekFor(evs);
  const weekCol = week ? COLLECTORS.find((c) => c.event === week.id) : undefined;
  const haveCol = !!(weekCol && loadAlbum()[weekCol.id]);
  const month = monthFor(evs);
  const monthCol = month ? COLLECTORS.find((c) => c.event === month.id) : undefined;
  const haveMonthCol = !!(monthCol && loadAlbum()[monthCol.id]);
  const theme = evs?.daily ?? null;
  const [install, setInstall] = useState(installOffer);
  useEffect(() => { const on = () => setInstall(installOffer()); window.addEventListener('gq:install', on); return () => window.removeEventListener('gq:install', on); }, []);
  const doneToday = dailyDoneHere();
  return (
    <div className="home home2">
      {s.error && <p className="error" role="alert">{t(`err.${s.error}`)}</p>}
      {me ? (
        <div className="hello">
          <div className="hello-text">
            <strong dir="auto">{t('home.hello', { name: me.pseudo })}</strong>
            <small>{t('home.helloSub', { level: me.level, xp: me.weekXp ?? 0 })}</small>
          </div>
          <button type="button" className={`hello-streak ${doneToday ? 'ok' : ''}`} onClick={() => openGame('daily')} title={doneToday ? t('streak.safe') : t('streak.keep')}>
            🔥 {t(Math.max(streak, me.days.streak) > 1 ? 'streak.days' : 'streak.day', { n: Math.max(streak, me.days.streak) })}
          </button>
        </div>
      ) : streak > 0 && (
        <button type="button" className={`streak-pill ${doneToday ? 'ok' : 'risk'}`} onClick={() => openGame('daily')}>
          <span aria-hidden="true">🔥</span>
          <strong>{t(streak > 1 ? 'streak.days' : 'streak.day', { n: streak })}</strong>
          <small>{doneToday ? t('streak.safe') : t('streak.keep')}</small>
        </button>
      )}

      <label className="search search-top">
        <span className="sr">{t('home.search')}</span>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></g></svg>
        <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setFam(null); }} placeholder={t('home.searchPlaceholder')} />
      </label>
      <div className="filter-chips" role="group" aria-label={t('home.filters')}>
        {(Object.keys(FILTERS) as Filter[]).map((k) => (
          <button type="button" key={k} className={`fchip ${filter === k ? 'on' : ''}`} aria-pressed={filter === k} onClick={() => { setFilter(filter === k ? null : k); setFam(null); }}>{t(`home.f.${k}`)}</button>
        ))}
      </div>

      {q || filter ? (
        <section className="family" aria-live="polite">
          <div className="family-head"><h2>{t('home.results', { n: found.length })}</h2><button type="button" className="text-btn" onClick={() => { setQuery(''); setFilter(null); }}>{t('home.clearFilters')}</button></div>
          {found.length ? <div className="tiles">{found.map(({ g, tint }) => tile(g, tint))}</div> : <p className="muted">{t('home.noResult')}</p>}
        </section>
      ) : famOpen ? (
        <section className="family">
          <div className="family-head">
            <button type="button" className="back-chip" onClick={() => { setFam(null); window.scrollTo(0, 0); }}>‹ {t('home.allFamilies')}</button>
          </div>
          <h2 className="fam-title"><span aria-hidden="true">{FAM_EMOJI[famOpen.id]}</span> {t(`family.${famOpen.id}`)}</h2>
          <div className="tiles">
            {famOpen.id === 'geo' && (
              <button type="button" className="tile hub-tile" onClick={() => { go('geo'); window.scrollTo(0, 0); }} title={t('hub.cta')}>
                <span className="hub-art" aria-hidden="true">🗺️</span>
                <span className="tile-name">{t('home.hubTile')}</span>
              </button>
            )}
            {famOpen.games.map((g) => tile(g, famOpen.tint))}
          </div>
        </section>
      ) : (
        <>
          {placement && (
            <div className="placement-card">
              <span className="placement-ic" aria-hidden="true">🧭</span>
              <div className="placement-text"><strong>{t('pl.title')}</strong><small>{t('pl.sub')}</small></div>
              <div className="placement-actions">
                <button type="button" className="btn primary" onClick={() => startPlacement(name, lang).then(fail)}>{t('pl.go')}</button>
                <button type="button" className="text-btn" onClick={() => { skipPlacement(); setPlacement(false); }}>{t('pl.skip')}</button>
              </div>
            </div>
          )}
          <div className="start-row">
      {last && lastDef ? (
        <button type="button" className="continue-card" onClick={() => createGame({ kind: 'solo', settings: last }, name, lang).then(fail)}>
          <span className="continue-ic"><Icon name={lastDef.icon} size={26} /></span>
          <span className="continue-text"><strong>{t('home.continue')}</strong><small>{[t(`cat.${last.category}`), zoneLabel, t(`diff.${last.difficulty}`)].filter(Boolean).join(' · ')}</small></span>
          <span className="continue-go">{t('home.play')}</span>
        </button>
            ) : !me && (
        // Invité qui débute : on lance un jeu ouvert à tous (le défi du jour demande un compte).
        <button type="button" className="continue-card" onClick={() => openGame('flags')}>
          <span className="continue-ic"><Icon name="flag" size={26} /></span>
          <span className="continue-text"><strong>{t('home.start')}</strong><small>{t('home.startHint')}</small></span>
          <span className="continue-go">{t('home.play')}</span>
        </button>
      )}

            <button type="button" className="express-card" onClick={() => startExpress(name, lang).then(fail)}>
              <span className="express-ic" aria-hidden="true">⚡</span>
              <span className="continue-text"><strong>{t('ex.title')}</strong><small>{t('ex.sub')}</small></span>
            </button>
          </div>

          <section className="promo" aria-label={t('home.featured')}>
            <div className="promo-rail">
              {adventVisible() && <div className="promo-slide wide"><AdventCard compact /></div>}
        <button type="button" className="promo-slide ch-card daily" onClick={() => openGame('daily')}>
          <span className="ch-emoji" aria-hidden="true">{theme?.emoji ?? '📅'}</span>
          <strong>{t('cat.daily')}</strong>
          <small>{doneToday ? t('daily.doneTitle') : theme ? theme.names[lang] : t('game.daily')}</small>
          <span className="ch-go">{!me ? '🔒' : doneToday ? '✅' : t('home.play')}</span>
        </button>
        {week && (
          <button type="button" className="promo-slide ch-card week" onClick={() => openGame('week')}>
            <span className="ch-emoji" aria-hidden="true">{week.emoji}</span>
            <strong>{week.names[lang].replace(/^[^:]*:\s*/, '')}</strong>
            <small>{t('week.label')}{weekCol ? ` · ${haveCol ? t('col.won') : t('col.toWin')}` : ''}</small>
            <span className="ch-go">{me ? t('home.play') : '🔒'}</span>
          </button>
        )}
        {month && (
          <button type="button" className="promo-slide ch-card month" onClick={() => openGame('month')}>
            <span className="ch-emoji" aria-hidden="true">{month.emoji}</span>
            <strong>{month.names[lang].replace(/^[^:]*:\s*/, '')}</strong>
            <small>{t('month.label')}{monthCol ? ` · ${haveMonthCol ? t('col.won') : t('month.colToWin', { date: new Date(month.end!).toLocaleDateString(lang === 'ar' ? 'ar-MA' : lang, { day: 'numeric', month: 'short' }) })}` : ''}</small>
            <span className="ch-go">{me ? t('home.play') : '🔒'}</span>
          </button>
        )}
            </div>
          </section>

          <LiveBlock />

          <div className="quick-row">
            <button type="button" className={`quick ${joinOpen ? 'on' : ''}`} onClick={() => setJoinOpen(!joinOpen)}><span aria-hidden="true">🔗</span><span><strong>{t('home.joinShort')}</strong><small>{t('home.joinHint')}</small></span></button>
            <button type="button" className="quick" onClick={() => (!me ? askAccount('duel') : last ? createGame({ kind: 'duel', settings: last }, name, lang).then(fail) : openGame('flags'))}>{!me && <Lock title={t('lock.badge')} />}<span aria-hidden="true">⚔️</span><span><strong>{t('home.duelShort')}</strong><small>{last ? t(`cat.${last.category}`) : t('home.duelHint')}</small></span></button>
          </div>
          {joinOpen && (
            <form className="join" onSubmit={join}>
              <label htmlFor="join-code" className="sr">{t('home.code')}</label>
              <input id="join-code" className="code-input" value={code} autoFocus
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                placeholder="ABC234" inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} />
              <button className="btn primary" disabled={code.length !== 6}>{t('home.joinBtn')}</button>
            </form>
          )}


          <HomeworkCard />

          {top.length >= 3 && (
            <section className="family row-family popular-row">
              <div className="family-head"><h2>✨ {t('home.forYou')}</h2></div>
              <div className="tiles-row">{top.map((g) => tile(g, tintOf.get(g.id) ?? ''))}</div>
            </section>
          )}

          <section className="family">
            <div className="family-head"><h2>{t('home.allFamilies')}</h2></div>
            <div className="fam-grid">
              {families.map((f) => (
                <button type="button" key={f.id} className={`fam-card ${f.tint}`} onClick={() => { setFam(f.id); window.scrollTo(0, 0); }}>
                  <span className="fam-emoji" aria-hidden="true">{FAM_EMOJI[f.id] ?? '🎲'}</span>
                  <span className="fam-name">{t(`family.${f.id}`)}</span>
                  <span className="fam-n">{t('home.gamesN', { n: f.games.filter((g) => !g.soon).length })}</span>
                </button>
              ))}
              <button type="button" className="fam-card tint-sage" onClick={() => openQuiz('myquizzes')}>
                <span className="fam-emoji" aria-hidden="true">✏️</span>
                <span className="fam-name">{t('cat.create')}</span>
                <span className="fam-n">{t('home.mineSub')}</span>
              </button>
              <button type="button" className="fam-card tint-sage" onClick={() => { go('print'); window.scrollTo(0, 0); }}>
                <span className="fam-emoji" aria-hidden="true">🖨️</span>
                <span className="fam-name">{t('print.title')}</span>
                <span className="fam-n">{t('home.printSub')}</span>
              </button>
            </div>
          </section>
        </>
      )}
      {install && (
        <div className="install-card">
          <img src="/icon-192.png" alt="" width="44" height="44" />
          <div>
            <strong>{t('install.title')}</strong>
            <small>{install === 'ios' ? t('install.ios') : t('install.hint')}</small>
          </div>
          {install === 'prompt' && <button type="button" className="btn primary" onClick={() => void installNow()}>{t('install.btn')}</button>}
          <button type="button" className="install-x" aria-label={t('install.hide')} onClick={hideInstall}>×</button>
        </div>
      )}
    </div>
  );
}
