// Connexion temps réel : un WebSocket par partie (/ws/<CODE>), ou /ws/quick pour le jumelage.
// Reconnexion automatique et reprise de sa place grâce au jeton reçu à l'entrée dans la partie.
import { pacePref } from './comfort';
import { savedAuth } from './account';
import { markDailyDone } from './dailyLock';
import type { ClientMsg, CreateRoomReq, Lang, ServerMsg } from '../shared/protocol';

type Listener = (msg: ServerMsg) => void;
const SESSION_KEY = 'gq.session';

export interface Session { code: string; token: string }

export function savedSession(): Session | null {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null'); } catch { return null; }
}
export function saveSession(s: Session | null) {
  try { s ? sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)) : sessionStorage.removeItem(SESSION_KEY); } catch {}
}

export class Net {
  ws: WebSocket | null = null;
  target: string | null = null; // code de partie ou 'quick'
  listeners = new Set<Listener>();
  statusListeners = new Set<(online: boolean) => void>();
  queue: ClientMsg[] = [];
  retry = 0;
  lang: Lang = 'fr';
  online = true;
  solo = false;
  category = '';
  kind = '';

  /** Ouvre la connexion vers une partie (ou la file de partie rapide). */
  open(target: string) {
    this.close();
    this.target = target;
    this.connect();
  }

  close() {
    this.target = null;
    this.queue = [];
    const ws = this.ws;
    this.ws = null;
    if (ws) { ws.onclose = null; ws.close(); }
    this.setOnline(true);
  }

  private connect() {
    const target = this.target;
    if (!target) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws/${target}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.setOnline(true);
      const s = savedSession();
      if (s && s.code === target) ws.send(JSON.stringify({ t: 'resume', token: s.token, lang: this.lang, kid: isKid() }));
      for (const m of this.queue.splice(0)) ws.send(JSON.stringify(m));
    };
    ws.onmessage = (e) => {
      let msg: ServerMsg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.t === 'joined') {
        saveSession({ code: msg.room.code, token: msg.token }); this.solo = msg.room.kind === 'solo'; this.kind = msg.room.kind; this.category = msg.room.settings.category;
        // Temps adapté : le serveur donne plus de temps à ce joueur (et calcule ses points de rapidité sur ce temps).
        const f = pacePref();
        if (f !== 1 && msg.room.kind !== 'solo') ws.send(JSON.stringify({ t: 'pace', f }));
      }
      if (msg.t === 'room') this.category = msg.room.settings.category;
      if (msg.t === 'finished') rememberSeen(this.category, msg.recap.map((x) => x.target ?? '').filter(Boolean));
      // Partie solo dont les images ou les sons n'ont pas pu être chargés : on la quitte (retour au réglage).
      if (msg.t === 'error' && msg.code === 'photos.unavailable' && this.solo) { saveSession(null); this.close(); }
      if (msg.t === 'kicked' || (msg.t === 'error' && (msg.code === 'room.expired' || msg.code === 'room.notFound'))) {
        saveSession(null);
        this.close();
      }
      // Réactions : affichées en surimpression, sans passer par l'état de l'appli.
      if (msg.t === 'react') { window.dispatchEvent(new CustomEvent('gq:react', { detail: msg })); return; }
      for (const l of this.listeners) l(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.setOnline(false);
      const delay = Math.min(8000, 400 * 2 ** this.retry++);
      setTimeout(() => this.ws === ws && this.connect(), delay);
    };
  }

  setOnline(v: boolean) {
    if (this.online === v) return;
    this.online = v;
    for (const l of this.statusListeners) l(v);
  }

  send(msg: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
    else if (msg.t !== 'answer' && msg.t !== 'ping') this.queue.push(msg);
  }

  on(l: Listener) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export const net = new Net();
// Maintient la connexion éveillée derrière certains proxys.
setInterval(() => net.ws?.readyState === WebSocket.OPEN && net.send({ t: 'ping' }), 20_000);

/** Crée une partie sur le serveur puis la rejoint. */
/** Dernier jeu lancé (bouton « Continuer » de l'accueil). */
export function lastGame(): CreateRoomReq['settings'] | null {
  try { return JSON.parse(localStorage.getItem('gq.last') ?? 'null'); } catch { return null; }
}
export async function createGame(req: CreateRoomReq, name: string, lang: Lang): Promise<string | null> {
  if (!req.challenge && !req.assignment && !['custom', 'daily', 'review', 'event', 'week', 'month', 'gm', 'express', 'placement', 'ev_davis', 'ev_f1', 'ev_percy', 'ev_percy_fan', 'advent'].includes(req.settings.category)) {
    try { localStorage.setItem('gq.last', JSON.stringify(req.settings)); } catch { /* stockage indisponible */ }
  }
  // Anti-répétition : les questions déjà vues dans ce jeu sur cet appareil.
  if (!req.challenge && !req.avoid) req = { ...req, avoid: seenIn(req.settings.category) };
  try {
    const tk = ['daily', 'gm', 'advent'].includes(req.settings.category) ? savedAuth() : null;
    const r = await fetch('/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tk ? { Authorization: `Bearer ${tk}` } : {}) }, body: JSON.stringify(req) });
    const j = await r.json();
    if (j.error === 'daily.done') markDailyDone();
    if (!r.ok || !j.code) return j.error ?? 'server';
    net.open(j.code);
    net.send({ t: 'join', name, lang, kid: isKid() });
    return null;
  } catch {
    return 'server';
  }
}

/** Moins de 13 ans, ou âge pas encore donné : le serveur garde les questions pour ados. */
function isKid(): boolean {
  try { const a = localStorage.getItem('gq.age'); return a !== '13-17' && a !== '18+'; } catch { return true; }
}

/** Rejoint une partie existante avec son code. */
export async function joinGame(code: string, name: string, lang: Lang): Promise<string | null> {
  try {
    const r = await fetch(`/api/room/${code}`);
    const j = await r.json();
    if (!j.exists) return 'room.notFound';
  } catch {
    return 'server';
  }
  saveSession(null);
  net.open(code);
  net.send({ t: 'join', name, lang, kid: isKid() });
  return null;
}

/** Questions vues par jeu (les 300 dernières), pour ne pas les reposer trop vite. */
// Culture sport mélange les questions des six sports : une question vue dans l'un ne revient pas dans l'autre.
const SPORT = new Set(['sport', 'football', 'tennis', 'rugby', 'basketball', 'olympics', 'motorsport', 'afrisport']);
const seenKey = (cat: string) => `gq.seen.${SPORT.has(cat) ? 'sport' : cat}`;
export function seenIn(cat: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(seenKey(cat)) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function rememberSeen(cat: string, targets: string[]) {
  if (!cat || !targets.length || ['daily', 'review', 'custom', 'survival'].includes(cat)) return;
  const set = new Set(targets);
  const list = [...seenIn(cat).filter((t) => !set.has(t)), ...targets].slice(-400);
  try { localStorage.setItem(seenKey(cat), JSON.stringify(list)); } catch { /* ignoré */ }
}
