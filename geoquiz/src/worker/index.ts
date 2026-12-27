// Version Cloudflare Workers.
//   - Le Worker sert l'API ; les pages et les données sont des « static assets » (dossier public/).
//   - Chaque partie est un Durable Object (RoomDO) identifié par son code : il garde l'état de la
//     partie en mémoire et gère les WebSockets de tous ses joueurs.
//   - La partie rapide passe par un Durable Object unique (QuickDO) qui associe les joueurs.
// Le moteur de jeu (src/server/rooms.ts, categories.ts, data.ts) est le même que la version Node.
import { adventRefusal } from '../shared/advent';
import { boardQuestionsJson } from '../server/boardplay';
import type { ClientMsg, ServerMsg, Settings } from '../shared/protocol';
import { adventPreview, categoryInfos, poolCounts } from '../server/categories';
import { fetchPhoto } from '../server/photos';
import { challengeMeta, withMeta } from '../server/sharemeta';
import { countryList, eventList, flagPath, geoJson, printSheet } from '../server/print';
import { nextTournament } from '../server/tournament';
import { gmLiveInfo } from '../server/gm';
import { catalog, dataReady, ensureRegion, EXTRA_FILES, initData, regionMap, worldJson } from '../server/data';
import { QuickQueue } from '../server/quick';
import { cleanLang, config, newCode, Room, validSettings, type Conn } from '../server/rooms';
import { QuizService, quizRoute, safeEqual, type KV } from '../server/quizzes';
import { FailGuard, isAdminPath } from '../server/guard';
import { withSecurity } from '../server/headers';
import { AccountService, accountRoute, type GameResult } from '../server/accounts';

// Types minimaux de la plateforme (pour ne pas dépendre de @cloudflare/workers-types).
interface Fetcher { fetch(input: Request | string, init?: RequestInit): Promise<Response> }
interface DOStub { fetch(input: Request | string, init?: RequestInit): Promise<Response> }
interface DONamespace { idFromName(name: string): unknown; get(id: unknown): DOStub }
interface DOStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<boolean>;
  list(opts: { prefix: string }): Promise<Map<string, unknown>>;
}
interface DOState { id: unknown; storage: DOStorage }
interface CfWebSocket {
  accept(): void;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'message', l: (e: { data: unknown }) => void): void;
  addEventListener(type: 'close' | 'error', l: () => void): void;
  readyState: number;
}
declare const WebSocketPair: { new (): { 0: CfWebSocket; 1: CfWebSocket } };

export interface Env {
  ASSETS: Fetcher;
  ROOMS: DONamespace;
  QUICK: DONamespace;
  QUIZZES: DONamespace;
  ACCOUNTS: DONamespace;
  MAX_PLAYERS?: string;
  ADMIN_PASSWORD?: string; // secret : Paramètres › Variables et secrets
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string; // secret
  FACEBOOK_APP_ID?: string;
  FACEBOOK_APP_SECRET?: string; // secret
  GM_SECRET?: string; // secret facultatif : codes des salles en direct de Geo Masters
}
const gmSecret = (env: Env) => env.GM_SECRET || env.ADMIN_PASSWORD || 'quizellige-geo-masters';
type GmView = { signedIn: boolean; played: string | null; allowed: string[]; div: any; me: { semi: boolean } | null; finalist: boolean; cal: any };
const gmViewOf = async (env: Env, tok: string, div?: string): Promise<GmView> =>
  (await accountsStub(env).fetch(`https://x/api/gm${div ? `?div=${encodeURIComponent(div)}` : ''}`, { headers: tok ? { Authorization: `Bearer ${tok}` } : {} })).json() as Promise<GmView>;

/** Tous les quiz créés vivent dans un Durable Object unique (stockage SQLite). */
const quizStub = (env: Env) => env.QUIZZES.get(env.QUIZZES.idFromName('store'));
const accountsStub = (env: Env) => env.ACCOUNTS.get(env.ACCOUNTS.idFromName('accounts'));
const quizCall = async <T>(env: Env, op: string, body: unknown): Promise<T | null> => {
  const r = await quizStub(env).fetch(`https://quiz/internal/${op}`, { method: 'POST', body: JSON.stringify(body) });
  return r.ok ? ((await r.json()) as T) : null;
};

const json = (body: unknown, status = 200, cache = 'no-store') =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': cache },
  });

