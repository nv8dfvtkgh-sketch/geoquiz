// Quiz créés par les utilisateurs (« Crée ton quiz »), avec validation par l'administrateur.
//
// Cycle de vie : le créateur enregistre un brouillon → statut « pending » (en attente).
// L'admin valide → « approved » : la version validée (« live ») devient jouable par son code,
// en solo, en duel ou en salle. L'admin refuse → « rejected » avec un motif.
// Une modification d'un quiz validé repasse « pending », mais l'ancienne version validée
// reste jouable pendant la vérification. Avant validation, seul le créateur (qui possède le
// jeton de modification) peut tester son quiz, en solo.
//
// Le stockage est un simple magasin clé → valeur, fourni par la plateforme :
// fichiers sur disque (Node) ou stockage d'un Durable Object (Cloudflare).

/** Séries TV : mêmes règles que Ciné mystère, questions à identifiant SER… (SERACT, SERAFF, SERSCE). */
function cleanCineTr(t: any, n: number): CineMeta['tr'] {
  if (!t || typeof t !== 'object') return undefined;
  const out: NonNullable<CineMeta['tr']> = {};
  for (const l of ['en', 'es'] as const) {
    const x = t[l];
    if (!x || typeof x !== 'object') continue;
    const opts = Array.isArray(x.opts) && x.opts.length === n ? x.opts.map((o: unknown) => clean(o, 120)) : undefined;
    const hints = Array.isArray(x.hints) && x.hints.length === 3 ? x.hints.map((h: unknown) => clean(h, 80)) : undefined;
    out[l] = { q: clean(x.q, 200) || undefined, opts, answer: clean(x.answer, 120) || undefined, expl: clean(x.expl, 400) || undefined, hints };
  }
  return Object.keys(out).length ? out : undefined;
}
export const isSeries = (id: string) => id.startsWith('SER');
/** Jeu d'une question : Ciné mystère, Séries mystère (SER…) ou Quiz de fans (FAN…). */
export const cineDomainOf = (id: string): 'cine' | 'series' | 'fans' => (id.startsWith('SER') ? 'series' : id.startsWith('FAN') ? 'fans' : 'cine');
export interface KV {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>; // clés
}

export interface QuizQuestion {
  text: string;
  image?: string; // identifiant d'image (stockée à part)
  answers: string[]; // 2 à 4 réponses
  correct: number; // index de la bonne réponse
}

export interface QuizContent {
  title: string;
  questions: QuizQuestion[];
}

export type QuizStatus = 'pending' | 'approved' | 'rejected';

export interface QuizRecord {
  id: string; // code du quiz (6 caractères)
  token: string; // jeton de modification (secret du créateur)
  draft: QuizContent; // dernière version envoyée
  live?: QuizContent; // version validée, jouable par tous
  status: QuizStatus;
  reason?: string; // motif de refus
  createdAt: number;
  updatedAt: number;
}

export const QUIZ_LIMITS = {
  minQuestions: 3,
  maxQuestions: 50,
  maxTitle: 80,
  maxText: 200,
  maxAnswer: 80,
  maxImageB64: 160_000, // ~120 Ko d'image JPEG ; le navigateur réduit les photos avant l'envoi
};

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function rand(len: number, alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789') {
  const b = new Uint8Array(len);
  globalThis.crypto.getRandomValues(b);
  return [...b].map((x) => alphabet[x % alphabet.length]).join('');
}
const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** Photo envoyée par le navigateur : data URL JPEG/PNG/WebP déjà réduite. */
export interface IncomingImage { data: string } // "data:image/jpeg;base64,..."

export interface IncomingDraft {
  title: string;
  questions: { text: string; answers: string[]; correct: number; image?: string | IncomingImage | null }[];
}

export class QuizError extends Error {}

