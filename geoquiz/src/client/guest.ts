// Mode invité : on peut jouer librement, mais certaines fonctions demandent un compte.
// Les autocollants gagnés en invité sont gardés « en attente » sur l'appareil et versés au compte à la création.
import { savedAuth } from './account';

/** Jeux réservés aux joueurs connectés : défis, classements, compétitions, niveaux spéciaux, duels. */
export const ACCOUNT_GAMES = new Set(['daily', 'week', 'month', 'league', 'tournament', 'geomasters', 'passport', 'ev_percy_fan']);
export type LockReason = 'challenge' | 'ranking' | 'special' | 'duel' | 'sticker' | 'progress' | 'profile';
export const LOCK_OF: Record<string, LockReason> = {
  daily: 'challenge', week: 'challenge', month: 'challenge',
  league: 'ranking', tournament: 'ranking', geomasters: 'ranking',
  passport: 'progress', ev_percy_fan: 'special',
};
/** Écrans réservés (ouverts par go()) : même règle que les jeux. */
export const screenNeedsAccount = (screen: string) => isGuest() && ['league', 'tournament', 'geomasters', 'passport'].includes(screen);

export const isGuest = () => !savedAuth();
export const needsAccount = (game: string) => isGuest() && ACCOUNT_GAMES.has(game);

/** Ouvre la fenêtre « Crée ton compte » avec la raison du blocage. */
export function askAccount(reason: LockReason) {
  window.dispatchEvent(new CustomEvent('gq:needAccount', { detail: { reason } }));
}

const PENDING = 'gq.pending';
export function loadPending(): string[] {
  try { const v = JSON.parse(localStorage.getItem(PENDING) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 300) : []; } catch { return []; }
}
export function addPending(id: string) {
  const p = loadPending();
  p.push(id);
  try { localStorage.setItem(PENDING, JSON.stringify(p.slice(-300))); } catch { /* ignoré */ }
}
export function clearPending() {
  try { localStorage.removeItem(PENDING); } catch { /* ignoré */ }
}
