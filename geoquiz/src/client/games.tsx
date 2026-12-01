// Catalogue des jeux affiché à l'accueil, rangé par familles.
// Un jeu « disponible » correspond à une catégorie du serveur (src/server/categories.ts).
// Pour ajouter un jeu : une catégorie côté serveur, une ligne ici, ses textes dans locales/.

export type PageScreen = 'passport' | 'league' | 'tournament' | 'classes' | 'globle' | 'capword' | 'compass' | 'nameall' | 'cards' | 'colorflag' | 'album' | 'duel' | 'revision' | 'bac' | 'trivia' | 'geomasters' | 'connex' | 'intrus' | 'mines' | 'borders' | 'topten';
export interface GameDef {
  id: string; // = identifiant de catégorie côté serveur
  icon: keyof typeof ICONS;
  soon?: boolean; // affiché « Bientôt », pas encore jouable
  screen?: PageScreen; // ouvre une page plutôt qu'une partie
  fresh?: string; // date de sortie (AAAA-MM-JJ) : pastille « Nouveau » pendant 7 jours
}
export interface Family {
  id: string;
  tint: string; // fond des tuiles (classe CSS)
  games: GameDef[];
}

export const FAMILIES: Family[] = [
  {
    id: 'today',
    tint: 'tint-gold',
    games: [
      { id: 'daily', icon: 'calendar' },
      { id: 'mapday', icon: 'target', fresh: '2026-12-01' },
      { id: 'trivia', icon: 'crown', fresh: '2026-11-16', screen: 'trivia' },
      { id: 'geomasters', icon: 'medal', fresh: '2026-11-16', screen: 'geomasters' },
      { id: 'connex', icon: 'connex', fresh: '2026-11-16', screen: 'connex' },
      { id: 'globle', icon: 'thermo', screen: 'globle' },
      { id: 'capword', icon: 'grid', screen: 'capword' },
      { id: 'compass', icon: 'compass', screen: 'compass' },
      { id: 'review', icon: 'refresh' },
      { id: 'league', icon: 'trophy', screen: 'league' },
      { id: 'passport', icon: 'passport', screen: 'passport' },
      { id: 'album', icon: 'sticker', screen: 'album' },
      { id: 'tournament', icon: 'stadium', screen: 'tournament' },
      { id: 'classes', icon: 'school', screen: 'classes' },
    ],
  },
  {
    id: 'geo',
    tint: 'tint-ocean',
    games: [
      { id: 'geomasters', icon: 'medal', fresh: '2026-11-16', screen: 'geomasters' },
      { id: 'countries', icon: 'globe' },
      { id: 'regions', icon: 'regions' },
      { id: 'flags', icon: 'flag' },
      { id: 'capitals', icon: 'pin' },
      { id: 'silhouettes', icon: 'shape' },
      { id: 'currencies', icon: 'coin' },
      { id: 'languages', icon: 'bubble' },
      { id: 'pin', icon: 'target' },
      { id: 'mapday', icon: 'target', fresh: '2026-12-01' },
      { id: 'flagreveal', icon: 'flagq' },
      { id: 'higher', icon: 'scale' },
      { id: 'chain', icon: 'chain' },
      { id: 'timezones', icon: 'clock' },
      { id: 'globle', icon: 'thermo', screen: 'globle' },
      { id: 'capword', icon: 'grid', screen: 'capword' },
      { id: 'compass', icon: 'compass', screen: 'compass' },
      { id: 'nameall', icon: 'list', screen: 'nameall' },
      { id: 'connex', icon: 'connex', fresh: '2026-11-16', screen: 'connex' },
      { id: 'topten', icon: 'top10', fresh: '2026-11-17', screen: 'topten' },
      { id: 'intrus', icon: 'odd', fresh: '2026-11-16', screen: 'intrus' },
      { id: 'mines', icon: 'mine', fresh: '2026-11-16', screen: 'mines' },
      { id: 'borders', icon: 'border', fresh: '2026-11-16', screen: 'borders' },
      { id: 'cards', icon: 'cards', screen: 'cards' },
      { id: 'colorflag', icon: 'brush', screen: 'colorflag' },
      { id: 'whereami', icon: 'camera' },
      { id: 'whoami', icon: 'question' },
      { id: 'survival', icon: 'heart' },
    ],
  },
  {
    id: 'duels',
    tint: 'tint-rose',
    games: [
      { id: 'bac', icon: 'bac', fresh: '2026-11-16', screen: 'bac' },
      { id: 'trivia', icon: 'crown', fresh: '2026-11-16', screen: 'trivia' },
      { id: 'ttt', icon: 'ttt', screen: 'duel' },
      { id: 'c4q', icon: 'c4', screen: 'duel' },
      { id: 'ships', icon: 'ship', screen: 'duel' },
      { id: 'hangman', icon: 'hang', screen: 'duel' },
      { id: 'dots', icon: 'dots', screen: 'duel' },
      { id: 'memory', icon: 'cards', screen: 'duel' },
      { id: 'caravan', icon: 'dice', screen: 'duel' },
      { id: 'awale', icon: 'awale', screen: 'duel' },
      { id: 'c4', icon: 'c4', screen: 'duel' },
    ],
  },
  {
    id: 'world',
    tint: 'tint-sand',
    games: [
      { id: 'food', icon: 'bowl' },
      { id: 'animals', icon: 'paw' },
      { id: 'monuments', icon: 'columns' },
      { id: 'hello', icon: 'wave' },
      { id: 'peaks', icon: 'mountain' },
      { id: 'records', icon: 'trophy' },
      { id: 'tifinagh', icon: 'yaz' },
      { id: 'sounds', icon: 'ear' },
      { id: 'brands', icon: 'tag', fresh: '2026-11-29' },
    ],
  },
  {
    id: 'culture',
    tint: 'tint-violet',
    games: [
      { id: 'arts', icon: 'palette', fresh: '2026-11-16' },
      { id: 'litt', icon: 'quill', fresh: '2026-11-16' },
      { id: 'myth', icon: 'bolt', fresh: '2026-11-16' },
      { id: 'nature', icon: 'leaf', fresh: '2026-11-16' },
      { id: 'tech', icon: 'chip', fresh: '2026-11-16' },
    ],
  },
  {
    id: 'screens',
    tint: 'tint-violet',
    games: [
      { id: 'cine', icon: 'clap', fresh: '2026-12-01' },
      { id: 'series', icon: 'tv', fresh: '2026-12-01' },
      { id: 'fans', icon: 'star', fresh: '2026-12-02' },
      { id: 'cinema', icon: 'clap' },
      { id: 'emoji', icon: 'smile' },
    ],
  },
  {
    id: 'school',
    tint: 'tint-sage',
    games: [
      { id: 'rev_fr', icon: 'school', screen: 'revision' },
      { id: 'rev_us', icon: 'book', screen: 'revision' },
      { id: 'prog_geo', icon: 'regions' },
      { id: 'prog_hist', icon: 'columns' },
      { id: 'prog_sci', icon: 'flask' },
      { id: 'calc', icon: 'calc' },
      { id: 'tables', icon: 'race' },
      { id: 'timeline', icon: 'hourglass' },
      { id: 'truefalse', icon: 'check' },
      { id: 'space', icon: 'planet' },
      { id: 'body', icon: 'heart' },
      { id: 'dinos', icon: 'dino' },
      { id: 'vocab', icon: 'book' },
      { id: 'roadsigns', icon: 'sign' },
      { id: 'inventions', icon: 'bulb' },
    ],
  },
  {
    id: 'sport',
    tint: 'tint-rose',
    games: [
      { id: 'sport', icon: 'medal' },
      { id: 'sportcult', icon: 'news', fresh: '2026-11-29' },
      { id: 'football', icon: 'ball' },
      { id: 'tennis', icon: 'tennis' },
      { id: 'rugby', icon: 'rugby' },
      { id: 'basketball', icon: 'basket' },
      { id: 'afrisport', icon: 'medal' },
      { id: 'olympics', icon: 'rings' },
      { id: 'motorsport', icon: 'wheel' },
      { id: 'stadiums', icon: 'stadium' },
      { id: 'kits', icon: 'shirt' },
    ],
  },
];