/** Logos de marques (jeu « Marques du monde ») : ajoutés par l'administrateur, avec l'accord des marques. */
export interface CineMeta {
  id: string; cat: string; q: string; opts: string[]; answer: string; diff: 'easy' | 'medium' | 'hard';
  year?: number; film: string; packs: string[]; expl: string; src: string; prov: string; rights: string;
  ok: boolean; note?: string;
  alts?: string[]; // autres réponses acceptées à l'écrit (titre original, titre français, abréviation)
  tr?: { en?: CineLang; es?: CineLang }; // traductions (question, propositions dans le même ordre, explication)
  holder?: string; // ayant droit / diffuseur d'origine (pour demander l'accord)
  age?: number; // âge conseillé
  noImg?: boolean; // question sans visuel : pas de droits d'image à demander
  qt?: string; // genre de question (année, chronologie, chaîne…) pour varier une partie
  hints?: string[]; // Quiz de fans : 3 indices écrits, du plus vague au plus précis
}
/** Visuel d'une collection du Quiz de fans (logo ou affiche, avec la référence de l'accord). */
export interface FanCover { pack: string; ok: boolean; note?: string; at: number }
export interface CineLang { q?: string; opts?: string[]; answer?: string; expl?: string; hints?: string[] }
export const LOGO_CATS = ['sport', 'tech', 'auto', 'food', 'fashion', 'media', 'travel', 'other'] as const;
export interface LogoMeta { id: string; name: { fr: string; en: string; es: string }; cat: string; added: number; note?: string; tile?: string; /** nom de la marque écrit dans le logo : sert seulement à « De quel pays vient la marque ? » */ named?: boolean; /** pays d'origine (ISO 2) */ country?: string; /** pack (groupe de logos, ex. un accord commun) */ pack?: string }
const LOGO_TILES = new Set(['sportcult', 'brands']);

export class QuizService {
  constructor(private kv: KV) {}

  /** Vérifie et nettoie un brouillon ; enregistre les nouvelles photos. */
  private async sanitize(id: string, d: IncomingDraft, previous?: QuizContent): Promise<QuizContent> {
    if (!d || typeof d !== 'object') throw new QuizError('quiz.invalid');
    const title = clean(d.title, QUIZ_LIMITS.maxTitle);
    if (!title) throw new QuizError('quiz.noTitle');
    const qs = Array.isArray(d.questions) ? d.questions : [];
    if (qs.length < QUIZ_LIMITS.minQuestions) throw new QuizError('quiz.tooFew');
    if (qs.length > QUIZ_LIMITS.maxQuestions) throw new QuizError('quiz.tooMany');
    const knownImages = new Set((previous?.questions ?? []).map((q) => q.image).filter(Boolean) as string[]);
    const out: QuizQuestion[] = [];
    for (const q of qs) {
      const text = clean(q?.text, QUIZ_LIMITS.maxText);
      const answers = (Array.isArray(q?.answers) ? q.answers : []).map((a) => clean(a, QUIZ_LIMITS.maxAnswer)).filter(Boolean).slice(0, 4);
      const correct = Number(q?.correct);
      if (!text || answers.length < 2 || !Number.isInteger(correct) || correct < 0 || correct >= answers.length) throw new QuizError('quiz.incomplete');
      if (new Set(answers.map((a) => a.toLowerCase())).size !== answers.length) throw new QuizError('quiz.duplicateAnswers');
      let image: string | undefined;
      if (typeof q.image === 'string' && knownImages.has(q.image)) image = q.image; // photo déjà enregistrée
      else if (q.image && typeof q.image === 'object' && typeof q.image.data === 'string') {
        const m = q.image.data.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
        if (!m) throw new QuizError('quiz.badImage');
        if (m[2].length > QUIZ_LIMITS.maxImageB64) throw new QuizError('quiz.imageTooBig');
        image = rand(10);
        await this.kv.put(`img:${id}:${image}`, { type: `image/${m[1]}`, b64: m[2] });
      }
      out.push({ text, answers, correct, image });
    }
    return { title, questions: out };
  }

  async create(d: IncomingDraft): Promise<{ id: string; token: string }> {
    let id = '';
    for (let i = 0; i < 10 && !id; i++) {
      const c = rand(6, ALPHABET);
      if (!(await this.kv.get(`quiz:${c}`))) id = c;
    }
    if (!id) throw new QuizError('server');
    const draft = await this.sanitize(id, d);
    const now = Date.now();
    const rec: QuizRecord = { id, token: rand(24), draft, status: 'pending', createdAt: now, updatedAt: now };
    await this.kv.put(`quiz:${id}`, rec);
    return { id, token: rec.token };
  }