/** Lit un fichier de données (public/data/…) par le binding ASSETS, invisible du public. */
async function asset(env: Env, file: string): Promise<Response> {
  return env.ASSETS.fetch(new Request(`https://assets.local/data/${file}`));
}

// Chargement des données une fois par instance (isolate) du Worker ou du Durable Object.
let loading: Promise<void> | null = null;
function ensureData(env: Env): Promise<void> {
  if (dataReady()) return Promise.resolve();
  loading ??= (async () => {
    const [w, c, ...ex] = await Promise.all([asset(env, 'world.json'), asset(env, 'countries.json'), ...EXTRA_FILES.map((k) => asset(env, `${k}.json`))]);
    if (!w.ok || !c.ok) throw new Error('Données absentes : lancez « npm run build:cf » avant le déploiement.');
    initData(await w.json(), await c.json(), async (iso) => {
      const r = await asset(env, `regions/${iso}.json`);
      return r.ok ? r.json() : null;
    }, Object.fromEntries(await Promise.all(EXTRA_FILES.map(async (k, i) => [k, ex[i].ok ? await ex[i].json() : []]))));
    config.maxPlayers = Number(env.MAX_PLAYERS ?? 50) || 50;
  })().catch((e) => { loading = null; throw e; });
  return loading;
}

const roomStub = (env: Env, code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));

/** Crée une partie dans un nouveau Durable Object et renvoie son code. */
async function createRoom(env: Env, body: any): Promise<string | { error: string }> {
  const settings = validSettings(body?.settings);
  if (!settings) return { error: 'settings.invalid' };
  const kind = ['solo', 'duel', 'room'].includes(body.kind) ? body.kind : 'room';
  if (settings.category === 'review' && kind !== 'solo') return { error: 'settings.invalid' };
  // Quiz créé : jouable par tous une fois validé ; avant, seulement par son créateur, en solo.
  let quizToken: string | undefined;
  if (settings.category === 'custom') {
    const st = await quizCall<{ exists: boolean; live: boolean; owner: boolean }>(env, 'check', { id: settings.quiz, token: body.quizToken });
    if (!st?.exists) return { error: 'quiz.notFound' };
    if (st.owner && kind === 'solo') quizToken = body.quizToken;
    else if (!st.live) return { error: 'quiz.notApproved' };
  }
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    const res = await roomStub(env, code).fetch('https://room/init', {
      method: 'POST',
      body: JSON.stringify({ code, kind, settings, hostPlays: kind !== 'room' || body.hostPlays !== false, quizToken, challenge: kind === 'solo' && /^[A-Z0-9]{6}$/.test(String(body.challenge ?? '')) ? body.challenge : undefined, reviewToken: settings.category === 'review' ? String(body.reviewToken ?? '').slice(0, 64) : undefined, assignment: kind === 'solo' && /^[A-Z0-9]{6}:[0-9a-f]{8}$/.test(String(body.assignment ?? '')) ? body.assignment : undefined, avoid: Array.isArray(body.avoid) ? body.avoid.filter((x: unknown) => typeof x === 'string' && x.length <= 60).slice(-400) : [] }),
    });
    if (res.ok) return code;
    if (res.status !== 409) return { error: 'server' }; // 409 : code déjà pris, on en tire un autre
  }
  return { error: 'server' };
}

// ------------------------------------------------------------------ Worker (point d'entrée HTTP)
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return withSecurity(await handle(request, env));
  },
};

