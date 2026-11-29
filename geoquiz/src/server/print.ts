// Fiches à imprimer : carte muette numérotée, drapeaux à nommer, quiz à cocher.
// Le serveur tire le contenu (comme une partie) et renvoie aussi le corrigé.
import { LANGS, type Difficulty, type Lang, type Names } from '../shared/protocol';
import { CATEGORIES, countryPool, localize, toLonLat } from './categories';
import { activeDailyTheme, activeEvent, activeLive, activeMonth, activeWeek, countries, ensureRegion, extras, regionMap, world, worldById, zones } from './data';
import { drawQuestions } from './rooms';

/** Jeux qu'on peut imprimer en quiz à cocher (pas de carte cliquable, de photo ni de son). */
export const PRINT_EXCLUDED = new Set(['custom', 'daily', 'advent', 'whereami', 'whoami', 'survival', 'pin', 'chain', 'countries', 'regions', 'sounds', 'monuments', 'stadiums']);

export interface PrintReq { kind: 'map' | 'flags' | 'quiz'; zone?: string; category?: string; difficulty?: Difficulty; count?: number; lang?: Lang }

export async function printSheet(req: PrintReq): Promise<{ status: number; json: unknown }> {
  const lang: Lang = LANGS.includes(req.lang as Lang) ? (req.lang as Lang) : 'fr';
  const diff: Difficulty = (['easy', 'medium', 'hard'] as const).includes(req.difficulty as Difficulty) ? req.difficulty! : 'easy';
  const count = Math.min(60, Math.max(4, Math.round(Number(req.count) || 20)));
  const loc = (n: Names) => localize(n, lang);

  if (req.kind === 'map' || req.kind === 'flags') {
    const zone = zones.get(req.zone ?? 'world');
    if (!zone) return { status: 400, json: { error: 'settings.invalid' } };
    if (zone.region) {
      if (req.kind === 'flags' || !(await ensureRegion(zone.region.iso))) return { status: 400, json: { error: 'settings.invalid' } };
      const rm = regionMap(zone.region.iso, zone.region.level)!.data;
      const feats = rm.features.slice().sort((a, b) => a.c[1] - b.c[1] || a.c[0] - b.c[0]);
      return { status: 200, json: {
        kind: 'map', map: `region:${zone.region.iso}:${zone.region.level}`, view: zone.view,
        active: rm.features.map((f) => f.id),
        items: feats.map((f, i) => ({ id: f.id, n: i + 1, name: loc(rm.names[f.id]) })),
      } };
    }
    if (req.kind === 'flags') {
      const ids = countryPool(zone, diff, count).slice(0, count).sort((a, b) => loc(countries[a].names).localeCompare(loc(countries[b].names), lang));
      // Ordre mélangé sur la fiche, alphabétique dans le corrigé.
      const shuffled = ids.slice().sort(() => Math.random() - 0.5);
      return { status: 200, json: { kind: 'flags', items: shuffled.map((id, i) => ({ id, n: i + 1, name: loc(countries[id].names) })) } };
    }
    // Carte : les pays assez grands pour porter un numéro lisible, du plus connu au moins connu.
    const ids = countryPool(zone, diff, count, (id) => !!worldById[id]).slice(0, count);
    const items = ids.map((id) => ({ id, name: loc(countries[id].names), c: worldById[id].c }))
      // Numérotés de haut en bas puis de gauche à droite, par bandes.
      .sort((a, b) => Math.round(a.c[1] / 25) - Math.round(b.c[1] / 25) || a.c[0] - b.c[0])
      .map(({ id, name }, i) => ({ id, n: i + 1, name }));
    return { status: 200, json: { kind: 'map', map: 'world', view: zone.view, active: zone.countryIds ?? [], items } };
  }

  const cat = CATEGORIES[req.category ?? ''];
  if (!cat || PRINT_EXCLUDED.has(cat.id) || cat.media) return { status: 400, json: { error: 'settings.invalid' } };
  const qs = drawQuestions({ category: cat.id, zone: 'world', difficulty: diff, qtype: 'mcq', count: Math.min(count, 30), timeLimit: 20 });
  const questions = qs.filter((q) => q.kind === 'mcq' || q.kind === 'order').map((q, i) => ({
    n: i + 1,
    kind: q.kind,
    promptKey: q.promptKey,
    name: q.promptName ? loc(q.promptName) : undefined,
    params: q.extraParams,
    emoji: q.emoji, sign: q.sign, kit: q.kit, shape: q.shape, flag: q.flagIso,
    options: (q.options ?? []).map((o) => ({ label: o.label ? loc(o.label) : undefined, flag: o.flagIso })),
    // QCM : lettre de la bonne réponse ; frise : ordre des lettres.
    answer: q.kind === 'order'
      ? q.order!.map((id) => 'ABCD'[q.options!.findIndex((o) => o.id === id)]).join(' → ')
      : 'ABCD'[q.options!.findIndex((o) => o.id === q.revealOption)],
    answerLabel: loc(q.answer),
  }));
  return { status: 200, json: { kind: 'quiz', category: cat.id, questions } };
}