  async update(id: string, token: string, d: IncomingDraft): Promise<void> {
    const rec = await this.record(id);
    if (!rec || rec.token !== token) throw new QuizError('quiz.forbidden');
    rec.draft = await this.sanitize(id, d, rec.draft);
    rec.status = 'pending';
    rec.reason = undefined;
    rec.updatedAt = Date.now();
    await this.kv.put(`quiz:${id}`, rec);
    await this.cleanImages(rec);
  }

  async record(id: string): Promise<QuizRecord | undefined> {
    if (!/^[A-Z0-9]{6}$/.test(id)) return undefined;
    return this.kv.get<QuizRecord>(`quiz:${id}`);
  }

  /** Vue du créateur (avec son jeton) ou vue publique d'un quiz validé. */
  async view(id: string, token?: string) {
    const rec = await this.record(id);
    if (!rec) return null;
    const owner = !!token && token === rec.token;
    if (owner) return { id, owner: true, status: rec.status, reason: rec.reason, playable: !!rec.live, draft: rec.draft, title: rec.draft.title, count: rec.draft.questions.length };
    if (!rec.live) return null;
    return { id, owner: false, status: 'approved' as const, playable: true, title: rec.live.title, count: rec.live.questions.length };
  }

  /** Contenu à jouer : la version validée, ou le brouillon pour le créateur qui teste. */
  async playable(id: string, draftToken?: string): Promise<QuizContent | null> {
    const rec = await this.record(id);
    if (!rec) return null;
    if (draftToken && draftToken === rec.token) return rec.draft;
    return rec.live ?? null;
  }

  async image(id: string, img: string): Promise<{ type: string; b64: string } | undefined> {
    if (!/^[A-Za-z0-9]{10}$/.test(img)) return undefined;
    return this.kv.get(`img:${id}:${img}`);
  }

