// Niveau du joueur (test de niveau, puis ajusté après chaque partie express).
import type { Difficulty, Lang } from '../shared/protocol';
import { createGame } from './net';

const KEY = 'gq.level';
export function myLevel(): Difficulty | null {
  try { const v = localStorage.getItem(KEY); return v === 'easy' || v === 'medium' || v === 'hard' ? v : null; } catch { return null; }
}
export function setLevel(d: Difficulty) { try { localStorage.setItem(KEY, d); } catch { /* stockage indisponible */ } }
/** Test proposé tant qu'il n'a été ni fait ni écarté. */
export function placementOffered(): boolean {
  try { return !myLevel() && !localStorage.getItem('gq.placementSkip'); } catch { return false; }
}
export function skipPlacement() { try { localStorage.setItem('gq.placementSkip', '1'); } catch { /* rien */ } }

/** Résultat du test (6 questions de plus en plus dures) → niveau. */
export function levelFromPlacement(ok: boolean[]): Difficulty {
  const n = ok.filter(Boolean).length;
  const hardOk = (ok[4] ? 1 : 0) + (ok[5] ? 1 : 0);
  return n >= 5 && hardOk >= 1 ? 'hard' : n >= 3 ? 'medium' : 'easy';
}
/** Après une partie express de 5 questions : 5/5 ou 4/5 → on monte, 2/5 ou moins → on descend. */
export function adjustLevel(from: Difficulty, correct: number, total: number): Difficulty {
  const order: Difficulty[] = ['easy', 'medium', 'hard'];
  const i = order.indexOf(from);
  const r = total ? correct / total : 0;
  return r >= 0.8 ? order[Math.min(2, i + 1)] : r <= 0.4 ? order[Math.max(0, i - 1)] : from;
}
const base = { zone: 'world', qtype: 'mcq' as const, timeLimit: 20, soloMode: 'training' as const };
export const startExpress = (name: string, lang: Lang) => createGame({ kind: 'solo', settings: { ...base, category: 'express', difficulty: myLevel() ?? 'easy', count: 5 } }, name, lang);
export const startPlacement = (name: string, lang: Lang) => createGame({ kind: 'solo', settings: { ...base, category: 'placement', difficulty: 'medium', count: 6 } }, name, lang);
/** Jeux proposés selon le niveau. */
export const LEVEL_PICKS: Record<Difficulty, string[]> = {
  easy: ['flags', 'animals', 'countries'],
  medium: ['capitals', 'monuments', 'currencies'],
  hard: ['silhouettes', 'languages', 'timezones'],
};