/** Événements : celui en cours, et tous (noms des badges). */
export function eventList() {
  const cur = activeEvent();
  const wk = activeWeek(), wkKid = activeWeek(Date.now(), true), th = activeDailyTheme();
  return {
    active: cur ? { id: cur.id, emoji: cur.emoji, names: cur.names, end: cur.end, album: cur.album } : null,
    week: wk ? { id: wk.id, emoji: wk.emoji, names: wk.names, end: wk.end, minAge: wk.minAge, album: wk.album } : null,
    weekKid: wkKid && wkKid !== wk ? { id: wkKid.id, emoji: wkKid.emoji, names: wkKid.names, end: wkKid.end, album: wkKid.album } : null,
    month: (() => { const m = activeMonth(); return m ? { id: m.id, emoji: m.emoji, names: m.names, end: m.end, minAge: m.minAge, album: m.album } : null; })(),
    live: activeLive().map((e) => ({ id: e.id, emoji: e.emoji, names: e.names, game: e.game, from: e.from, to: e.to, place: e.place, color: e.color, count: (extras.packs[e.pack] ?? []).length, minAge: e.minAge })),
    daily: th ? { id: th.id, emoji: th.emoji, names: th.names, end: th.end, album: th.album } : null,
    all: extras.events.filter((e) => !e.kind).map(({ id, emoji, names }) => ({ id, emoji, names })),
  };
}

/** Liste des pays (passeport) : nom dans la langue, continent. */
export function countryList(lang: string) {
  const l: Lang = LANGS.includes(lang as Lang) ? (lang as Lang) : 'fr';
  return Object.entries(countries)
    .filter(([id, c]) => !c.dependency && worldById[id])
    .map(([id, c]) => ({ iso: id, name: localize(c.names, l), continent: c.continent, capital: !!c.capital }))
    .sort((a, b) => a.name.localeCompare(b.name, l));
}

/** Drapeau public pour les fiches (sur la fiche, le nom n'est pas un secret). */
export const flagPath = (p: string) => p.match(/^\/api\/flag\/([A-Z]{2})\.svg$/)?.[1] ?? null;

/** Données des énigmes et jeux joués dans le navigateur (pays caché, capitale du jour, tout nommer…). */
let geoCache = '';
export function geoJson(): string {
  if (geoCache) return geoCache;
  const deg = (r: number) => Math.round((r * 1800) / Math.PI) / 10;
  const list = Object.entries(countries)
    .filter(([id, c]) => !c.dependency && worldById[id])
    .map(([id, c]) => {
      const f = worldById[id];
      // Carte sans projection (démo) : position approximative.
      const ll = world.proj ? (([lon, lat]) => [deg(lat), deg(lon)])(toLonLat(f.c[0], f.c[1])) : [Math.round((306 - f.c[1]) / 3.4), Math.round((f.c[0] - 500) / 2.8)];
      return { id, n: c.names, cap: c.capital?.names ?? null, ca: c.capital?.alts ?? [], co: c.continent, pop: c.pop ?? 0, area: c.area ?? 0, nb: c.neighbors, sub: c.subregion, cur: c.currency?.code ?? '', fame: Math.round((c.fame ?? 20 - c.rank) * 10) / 10, ll };
    });
  geoCache = JSON.stringify(list);
  return geoCache;
}