  // ------------------------------------------------------------ administration
  async adminList() {
    const keys = await this.kv.list('quiz:');
    const recs = (await Promise.all(keys.map((k) => this.kv.get<QuizRecord>(k)))).filter(Boolean) as QuizRecord[];
    return recs
      .sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || b.updatedAt - a.updatedAt)
      .map((r) => ({ id: r.id, title: r.draft.title, status: r.status, count: r.draft.questions.length, updatedAt: r.updatedAt, hasLive: !!r.live, reason: r.reason }));
  }

  async adminGet(id: string) {
    const rec = await this.record(id);
    return rec ? { id: rec.id, status: rec.status, reason: rec.reason, draft: rec.draft, updatedAt: rec.updatedAt } : null;
  }

  async approve(id: string) {
    const rec = await this.record(id);
    if (!rec) throw new QuizError('quiz.notFound');
    rec.live = rec.draft;
    rec.status = 'approved';
    rec.reason = undefined;
    rec.updatedAt = Date.now();
    await this.kv.put(`quiz:${id}`, rec);
    await this.cleanImages(rec);
  }

  async reject(id: string, reason: string) {
    const rec = await this.record(id);
    if (!rec) throw new QuizError('quiz.notFound');
    rec.status = 'rejected';
    rec.reason = clean(reason, 300) || undefined;
    rec.updatedAt = Date.now();
    await this.kv.put(`quiz:${id}`, rec);
  }

  // ------------------------------------------------------------ logos de marques
  // ---------------------------------------------------------------- Ciné mystère
  // Questions importées par l'admin (dossier V2), avec 3 visuels : détail, plan large, image entière.
  // Une question n'est jouable qu'une fois l'accord de l'ayant droit enregistré (ok = true).
  private cineCache: CineMeta[] | null = null;
  async cineAll(): Promise<CineMeta[]> {
    if (this.cineCache) return this.cineCache;
    const keys = (await this.kv.list('cine:q:')).sort();
    const out: CineMeta[] = [];
    for (const k of keys) { const v = await this.kv.get<CineMeta>(k); if (v) out.push(v); }
    return (this.cineCache = out);
  }
  async cinePlayable(): Promise<CineMeta[]> { return (await this.cineAll()).filter((c) => c.ok); }
  async cineImage(id: string, stage: number) {
    if (!/^[A-Z]{3,6}\d{3,4}$/.test(id) || ![1, 2, 3].includes(stage)) return undefined;
    return this.kv.get<{ type: string; b64: string }>(`cine:img:${id}:${stage}`);
  }
  async cineAdd(b: any) {
    const id = String(b?.id ?? '');
    if (!/^[A-Z]{3,6}\d{3,4}$/.test(id)) throw new QuizError('cine.badId');
    const opts = Array.isArray(b?.opts) ? b.opts.map((x: unknown) => clean(x, 120)).filter(Boolean).slice(0, 5) : [];
    const answer = clean(b?.answer, 120);
    if (opts.length < 4 || !opts.includes(answer)) throw new QuizError('cine.badOptions');
    const imgs: string[] = [];
    const noImg = !b?.img1 && !b?.img2 && !b?.img3;
    for (const k of noImg ? [] : ['img1', 'img2', 'img3']) {
      const m = String(b?.[k] ?? '').match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!m) throw new QuizError('quiz.badImage');
      if (m[2].length > 400_000) throw new QuizError('quiz.imageTooBig');
      imgs.push(k); await this.kv.put(`cine:img:${id}:${k.slice(3)}`, { type: `image/${m[1]}`, b64: m[2] });
    }
    const old = await this.kv.get<CineMeta>(`cine:q:${id}`);
    const meta: CineMeta = {
      id, cat: clean(b?.cat, 60), q: clean(b?.q, 200), opts, answer, diff: ['easy', 'medium', 'hard'].includes(b?.diff) ? b.diff : 'medium',
      year: Number.isInteger(b?.year) ? b.year : undefined, film: clean(b?.film, 120), packs: Array.isArray(b?.packs) ? b.packs.map((x: unknown) => clean(x, 30)).filter(Boolean).slice(0, 10) : [],
      expl: clean(b?.expl, 400), src: clean(b?.src, 300), prov: clean(b?.prov, 80), rights: clean(b?.rights, 300),
      tr: cleanCineTr(b?.tr, opts.length),
      holder: clean(b?.holder, 120) || undefined,
      age: Number.isInteger(b?.age) ? Math.max(0, Math.min(18, b.age)) : undefined,
      noImg: noImg || undefined,
      qt: clean(b?.qt, 30) || undefined,
      hints: Array.isArray(b?.hints) && b.hints.length === 3 && b.hints.every((h: unknown) => clean(h, 80)) ? b.hints.map((h: unknown) => clean(h, 80)) : undefined,
      alts: Array.isArray(b?.alts) ? b.alts.map((x: unknown) => clean(x, 120)).filter(Boolean).slice(0, 8) : undefined,
      ok: old?.ok ?? noImg, note: old?.note ?? (noImg ? 'Question sans visuel (texte original Quizellige)' : undefined),
    };
    await this.kv.put(`cine:q:${id}`, meta);
    this.cineCache = null;
    return { id, updated: !!old };
  }
  /** Accord (ou retrait) pour plusieurs questions d'un coup, avec la référence de l'accord. */
  async cineRights(b: any) {
    const ids: string[] = Array.isArray(b?.ids) ? b.ids.filter((x: unknown) => typeof x === 'string').slice(0, 2000) : [];
    if (!ids.length) throw new QuizError('logo.noneSelected');
    const ok = b?.ok === true, note = clean(b?.note, 200);
    if (ok && !note) throw new QuizError('cine.noNote');
    let n = 0;
    for (const id of ids) {
      const m = await this.kv.get<CineMeta>(`cine:q:${id}`);
      if (!m) continue;
      m.ok = ok; if (ok) m.note = note; else delete m.note;
      await this.kv.put(`cine:q:${id}`, m); n++;
    }
    this.cineCache = null;
    return { ok: true, count: n };
  }
  async cineDel(ids: string[]) {
    for (const id of ids.slice(0, 2000)) { await this.kv.delete(`cine:q:${id}`); for (const k of [1, 2, 3]) await this.kv.delete(`cine:img:${id}:${k}`); }
    this.cineCache = null;
    return { ok: true };
  }
  // Quiz de fans : visuel de chaque collection (logo ou affiche fourni par l'administrateur).
  // Affiché seulement une fois l'accord de l'ayant droit noté (ok = true).
  async fansCovers(all = false): Promise<FanCover[]> {
    const l = (await this.kv.get<FanCover[]>('fans:covers')) ?? [];
    return all ? l : l.filter((c) => c.ok);
  }
  async fansCoverImage(pack: string, all = false) {
    if (!/^fans_\d{2}$/.test(pack) || !(await this.fansCovers(all)).some((c) => c.pack === pack)) return undefined;
    return this.kv.get<{ type: string; b64: string }>(`fans:cover:${pack}`);
  }
  async fansCoverSet(b: any) {
    const pack = String(b?.pack ?? '');
    if (!/^fans_\d{2}$/.test(pack)) throw new QuizError('cine.badId');
    const l = await this.fansCovers(true);
    const old = l.find((c) => c.pack === pack);
    if (b?.img) {
      const m = String(b.img).match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!m) throw new QuizError('quiz.badImage');
      if (m[2].length > 700_000) throw new QuizError('quiz.imageTooBig');
      await this.kv.put(`fans:cover:${pack}`, { type: `image/${m[1]}`, b64: m[2] });
    } else if (!old) throw new QuizError('quiz.badImage');
    const ok = b?.ok === true, note = clean(b?.note, 200) || old?.note;
    if (ok && !note) throw new QuizError('cine.noNote');
    const c: FanCover = { pack, ok, note, at: Date.now() };
    await this.kv.put('fans:covers', [...l.filter((x) => x.pack !== pack), c].sort((a, z) => a.pack.localeCompare(z.pack)));
    return c;
  }
  async fansCoverDel(pack: string) {
    await this.kv.put('fans:covers', (await this.fansCovers(true)).filter((c) => c.pack !== pack));
    await this.kv.delete(`fans:cover:${pack}`);
    return { ok: true };
  }
  /** Public : packs jouables (questions avec accord). */
  async cineInfo(domain: 'cine' | 'series' | 'fans' = 'cine', kids = false) {
    const list = (await this.cinePlayable()).filter((c) => cineDomainOf(c.id) === domain && (!kids || (c.age ?? 18) < 10));
    const packs: Record<string, number> = {};
    for (const c of list) for (const p of c.packs.length ? c.packs : ['_all']) packs[p] = (packs[p] ?? 0) + 1;
    return { count: list.length, packs };
  }

  async logos(): Promise<LogoMeta[]> { return (await this.kv.get<LogoMeta[]>('logos:index')) ?? []; }
  async logoImage(id: string): Promise<{ type: string; b64: string } | undefined> {
    if (!/^[A-Za-z0-9]{10}$/.test(id)) return undefined;
    return this.kv.get(`logo:${id}`);
  }
  private logoFields(b: any, old?: LogoMeta) {
    const fr = clean(b?.name?.fr ?? old?.name.fr, 60);
    if (!fr) throw new QuizError('logo.noName');
    const cat = LOGO_CATS.includes(b?.cat) ? b.cat : old?.cat ?? 'other';
    const tile = b?.tile === null || b?.tile === '' ? undefined : LOGO_TILES.has(b?.tile) ? b.tile : old?.tile;
    const named = typeof b?.named === 'boolean' ? b.named : old?.named;
    const pack = b?.pack === '' || b?.pack === null ? undefined : clean(b?.pack ?? old?.pack, 40) || undefined;
    const c = b?.country === '' || b?.country === null ? '' : String(b?.country ?? old?.country ?? '').toUpperCase();
    return { name: { fr, en: clean(b?.name?.en, 60) || fr, es: clean(b?.name?.es, 60) || fr }, cat, note: clean(b?.note ?? old?.note, 200) || undefined, tile, named: named || undefined, pack, country: /^[A-Z]{2}$/.test(c) ? c : undefined };
  }
  async logoAdd(b: any): Promise<LogoMeta> {
    const m = String(b?.data ?? '').match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) throw new QuizError('quiz.badImage');
    if (m[2].length > QUIZ_LIMITS.maxImageB64) throw new QuizError('quiz.imageTooBig');
    const list = await this.logos();
    const f = this.logoFields(b);
    if (list.some((x) => x.name.fr.toLowerCase() === f.name.fr.toLowerCase())) throw new QuizError('logo.duplicate');
    const meta: LogoMeta = { id: rand(10), added: Date.now(), ...f };
    await this.kv.put(`logo:${meta.id}`, { type: `image/${m[1]}`, b64: m[2] });
    if (meta.tile) list.forEach((x) => { if (x.tile === meta.tile) delete x.tile; });
    list.push(meta);
    await this.kv.put('logos:index', list);
    return meta;
  }
  async logoUpdate(id: string, b: any): Promise<LogoMeta> {
    const list = await this.logos();
    const i = list.findIndex((x) => x.id === id);
    if (i < 0) throw new QuizError('logo.notFound');
    const f = this.logoFields(b, list[i]);
    if (f.tile) list.forEach((x) => { if (x.tile === f.tile) delete x.tile; });
    list[i] = { ...list[i], ...f };
    for (const k of ['tile', 'note', 'named', 'country', 'pack'] as const) if (list[i][k] === undefined) delete list[i][k];
    await this.kv.put('logos:index', list);
    return list[i];
  }
  /** Plusieurs logos d'un coup : accord, pack, catégorie, nom écrit ou suppression. */
  async logoBulk(b: any) {
    const ids = new Set<string>(Array.isArray(b?.ids) ? b.ids.filter((x: unknown) => typeof x === 'string').slice(0, 1000) : []);
    if (!ids.size) throw new QuizError('logo.noneSelected');
    let list = await this.logos();
    if (b?.delete === true) {
      for (const id of ids) if (list.some((x) => x.id === id)) await this.kv.delete(`logo:${id}`);
      list = list.filter((x) => !ids.has(x.id));
    } else {
      const note = typeof b?.note === 'string' ? clean(b.note, 200) : undefined;
      const pack = typeof b?.pack === 'string' ? clean(b.pack, 40) : undefined;
      const cat = LOGO_CATS.includes(b?.cat) ? b.cat : undefined;
      for (const x of list) {
        if (!ids.has(x.id)) continue;
        if (note !== undefined) { if (note) x.note = note; else delete x.note; }
        if (pack !== undefined) { if (pack) x.pack = pack; else delete x.pack; }
        if (cat) x.cat = cat;
        if (typeof b?.named === 'boolean') { if (b.named) x.named = true; else delete x.named; }
      }
    }
    await this.kv.put('logos:index', list);
    return { ok: true, count: ids.size };
  }
  async logoDel(id: string) {
    await this.kv.put('logos:index', (await this.logos()).filter((x) => x.id !== id));
    await this.kv.delete(`logo:${id}`);
  }
  /** Public : nombre de logos par catégorie et logos utilisés comme icône de case. */
  /** Collection : logos jouables dans l'ordre des niveaux (20 par niveau). Les premiers importés d'abord, mélangés par paquets de 100. */
  async collection() {
    const h = (s: string) => { let x = 2166136261; for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return x >>> 0; };
    const list = (await this.logos()).filter((l) => !l.named || l.country).sort((a, b) => a.added - b.added || a.id.localeCompare(b.id));
    const order = (xs: LogoMeta[]) => xs.map((l, i) => ({ l, k: Math.floor(i / 100) * 2 ** 32 + h(l.id) })).sort((a, b) => a.k - b.k).map((x) => x.l);
    // Les logos sans nom écrit (« Quelle est cette marque ? ») sont répartis régulièrement dans tous les niveaux.
    const sym = order(list.filter((l) => !l.named)), wrd = order(list.filter((l) => l.named));
    const ranked: LogoMeta[] = [];
    for (let i = 0, j = 0; i < sym.length || j < wrd.length;) {
      if (j >= wrd.length || (i < sym.length && i / sym.length <= j / wrd.length)) ranked.push(sym[i++]); else ranked.push(wrd[j++]);
    }
    return { logos: ranked.map((l) => ({ id: l.id, n: l.name, c: l.cat, ...(l.named ? { w: 1 } : {}), ...(l.country ? { co: l.country } : {}) })) };
  }
  async brandsInfo() {
    const list = await this.logos();
    const cats: Record<string, number> = {};
    for (const l of list) cats[l.cat] = (cats[l.cat] ?? 0) + 1;
    return { count: list.length, cats, tiles: Object.fromEntries(list.filter((l) => l.tile).map((l) => [l.tile!, { id: l.id, name: l.name }])) };
  }

  async remove(id: string) {
    const rec = await this.record(id);
    if (!rec) return;
    for (const k of await this.kv.list(`img:${id}:`)) await this.kv.delete(k);
    await this.kv.delete(`quiz:${id}`);
  }

  /** Supprime les photos qui ne servent plus ni au brouillon ni à la version validée. */
  private async cleanImages(rec: QuizRecord) {
    const used = new Set([...rec.draft.questions, ...(rec.live?.questions ?? [])].map((q) => q.image).filter(Boolean));
    for (const k of await this.kv.list(`img:${rec.id}:`)) if (!used.has(k.split(':')[2])) await this.kv.delete(k);
  }
}

