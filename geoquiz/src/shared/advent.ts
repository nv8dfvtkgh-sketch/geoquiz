// Calendrier de l'Avent : 24 cases du 1er au 24 décembre, un quiz de 10 questions par jour.
import type { Names } from './protocol';
// Commun au serveur et au navigateur (dates, thèmes, calcul des points).

export const ADVENT_YEAR = 2026;
/** Les cases restent visibles (sans jouer) jusqu'à l'Épiphanie. */
export const ADVENT_SHOW_UNTIL = '2027-01-06';
/** Aperçu sur l'accueil à partir de ce jour (compte à rebours). */
export const ADVENT_TEASE_FROM = '2026-11-28';


export const adventPack = (day: number) => `adv_${String(day).padStart(2, '0')}`;
export const adventDate = (day: number) => `${ADVENT_YEAR}-12-${String(day).padStart(2, '0')}`;

/** Date du jour à Casablanca (les cases s'ouvrent à minuit, heure du Maroc). */
export function casaDay(now = Date.now()): string {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now)); }
  catch { return new Date(now).toISOString().slice(0, 10); }
}
/** Case du jour : 0 avant le 1er décembre, 1 à 24 pendant l'Avent, 25 après le 24. */
export function adventToday(now = Date.now()): number {
  const d = casaDay(now);
  if (d < adventDate(1)) return 0;
  if (d > adventDate(24)) return 25;
  return Number(d.slice(8, 10));
}
export const adventVisible = (now = Date.now()) => {
  const d = casaDay(now);
  return d >= ADVENT_TEASE_FROM && d <= ADVENT_SHOW_UNTIL;
};

/** Points d'une case : 100 par bonne réponse (1 000 au plus). Une case rattrapée ne compte pas au classement. */
export const ADVENT_MAX_DAY = 1000;
export const adventPoints = (correct: number, late: boolean) => (late ? 0 : Math.max(0, Math.min(10, correct)) * 100);

/** Un autocollant de Noël par case terminée (24 à collectionner). */
export const adventSticker = (day: number) => `xm${String(day).padStart(2, '0')}`;
/** Paliers : 6, 12, 18 et 24 cases terminées. */
export const ADVENT_STEPS: { n: number; id: string }[] = [
  { n: 6, id: 'xmgourmand' }, { n: 12, id: 'xmexplorer' }, { n: 18, id: 'xmreindeer' }, { n: 24, id: 'xmlegend' },
];
/** Podium final du classement général. */
export const ADVENT_PODIUM = ['xmgold', 'xmsilver', 'xmbronze'];

/** Refus d'ouvrir une case : sans compte, pas en solo, case pas encore ouverte, ou calendrier fini. */
export function adventRefusal(view: { signedIn: boolean; today: number } | null, req: any): string | null {
  if (!view?.signedIn) return 'advent.account';
  if (req?.kind !== 'solo') return 'advent.solo';
  const d = Number(req?.settings?.advent);
  if (!Number.isInteger(d) || d < 1 || d > 24 || view.today < 1) return 'advent.closed';
  if (view.today > 24) return 'advent.over';
  if (d > view.today) return 'advent.locked';
  return null;
}

/** Modifications faites depuis l'administration (remplacent la banque d'origine case par case). */
export interface AdventEditQ { tier: 1 | 2 | 3; q: Names; a: Names[]; e?: string }
export interface AdventEdit {
  themes?: Record<string, { e: string; n: Names }>;
  questions?: Record<string, AdventEditQ[]>;
  /** Paliers d'autocollants (cases terminées), dans l'ordre des 4 autocollants de palier. */
  steps?: number[];
}
const cleanNames = (x: any): Names | null => {
  const s = (v: any) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 300);
  const fr = s(x?.fr);
  if (!fr) return null;
  const en = s(x?.en) || fr, es = s(x?.es) || fr;
  return { fr, en, es, ar: s(x?.ar) || en };
};
/** Validation d'une modification envoyée par l'administration. */
export function cleanAdventEdit(day: number, b: any): { theme?: { e: string; n: Names } | null; questions?: AdventEditQ[] | null } | null {
  if (!Number.isInteger(day) || day < 1 || day > 24) return null;
  const out: { theme?: { e: string; n: Names } | null; questions?: AdventEditQ[] | null } = {};
  if (b?.theme === null) out.theme = null;
  else if (b?.theme) { const n = cleanNames(b.theme.n); if (!n) return null; out.theme = { e: String(b.theme.e ?? '🎄').slice(0, 8), n }; }
  if (b?.questions === null) out.questions = null;
  else if (Array.isArray(b?.questions)) {
    const qs: AdventEditQ[] = [];
    for (const x of b.questions.slice(0, 10)) {
      const q = cleanNames(x?.q);
      const a = (Array.isArray(x?.a) ? x.a : []).slice(0, 4).map(cleanNames);
      if (!q || a.length !== 4 || a.some((y: Names | null) => !y) || new Set(a.map((y: Names) => y.fr.toLowerCase())).size !== 4) return null;
      qs.push({ tier: [1, 2, 3].includes(x?.tier) ? x.tier : 2, q, a: a as Names[], e: String(x?.e ?? '').slice(0, 8) || undefined });
    }
    if (qs.length !== 10) return null;
    out.questions = qs;
  }
  return out;
}
