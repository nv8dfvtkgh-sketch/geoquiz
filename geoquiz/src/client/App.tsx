import { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { RevisionScreen } from './screens/Revision';
import { LANGS, type Catalog, type Lang, type Me, type Settings } from '../shared/protocol';
import { applyLang, detectLang, LANG_LABELS, loadLang, makeT } from './i18n';
import { net, saveSession, savedSession } from './net';
import { api, fetchMe, saveAuth, savedAuth } from './account';
import { isMuted, setMuted, sfx } from './sound';
import { AppCtx, initialState, loadSettings, reducer, useApp, type Look } from './state';
import { Home } from './screens/Home';
import { Setup } from './screens/Setup';
import { Lobby, QuickWait } from './screens/Lobby';
import { Game } from './screens/Game';
import { Final } from './screens/Final';
import { LeaderboardScreen, OAuthFinish, Profile, SignIn } from './screens/Account';
import { GeoScreen } from './screens/GeoHub';
import { PrintScreen } from './screens/Print';
import { ChallengeScreen } from './Challenge';
import { LeagueScreen, PassportScreen } from './screens/Progress';
import { ClassesScreen, ClassJoinScreen, TournamentScreen } from './screens/School';
import { BottomNav, NAV_SCREENS, RankingsScreen, TodayScreen } from './Nav';
import { SettingsButton } from './Settings';
import { CapwordScreen, CompassScreen, GlobleScreen } from './screens/Puzzles';
import { AlbumScreen, BetterToast, StickerToast } from './screens/Collect';
import { LockSheet } from './screens/Gate';
import { askAccount, captureRef, LOCK_OF, needsAccount, screenNeedsAccount, takeRef } from './guest';
captureRef();
import { reportPlay } from './stats';
import { BoardOnline, DuelScreen } from './screens/Duels';
import { TriviaScreen } from './screens/Trivia';
import { GeoMastersScreen } from './screens/GeoMasters';
import { AdventScreen } from './screens/Advent';
import { LogosScreen } from './screens/Logos';
import { installRipple } from './fx';
installRipple();
import { earnCollector, earnSticker, syncAlbum } from './album';

// Écrans moins fréquents : chargés à la demande (morceaux séparés de app.js).
const Admin = lazy(() => import('./screens/Quizzes').then((m) => ({ default: m.Admin })));
const MyQuizzes = lazy(() => import('./screens/Quizzes').then((m) => ({ default: m.MyQuizzes })));
const QuizEditor = lazy(() => import('./screens/Quizzes').then((m) => ({ default: m.QuizEditor })));
const QuizSheet = lazy(() => import('./screens/Quizzes').then((m) => ({ default: m.QuizSheet })));
const CardsScreen = lazy(() => import('./screens/Solo').then((m) => ({ default: m.CardsScreen })));
const ColorFlagScreen = lazy(() => import('./screens/Solo').then((m) => ({ default: m.ColorFlagScreen })));
const ConnexScreen = lazy(() => import('./screens/Grids').then((m) => ({ default: m.ConnexScreen })));
const IntrusScreen = lazy(() => import('./screens/Grids').then((m) => ({ default: m.IntrusScreen })));
const MinesScreen = lazy(() => import('./screens/Grids').then((m) => ({ default: m.MinesScreen })));
const EventsScreen = lazy(() => import('./screens/Events').then((m) => ({ default: m.EventsScreen })));
const TopTenScreen = lazy(() => import('./screens/Grids').then((m) => ({ default: m.TopTenScreen })));
const BordersScreen = lazy(() => import('./screens/Grids').then((m) => ({ default: m.BordersScreen })));
const NameAllScreen = lazy(() => import('./screens/Solo').then((m) => ({ default: m.NameAllScreen })));
const BacOnline = lazy(() => import('./screens/Bac').then((m) => ({ default: m.BacOnline })));
const BacSetup = lazy(() => import('./screens/Bac').then((m) => ({ default: m.BacSetup })));

const joinMatch = location.pathname.match(/^\/join\/([A-Za-z0-9]{6})/);
const quizMatch = location.pathname.match(/^\/quiz\/([A-Za-z0-9]{6})/);
const adminPage = location.pathname.startsWith('/admin');
const hubPreview = /^\/(apercu|geographie)/.test(location.pathname);
const printPage = /^\/imprimer/.test(location.pathname);
const challengeMatch = location.pathname.match(/^\/defi\/([A-Za-z0-9]{6})/);
const classMatch = location.pathname.match(/^\/classe\/([A-Za-z0-9]{6})/);
const tournamentPage = /^\/tournoi/.test(location.pathname);
// Retour de Google / Facebook : #auth=<session>, #oauth=<ticket> ou #autherr=<code>.
const authHash = new URLSearchParams(location.hash.slice(1));
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
if (authHash.get('auth')) saveAuth(authHash.get('auth'));

export function App() {
  const [s, dispatch] = useReducer(reducer, undefined, () => {
    const st = initialState(joinMatch?.[1]?.toUpperCase());
    if (adminPage) return { ...st, screen: 'admin' as const };
    if (hubPreview) return { ...st, screen: 'geo' as const };
    if (printPage) return { ...st, screen: 'print' as const };
    if (classMatch) return { ...st, screen: 'classjoin' as const, classCode: classMatch[1].toUpperCase() };
    if (tournamentPage) return { ...st, screen: 'tournament' as const };
    if (challengeMatch) return { ...st, screen: 'challenge' as const, challengeCode: challengeMatch[1].toUpperCase() };
    if (authHash.get('oauth')) return { ...st, screen: 'oauth' as const, oauthTicket: authHash.get('oauth')! };
    if (authHash.get('autherr')) return { ...st, screen: 'signin' as const, error: authHash.get('autherr')! };
    if (quizMatch) return { ...st, screen: 'quizsheet' as const, quiz: { id: quizMatch[1].toUpperCase() } };
    return st;
  });
  const [lang, setLangState] = useState<Lang>(detectLang);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [online, setOnline] = useState(true);
  const [name, setNameState] = useState(() => { try { return localStorage.getItem('gq.name') ?? ''; } catch { return ''; } });
  const [settings, setSettingsState] = useState<Settings>(loadSettings);
  const [look, setLookState] = useState<Look | null>(() => {
    try { const v = localStorage.getItem('gq.look'); return v === 'kids' || v === 'classic' ? v : null; } catch { return null; }
  });
  // Compte joueur : jeton gardé sur l'appareil, profil rechargé au démarrage.
  const [auth, setAuth] = useState<string | null>(savedAuth);
  const [me, setMe] = useState<Me | null>(null);
  const authRef = useRef(auth);
  authRef.current = auth;
  const refreshMe = useCallback(() => {
    const tk = authRef.current;
    if (!tk) return;
    fetchMe(tk).then((r) => {
      if (r.ok) { setMe(r.data); void syncAlbum(tk, r.data.album); }
      else if (r.status === 401) { saveAuth(null); setAuth(null); setMe(null); }
    });
  }, []);
  useEffect(() => { refreshMe(); }, [refreshMe]);
  // Chaque nouvel écran s'ouvre en haut de page (pas au milieu de l'écran précédent).
  useEffect(() => { if (s.screen !== 'game') window.scrollTo(0, 0); }, [s.screen]);
  // Connecté par Google / Facebook sans avoir encore choisi de style : classique (13 ans et plus).
  useEffect(() => { if (me && !look) { setLookState('classic'); try { localStorage.setItem('gq.look', 'classic'); } catch {} } }, [me, look]);
  useEffect(() => {
    document.documentElement.dataset.look = look ?? 'classic';
    if (look) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', look === 'kids' ? '#FFFFFF' : '#F5F5F7');
  }, [look]);
  const t = useMemo(() => makeT(lang), [lang]);

  useEffect(() => {
    applyLang(lang);
    net.lang = lang;
    document.title = t('app.title');
  }, [lang, t]);

  const who = useRef({ name, lang });
  who.current = { name, lang };
  useEffect(() => {
    fetch('/api/catalog').then((r) => r.json()).then(setCatalog).catch(() => {});
    // Rechargement de la page : on ne revient dans une partie que si c'est une partie à
    // plusieurs encore en cours (un joueur qui actualise ne perd pas sa place). Une partie
    // solo ou terminée est abandonnée : on reste sur l'accueil.
    let reloadCheck = !!savedSession();
    let ignoring = false;
    let youId = '';
    const off = net.on((msg) => {
      if (reloadCheck && msg.t !== 'joined' && msg.t !== 'pong') reloadCheck = false; // reprise refusée (partie expirée)
      if (reloadCheck && msg.t === 'joined') {
        reloadCheck = false;
        if (msg.room.kind === 'solo' || msg.room.state === 'finished') {
          ignoring = true;
          net.send({ t: 'leave' });
          saveSession(null);
          const old = msg.room.code;
          setTimeout(() => { if (net.target === old) net.close(); ignoring = false; }, 50);
          return;
        }
      }
      if (ignoring) return;
      // Joueur connecté : la salle doit savoir à quel compte créditer la partie.
      if (msg.t === 'joined' && authRef.current) net.send({ t: 'auth', token: authRef.current });
      if (msg.t === 'reward') {
        setTimeout(refreshMe, 0);
        // 7 jours d'affilée : l'autocollant rare offert par le serveur s'affiche tout de suite.
        if (msg.reward.streakSticker) setTimeout(() => window.dispatchEvent(new CustomEvent('gq:sticker', { detail: { id: msg.reward.streakSticker, isNew: true, streak: msg.reward.streak } })), 3200);
      }
      // Fin de partie : un autocollant pour l'album.
      if (msg.t === 'joined') youId = msg.you;
      if (msg.t === 'finished') {
        const k = `${net.target}:${msg.recap.length}:${msg.players.map((p) => p.score).join(',')}`; const game = net.category;
        setTimeout(() => void earnSticker(k, game), 1200);
        // Popularité du jeu et comparaison avec les autres joueurs (sa part de bonnes réponses).
        const mineOk = msg.solo ? msg.solo.correct / Math.max(1, msg.solo.total) : msg.recap.filter((r) => r.results.some((x) => x.id === youId && x.correct)).length / Math.max(1, msg.recap.length);
        const mine = msg.recap.map((r) => ({ id: r.target ?? `#${r.index}`, ok: r.results.some((x) => x.id === youId && x.correct), pk: r.pk, pp: r.pp, a: r.label }));
        const okN = msg.solo ? msg.solo.correct : mine.filter((x) => x.ok).length;
        const totalN = msg.solo ? msg.solo.total : mine.length;
        setTimeout(() => void reportPlay(game, msg.recap.length || msg.solo ? mineOk : undefined, k, { ok: okN, total: totalN, mode: net.kind, qs: mine.filter((x) => !x.id.startsWith('#')) }), 2500);
        // Défi de la semaine : le collector, une fois, si au moins la moitié est juste.
        if (game === 'week' || game === 'month') {
          const ok = msg.solo ? msg.solo.correct : msg.recap.filter((r) => r.results.some((x) => x.id === youId && x.correct)).length;
          void earnCollector(ok, msg.solo ? msg.solo.total : msg.recap.length, game);
        }
      }
      // Partie rapide : un adversaire est trouvé, on rejoint le duel créé pour nous.
      if (msg.t === 'matched') {
        net.open(msg.code);
        net.send({ t: 'join', name: who.current.name, lang: who.current.lang });
        return;
      }
      dispatch({ type: 'server', msg });
    });
    net.statusListeners.add(setOnline);
    // Jeux joués dans le navigateur (énigmes, tout nommer…) : un autocollant aussi.
    const onFinished = (e: Event) => {
      const d = (e as CustomEvent<{ game?: string; score?: number }>).detail;
      setTimeout(() => void earnSticker(undefined, d?.game), 900);
      setTimeout(() => void reportPlay(d?.game, d?.score), 2500);
    };
    window.addEventListener('gq:finished', onFinished);
    const session = savedSession();
    if (session) net.open(session.code);
    if (joinMatch || quizMatch) history.replaceState(null, '', '/');
    return () => { off(); window.removeEventListener('gq:finished', onFinished); };
  }, []);

  const send = useCallback((m: Parameters<typeof net.send>[0]) => net.send(m), []);
  const ctx = {
    s, t, lang, catalog, name, settings, send,
    setLang: (l: Lang) => { void loadLang(l).then(() => { setLangState(l); if (s.room) net.send({ t: 'lang', lang: l }); }); },
    go: (screen: typeof s.screen, setupKind?: typeof s.setupKind) => { if (screenNeedsAccount(screen)) { askAccount(LOCK_OF[screen] ?? 'progress'); return; } dispatch({ type: 'go', screen, setupKind }); },
    openGame: (game: string) => { if (needsAccount(game)) { askAccount(LOCK_OF[game] ?? 'progress'); return; } dispatch({ type: 'openGame', game }); window.scrollTo(0, 0); },
    openQuiz: (screen: typeof s.screen, quiz?: { id: string; token?: string }) => { dispatch({ type: 'openQuiz', screen, quiz }); window.scrollTo(0, 0); },
    setName: (n: string) => { setNameState(n); try { localStorage.setItem('gq.name', n); } catch {} },
    setSettings: (x: Settings) => { setSettingsState(x); try { localStorage.setItem('gq.settings', JSON.stringify(x)); } catch {} },
    leave: () => { net.send({ t: 'leave' }); setTimeout(() => net.close(), 50); saveSession(null); dispatch({ type: 'reset' }); },
    fail: (code: string | null) => dispatch({ type: 'error', code: code ?? undefined }),
    look,
    setLook: (l: Look) => { setLookState(l); try { localStorage.setItem('gq.look', l); } catch {} },
    me, auth, refreshMe, setMe,
    signIn: (token: string, m: Me) => {
      saveAuth(token); setAuth(token); setMe(m); void syncAlbum(token, m.album);
      // Arrivé par un lien d'invitation : on prévient le serveur, qui offre le collector au parrain.
      const ref = takeRef();
      if (ref && ref !== m.id) void api('/api/referral', { body: { ref }, token });
      setNameState(m.pseudo); try { localStorage.setItem('gq.name', m.pseudo); } catch {}
    },
    signOut: () => {
      if (auth) void api('/api/account/logout', { method: 'POST', body: {}, token: auth });
      saveAuth(null); setAuth(null); setMe(null);
      dispatch({ type: 'go', screen: 'home' });
    },
  };

  return (
    <AppCtx.Provider value={ctx}>
      <div className={`app screen-${s.screen} ${NAV_SCREENS.includes(s.screen) && look ? 'has-nav' : ''}`}>
        <TopBar />
        {!online && <div className="banner" role="status">{t('net.reconnecting')}</div>}
        <main>
          <Suspense fallback={<div className="loading" />}>
          {s.screen === 'home' && <Home />}
          {s.screen === 'setup' && <Setup />}
          {s.screen === 'lobby' && <Lobby />}
          {s.screen === 'quick' && <QuickWait />}
          {s.screen === 'game' && (s.room?.settings.category === 'board' ? <BoardOnline /> : s.room?.settings.category === 'bac' ? <BacOnline /> : <Game />)}
          {s.screen === 'bac' && <BacSetup />}
          {s.screen === 'trivia' && <TriviaScreen />}
          {s.screen === 'geomasters' && <GeoMastersScreen />}
          {s.screen === 'advent' && <AdventScreen />}
          {s.screen === 'logos' && <LogosScreen />}
          {s.screen === 'duel' && <DuelScreen />}
          {s.screen === 'revision' && <RevisionScreen />}
          {s.screen === 'final' && <Final />}
          {s.screen === 'myquizzes' && <MyQuizzes />}
          {s.screen === 'editor' && <QuizEditor />}
          {s.screen === 'quizsheet' && <QuizSheet />}
          {s.screen === 'admin' && <Admin />}
          {s.screen === 'profile' && <Profile />}
          {s.screen === 'leaderboard' && <LeaderboardScreen />}
          {s.screen === 'signin' && <SignIn />}
          {s.screen === 'geo' && <GeoScreen />}
          {s.screen === 'oauth' && <OAuthFinish />}
          {s.screen === 'print' && <PrintScreen />}
          {s.screen === 'challenge' && <ChallengeScreen />}
          {s.screen === 'passport' && <PassportScreen />}
          {s.screen === 'league' && <LeagueScreen />}
          {s.screen === 'classes' && <ClassesScreen />}
          {s.screen === 'classjoin' && <ClassJoinScreen />}
          {s.screen === 'tournament' && <TournamentScreen />}
          {s.screen === 'today' && <TodayScreen />}
          {s.screen === 'rankings' && <RankingsScreen />}
          {s.screen === 'globle' && <GlobleScreen />}
          {s.screen === 'capword' && <CapwordScreen />}
          {s.screen === 'compass' && <CompassScreen />}
          {s.screen === 'nameall' && <NameAllScreen />}
          {s.screen === 'cards' && <CardsScreen />}
          {s.screen === 'colorflag' && <ColorFlagScreen />}
          {s.screen === 'album' && <AlbumScreen />}
          {s.screen === 'connex' && <ConnexScreen />}
          {s.screen === 'intrus' && <IntrusScreen />}
          {s.screen === 'mines' && <MinesScreen />}
          {s.screen === 'borders' && <BordersScreen />}
          {s.screen === 'topten' && <TopTenScreen />}
          {s.screen === 'events' && <EventsScreen />}
          </Suspense>
        </main>
        {NAV_SCREENS.includes(s.screen) && look && <BottomNav />}
        <StickerToast />
        <LockSheet />
        <BetterToast />
      </div>
    </AppCtx.Provider>
  );
}

function TopBar() {
  const { t, lang, setLang, s, leave, look, setLook, me, go } = useApp();
  const [muted, setM] = useState(isMuted());
  const inGame = s.screen === 'game' || s.screen === 'lobby' || s.screen === 'final';
  return (
    <header className="topbar">
      <button type="button" className="brand" onClick={() => !inGame && leave()} disabled={inGame}>
        <Compass />
        <span>{t('app.title')}</span>
      </button>
      <div className="topbar-tools">
        {look && <SettingsButton />}
        {inGame && (
          <button type="button" className="text-btn" onClick={leave}>{t('play.quit')}</button>
        )}
      </div>
    </header>
  );
}

/** « Le déclic » : joué une seule fois par visite, à l'ouverture du site. */
let declicVu = false;
function premierDeclic(): boolean {
  if (declicVu) return false;
  declicVu = true;
  try {
    if (sessionStorage.getItem('tilt.declic')) return false;
    sessionStorage.setItem('tilt.declic', '1');
  } catch { /* stockage indisponible : on joue quand même une fois */ }
  return true;
}

/** Logo Tilt! : une ampoule penchée avec un point d'interrogation (même dessin que public/logo.svg). */
export function Compass() {
  const [declic] = useState(premierDeclic);
  return (
    <svg className={`tilt-logo${declic ? ' declic' : ''}`} viewBox="0 0 100 100" width="34" height="34" aria-hidden="true" focusable="false">
      <g className="tl-ampoule">
        <g stroke="#FF8A1F" strokeWidth="5" strokeLinecap="round">
          <path className="tl-rayon tl-r1" d="M9 44h8" /><path className="tl-rayon tl-r2" d="M20 17l6 6" /><path className="tl-rayon tl-r3" d="M50 5v8" />
          <path className="tl-rayon tl-r4" d="M80 17l-6 6" /><path className="tl-rayon tl-r5" d="M83 44h8" />
        </g>
        <circle className="tl-verre" cx="50" cy="44" r="25" fill="#FFC800" />
        <path className="tl-culot" d="M43 64h14v6H43zM44 73h12v5a6 6 0 0 1-12 0z" fill="#16233B" />
        <path className="tl-qm" d="M41 38a9 9 0 1 1 13 8c-3 1.5-4 3.5-4 6.5" fill="none" stroke="#0071E3" strokeWidth="6" strokeLinecap="round" />
        <circle className="tl-point" cx="50" cy="59" r="3.6" fill="#0071E3" />
      </g>
    </svg>
  );
}