/**
 * Routes HTTP communes aux deux plateformes. `adminOk` dit si la requête porte le bon mot de
 * passe administrateur. Renvoie null si la route n'est pas une route de quiz.
 */
export async function quizRoute(
  svc: QuizService,
  method: string,
  path: string,
  query: URLSearchParams,
  body: () => Promise<any>,
  adminOk: boolean | null, // null : aucun mot de passe configuré
): Promise<{ status: number; json?: unknown; image?: { type: string; b64: string } } | null> {
  try {
    if (path === '/api/quizzes' && method === 'POST') {
      const b = await body();
      return { status: 200, json: await svc.create(b?.draft) };
    }
    let m = path.match(/^\/api\/quizzes\/([A-Z0-9]{6})$/);
    if (m && method === 'GET') {
      const v = await svc.view(m[1], query.get('token') ?? undefined);
      return v ? { status: 200, json: v } : { status: 404, json: { error: 'quiz.notFound' } };
    }
    if (m && method === 'PUT') {
      const b = await body();
      await svc.update(m[1], String(b?.token ?? ''), b?.draft);
      return { status: 200, json: { ok: true } };
    }
    m = path.match(/^\/api\/quizzes\/([A-Z0-9]{6})\/img\/([A-Za-z0-9]{10})$/);
    if (m && method === 'GET') {
      // Photo d'un brouillon, pour son créateur (aperçu dans l'éditeur).
      const rec = await svc.record(m[1]);
      if (!rec || rec.token !== query.get('token')) return { status: 404 };
      const img = await svc.image(m[1], m[2]);
      return img ? { status: 200, image: img } : { status: 404 };
    }

    if (path === '/api/brands' && method === 'GET') return { status: 200, json: await svc.brandsInfo() };
    if (path === '/api/cine' && method === 'GET') return { status: 200, json: await svc.cineInfo(query.get('d') === 'series' ? 'series' : query.get('d') === 'fans' ? 'fans' : 'cine', query.get('kids') === '1') };
    if (path === '/api/fans/covers' && method === 'GET') return { status: 200, json: (await svc.fansCovers()).map((c) => c.pack) };
    m = path.match(/^\/api\/fans\/cover\/(fans_\d{2})$/);
    if (m && method === 'GET') { const img = await svc.fansCoverImage(m[1]); return img ? { status: 200, image: img } : { status: 404 }; }
    if (path === '/api/admin/fans/covers' && method === 'GET') { if (!adminOk) return { status: 401 }; return { status: 200, json: await svc.fansCovers(true) }; }
    if (path === '/api/admin/fans/cover' && method === 'POST') { if (!adminOk) return { status: 401 }; return { status: 200, json: await svc.fansCoverSet(await body()) }; }
    m = path.match(/^\/api\/admin\/fans\/cover\/(fans_\d{2})$/);
    if (m && method === 'GET') { if (!adminOk) return { status: 401 }; const img = await svc.fansCoverImage(m[1], true); return img ? { status: 200, image: img } : { status: 404 }; }
    if (m && method === 'DELETE') { if (!adminOk) return { status: 401 }; return { status: 200, json: await svc.fansCoverDel(m[1]) }; }
    if (path === '/api/admin/cine' && method === 'GET') { if (!adminOk) return { status: 401 }; return { status: 200, json: await svc.cineAll() }; }
    if (path === '/api/admin/cine' && method === 'POST') { if (!adminOk) return { status: 401 }; return { status: 200, json: await svc.cineAdd(await body()) }; }
    if (path === '/api/admin/cine/rights' && method === 'POST') { if (!adminOk) return { status: 401 }; return { status: 200, json: await svc.cineRights(await body()) }; }
    if (path === '/api/admin/cine/delete' && method === 'POST') { if (!adminOk) return { status: 401 }; const b = await body(); return { status: 200, json: await svc.cineDel(Array.isArray(b?.ids) ? b.ids : []) }; }
    m = path.match(/^\/api\/admin\/cine\/([A-Z]{3,6}\d{3,4})\/(1|2|3)$/);
    if (m && method === 'GET') { if (!adminOk) return { status: 401 }; const img = await svc.cineImage(m[1], +m[2]); return img ? { status: 200, image: img } : { status: 404 }; }
    if (path === '/api/brands/collection' && method === 'GET') return { status: 200, json: await svc.collection() };
    m = path.match(/^\/api\/brand-logo\/([A-Za-z0-9]{10})$/);
    if (m && method === 'GET') {
      // La Collection (jeu solo par niveaux) montre tous les logos ; les parties chronométrées passent par des jetons de salle.
      if (!(await svc.logos()).some((x) => x.id === m![1])) return { status: 404 };
      const img = await svc.logoImage(m[1]);
      return img ? { status: 200, image: img } : { status: 404 };
    }
    if (path.startsWith('/api/admin/')) {
      if (adminOk === null) return { status: 503, json: { error: 'admin.notConfigured' } };
      if (!adminOk) return { status: 401, json: { error: 'admin.denied' } };
      if (path === '/api/admin/logos' && method === 'GET') return { status: 200, json: await svc.logos() };
      if (path === '/api/admin/logos/bulk' && method === 'POST') return { status: 200, json: await svc.logoBulk(await body()) };
      if (path === '/api/admin/logos' && method === 'POST') return { status: 200, json: await svc.logoAdd(await body()) };
      m = path.match(/^\/api\/admin\/logos\/([A-Za-z0-9]{10})$/);
      if (m && method === 'PUT') return { status: 200, json: await svc.logoUpdate(m[1], await body()) };
      if (m && method === 'DELETE') { await svc.logoDel(m[1]); return { status: 200, json: { ok: true } }; }
      m = path.match(/^\/api\/admin\/logos\/([A-Za-z0-9]{10})\/img$/);
      if (m && method === 'GET') { const img = await svc.logoImage(m[1]); return img ? { status: 200, image: img } : { status: 404 }; }
      if (path === '/api/admin/quizzes' && method === 'GET') return { status: 200, json: await svc.adminList() };
      m = path.match(/^\/api\/admin\/quizzes\/([A-Z0-9]{6})$/);
      if (m && method === 'GET') {
        const r = await svc.adminGet(m[1]);
        return r ? { status: 200, json: r } : { status: 404, json: { error: 'quiz.notFound' } };
      }
      if (m && method === 'DELETE') { await svc.remove(m[1]); return { status: 200, json: { ok: true } }; }
      m = path.match(/^\/api\/admin\/quizzes\/([A-Z0-9]{6})\/(approve|reject)$/);
      if (m && method === 'POST') {
        if (m[2] === 'approve') await svc.approve(m[1]);
        else await svc.reject(m[1], (await body())?.reason ?? '');
        return { status: 200, json: { ok: true } };
      }
      m = path.match(/^\/api\/admin\/quizzes\/([A-Z0-9]{6})\/img\/([A-Za-z0-9]{10})$/);
      if (m && method === 'GET') {
        const img = await svc.image(m[1], m[2]);
        return img ? { status: 200, image: img } : { status: 404 };
      }
      return { status: 404, json: {} };
    }
    return null;
  } catch (e) {
    if (e instanceof QuizError) return { status: 400, json: { error: e.message } };
    throw e;
  }
}

/** Comparaison en temps constant (mot de passe administrateur). */
export function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
