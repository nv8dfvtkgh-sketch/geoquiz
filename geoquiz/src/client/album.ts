// Album d'autocollants : un autocollant à chaque partie terminée. Sur l'appareil pour les
// invités ; sur le compte (et l'appareil) pour les joueurs connectés.
import { albumPageFor, ALBUM, COLLECTOR_MIN, COLLECTORS, SERVER_STICKERS, STICKERS, STICKER_IDS, type Sticker } from '../shared/stickers';
import { loadEvents, monthFor, weekFor } from './events';
import { api, savedAuth } from './account';
import { addPending, clearPending, loadPending } from './guest';

const KEY = 'gq.album';
export type Album = Record<string, number>;

export function loadAlbum(): Album {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function saveAlbum(a: Album) {
  try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* ignoré */ }
  window.dispatchEvent(new CustomEvent('gq:album'));
}

/** Tirage dans la page du jeu (ou tout l'album) : les autocollants pas encore collés sortent
 *  deux fois plus souvent, les rares moins. */
function draw(have: Album, page?: string): Sticker {
  const list = (ALBUM.find((p) => p.id === page)?.stickers ?? STICKERS).filter((x) => !SERVER_STICKERS.has(x.id));
  const w = list.map((x) => (have[x.id] ? 1 : 2) * (x.rare ? 0.3 : 1));
  let r = Math.random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) { r -= w[i]; if (r <= 0) return list[i]; }
  return list[0];
}

/** Page d'album du jeu terminé ; défis du jour, de la semaine et événements : selon leur thème. */
async function pageFor(game?: string): Promise<string | undefined> {
  if (game === 'week' || game === 'month' || game === 'daily' || game === 'event') {
    const ev = await loadEvents().catch(() => null);
    const e = game === 'week' ? weekFor(ev) : game === 'month' ? monthFor(ev) : game === 'daily' ? ev?.daily : ev?.active;
    return e?.album ?? (game === 'daily' ? 'travel' : undefined);
  }
  return albumPageFor(game);
}

let lastEarn = 0;
const seen = new Set<string>();
/** Partie terminée : un nouvel autocollant (une fois par fin de partie, même après une reconnexion). */
export async function earnSticker(key?: string, game?: string) {
  // Calendrier de l'Avent : c'est le serveur qui donne l'autocollant de la case.
  if (game === 'advent') return;
  const now = Date.now();
  if (now - lastEarn < 1500 || (key && seen.has(key))) return;
  if (key) seen.add(key);
  lastEarn = now;
  const page = await pageFor(game);
  const a = loadAlbum();
  const st = draw(a, page);
  if (!savedAuth()) {
    // Invité : l'autocollant est mis de côté, il rejoindra l'album à la création du compte.
    addPending(st.id);
    window.dispatchEvent(new CustomEvent('gq:sticker', { detail: { id: st.id, isNew: !a[st.id], locked: true, pending: loadPending().length } }));
    return;
  }
  const isNew = !a[st.id];
  a[st.id] = Math.min(99, (a[st.id] ?? 0) + 1);
  saveAlbum(a);
  window.dispatchEvent(new CustomEvent('gq:sticker', { detail: { id: st.id, isNew } }));
  const tk = savedAuth();
  if (tk) void api('/api/album', { body: { op: 'add', id: st.id }, token: tk });
}

/** Défi de la semaine terminé : le collector de la semaine si au moins la moitié est juste. */
export async function earnCollector(correct: number, total: number, game: 'week' | 'month' = 'week') {
  if (!savedAuth()) return;
  if (!total || correct / total < COLLECTOR_MIN) return;
  const ev = await loadEvents().catch(() => null);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Casablanca' }); // dates des défis : heure du Maroc
  const c = COLLECTORS.find((x) => x.event === (game === 'month' ? monthFor(ev) : weekFor(ev))?.id && today >= x.from && today <= x.to);
  if (!c) return;
  const a = loadAlbum();
  if (a[c.id]) return;
  a[c.id] = 1;
  saveAlbum(a);
  setTimeout(() => window.dispatchEvent(new CustomEvent('gq:sticker', { detail: { id: c.id, isNew: true } })), 2600);
  const tk = savedAuth();
  if (tk) void api('/api/album', { body: { op: 'add', id: c.id }, token: tk });
}

/** Connexion : l'album de l'appareil et celui du compte sont réunis (le plus grand nombre gagne). */
export async function syncAlbum(token: string, server: Album | undefined) {
  const local = loadAlbum();
  // Autocollants gagnés en invité avant la connexion : on les verse dans l'album.
  for (const id of loadPending()) if (STICKER_IDS.has(id)) local[id] = Math.min(99, (local[id] ?? 0) + 1);
  clearPending();
  const merged: Album = { ...(server ?? {}) };
  let push = false;
  for (const [k, n] of Object.entries(local)) {
    if (!STICKER_IDS.has(k)) continue;
    if ((merged[k] ?? 0) < n) { merged[k] = n; push = true; }
  }
  saveAlbum(merged);
  if (push) await api('/api/album', { body: { op: 'merge', s: merged }, token });
}

/** Offrir un doublon : renvoie le code à donner à l'ami. */
export async function giftSticker(id: string): Promise<string | null> {
  const a = loadAlbum();
  if ((a[id] ?? 0) < 2) return null;
  const tk = savedAuth();
  const r = await api('/api/album', { body: { op: 'gift', id }, token: tk ?? undefined });
  if (!r.ok) return null;
  a[id]--;
  saveAlbum(r.data.album ?? a);
  return r.data.code;
}

/** Recevoir un autocollant avec un code. */
export async function claimSticker(code: string): Promise<{ id: string } | { error: string }> {
  const tk = savedAuth();
  const r = await api('/api/album', { body: { op: 'claim', code: code.trim().toUpperCase() }, token: tk ?? undefined });
  if (!r.ok) return { error: r.data?.error ?? 'album.giftNotFound' };
  const a = r.data.album ?? loadAlbum();
  if (!r.data.album) a[r.data.id] = Math.min(99, (a[r.data.id] ?? 0) + 1);
  saveAlbum(a);
  return { id: r.data.id };
}