/** Jeux qui ont un niveau « Hyper fan » : un quiz à part, proposé comme 4e niveau de difficulté. */
export const FAN_LEVEL: Record<string, string> = { ev_percy: 'ev_percy_fan' };
export const FAN_BASE: Record<string, string> = Object.fromEntries(Object.entries(FAN_LEVEL).map(([a, b]) => [b, a]));

export const findGame = (id: string) => {
  const all = FAMILIES.flatMap((f) => f.games.map((g) => ({ ...g, tint: f.tint })));
  // Révisions (rev_fr_cm1_maths…) : la tuile du programme.
  // Quiz des grands événements : pas de tuile, mais une illustration sur l'écran du jeu.
  const extra: Record<string, GameDef & { tint: string }> = {
    ev_davis: { id: 'ev_davis', icon: 'tennis', tint: 'tint-rose' },
    ev_f1: { id: 'ev_f1', icon: 'wheel', tint: 'tint-rose' },
    ev_percy: { id: 'ev_percy', icon: 'bolt', tint: 'tint-ocean' },
    ev_percy_fan: { id: 'ev_percy_fan', icon: 'bolt', tint: 'tint-violet' },
  };
  return all.find((g) => g.id === id) ?? extra[id] ?? (id.startsWith('rev_') ? all.find((g) => g.id === id.slice(0, 6)) : undefined);
};

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export const ICONS = {
  ttt: <g {...P}><path d="M9 3v18M15 3v18M3 9h18M3 15h18" /><path d="M4.5 4.5l3 3M7.5 4.5l-3 3" /><circle cx="18" cy="18" r="1.8" /></g>,
  c4: <g {...P}><rect x="3" y="4" width="18" height="15" rx="2" /><circle cx="8" cy="9" r="1.6" /><circle cx="12" cy="14" r="1.6" /><circle cx="16" cy="9" r="1.6" /><path d="M6 19v2M18 19v2" /></g>,
  ship: <g {...P}><path d="M3 15h18l-2.5 4.5h-13z" /><path d="M6 15V9h8l3 6" /><path d="M10 9V5" /></g>,
  hang: <g {...P}><path d="M4 21h9M7 21V3h8v3" /><circle cx="15" cy="8.5" r="2.5" /><path d="M15 11v5M12.5 13h5" /></g>,
  dots: <g {...P}><path d="M5 5h7v7H5z" /><circle cx="19" cy="5" r=".8" /><circle cx="5" cy="19" r=".8" /><circle cx="12" cy="19" r=".8" /><circle cx="19" cy="12" r=".8" /><circle cx="19" cy="19" r=".8" /></g>,
  dice: <g {...P}><rect x="4" y="4" width="16" height="16" rx="3" /><circle cx="9" cy="9" r=".9" /><circle cx="15" cy="15" r=".9" /><circle cx="15" cy="9" r=".9" /><circle cx="9" cy="15" r=".9" /></g>,
  awale: <g {...P}><rect x="2.5" y="7" width="19" height="10" rx="5" /><circle cx="7" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="17" cy="12" r="1.6" /></g>,
  mountain: <g {...P}><path d="M3 19l6.5-11 4 6.5 2.5-3.5L21 19z" /><path d="M7.6 11.2l1.9 1.3 1.6-1.4" /></g>,
  top10: <g {...P}><path d="M5 5h3v14M5 19h6" /><rect x="13" y="5" width="6" height="14" rx="3" /></g>,
  connex: <g {...P}><rect x="3" y="3" width="8" height="8" rx="2" /><rect x="13" y="3" width="8" height="8" rx="2" /><rect x="3" y="13" width="8" height="8" rx="2" /><rect x="13" y="13" width="8" height="8" rx="2" /><path d="M11 7h2M7 11v2" /></g>,
  odd: <g {...P}><circle cx="7" cy="7" r="3" /><circle cx="17" cy="7" r="3" /><circle cx="7" cy="17" r="3" /><rect x="14" y="14" width="6" height="6" rx="1" /></g>,
  mine: <g {...P}><circle cx="11" cy="13" r="6" /><path d="M15 9l3-3M17 4l1 2 2 1" /><path d="M9 11.5a2 2 0 0 1 2-1.5" /></g>,
  border: <g {...P}><path d="M4 5l5-2 3 3 5-1 3 4-2 5 2 4-5 2-4-3-5 1-2-5z" /><path d="M12 6v14" strokeDasharray="2 2" /></g>,
  palette: <g {...P}><path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2s-1-1.6-1-2.6 1-1.9 2.2-1.9H18a3 3 0 0 0 3-3C21 6.6 17 3 12 3z" /><circle cx="7.5" cy="11" r="1" /><circle cx="10" cy="7" r="1" /><circle cx="15" cy="7.5" r="1" /></g>,
  quill: <g {...P}><path d="M20 4C12 4 7 9 5.5 18.5" /><path d="M20 4c0 7-4 11-11 11.5" /><path d="M4 21l1.5-2.5" /><path d="M9 15l3-3" /></g>,
  bolt: <g {...P}><path d="M13 2L5 13.5h6L10 22l9-12.5h-6z" /></g>,
  leaf: <g {...P}><path d="M5 19C5 10 10 5 20 4c0 10-5 15-14 15z" /><path d="M5 19l8-8" /></g>,
  chip: <g {...P}><rect x="6" y="6" width="12" height="12" rx="2" /><rect x="9.5" y="9.5" width="5" height="5" rx=".5" /><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" /></g>,
  bulb: <g {...P}><path d="M9 17h6M10 20h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" /></g>,
  crown: <g {...P}><path d="M3 8l4.5 4 4.5-7 4.5 7L21 8l-2 11H5z" /><path d="M5 19h14" /></g>,
  bac: <g {...P}><rect x="3" y="3" width="18" height="18" rx="4" /><path d="M9 16l3-8 3 8M10.2 13h3.6" /></g>,
  sticker: <g {...P}><path d="M5 4h14v9l-6 7H5z" /><path d="M19 13h-6v7" /><path d="M9 9.5h.01M14 9.5h.01" strokeWidth="2.4" /></g>,
  camera: <g {...P}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></g>,
  question: <g {...P}><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5v.7" /><path d="M12 17h.01" strokeWidth="2.4" /></g>,
  list: <g {...P}><path d="M9 6h11M9 12h11M9 18h11" /><path d="M4 6l1 1 2-2M4 12l1 1 2-2" /><path d="M4.5 18h1" strokeWidth="2.4" /></g>,
  cards: <g {...P}><rect x="3" y="6" width="10" height="14" rx="2" transform="rotate(-8 8 13)" /><rect x="11" y="4" width="10" height="14" rx="2" transform="rotate(8 16 11)" /></g>,
  brush: <g {...P}><path d="M14 4l6 6-8 8-3-3z" /><path d="M9 15c-3 0-5 2-5 5 3 0 5-2 5-5z" /></g>,
  thermo: <g {...P}><path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z" /><path d="M12 9v7" /><path d="M17 6h3M17 9h2" /></g>,
  grid: <g {...P}><rect x="3" y="4" width="5" height="5" rx="1" /><rect x="9.5" y="4" width="5" height="5" rx="1" /><rect x="16" y="4" width="5" height="5" rx="1" /><rect x="3" y="10.5" width="5" height="5" rx="1" /><rect x="9.5" y="10.5" width="5" height="5" rx="1" /><path d="M3 18.5h18" /></g>,
  compass: <g {...P}><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5l-2 5-5 2 2-5z" /></g>,
  globe: <g {...P}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></g>,
  regions: <g {...P}><path d="M4 5l6-2 4 3 6-1v14l-6 2-4-3-6 1z" /><path d="M10 3v15M14 6v15" /></g>,
  flag: <g {...P}><path d="M5 21V4h11l-1.5 4H19v8h-8l1.5-4H5" /></g>,
  pin: <g {...P}><path d="M12 21s-6-6-6-11a6 6 0 0 1 12 0c0 5-6 11-6 11z" /><circle cx="12" cy="10" r="2.2" /></g>,
  shape: <g {...P}><path d="M6 4l5 2 4-1 3 4-2 3 2 4-4 4-3-2-4 2-2-5 2-3-3-4z" /></g>,
  coin: <g {...P}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5.5" /></g>,
  bubble: <g {...P}><path d="M4 5h16v11H9l-5 4z" /><path d="M8 10h8" /></g>,
  bowl: <g {...P}><path d="M3 12h18a9 7 0 0 1-18 0z" /><path d="M8 9c0-2 2-2 2-4M12 9c0-2 2-2 2-4M16 9c0-2 2-2 2-4" /></g>,
  paw: <g {...P}><ellipse cx="12" cy="16" rx="4.5" ry="4" /><circle cx="6" cy="10" r="2" /><circle cx="10" cy="6" r="2" /><circle cx="14" cy="6" r="2" /><circle cx="18" cy="10" r="2" /></g>,
  columns: <g {...P}><path d="M4 20h16M5 20v-9M9.5 20v-9M14.5 20v-9M19 20v-9M3 11h18L12 4z" /></g>,
  tag: <g {...P}><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8" r="1.5" /></g>,
  tv: <g {...P}><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M8 21h8M9 2l3 4 3-4" /></g>,
  clap: <g {...P}><rect x="3" y="8" width="18" height="12" rx="1.5" /><path d="M3 8l3-4h4l-3 4M10 8l3-4h4l-3 4" /></g>,
  smile: <g {...P}><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5c2 2 5 2 7 0" /><path d="M9 10h.01M15 10h.01" strokeWidth="2.4" /></g>,
  calc: <g {...P}><path d="M7 3v8M3 7h8M14 5l6 6M20 5l-6 6M3 17h8M15 15h6M15 19h6" /></g>,
  check: <g {...P}><path d="M3 12l4 4 7-8" /><path d="M15 15l6 6M21 15l-6 6" /></g>,
  plus: <g {...P}><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M12 8v8M8 12h8" /></g>,
  star: <g {...P}><path d="M12 2.5l2.4 6.1H21l-5.3 4 2 6.4L12 15.2 6.3 19l2-6.4L3 8.6h6.6z" /></g>,
  wave: <g {...P}><path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12M11 11V5a1.5 1.5 0 0 1 3 0v6M14 11V6.5a1.5 1.5 0 0 1 3 0V14c0 4-2.5 7-6 7-2.6 0-4.3-1.4-5.6-3.6L4 14.6a1.5 1.5 0 0 1 2.5-1.6L8 15" /><path d="M19 3.5c1 .8 1.6 1.8 1.8 3M3.5 6.5c.3-1.2.9-2.2 1.9-3" /></g>,
  planet: <g {...P}><circle cx="12" cy="12" r="5.5" /><path d="M5.2 15.6C2.4 17.6 1.6 19.3 2.4 20c1.3 1.1 6-1 10.6-4.6S20.9 8 19.6 6.9c-.8-.7-2.6-.1-4.8 1.4" /></g>,
  heart: <g {...P}><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.5 10C19.5 15.4 12 20 12 20z" /><path d="M7 12h2.5l1.5-2.5 2 5 1.5-2.5H17" /></g>,
  dino: <g {...P}><path d="M3 20h3l1-4h6l1 4h3v-6c2 0 4-1.5 4-4V6l-3-2h-3l-1 3h2v3c-2 0-4 1-5 2H8C5 12 3 14 3 17z" /><path d="M17.5 6h.01" strokeWidth="2.4" /></g>,
  book: <g {...P}><path d="M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5V19c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5z" /><path d="M12 6v13.5" /></g>,
  sign: <g {...P}><path d="M12 3l9.5 16.5h-19z" /><path d="M12 9.5v4.5M12 16.8h.01" strokeWidth="2" /></g>,
  medal: <g {...P}><circle cx="12" cy="15" r="5.5" /><path d="M8.5 10.7L5 3h4.5l2.5 5 2.5-5H19l-3.5 7.7" /><path d="M12 12.5l.8 1.6 1.7.2-1.2 1.2.3 1.7-1.6-.8-1.6.8.3-1.7-1.2-1.2 1.7-.2z" /></g>,
  ball: <g {...P}><circle cx="12" cy="12" r="9" /><path d="M12 7.5l3.8 2.8-1.5 4.4H9.7l-1.5-4.4zM12 3v4.5M15.8 10.3l4.7-1.6M14.3 14.7l2.8 4M9.7 14.7l-2.8 4M8.2 10.3L3.5 8.7" /></g>,
  tennis: <g {...P}><circle cx="12" cy="12" r="9" /><path d="M5.6 5.6c3.3 3.3 3.3 9.5 0 12.8M18.4 5.6c-3.3 3.3-3.3 9.5 0 12.8" /></g>,
  rugby: <g {...P}><ellipse cx="12" cy="12" rx="10" ry="5.5" transform="rotate(-35 12 12)" /><path d="M9 15l6-6M10.5 10.5l1.5 1.5M12 9l1.5 1.5M9 12l1.5 1.5" /></g>,
  basket: <g {...P}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3v18M5.6 5.6c2.5 2.5 2.5 10.3 0 12.8M18.4 5.6c-2.5 2.5-2.5 10.3 0 12.8" /></g>,
  rings: <g {...P}><circle cx="6" cy="10" r="3.3" /><circle cx="12" cy="10" r="3.3" /><circle cx="18" cy="10" r="3.3" /><circle cx="9" cy="14" r="3.3" /><circle cx="15" cy="14" r="3.3" /></g>,
  yaz: <g {...P}><path d="M6 4l6 4 6-4M6 20l6-4 6 4M12 8v8" /></g>,
  flask: <g {...P}><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3" /><path d="M7.5 14h9" /></g>,
  school: <g {...P}><path d="M3 9l9-5 9 5-9 5z" /><path d="M7 11.2V16c1.5 1.5 3 2 5 2s3.5-.5 5-2v-4.8M21 9v6" /></g>,
  refresh: <g {...P}><path d="M20 11a8 8 0 0 0-14.6-4.5M4 13a8 8 0 0 0 14.6 4.5" /><path d="M5 3v4h4M19 21v-4h-4" /></g>,
  news: <g {...P}><path d="M4 5h13v14H6a2 2 0 0 1-2-2z" /><path d="M17 8h3v9a2 2 0 0 1-2 2" /><path d="M7 8h7M7 11h7M7 14h4M7 17h3" /><rect x="12" y="13" width="2.5" height="4" /></g>,
  trophy: <g {...P}><path d="M7 4h10v5a5 5 0 0 1-10 0z" /><path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 14v4M8 21h8M9.5 18h5" /></g>,
  passport: <g {...P}><rect x="5" y="3" width="14" height="18" rx="2" /><circle cx="12" cy="10" r="3.2" /><path d="M8.8 10h6.4M12 6.8c1 1 1 5.4 0 6.4M12 6.8c-1 1-1 5.4 0 6.4M9 17h6" /></g>,
  calendar: <g {...P}><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /><path d="M12 12.5l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5 2.2-.3z" /></g>,
  target: <g {...P}><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></g>,
  flagq: <g {...P}><path d="M5 21V4h14v10H5" /><path d="M10.2 7.6a1.9 1.9 0 1 1 2.6 1.8c-.6.3-.8.6-.8 1.2M12 12.3h.01" /></g>,
  scale: <g {...P}><path d="M12 4v16M7 20h10M4 7h16" /><path d="M6 7l-3 6a3 3 0 0 0 6 0zM18 7l-3 6a3 3 0 0 0 6 0z" /></g>,
  chain: <g {...P}><rect x="2.5" y="8.5" width="10" height="7" rx="3.5" /><rect x="11.5" y="8.5" width="10" height="7" rx="3.5" /></g>,
  clock: <g {...P}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></g>,
  ear: <g {...P}><path d="M7 9a5 5 0 0 1 10 0c0 3-3 4-3 7a3 3 0 0 1-5.5 1.6" /><path d="M10 9.5a2 2 0 0 1 4 0c0 1.4-1.5 1.8-1.5 3" /><path d="M19.5 4.5c1.3 1.3 2 3 2 4.8M2.5 9.3c0-1.8.7-3.5 2-4.8" /></g>,
  race: <g {...P}><path d="M4 21V4M4 4h14l-2.5 4L18 12H4" /><path d="M8 4v8M12 4v8M4 8h12" /></g>,
  hourglass: <g {...P}><path d="M6 3h12M6 21h12M7 3c0 5 10 6 10 9s-10 4-10 9M17 3c0 5-10 6-10 9s10 4 10 9" /></g>,
  stadium: <g {...P}><ellipse cx="12" cy="13" rx="9.5" ry="5.5" /><ellipse cx="12" cy="13" rx="5" ry="2.5" /><path d="M2.5 13v3c0 3 4.3 5.5 9.5 5.5s9.5-2.5 9.5-5.5v-3M5 6l1 3M19 6l-1 3M12 4v3.5" /></g>,
  shirt: <g {...P}><path d="M8 3l-5 3 2 4 2.5-1V21h9V9l2.5 1 2-4-5-3c-.5 1.5-2 2.5-4 2.5S8.5 4.5 8 3z" /></g>,
  wheel: <g {...P}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" /><path d="M12 3v6.5M12 14.5V21M3 12h6.5M14.5 12H21" /></g>,
};

export function Icon({ name, size = 26 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}