async function handle(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const p = url.pathname;
    try {
      // Les fichiers de données ne sont lisibles que par le Worker (noms des lieux = réponses).
      if (p.startsWith('/data/')) return new Response('Not found', { status: 404 });

      // Lien de défi : la page de l'application, avec un aperçu « Fab te défie : 8/10 · Drapeaux ».
      const dm = p.match(/^\/defi\/([A-Z0-9]{4,12})$/);
      if (dm) {
        const page = await env.ASSETS.fetch(new Request(`${url.origin}/`));
        let html = await page.text();
        const r = await accountsStub(env).fetch('https://accounts/internal/challenge/load', { method: 'POST', body: JSON.stringify({ code: dm[1] }) }).catch(() => null);
        const d = r?.ok ? ((await r.json()) as any) : null;
        if (d?.settings) html = withMeta(html, challengeMeta(d, dm[1], url.origin));
        return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
      }
      let m = p.match(/^\/ws\/(quick|[A-Z0-9]{6})$/);
      if (m) {
        if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket attendu', { status: 426 });
        const stub = m[1] === 'quick' ? env.QUICK.get(env.QUICK.idFromName('global')) : roomStub(env, m[1]);
        return stub.fetch(request);
      }

      if (p.startsWith('/api/')) {
        // Espace admin : un appareil qui se trompe 10 fois de mot de passe est bloqué 30 minutes.
        if (isAdminPath(p)) {
          const tok = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
          if (tok) {
            const ok = !!env.ADMIN_PASSWORD && safeEqual(tok, env.ADMIN_PASSWORD);
            const g = await quizStub(env).fetch('https://quiz/internal/adminguard', { method: 'POST', body: JSON.stringify({ ip: request.headers.get('CF-Connecting-IP') ?? '', ok }) })
              .then((r) => r.json() as Promise<{ blocked?: boolean }>).catch(() => ({ blocked: false }));
            if (g.blocked) return json({ error: 'admin.tooMany' }, 429);
          }
        }
        await ensureData(env);
        if (p === '/api/advent-preview') {
          const auth = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
          if (!env.ADMIN_PASSWORD || !safeEqual(auth, env.ADMIN_PASSWORD)) return json({ error: 'admin.denied' }, 401);
          const day = Math.max(1, Math.min(24, Number(url.searchParams.get('day')) || 1));
          return json(adventPreview(day), 200, 'no-store');
        }
        if (p === '/api/catalog') return json(catalog(categoryInfos(), config.maxPlayers, poolCounts()), 200, 'public, max-age=300');
        if (p === '/api/tournament') {
          const tn = nextTournament();
          const open = tn.state === 'open' || tn.state === 'live';
          if (open) await roomStub(env, tn.code).fetch('https://room/init', { method: 'POST', body: JSON.stringify({ code: tn.code, kind: 'room', settings: tn.settings, hostPlays: true, autoStartAt: tn.startsAt }) });
          return json({ startsAt: tn.startsAt, opensAt: tn.opensAt, state: tn.state, category: tn.settings.category, code: open ? tn.code : null }, 200, 'no-store');
        }
        if (p === '/api/gm') {
          const tok = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
          const view = await gmViewOf(env, tok, url.searchParams.get('div') ?? undefined);
          const live = await gmLiveInfo(view, gmSecret(env), async (code, settings, startsAt, info) => {
            await roomStub(env, code).fetch('https://room/init', { method: 'POST', body: JSON.stringify({ code, kind: 'room', settings, hostPlays: true, autoStartAt: startsAt, gmLive: info }) });
          });
          return json({ ...view, live });
        }
        if (p === '/api/events') return json(eventList(), 200, 'public, max-age=600');
        if (p === '/api/boardq') return new Response(boardQuestionsJson(url.searchParams.get('theme') ?? 'geo', url.searchParams.get('d') ?? 'easy', cleanLang(url.searchParams.get('lang')), Number(url.searchParams.get('n')) || 30), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
        if (p === '/api/geo') return new Response(geoJson(), { headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' } });
        if (p === '/api/countries') return json(countryList(url.searchParams.get('lang') ?? 'fr'), 200, 'public, max-age=3600');
        if (p === '/api/print' && request.method === 'POST') {
          const text = await request.text();
          let body: any = {};
          try { body = JSON.parse(text.slice(0, 2048)); } catch {}
          const r = await printSheet(body ?? {});
          return json(r.json, r.status);
        }
        const flagIso = flagPath(p);
        if (flagIso) {
          const f = await asset(env, `flags/${flagIso}.svg`);
          return new Response(f.body, { status: f.status, headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' } });
        }
        if (p === '/api/rooms' && request.method === 'POST') {
          const text = await request.text();
          if (text.length > 4096) return json({ error: 'settings.invalid' }, 400);
          let body: unknown = null;
          try { body = JSON.parse(text); } catch {}
          // Défi du jour : un compte qui l'a déjà joué aujourd'hui attend demain.
          const tok = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
          if ((body as any)?.settings?.category === 'gm') {
            const b = body as any;
            const v = await gmViewOf(env, tok, b.settings.gm?.div);
            const why = !v.signedIn ? 'gm.account' : b.kind !== 'solo' || b.settings.gm?.stage !== 'qualif' ? 'gm.live'
              : Date.now() > v.cal.qualifyEnd ? 'gm.closed' : v.played ? 'gm.played' : !v.allowed.includes(b.settings.gm?.div) ? 'gm.division' : null;
            if (why) return json({ error: why }, 409);
          }
          // Calendrier de l'Avent : réservé aux comptes, seulement les cases déjà ouvertes.
          if ((body as any)?.settings?.category === 'advent') {
            const why = adventRefusal(tok ? await accountsStub(env).fetch('https://x/api/advent', { headers: { Authorization: `Bearer ${tok}` } }).then((r) => r.json() as any).catch(() => null) : null, body);
            if (why) return json({ error: why }, 409);
          }
          if (tok && (body as any)?.settings?.category === 'daily') {
            const d = await accountsStub(env).fetch('https://x/api/daily', { headers: { Authorization: `Bearer ${tok}` } }).then((r) => r.json() as any).catch(() => null);
            if (d?.me) return json({ error: 'daily.done' }, 409);
          }
          const code = await createRoom(env, body);
          return typeof code === 'string' ? json({ code }) : json(code, 400);
        }
        // Quiz créés et espace d'administration : traités par le Durable Object des quiz.
        // Comptes joueurs, progression et classement : Durable Object des comptes.
        if (p.startsWith('/api/account') || p.startsWith('/api/auth/') || p === '/api/leaderboard' || p === '/api/daily' || p === '/api/advent' || p === '/api/feedback' || p === '/api/report' || p === '/api/play' || p === '/api/popular' || p.startsWith('/api/admin/reports') || p.startsWith('/api/admin/stats') || p === '/api/league' || p === '/api/album' || p === '/api/referral' || p.startsWith('/api/class') || p.startsWith('/api/challenge/') || p.startsWith('/api/admin/users') || p.startsWith('/api/admin/feedback')) return accountsStub(env).fetch(request);
        if (p.startsWith('/api/quizzes') || p.startsWith('/api/admin/') || p === '/api/brands' || p === '/api/brands/collection' || p === '/api/cine' || p.startsWith('/api/fans/') || p.startsWith('/api/brand-logo/')) return quizStub(env).fetch(request);
        if (p === '/api/map/world') return json(worldJson, 200, 'public, max-age=86400');
        m = p.match(/^\/api\/map\/region\/([A-Z]{2})\/(groups|subs)$/);
        if (m) {
          await ensureRegion(m[1]);
          const rm = regionMap(m[1], m[2]);
          return rm ? json(rm.json, 200, 'public, max-age=86400') : json({}, 404);
        }
        m = p.match(/^\/api\/room\/([A-Z0-9]{6})$/);
        if (m) return roomStub(env, m[1]).fetch('https://room/exists');
        m = p.match(/^\/api\/img\/([A-Z0-9]{6})\.([\w-]{6,20})$/);
        if (m) return roomStub(env, m[1]).fetch(`https://room/img/${m[1]}.${m[2]}${url.searchParams.get('f') === 'mp3' ? '?f=mp3' : ''}`);
        return json({}, 404);
      }
      return env.ASSETS.fetch(request);
    } catch (e) {
      console.error(e);
      return json({ error: 'server' }, 500);
    }
}

// ------------------------------------------------------------------ WebSocket → Conn du moteur
function acceptSocket(onMsg: (conn: Conn, msg: ClientMsg) => void, onClose: (conn: Conn) => void): Response {
  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();
  const conn: Conn = {
    send(msg: ServerMsg) {
      try { server.send(JSON.stringify(msg)); } catch { /* socket déjà fermée */ }
    },
  };
  let windowStart = Date.now();
  let count = 0;
  server.addEventListener('message', (e) => {
    const now = Date.now();
    if (now - windowStart > 1000) { windowStart = now; count = 0; }
    if (++count > 40) return; // 40 messages par seconde au maximum
    if (typeof e.data !== 'string' || e.data.length > 4096) return;
    let msg: ClientMsg;
    try { msg = JSON.parse(e.data); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;
    try { onMsg(conn, msg); } catch (err) { console.error(err); conn.send({ t: 'error', code: 'server' }); }
  });
  let closed = false;
  const close = () => { if (!closed) { closed = true; onClose(conn); } };
  server.addEventListener('close', close);
  server.addEventListener('error', close);
  return new Response(null, { status: 101, webSocket: client } as ResponseInit);
}

// ------------------------------------------------------------------ une partie = un Durable Object
export class RoomDO {
  room: Room | null = null;

  constructor(private state: DOState, private env: Env) {}

  async fetch(request: Request): Promise<Response> {
    await ensureData(this.env);
    config.loadQuiz = (id, token) => quizCall(this.env, 'content', { id, token });
    const acct = async <T,>(path: string, body: unknown): Promise<T | null> => {
      const r = await accountsStub(this.env).fetch(`https://accounts/internal/${path}`, { method: 'POST', body: JSON.stringify(body) });
      return r.ok ? ((await r.json()) as T) : null;
    };
    config.createChallenge = (c) => acct<string>('challenge/create', c);
    config.loadChallenge = (code) => acct('challenge/load', { code });
    config.addChallengeResult = (code, e) => acct('challenge/result', { code, e });
    config.loadReview = async (token) => (await acct<{ c: string; t: string; z: string }[]>('review', { token })) ?? [];
    config.loadAdvent = async (day) => (await acct<any>('advent/questions', { day })) ?? null;
    config.loadLogos = async () => (await quizCall<any[]>(this.env, 'logos', {})) ?? [];
    config.loadCine = async () => (await quizCall<any[]>(this.env, 'cine', {})) ?? [];
    config.loadMedia = (group) => acct('media/get', { group });
    config.saveMedia = async (group, snap) => { await acct('media/put', { group, snap }); };
    config.gmResult = async (live, ranking) => { await acct('gm/live', { live, ranking }); };
    config.recordGame = async (token, result) => {
      const r = await accountsStub(this.env).fetch('https://accounts/internal/record', { method: 'POST', body: JSON.stringify({ token, result }) });
      return r.ok ? r.json() : null;
    };
    const url = new URL(request.url);

    if (request.headers.get('Upgrade') === 'websocket') {
      return acceptSocket(
        (conn, msg) => {
          if (msg.t === 'ping') return conn.send({ t: 'pong' });
          if (!this.room) return conn.send({ t: 'error', code: msg.t === 'resume' ? 'room.expired' : 'room.notFound' });
          this.room.connect(conn, msg);
        },
        (conn) => conn.room?.detach(conn),
      );
    }

    if (url.pathname === '/init' && request.method === 'POST') {
      if (this.room) return new Response('exists', { status: 409 });
      const b = (await request.json()) as { code: string; kind: Room['kind']; settings: Settings; hostPlays: boolean; quizToken?: string; challenge?: string; reviewToken?: string; assignment?: string; autoStartAt?: number; avoid?: string[]; gmLive?: Room['gmLive'] };
      const settings = validSettings(b.settings);
      if (!settings) return new Response('invalid', { status: 400 });
      this.room = new Room(b.code, b.kind, settings, b.hostPlays, () => { this.room = null; });
      this.room.quizToken = b.quizToken;
      this.room.challenge = b.challenge;
      this.room.reviewToken = b.reviewToken;
      this.room.assignment = b.assignment;
      this.room.avoid = Array.isArray(b.avoid) ? b.avoid : [];
      if (b.gmLive) { this.room.gmLive = b.gmLive; this.room.autoStartAt = b.autoStartAt; this.room.armAuto(); }
      else if (b.autoStartAt) { this.room.autoStartAt = b.autoStartAt; this.room.tournament = true; this.room.armAuto(); }
      return new Response('ok');
    }

    if (url.pathname === '/exists') return json({ exists: !!this.room && this.room.kind !== 'solo' });

    const img = url.pathname.match(/^\/img\/(.+)$/);
    if (img) {
      const iso = this.room?.resolveImage(img[1]);
      if (!iso) return new Response('', { status: 404 });
      if (iso.startsWith('wiki:')) {
        const r = await fetchPhoto(iso.slice(5), undefined, url.searchParams.get('f') ?? '').catch(() => null);
        return r ? new Response(r.body, { headers: { 'Content-Type': r.headers.get('content-type') ?? 'image/jpeg', 'Cache-Control': 'private, max-age=3600' } }) : new Response('', { status: 404 });
      }
      if (iso.startsWith('cine:')) {
        const [, cid, st] = iso.split(':');
        const ci = await quizCall<{ type: string; b64: string }>(this.env, 'cineimg', { id: cid, img: st });
        if (!ci) return new Response('', { status: 404 });
        return new Response(Uint8Array.from(atob(ci.b64), (c) => c.charCodeAt(0)), { headers: { 'Content-Type': ci.type, 'Cache-Control': 'private, max-age=3600' } });
      }
      if (iso.startsWith('logo:')) {
        const lg = await quizCall<{ type: string; b64: string }>(this.env, 'logo', { id: iso.slice(5) });
        if (!lg) return new Response('', { status: 404 });
        return new Response(Uint8Array.from(atob(lg.b64), (c) => c.charCodeAt(0)), { headers: { 'Content-Type': lg.type, 'Cache-Control': 'private, max-age=3600' } });
      }
      if (iso.startsWith('quiz:')) {
        const [, id, imgId] = iso.split(':');
        const im = await quizCall<{ type: string; b64: string }>(this.env, 'image', { id, img: imgId });
        if (!im) return new Response('', { status: 404 });
        const bin = Uint8Array.from(atob(im.b64), (c) => c.charCodeAt(0));
        return new Response(bin, { headers: { 'Content-Type': im.type, 'Cache-Control': 'private, max-age=3600' } });
      }
      const f = await asset(this.env, `flags/${iso}.svg`);
      return new Response(f.body, { status: f.status, headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=3600' } });
    }
    return new Response('', { status: 404 });
  }
}

// ------------------------------------------------------------------ partie rapide (instance unique)
export class QuickDO {
  queue: QuickQueue;

  constructor(private state: DOState, private env: Env) {
    this.queue = new QuickQueue(async (settings) => (await createRoom(this.env, { kind: 'duel', settings })) as string);
  }

  async fetch(request: Request): Promise<Response> {
    await ensureData(this.env);
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('', { status: 426 });
    return acceptSocket(
      (conn, msg) => void this.queue.handle(conn, msg),
      (conn) => this.queue.remove(conn),
    );
  }
}

// ------------------------------------------------------------------ quiz créés (instance unique)
export class QuizDO {
  svc: QuizService;
  guard = new FailGuard();

  constructor(private state: DOState, private env: Env) {
    const st = state.storage;
    const kv: KV = {
      get: (k) => st.get(k),
      put: (k, v) => st.put(k, v),
      delete: async (k) => { await st.delete(k); },
      list: async (prefix) => [...(await st.list({ prefix })).keys()],
    };
    this.svc = new QuizService(kv);
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    // Appels internes (salles, Worker) : jamais exposés au public, l'URL vient du Worker.
    if (url.hostname === 'quiz' && url.pathname === '/internal/adminguard') {
      const g = (await request.json()) as { ip?: string; ok?: boolean };
      return json({ blocked: this.guard.check(String(g.ip ?? '').slice(0, 64) || 'unknown', !!g.ok) });
    }
    const internal = url.pathname.match(/^\/internal\/(check|content|image|logos|logo|cine|cineimg)$/);
    if (internal && url.hostname === 'quiz') {
      const b = (await request.json()) as { id: string; token?: string; img?: string };
      if (internal[1] === 'check') {
        const rec = await this.svc.record(b.id);
        return json({ exists: !!rec, live: !!rec?.live, owner: !!rec && !!b.token && b.token === rec.token });
      }
      if (internal[1] === 'content') {
        const c = await this.svc.playable(b.id, b.token);
        return c ? json(c) : json({}, 404);
      }
      if (internal[1] === 'logos') return json(await this.svc.logos());
      if (internal[1] === 'cine') return json(await this.svc.cinePlayable());
      if (internal[1] === 'cineimg') { const ci = await this.svc.cineImage(b.id, Number(b.img)); return ci ? json(ci) : json({}, 404); }
      if (internal[1] === 'logo') { const lg = await this.svc.logoImage(b.id); return lg ? json(lg) : json({}, 404); }
      const im = await this.svc.image(b.id, b.img ?? '');
      return im ? json(im) : json({}, 404);
    }
    const pwd = this.env.ADMIN_PASSWORD ?? '';
    const auth = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const r = await quizRoute(this.svc, request.method, url.pathname, url.searchParams, async () => {
      const text = await request.text();
      if (text.length > 12_000_000) throw new Error('too large');
      return JSON.parse(text);
    }, pwd ? safeEqual(auth, pwd) : null);
    if (!r) return json({}, 404);
    if (r.image) {
      const bin = Uint8Array.from(atob(r.image.b64), (c) => c.charCodeAt(0));
      return new Response(bin, { headers: { 'Content-Type': r.image.type, 'Cache-Control': 'private, max-age=3600' } });
    }
    return json(r.json ?? {}, r.status);
  }
}

// ------------------------------------------------------------------ comptes joueurs
/** Tous les comptes, la progression et le classement vivent dans un Durable Object unique. */
export class AccountsDO {
  svc: AccountService;

  constructor(private state: DOState, private env: Env) {
    const st = state.storage;
    const kv: KV = {
      get: (k) => st.get(k),
      put: (k, v) => st.put(k, v),
      delete: async (k) => { await st.delete(k); },
      list: async (prefix) => [...(await st.list({ prefix })).keys()],
    };
    this.svc = new AccountService(kv, undefined, {
      google: env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? { id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET } : undefined,
      facebook: env.FACEBOOK_APP_ID && env.FACEBOOK_APP_SECRET ? { id: env.FACEBOOK_APP_ID, secret: env.FACEBOOK_APP_SECRET } : undefined,
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    // Fin de partie : appel interne d'une salle (jamais exposé au public).
    if (url.hostname === 'accounts' && url.pathname.startsWith('/internal/challenge/')) {
      const b = (await request.json()) as any;
      const what = url.pathname.slice('/internal/challenge/'.length);
      if (what === 'create') return json(await this.svc.createChallenge(b));
      if (what === 'load') return json(await this.svc.challengeData(String(b.code)));
      if (what === 'result') return json(await this.svc.addChallengeResult(String(b.code), b.e));
      return json(null, 404);
    }
    // Copie durable des médias Wikimedia (par morceaux : une valeur de stockage est limitée à 128 Kio).
    if (url.hostname === 'accounts' && url.pathname.startsWith('/internal/media/')) {
      const b = (await request.json()) as { group: string; snap?: { at: number; photos?: unknown[]; sounds?: unknown[] } };
      const g = String(b.group ?? '').replace(/\W/g, '').slice(0, 20);
      const st = this.state.storage;
      if (url.pathname.endsWith('/put') && b.snap) {
        const list = (b.snap.photos ?? b.snap.sounds ?? []).slice(0, 500);
        const parts = Math.ceil(list.length / 60);
        for (let i = 0; i < parts; i++) await st.put(`media:${g}:${i}`, list.slice(i * 60, i * 60 + 60));
        await st.put(`media:${g}`, { at: Number(b.snap.at) || Date.now(), parts, kind: b.snap.sounds ? 'sounds' : 'photos' });
        return json(true);
      }
      const head = await st.get<{ at: number; parts: number; kind: 'sounds' | 'photos' }>(`media:${g}`);
      if (!head) return json(null);
      const list: unknown[] = [];
      for (let i = 0; i < head.parts; i++) list.push(...((await st.get<unknown[]>(`media:${g}:${i}`)) ?? []));
      return json({ at: head.at, [head.kind]: list });
    }
    if (url.hostname === 'accounts' && url.pathname === '/internal/advent/questions') {
      const b = (await request.json()) as { day: number };
      return json(await this.svc.adventEditQuestions(Number(b.day)));
    }
    if (url.hostname === 'accounts' && url.pathname === '/internal/review') {
      const b = (await request.json()) as { token: string };
      return json(await this.svc.reviewDue(String(b.token ?? '')));
      return json(null, 404);
    }
    if (url.hostname === 'accounts' && url.pathname === '/internal/gm/live') {
      const b = (await request.json()) as { live: { season: string; div: string; stage: string }; ranking: { token: string; name: string; score: number }[] };
      await this.svc.gmLive(b.live, Array.isArray(b.ranking) ? b.ranking : []);
      return json(true);
    }
    if (url.hostname === 'accounts' && url.pathname === '/internal/record') {
      const b = (await request.json()) as { token: string; result: GameResult };
      return json((await this.svc.record(b.token, b.result)) ?? null);
    }
    const pwd = this.env.ADMIN_PASSWORD ?? '';
    const auth = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const r = await accountRoute(this.svc, request.method, url.pathname, url.searchParams, async () => {
      const text = await request.text();
      if (text.length > 8192) throw new SyntaxError('too large');
      return JSON.parse(text);
    }, auth, pwd ? safeEqual(auth, pwd) : null, url.origin, request.headers.get('CF-Connecting-IP') ?? '');
    if (!r) return json({}, 404);
    if (r.location) return new Response(null, { status: 302, headers: { Location: r.location, 'Cache-Control': 'no-store' } });
    if (r.text !== undefined) return new Response(r.text, { status: r.status, headers: { 'Content-Type': r.type ?? 'text/plain', 'Cache-Control': 'no-store' } });
    return json(r.json ?? {}, r.status);
  }
}
