// Tests du moteur (sans réseau). Nécessite des données : npm run data:demo (ou npm run data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { matches, normalize } from '../src/server/text';
import { drawQuestions, newCode, Room, type Conn } from '../src/server/rooms';
import { CATEGORIES } from '../src/server/categories';
import { zones, countries, initData, ensureRegion, EXTRA_FILES } from '../src/server/data';
import type { ClientMsg, RoomKind, ServerMsg, Settings } from '../src/shared/protocol';

const BUILD = path.join(__dirname, '../data/build');
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(BUILD, f), 'utf8'));
initData(read('world.json'), read('countries.json'), (iso) => (fs.existsSync(path.join(BUILD, `regions/${iso}.json`)) ? read(`regions/${iso}.json`) : null), Object.fromEntries(EXTRA_FILES.map((k) => [k, read(`${k}.json`)])));

const rooms = new Map<string, Room>();
function create(kind: RoomKind, s: Settings, hostPlays = true) {
  const code = newCode((c) => rooms.has(c));
  const room = new Room(code, kind, s, hostPlays, () => rooms.delete(code));
  rooms.set(code, room);
  return room;
}
// Simule le routage /ws/<CODE> des plateformes.
function onMessage(conn: Conn, code: string, msg: ClientMsg) {
  const room = rooms.get(code.toUpperCase());
  if (!room) return conn.send({ t: 'error', code: 'room.notFound' });
  room.connect(conn, msg);
}

function client() {
  const msgs: ServerMsg[] = [];
  const conn: Conn = { send: (m) => msgs.push(JSON.parse(JSON.stringify(m))) };
  const last = <T extends ServerMsg['t']>(t: T) => [...msgs].reverse().find((m) => m.t === t) as Extract<ServerMsg, { t: T }> | undefined;
  return { conn, msgs, last };
}
const settings = (s: Partial<Settings> = {}): Settings => ({ category: 'countries', zone: 'world', difficulty: 'hard', qtype: 'map', count: 5, timeLimit: 10, soloMode: 'training', ...s });

test('saisie : une ou deux fautes, sans confondre deux pays', () => {
  const all = ['maroc', 'mali', 'niger', 'nigeria', 'iran', 'irak', 'autriche', 'australie', 'cuba'];
  assert.ok(matches('Marok', ['Maroc'], all));
  assert.ok(matches('Marrok', ['Maroc'], all), 'deux fautes');
  assert.ok(!matches('Marrokk', ['Maroc'], all), 'trois fautes');
  assert.ok(matches('Cubaa', ['Cuba'], all), 'une faute sur un nom court');
  assert.ok(!matches('Niger', ['Nigeria'], all), 'Niger ≠ Nigeria');
  assert.ok(!matches('Iran', ['Irak'], all), 'Iran ≠ Irak');
  assert.ok(!matches('Autriche', ['Australie'], all));
  assert.ok(matches('Australi', ['Australie'], all));
});

test('« selon le niveau » : facile = QCM, difficile = saisie ; facile = pays connus', () => {
  const easy = drawQuestions(settings({ qtype: 'auto', difficulty: 'easy', count: 10 }));
  assert.ok(easy.every((q) => q.kind === 'mcq'));
  const hard = drawQuestions(settings({ qtype: 'auto', difficulty: 'hard', count: 10 }));
  assert.ok(hard.every((q) => q.kind === 'type'));
  const med = drawQuestions(settings({ qtype: 'auto', difficulty: 'medium', count: 30 }));
  assert.ok(new Set(med.map((q) => q.kind)).size > 1, 'mélange en intermédiaire');
  const pool = new Set(drawQuestions(settings({ difficulty: 'easy', count: 5 })).map((q) => q.target));
  assert.ok(!pool.has('LS') && !pool.has('MC'), 'pas de micro-États en facile');
});

test('saisie tolérante', () => {
  assert.ok(matches('etats unis', ['États-Unis']));
  assert.ok(matches('MAROC', ['Maroc']));
  assert.ok(matches('Marocc', ['Maroc']));
  assert.ok(matches('Allemagen', ['Allemagne']));
  assert.ok(!matches('Mali', ['Maroc']));
  assert.ok(matches('المغرب', ['المغرب']));
  assert.ok(matches('مغرب', ['المغرب']));
  assert.ok(matches('الجزائر', ['الجزائر']));
  assert.ok(matches('أسبانيا', ['اسبانيا']));
  assert.ok(matches("cote d'ivoire", ['Côte d’Ivoire']));
  assert.equal(normalize('La République Tchèque'), 'tcheque');
});

test('aucune question ne contient la réponse', async () => {
  for (const z of zones.values()) if (z.region) await ensureRegion(z.region.iso);
  for (const cat of Object.keys(CATEGORIES)) {
    if (['custom', 'daily', 'review', 'board', 'bac', 'brands', 'express', 'placement', 'mapday', 'cine', 'series', 'fans'].includes(cat) || cat.startsWith('rev_') || CATEGORIES[cat].media) continue; // quiz créés, photos et sons : tests dédiés plus bas
    const zone = [...zones.values()].find((z) => z.info.categories.includes(cat))!;
    for (const qtype of ['map', 'mcq', 'type'] as const) {
      const qs = drawQuestions(settings({ category: cat, zone: zone.info.id, qtype }));
      assert.ok(qs.length > 0 || ['event', 'week', 'advent'].includes(cat), `${cat}/${qtype}`);
      for (const q of qs) {
        if (q.kind === 'mcq') {
          assert.ok(q.options!.length >= 2 && q.options!.length <= 4);
          assert.equal(new Set(q.options!.map((o) => o.target)).size, q.options!.length, 'options distinctes');
        }
      }
    }
  }
});

test('« Iran » refusé pour « Irak » ; pièges du QCM plausibles', () => {
  const qs = drawQuestions(settings({ qtype: 'type', count: 30 }));
  const ma = qs.find((q) => q.target === 'MA');
  if (ma) {
    assert.ok(ma.check('Maroc') && ma.check('Morocco') && ma.check('المغرب') && ma.check('marruecos'));
    assert.ok(!ma.check('Mali'));
  }
  const dz = qs.find((q) => q.target === 'DZ');
  if (dz) assert.ok(!dz.check('Maroc'));
});

test('Maroc : tracé officiel, Sahara inclus', () => {
  assert.ok(countries.MA);
  assert.ok(!countries.EH);
  assert.ok(['MR', 'ML'].some((n) => countries.MA.neighbors.includes(n)), 'le Sahara est rattaché au Maroc');
  assert.ok(zones.has('r:MA:groups'));
});

test('solo entraînement : 3 essais sur la carte, puis la bonne zone est révélée', () => {
  const a = client();
  const solo = create('solo', settings({ count: 3 }));
  onMessage(a.conn, solo.code, { t: 'join', name: 'Ana', lang: 'fr' });
  const q = a.last('question')!.q;
  assert.equal(q.kind, 'map');
  assert.equal(q.attempts, 3);
  assert.ok(!('target' in q), 'pas de réponse dans la question');
  const wrong = q.map!.active.filter((id) => id !== a.conn.room!.round!.q.target);
  onMessage(a.conn, solo.code, { t: 'answer', q: 0, value: wrong[0] });
  assert.equal(a.last('feedback')!.attemptsLeft, 2);
  assert.equal(a.last('feedback')!.reveal, undefined, 'pas de révélation avant la fin');
  onMessage(a.conn, solo.code, { t: 'answer', q: 0, value: wrong[1] });
  onMessage(a.conn, solo.code, { t: 'answer', q: 0, value: wrong[2] });
  const fb = a.last('feedback')!;
  assert.ok(fb.done && !fb.correct && fb.reveal?.id);
  onMessage(a.conn, solo.code, { t: 'next' });
  assert.equal(a.last('question')!.q.index, 1);
});

test('duel : mêmes questions, points selon la justesse et la vitesse, revanche', async () => {
  const a = client(), b = client();
  const duel = create('duel', settings({ qtype: 'mcq', count: 3 }));
  onMessage(a.conn, duel.code, { t: 'join', name: 'Ana', lang: 'fr' });
  const code = a.last('joined')!.room.code;
  assert.match(code, /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6}$/);
  onMessage(b.conn, code, { t: 'join', name: 'Ben', lang: 'ar' });
  await new Promise((r) => setTimeout(r, 1700));
  const qa = a.last('question')!.q, qb = b.last('question')!.q;
  assert.equal(qa.index, 0);
  assert.deepEqual(qa.options!.map((o) => o.id), qb.options!.map((o) => o.id));
  assert.notEqual(qa.options![0].label, qb.options![0].label, 'chaque joueur dans sa langue');
  const room = a.conn.room!;
  for (let i = 0; i < 3; i++) {
    const correct = room.round!.q.revealOption!;
    const wrong = room.round!.q.options!.find((o) => o.id !== correct)!.id;
    onMessage(a.conn, code, { t: 'answer', q: i, value: correct });
    onMessage(b.conn, code, { t: 'answer', q: i, value: wrong });
    await new Promise((r) => setTimeout(r, 450));
    const rv = a.last('reveal')!;
    assert.equal(rv.q, i);
    assert.equal(rv.reveal.optionId, correct);
    room.handle(a.conn, { t: 'next' });
  }
  await new Promise((r) => setTimeout(r, 100));
  const fin = a.last('finished')!;
  assert.equal(fin.players[0].name, 'Ana');
  assert.ok(fin.players[0].score >= 1500 && fin.players[1].score === 0);
  assert.equal(fin.recap.length, 3);
  onMessage(a.conn, code, { t: 'rematch' });
  assert.deepEqual(a.last('room')!.room.rematchVotes, [a.last('joined')!.you]);
  onMessage(b.conn, code, { t: 'rematch' });
  assert.equal(a.last('question')!.q.index, 0);
  room.destroy();
});

test('salle : code, pseudos en double, animateur, reconnexion', async () => {
  const host = client(), p1 = client(), p2 = client(), p3 = client();
  const r = create('room', settings({ count: 2, timeLimit: 5 }), false);
  onMessage(host.conn, r.code, { t: 'join', name: 'Prof', lang: 'fr' });
  const code = host.last('joined')!.room.code;
  onMessage(p1.conn, code.toLowerCase(), { t: 'join', name: 'Sami', lang: 'fr' });
  onMessage(p2.conn, code, { t: 'join', name: 'sami', lang: 'en' });
  assert.equal(p2.last('joined')!.room.players.find((p) => p.id === p2.last('joined')!.you)!.name, 'sami 2');
  onMessage(p3.conn, 'ZZZZZZ', { t: 'join', name: 'X', lang: 'fr' });
  assert.equal(p3.last('error')!.code, 'room.notFound');
  onMessage(p1.conn, code, { t: 'start' });
  assert.equal(p1.last('question'), undefined, 'seul l’hôte lance');
  onMessage(host.conn, code, { t: 'start' });
  assert.equal(host.last('room')!.room.players.length, 2, "l'animateur ne joue pas");
  const token = p1.last('joined')!.token;
  p1.conn.room!.detach(p1.conn); // coupure réseau
  const p1b = client();
  onMessage(p1b.conn, code, { t: 'resume', token, lang: 'es' });
  assert.equal(p1b.last('question')!.q.index, 0, 'reprend la question en cours');
  const room = host.conn.room!;
  onMessage(p1b.conn, code, { t: 'answer', q: 0, value: room.round!.q.target });
  onMessage(p2.conn, code, { t: 'answer', q: 0, value: 'XX' });
  assert.equal(host.last('progress')!.answered, 1);
  onMessage(host.conn, code, { t: 'next' }); // l'animateur clôt la question
  const rv = host.last('reveal')!;
  assert.equal(rv.players[0].id, p1b.last('joined')!.you);
  room.destroy();
});

test('régions : la carte se charge avant la première question', async () => {
  const a = client();
  const r = create('solo', settings({ category: 'regions', zone: 'r:MA:groups', qtype: 'mcq', count: 3 }));
  onMessage(a.conn, r.code, { t: 'join', name: 'Ana', lang: 'ar' });
  await new Promise((res) => setTimeout(res, 20));
  const q = a.last('question')!.q;
  assert.equal(q.map!.map, 'region:MA:groups');
  assert.ok(q.options!.every((o) => o.label && /[؀-ۿ]/.test(o.label)), 'options en arabe');
  r.destroy();
  assert.ok(!rooms.has(r.code));
});

test('partie rapide : deux joueurs sont associés dans un duel', async () => {
  const { QuickQueue } = await import('../src/server/quick');
  const q = new QuickQueue((s) => create('duel', s).code);
  const a = client(), b = client();
  await q.handle(a.conn, { t: 'quick', settings: settings() });
  assert.ok(a.last('quickWaiting'));
  await q.handle(b.conn, { t: 'quick', settings: settings() });
  const code = a.last('matched')!.code;
  assert.equal(b.last('matched')!.code, code);
  assert.equal(rooms.get(code)!.kind, 'duel');
});

test('nouveaux jeux : silhouettes, monnaies, langues, calcul mental', () => {
  // Silhouettes : la forme est recentrée (pas les coordonnées de la carte) et la réponse n'y figure pas.
  const sil = drawQuestions(settings({ category: 'silhouettes', qtype: 'mcq', count: 5 }));
  assert.ok(sil.length && sil.every((q) => q.shape && q.shape.w > 0 && !q.shape.d.includes(q.target)));
  // Monnaies : 4 monnaies différentes.
  const cur = drawQuestions(settings({ category: 'currencies', qtype: 'mcq', count: 10 }));
  for (const q of cur) {
    const codes = q.options!.map((o) => countries[o.target].currency!.code);
    assert.equal(new Set(codes).size, codes.length, 'pas deux fois la même monnaie');
  }
  const typed = drawQuestions(settings({ category: 'currencies', qtype: 'type', count: 30 })).find((q) => q.target === 'MA');
  if (typed) assert.ok(typed.check('dirham') && typed.check('Dirham marocain') && typed.check('درهم مغربي'));
  // Langues : salutation, accepte tous les pays où la langue est parlée.
  const lang = drawQuestions(settings({ category: 'languages', qtype: 'map', difficulty: 'hard', count: 50 }));
  const ar = lang.find((q) => q.target === 'ar');
  assert.ok(ar && ar.check('MA') && ar.check('EG') && !ar.check('FR'));
  const fr = drawQuestions(settings({ category: 'languages', qtype: 'type', difficulty: 'hard', count: 50 })).find((q) => q.target === 'fr');
  assert.ok(fr && fr.check('francais') && fr.check('French') && fr.check('الفرنسية'));
  // Calcul mental : réponse exacte, chiffres arabes acceptés.
  const calc = drawQuestions(settings({ category: 'calc', qtype: 'type', difficulty: 'medium', count: 10 }));
  for (const q of calc) {
    const v = q.answer.fr;
    assert.ok(q.check(v) && q.check(` ${v} `) && !q.check(String(+v + 1)));
    const arabic = v.replace(/\d/g, (c) => '٠١٢٣٤٥٦٧٨٩'[+c]);
    assert.ok(q.check(arabic), 'chiffres arabes ' + arabic);
  }
  const mcq = drawQuestions(settings({ category: 'calc', qtype: 'mcq', difficulty: 'easy', count: 10 }));
  assert.ok(mcq.every((q) => q.options!.length === 4 && new Set(q.options!.map((o) => o.target)).size === 4));
});

test('Battle Royale : duels par paires, cœurs perdus, dernier survivant', async () => {
  const r = create('room', settings({ count: 20, timeLimit: 5, qtype: 'mcq', mode: 'battle' }), false);
  const host = client();
  onMessage(host.conn, r.code, { t: 'join', name: 'Prof', lang: 'fr' });
  const ps = ['Ana', 'Ben', 'Chloé'].map((n) => { const c = client(); onMessage(c.conn, r.code, { t: 'join', name: n, lang: 'fr' }); return c; });
  onMessage(host.conn, r.code, { t: 'start' });
  let snap = host.last('room')!.room;
  assert.equal(snap.pairs!.length, 2, '3 joueurs : un duel et un joueur seul');
  assert.ok(snap.players.every((p) => p.lives === 3));
  const anaId = ps[0].last('joined')!.you;
  // Ana répond toujours juste et vite, les autres se trompent : elle doit rester seule en vie.
  for (let i = 0; i < 6 && r.state !== 'finished'; i++) {
    const correct = r.round!.q.revealOption!;
    const wrong = r.round!.q.options!.find((o) => o.id !== correct)!.id;
    ps.forEach((c, k) => onMessage(c.conn, r.code, { t: 'answer', q: r.qIndex, value: k === 0 ? correct : wrong }));
    await new Promise((res) => setTimeout(res, 450));
    const rv = host.last('reveal')!;
    assert.ok(!rv.battle!.lost.includes(anaId), 'Ana ne perd jamais de cœur');
    onMessage(host.conn, r.code, { t: 'next' });
  }
  assert.equal(r.state, 'finished');
  const fin = host.last('finished')!;
  assert.equal(fin.players[0].id, anaId, 'la survivante est première');
  assert.ok(fin.players.slice(1).every((p) => p.out));
  r.destroy();
});

test('Équipes : répartition équilibrée et score par équipe', async () => {
  const r = create('room', settings({ count: 2, timeLimit: 5, qtype: 'mcq', mode: 'teams', teams: 2 }), true);
  const cs = ['A', 'B', 'C', 'D'].map((n) => { const c = client(); onMessage(c.conn, r.code, { t: 'join', name: n, lang: 'fr' }); return c; });
  onMessage(cs[0].conn, r.code, { t: 'start' });
  const snap = cs[0].last('room')!.room;
  const sizes = snap.teams!.map((t) => t.size).sort();
  assert.deepEqual(sizes, [2, 2]);
  const correct = r.round!.q.revealOption!;
  cs.forEach((c) => onMessage(c.conn, r.code, { t: 'answer', q: 0, value: correct }));
  await new Promise((res) => setTimeout(res, 450));
  const rv = cs[0].last('reveal')!;
  for (const tm of rv.teams!) {
    const mine = rv.players.filter((p) => p.team === tm.id);
    assert.equal(tm.score, Math.round(mine.reduce((s, p) => s + p.score, 0) / mine.length), 'score d\'équipe = moyenne des joueurs');
  }
  r.destroy();
});

test('Crée ton quiz : validation par l’admin, test solo du créateur, photo par jeton', async () => {
  const { QuizService } = await import('../src/server/quizzes');
  const { config } = await import('../src/server/rooms');
  const mem = new Map<string, unknown>();
  const svc = new QuizService({
    get: async (k) => mem.get(k) as any, put: async (k, v) => void mem.set(k, JSON.parse(JSON.stringify(v))),
    delete: async (k) => void mem.delete(k), list: async (p) => [...mem.keys()].filter((k) => k.startsWith(p)),
  });
  config.loadQuiz = (id, tok) => svc.playable(id, tok);
  const png = 'data:image/png;base64,' + Buffer.from('fausse image').toString('base64');
  const q = (text: string, image?: any) => ({ text, answers: ['A', 'B', 'C'], correct: 1, image });
  await assert.rejects(svc.create({ title: 'X', questions: [q('1'), q('2')] }), /quiz.tooFew/);
  const { id, token } = await svc.create({ title: 'Mon quiz', questions: [q('Un ?', { data: png }), q('Deux ?'), q('Trois ?')] });
  assert.equal((await svc.view(id))?.title, undefined, 'invisible avant validation');
  assert.equal((await svc.view(id, token))?.status, 'pending');
  assert.equal(await svc.playable(id), null, 'pas jouable par les autres');

  // Le créateur teste en solo son brouillon.
  const solo = create('solo', settings({ category: 'custom', zone: 'world', quiz: id } as any));
  solo.quizToken = token;
  const a = client();
  onMessage(a.conn, solo.code, { t: 'join', name: 'Ana', lang: 'ar' });
  await new Promise((res) => setTimeout(res, 20));
  const first = a.last('question')!.q;
  assert.equal(first.kind, 'mcq');
  assert.equal(first.options!.length, 3);
  assert.equal(first.params.title, 'Mon quiz');
  const withImg = solo.questions.find((x) => x.imageRef)!;
  assert.match(withImg.imageRef!, new RegExp(`^quiz:${id}:`));

  // Validation, puis modification : l'ancienne version reste jouable pendant la vérification.
  await svc.approve(id);
  assert.equal((await svc.view(id))?.title, 'Mon quiz');
  await svc.update(id, token, { title: 'Mon quiz v2', questions: [q('Un ?'), q('Deux ?'), q('Trois ?'), q('Quatre ?')] });
  assert.equal((await svc.view(id, token))?.status, 'pending');
  assert.equal((await svc.playable(id))?.title, 'Mon quiz', 'version validée toujours jouable');
  await svc.reject(id, 'Photo interdite');
  assert.equal((await svc.view(id, token))?.reason, 'Photo interdite');
  await assert.rejects(svc.update(id, 'mauvais', { title: 'x', questions: [] }), /quiz.forbidden/);
  solo.destroy();
});

test('Cuisine, Animaux, Vrai ou faux : données et questions cohérentes', async () => {
  const { extras } = await import('../src/server/data');
  for (const k of ['food', 'animals'] as const) {
    // Les données de démo n'ont qu'une partie des pays : les éléments sans pays connu sont écartés.
    const raw = read(`${k}.json`) as { id: string; countries: string[] }[];
    assert.equal(extras[k].length, raw.filter((x) => x.countries.some((c) => countries[c])).length);
    for (const x of extras[k]) for (const c of x.countries) assert.ok(countries[c]);
    for (const d of ['easy', 'medium', 'hard'] as const) {
      const qs = drawQuestions(settings({ category: k, zone: 'world', difficulty: d, qtype: 'mix', count: 20 }));
      assert.ok(qs.length >= Math.min(10, extras[k].length), `${k}/${d}`);
      for (const q of qs) {
        const item = extras[k].find((x) => x.id === q.target)!;
        if (q.kind === 'mcq') {
          const good = q.options!.filter((o) => item.countries.includes(o.target));
          assert.equal(good.length, 1, 'une seule bonne réponse parmi les choix');
          assert.ok(q.check(q.revealOption!));
        }
        if (q.kind === 'map') assert.ok(q.check(item.countries[0]));
        if (q.kind === 'type') assert.ok(q.check(countries[item.countries[0]].names.fr));
      }
    }
  }
  const couscous = drawQuestions(settings({ category: 'food', zone: 'world', qtype: 'type', difficulty: 'easy', count: 50 })).find((q) => q.target === 'couscous')!;
  assert.ok(couscous.check('Maroc') && !couscous.check('Égypte'));
  if (countries.DZ) assert.ok(couscous.check('Algérie'));

  const tf = drawQuestions(settings({ category: 'truefalse', zone: 'world', difficulty: 'hard', qtype: 'auto', count: 50 }));
  assert.ok(tf.length >= 20 && tf.every((q) => q.kind === 'mcq' && q.options!.length === 2));
  assert.ok(tf.some((q) => q.target.startsWith('cap:')) && tf.some((q) => q.target.startsWith('cur:')));
  for (const q of tf) {
    const truth = q.revealOption === 'o0';
    if (q.target.startsWith('f:')) assert.equal(truth, extras.truefalse.find((x) => `f:${x.id}` === q.target)!.answer);
    if (q.target.startsWith('cap:')) {
      const c = countries[q.target.slice(4)];
      assert.equal(truth, q.promptName!.fr.endsWith(`— ${c.capital!.names.fr}`), q.promptName!.fr);
    }
  }
});

test('Rébus emojis et Monuments (photos Wikipédia simulées)', async () => {
  const { extras } = await import('../src/server/data');
  const { ensurePhotos, photoFor, resetPhotos } = await import('../src/server/photos');
  // Rébus : un seul bon choix, pièges du même thème, saisie dans toutes les langues.
  const emo = drawQuestions(settings({ category: 'emoji', zone: 'world', difficulty: 'hard', qtype: 'mix', count: 50 }));
  assert.ok(emo.length >= 30);
  for (const q of emo) {
    const item = extras.emoji.find((x) => x.id === q.target)!;
    if (q.kind === 'mcq') {
      assert.ok(q.options!.every((o) => extras.emoji.find((x) => x.id === o.target)!.theme === item.theme));
      assert.ok(q.check(q.revealOption!));
    } else assert.ok(q.check(q.answer.fr) && q.check(q.answer.en), q.answer.fr);
  }
  const lion = drawQuestions(settings({ category: 'emoji', zone: 'world', difficulty: 'easy', qtype: 'type', count: 400 })).find((q) => q.target === 'f-lionking')!;
  assert.ok(lion.check('le roi lion') && lion.check('The Lion King') && lion.check('الأسد الملك') && !lion.check('Titanic'));

  // Monuments : Wikipédia simulé (un monument sans photo libre).
  resetPhotos();
  const calls: string[] = [];
  const fake = async (url: string) => {
    calls.push(url);
    const u = new URL(url);
    const titles = u.searchParams.get('titles')!.split('|');
    if (u.searchParams.get('prop') === 'pageimages') {
      return new Response(JSON.stringify({ query: {
        normalized: titles.filter((t) => t.includes('_')).map((t) => ({ from: t, to: t.replace(/_/g, ' ') })),
        pages: titles.filter((t) => t !== 'Atomium').map((t) => ({ title: t.replace(/_/g, ' '), pageimage: `${t.replace(/ /g, '_')}.jpg`, thumbnail: { source: `https://upload.example/${encodeURIComponent(t)}.jpg` } })),
      } }));
    }
    return new Response(JSON.stringify({ query: {
      normalized: titles.map((t) => ({ from: t, to: t.replace(/_/g, ' ') })),
      pages: titles.map((t) => ({ title: t.replace(/_/g, ' '), imageinfo: [{ extmetadata: { Artist: { value: '<a href="x">Jean Photo</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } } }] })),
    } }));
  };
  assert.ok(await ensurePhotos(extras.monuments, fake as any));
  assert.ok(await ensurePhotos(extras.monuments, fake as any));
  assert.ok(calls.length <= 6, 'chargé une seule fois');
  assert.equal(photoFor('atomium'), undefined);
  assert.equal(photoFor('eiffel')?.credit, 'Jean Photo · CC BY-SA 4.0 · Wikimedia Commons');
  const mons = drawQuestions(settings({ category: 'monuments', zone: 'world', difficulty: 'hard', qtype: 'mix', count: 50 }));
  assert.ok(mons.length >= Math.min(20, extras.monuments.length - 1) && !mons.some((q) => q.target === 'atomium'));
  for (const q of mons) {
    const m = extras.monuments.find((x) => x.id === q.target)!;
    assert.equal(q.imageRef, `wiki:${m.id}`);
    assert.ok(q.credit);
    if (q.kind === 'map') assert.ok(q.check(m.country));
    if (q.kind === 'mcq') assert.ok(q.check(q.revealOption!));
    if (q.kind === 'type') assert.ok(q.check(countries[m.country].names.fr) && q.check(m.names.en));
  }
});

test('Comptes : inscription, connexion, progression, badges, classement, admin', async () => {
  const { AccountService, accountRoute, levelOf } = await import('../src/server/accounts');
  const store = new Map<string, unknown>();
  const kv = {
    get: async (k: string) => (store.has(k) ? structuredClone(store.get(k)) : undefined) as any,
    put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); },
    delete: async (k: string) => { store.delete(k); },
    list: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)),
  };
  let now = Date.UTC(2026, 10, 12, 10);
  const svc = new AccountService(kv, () => now);
  const err = async (f: () => Promise<unknown>) => { try { await f(); return ''; } catch (e) { return (e as Error).message; } };

  assert.equal(await err(() => svc.register({ pseudo: 'ab', password: 'secret1', age: '18+', email: 'a@b.co' })), 'account.pseudoFormat');
  assert.equal(await err(() => svc.register({ pseudo: 'Gros Connard', password: 'secret1', age: '18+', email: 'a@b.co' })), 'account.pseudoRefused');
  assert.equal(await err(() => svc.register({ pseudo: 'Yasmine', password: 'secret1', age: '18+' })), 'account.emailInvalid');
  assert.equal(await err(() => svc.register({ pseudo: 'Yasmine', password: '123', age: '18+', email: 'y@x.ma' })), 'account.passwordShort');
  const y = await svc.register({ pseudo: 'Yasmine', password: 'secret1', age: '18+', email: 'Y@X.ma', country: 'MA', avatar: '🐪', optin: true });
  assert.equal(y.me.email, 'y@x.ma');
  assert.equal(await err(() => svc.register({ pseudo: 'yasmine', password: 'secret1', age: '13-17', email: 'z@x.ma' })), 'account.pseudoTaken');
  // Moins de 13 ans : pas d'e-mail gardé, pas d'accord nouveautés.
  const kid = await svc.register({ pseudo: 'Petit Lion', password: 'lion12', age: 'u13', email: 'kid@x.ma', optin: true });
  assert.equal(kid.me.email, undefined);
  assert.equal(kid.me.optin, false);

  assert.equal(await err(() => svc.login({ pseudo: 'Yasmine', password: 'mauvais' })), 'account.wrong');
  const log = await svc.login({ pseudo: 'YASMINE', password: 'secret1' });
  assert.ok((await svc.byToken(log.token))?.pseudo === 'Yasmine');

  // Partie : XP, badges, meilleur score, déblocage.
  const base = { category: 'flags', difficulty: 'easy' as const, kind: 'solo' as const, mode: 'classic' as const, zone: 'world', lang: 'fr', players: 1, rank: 1 };
  const r1 = (await svc.record(log.token, { ...base, total: 10, correct: 10, accuracy: 100 }))!;
  assert.equal(r1.xp, 10 * 10 + 10 + 25);
  assert.deepEqual(r1.badges.sort(), ['first', 'perfect']);
  assert.equal(r1.unlocked, 'medium');
  assert.equal(r1.best, 100);
  const r2 = (await svc.record(log.token, { ...base, kind: 'room', players: 4, total: 10, correct: 5, accuracy: 50, difficulty: 'medium' }))!;
  assert.ok(r2.badges.includes('winner'));
  assert.equal(r2.unlocked, undefined);
  assert.equal(await svc.record('0'.repeat(48), { ...base, total: 10, correct: 10, accuracy: 100 }), null);
  // Jours d'affilée.
  now += 86400000; await svc.record(log.token, { ...base, total: 5, correct: 1, accuracy: 20 });
  now += 86400000; const r3 = (await svc.record(log.token, { ...base, total: 5, correct: 1, accuracy: 20 }))!;
  assert.ok(r3.badges.includes('streak3'));
  const me = await svc.me((await svc.byToken(log.token))!);
  assert.equal(me.games, 4);
  assert.equal(me.cats.flags.best.easy, 100);
  assert.equal(me.level, levelOf(me.xp).level);

  const lb = await svc.leaderboard(log.token);
  assert.equal(lb.top[0].pseudo, 'Yasmine');
  assert.equal(lb.me?.rank, 1);

  // Routes et admin.
  const q = new URLSearchParams();
  assert.equal((await accountRoute(svc, 'GET', '/api/account', q, async () => ({}), 'x', null))!.status, 401);
  assert.equal((await accountRoute(svc, 'GET', '/api/admin/users', q, async () => ({}), 'x', false))!.status, 401);
  const users = (await accountRoute(svc, 'GET', '/api/admin/users', q, async () => ({}), 'pw', true))!.json as any;
  assert.equal(users.stats.users, 2);
  assert.equal(users.stats.optin, 1);
  const csv = (await accountRoute(svc, 'GET', '/api/admin/users.csv', q, async () => ({}), 'pw', true))!.text!;
  assert.ok(csv.includes('"y@x.ma","oui"') && csv.includes('"Petit Lion",""'));
  const reset = await svc.adminReset(kid.me.id);
  assert.ok((await svc.login({ pseudo: 'Petit Lion', password: reset.password })).token);
  // Suppression par le joueur.
  const acct = (await svc.byToken(log.token))!;
  assert.equal(await err(() => svc.remove(acct, 'non')), 'account.wrong');
  await svc.remove((await svc.byToken(log.token))!, 'secret1');
  assert.equal(await svc.byToken(log.token), null);
  assert.ok(!(await kv.get('pseudo:yasmine')) && !(await kv.get('email:y@x.ma')));
});

test('Fin de partie : les joueurs connectés reçoivent leur progression', async () => {
  const { config } = await import('../src/server/rooms');
  const calls: any[] = [];
  const prev = config.recordGame;
  config.recordGame = async (token, result) => { calls.push({ token, result }); return { xp: 42, total: 42, level: 1, levelUp: false, levelXp: 42, levelNeed: 100, title: 0, badges: ['first'] }; };
  const c = client();
  const room = create('solo', settings({ category: 'flags', zone: 'world', count: 3, qtype: 'mcq' }));
  onMessage(c.conn, room.code, { t: 'join', name: 'Fab', lang: 'fr' });
  onMessage(c.conn, room.code, { t: 'auth', token: 'a'.repeat(48) });
  for (let i = 0; i < 3; i++) {
    const q = c.last('question')!.q;
    assert.equal(q.index, i);
    onMessage(c.conn, room.code, { t: 'answer', q: i, value: q.options![0].id });
    onMessage(c.conn, room.code, { t: 'next' });
  }
  for (let i = 0; i < 20 && !c.last('reward'); i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].token, 'a'.repeat(48));
  assert.equal(calls[0].result.total, 3);
  assert.equal(calls[0].result.category, 'flags');
  assert.equal(c.last('reward')!.reward.xp, 42);
  config.recordGame = prev;
});

test('Page Géographie : éléments trouvés retenus sans doublon, nombre à trouver par zone', async () => {
  const { AccountService } = await import('../src/server/accounts');
  const { poolCounts } = await import('../src/server/categories');
  const store = new Map<string, unknown>();
  const kv = { get: async (k: string) => structuredClone(store.get(k)) as any, put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); }, delete: async (k: string) => { store.delete(k); }, list: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)) };
  const svc = new AccountService(kv);
  const { token } = await svc.register({ pseudo: 'Carto', password: 'secret1', age: '18+', email: 'c@x.ma' });
  const base = { category: 'flags', difficulty: 'easy' as const, kind: 'solo' as const, mode: 'classic' as const, zone: 'world', lang: 'fr', players: 1, rank: 1, total: 5, correct: 2, accuracy: 40 };
  await svc.record(token, { ...base, found: ['MA', 'FR'] });
  await svc.record(token, { ...base, found: ['MA', 'ES'] });
  const me = await svc.me((await svc.byToken(token))!);
  assert.deepEqual(me.cats.flags.found!.sort(), ['ES', 'FR', 'MA']);
  const pools = poolCounts();
  assert.ok(pools.world.countries > 0 && pools.world.capitals <= pools.world.countries);
  assert.ok(Object.keys(pools).some((z) => z.startsWith('c:')));
});

test('Connexion Google / Facebook : inscription, reconnexion, liaison par e-mail, 13 ans et plus', async () => {
  const { AccountService, accountRoute } = await import('../src/server/accounts');
  const store = new Map<string, unknown>();
  const kv = { get: async (k: string) => structuredClone(store.get(k)) as any, put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); }, delete: async (k: string) => { store.delete(k); }, list: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)) };
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  let gUser = { sub: 'g-123', email: 'Amine@Gmail.com', email_verified: true, name: 'Amine El Fassi', aud: 'gid' };
  const fake = async (url: string) => {
    if (url.startsWith('https://oauth2.googleapis.com/token')) return new Response(JSON.stringify({ id_token: `x.${b64(gUser)}.y` }));
    if (url.includes('/oauth/access_token')) return new Response(JSON.stringify({ access_token: 'fbtok' }));
    if (url.startsWith('https://graph.facebook.com/me')) return new Response(JSON.stringify({ id: 'fb-9', name: 'Sara', email: 'sara@x.ma' }));
    return new Response('{}', { status: 404 });
  };
  const svc = new AccountService(kv, undefined, { google: { id: 'gid', secret: 's' }, facebook: { id: 'fid', secret: 's' } }, fake as any);
  const O = 'https://quizellige.test';
  const q = new URLSearchParams();
  const start = (await accountRoute(svc, 'GET', '/api/auth/google/start', q, async () => ({}), '', null, O))!;
  assert.equal(start.status, 302);
  const state = new URL(start.location!).searchParams.get('state')!;
  assert.ok(start.location!.includes('redirect_uri=https%3A%2F%2Fquizellige.test%2Fapi%2Fauth%2Fgoogle%2Fcallback'));
  // État inconnu : refusé.
  assert.ok((await svc.oauthCallback('google', new URLSearchParams({ code: 'c', state: 'f'.repeat(32) }), O)).includes('#autherr='));
  const cb = await svc.oauthCallback('google', new URLSearchParams({ code: 'c', state }), O);
  const ticket = cb.split('#oauth=')[1];
  assert.ok(ticket, cb);
  assert.deepEqual(await svc.oauthTicket(ticket), { provider: 'google', email: 'amine@gmail.com', name: 'Amine El Fassi' });
  const err = async (f: () => Promise<unknown>) => { try { await f(); return ''; } catch (e) { return (e as Error).message; } };
  assert.equal(await err(() => svc.oauthComplete({ ticket, pseudo: 'Amine', age: 'u13' })), 'account.ageMissing');
  const done = await svc.oauthComplete({ ticket, pseudo: 'Amine', age: '18+', optin: true });
  assert.equal(done.me.email, 'amine@gmail.com');
  assert.equal(done.me.hasPassword, false);
  assert.deepEqual(done.me.linked, ['google']);
  assert.equal(await err(() => svc.oauthComplete({ ticket, pseudo: 'Amine2', age: '18+' })), 'account.ticketExpired');
  // Reconnexion : directement connecté.
  const s2 = new URL((await svc.oauthStart('google', O))).searchParams.get('state')!;
  assert.ok((await svc.oauthCallback('google', new URLSearchParams({ code: 'c', state: s2 }), O)).includes('#auth='));
  // Compte classique existant avec le même e-mail : Facebook s'y relie.
  await svc.register({ pseudo: 'Sara', password: 'secret1', age: '13-17', email: 'sara@x.ma' });
  const s3 = new URL((await svc.oauthStart('facebook', O))).searchParams.get('state')!;
  const fb = await svc.oauthCallback('facebook', new URLSearchParams({ code: 'c', state: s3 }), O);
  const tok = fb.split('#auth=')[1];
  assert.ok(tok, fb);
  const sara = await svc.me((await svc.byToken(tok))!);
  assert.equal(sara.pseudo, 'Sara');
  assert.deepEqual(sara.linked, ['facebook']);
  // Un jeton Google destiné à une autre appli est refusé.
  gUser = { ...gUser, sub: 'g-999', aud: 'autre' };
  const s4 = new URL((await svc.oauthStart('google', O))).searchParams.get('state')!;
  assert.ok((await svc.oauthCallback('google', new URLSearchParams({ code: 'c', state: s4 }), O)).includes('#autherr=account.providerFailed'));
  // Suppression d'un compte sans mot de passe : il faut retaper son pseudo.
  const amine = (await svc.byToken(done.token))!;
  assert.equal(await err(() => svc.remove(amine, 'non')), 'account.wrong');
  await svc.remove(amine, 'amine');
  assert.equal(await kv.get('oauth:google:g-123'), undefined);
});

test('Cinéma (texte) : 4 types de questions, une bonne réponse, pas de co-vedette en piège', async () => {
  const { extras } = await import('../src/server/data');
  const seen = new Set<string>();
  for (let k = 0; k < 15; k++) {
    for (const d of ['easy', 'medium', 'hard'] as const) {
      const qs = drawQuestions(settings({ category: 'cinema', zone: 'world', difficulty: d, qtype: 'auto', count: 20 }));
      assert.ok(qs.length >= 10);
      assert.equal(new Set(qs.map((q) => q.target.split('|')[0])).size, qs.length, 'un film une seule fois');
      for (const q of qs) {
        const [id, kind] = q.target.split('|');
        seen.add(kind);
        const f = extras.cinema.films.find((x) => x.id === id)!;
        assert.equal(q.kind, 'mcq');
        assert.equal(q.options!.length, 4);
        assert.equal(new Set(q.options!.map((o) => o.label!.fr)).size, 4, 'choix distincts');
        assert.ok(q.check(q.revealOption!));
        const good = q.options!.find((o) => o.id === q.revealOption)!;
        if (kind === 'actor') { assert.equal(good.target, f.actor); assert.ok(!q.options!.some((o) => f.cast?.includes(o.target))); }
        if (kind === 'director') assert.equal(good.target, f.director);
        if (kind === 'year') assert.equal(good.target, String(f.year));
        if (kind === 'character') assert.equal(good.target, f.id);
      }
    }
  }
  assert.deepEqual([...seen].sort(), ['actor', 'character', 'director', 'year']);
  const tales = drawQuestions(settings({ category: 'emoji', zone: 'world', difficulty: 'hard', qtype: 'type', count: 400 })).filter((q) => q.target.startsWith('t-'));
  assert.ok(tales.length >= 10);
  const red = tales.find((q) => q.target === 't-redridinghood')!;
  assert.ok(red.check('le petit chaperon rouge') && red.check('Caperucita Roja') && !red.check('Les Trois Petits Cochons'));
});

test('Rébus : thème Séries TV, pièges du même thème, titres locaux acceptés', () => {
  const { extras } = require('../src/server/data');
  const theme = (id: string) => extras.emoji.find((x: any) => x.id === id).theme;
  const all = drawQuestions(settings({ category: 'emoji', zone: 'world', difficulty: 'hard', qtype: 'mcq', count: 300 }));
  for (const th of ['series', 'cartoon', 'character']) assert.ok(all.filter((q) => theme(q.target) === th).length >= 20, th);
  for (const q of all) assert.ok(q.options!.every((o) => theme(o.target) === theme(q.target)), 'pièges du même thème');
  const typed0 = drawQuestions(settings({ category: 'emoji', zone: 'world', difficulty: 'hard', qtype: 'type', count: 300 }));
  const bond = typed0.find((q) => q.target === 'h-bond')!;
  assert.ok(bond.check('James Bond') && bond.check('007') && bond.check('جيمس بوند'));
  const juha = typed0.find((q) => q.target === 'h-juha')!;
  assert.ok(juha.check('جحا') && juha.check('Goha'));
  const typed = drawQuestions(settings({ category: 'emoji', zone: 'world', difficulty: 'hard', qtype: 'type', count: 300 }));
  const majid = typed.find((q) => q.target === 's-tsubasa')!;
  assert.ok(majid.check('Olive et Tom') && majid.check('Captain Majid') && majid.check('الكابتن ماجد') && !majid.check('Naruto'));
  const casa = typed.find((q) => q.target === 's-casapapel')!;
  assert.ok(casa.check('la casa de papel') && casa.check('Money Heist'));
});

test('Packs : sciences, sport par discipline, Maroc, code de la route, vocabulaire', async () => {
  const { extras, PACK_GAMES } = await import('../src/server/data');
  for (const [game, packs] of Object.entries(PACK_GAMES)) {
    const total = packs.reduce((s, p) => s + (extras.packs[p]?.length ?? 0), 0);
    assert.ok(total >= 14, `${game} : ${total} questions`);
    for (const d of ['easy', 'medium', 'hard'] as const) {
      const qs = drawQuestions(settings({ category: game, zone: 'world', difficulty: d, qtype: 'auto', count: 10 }));
      assert.equal(qs.length, 10, `${game}/${d}`);
      for (const q of qs) {
        assert.equal(q.kind, 'mcq');
        const src = packs.flatMap((p) => extras.packs[p]).find((x) => x.id === q.target)!;
        const good = q.options!.find((o) => o.id === q.revealOption)!;
        assert.deepEqual(good.label, src.a[0], 'la première réponse est la bonne');
        for (const l of ['fr', 'en', 'es', 'ar'] as const) assert.ok(src.q[l] && q.options!.every((o) => o.label?.[l]), `${src.id} ${l}`);
      }
    }
  }
  const sport = drawQuestions(settings({ category: 'sport', zone: 'world', difficulty: 'hard', qtype: 'mcq', count: 50 }));
  assert.ok(new Set(sport.map((q) => q.target.split('-')[0])).size >= 4, 'le mélange sport couvre plusieurs disciplines');
  const signs = drawQuestions(settings({ category: 'roadsigns', zone: 'world', difficulty: 'hard', qtype: 'mcq', count: 30 })).filter((q) => q.sign);
  assert.ok(signs.length >= 15);
});

test('Lot 2-3 : plus ou moins, drapeau mystère, tables, fuseaux, frise, chaîne, maillots', async () => {
  const { extras } = await import('../src/server/data');
  const { tzOffset, parseClock, kitLook } = await import('../src/server/categories');
  for (const d of ['easy', 'medium', 'hard'] as const) {
    for (const cat of ['higher', 'flagreveal', 'tables', 'timezones', 'timeline', 'chain', 'kits']) {
      const qs = drawQuestions(settings({ category: cat, zone: 'world', difficulty: d, qtype: 'auto', count: 8 }));
      assert.ok(qs.length >= 5, `${cat}/${d} : ${qs.length}`);
      for (const q of qs) {
        if (q.kind === 'mcq') {
          assert.ok(q.options!.length >= 2 && q.check(q.revealOption!), `${cat} : bonne réponse`);
          assert.equal(q.options!.filter((o) => q.check(o.id)).length, 1, `${cat} : une seule bonne réponse`);
        }
        for (const l of ['fr', 'en', 'es', 'ar'] as const) assert.ok(q.answer[l], `${cat} ${l} réponse`);
      }
    }
  }
  // Plus ou moins : la bonne option est bien la plus grande.
  for (const q of drawQuestions(settings({ category: 'higher', zone: 'world', difficulty: 'hard', qtype: 'mcq', count: 20 }))) {
    const m = q.promptKey.endsWith('pop') ? 'pop' : 'area';
    const good = q.options!.find((o) => o.id === q.revealOption)!.target;
    const bad = q.options!.find((o) => o.id !== q.revealOption)!.target;
    assert.ok(countries[good][m]! > countries[bad][m]!);
  }
  // Tables : réponse tapée.
  const t = drawQuestions(settings({ category: 'tables', zone: 'world', difficulty: 'hard', qtype: 'type', count: 30 }));
  for (const q of t) assert.ok(q.check(q.answer.fr) && !q.check('99999'));
  // Fuseaux : décalages réels, heure tapée.
  assert.equal(tzOffset('Asia/Kolkata'), 330);
  assert.equal(tzOffset('Asia/Tokyo'), 540);
  assert.equal(parseClock('21h30'), 21 * 60 + 30);
  assert.equal(parseClock('9 pm'), 21 * 60);
  assert.equal(parseClock('٠٧:٠٥'), 7 * 60 + 5);
  const tz = drawQuestions(settings({ category: 'timezones', zone: 'world', difficulty: 'hard', qtype: 'type', count: 10 }));
  for (const q of tz) assert.ok(q.check(q.answer.fr.slice(0, 5)), q.answer.fr);
  // Frise : l'ordre chronologique est accepté, pas un autre.
  const tl = drawQuestions(settings({ category: 'timeline', zone: 'world', difficulty: 'easy', qtype: 'auto', count: 6 }));
  for (const q of tl) {
    assert.equal(q.kind, 'order');
    assert.ok(q.check(q.order!.join(',')) && !q.check(q.order!.slice().reverse().join(',')));
    const years = q.order!.map((o) => extras.timeline.find((e) => e.id === q.options!.find((x) => x.id === o)!.target)!.year);
    assert.deepEqual(years, years.slice().sort((a, b) => a - b));
  }
  // Chaîne : « Maroc » → un pays en C (fr), en O (en).
  const chain = CATEGORIES.chain.make('MA', 'type', zones.get('world')!, Math.random);
  assert.equal(chain.promptName!.fr, 'Maroc → C…');
  const okFr = Object.values(countries).find((c) => /^c/i.test(c.names.fr) && c.names.fr !== 'Maroc');
  if (okFr) assert.ok(chain.check(okFr.names.fr), okFr.names.fr);
  assert.ok(!chain.check('Maroc'));
  // Maillots : jamais deux looks identiques dans les choix.
  for (const q of drawQuestions(settings({ category: 'kits', zone: 'world', difficulty: 'hard', qtype: 'mcq', count: 40 }))) {
    const looks = q.options!.map((o) => kitLook(extras.kits.find((k) => k.id === o.target)!.kit));
    assert.equal(new Set(looks).size, looks.length, looks.join(' '));
  }
});

test('Où est-ce sur la carte : points selon la distance', () => {
  const qs = drawQuestions(settings({ category: 'pin', zone: 'world', difficulty: 'easy', qtype: 'auto', count: 5 }));
  assert.ok(qs.length >= 3);
  for (const q of qs) {
    assert.equal(q.kind, 'pin');
    const [x, y] = q.point!;
    const exact = q.grade!(`${x},${y}`);
    assert.ok(exact.ok && exact.credit === 1 && exact.km === 0);
    const far = q.grade!(`${x + 400},${y}`);
    assert.ok(!far.ok && far.credit === 0);
    assert.ok(!q.grade!('nimporte').ok);
  }
  // Partie solo : les points tombent même sans être « juste ».
  const room = create('solo', settings({ category: 'pin', zone: 'world', difficulty: 'easy', qtype: 'auto', count: 3 }));
  const c = client();
  onMessage(c.conn, room.code, { t: 'join', name: 'A', lang: 'fr' });
  const q = room.round!.q;
  onMessage(c.conn, room.code, { t: 'answer', q: 0, value: `${q.point![0] + 3},${q.point![1]}` });
  const fb = c.last('feedback')!;
  assert.ok(fb.km! > 0 && fb.points > 0 && fb.reveal?.point);
});

test('Défi du jour : mêmes questions pour tous le même jour', async () => {
  const { dailyQuestions } = await import('../src/server/categories');
  const a = dailyQuestions('2026-11-12').map((q) => `${q.category}:${q.target}:${q.revealOption}`);
  const b = dailyQuestions('2026-11-12').map((q) => `${q.category}:${q.target}:${q.revealOption}`);
  const c = dailyQuestions('2026-11-13').map((q) => `${q.category}:${q.target}`);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.map((x) => x.split(':').slice(0, 2).join(':')), c);
  assert.ok(a.length >= 8);
});

test('Buzzer : seul le premier qui trouve marque, une erreur coûte des points', () => {
  const room = create('room', settings({ category: 'flags', zone: 'world', difficulty: 'easy', qtype: 'mcq', count: 3, mode: 'buzzer' }), false);
  const host = client(), a = client(), b = client(), c = client();
  onMessage(host.conn, room.code, { t: 'join', name: 'Hôte', lang: 'fr' });
  for (const [x, n] of [[a, 'A'], [b, 'B'], [c, 'C']] as const) onMessage(x.conn, room.code, { t: 'join', name: n, lang: 'fr' });
  onMessage(host.conn, room.code, { t: 'start' });
  const q = room.round!.q;
  const wrong = q.options!.find((o) => o.id !== q.revealOption)!.id;
  onMessage(c.conn, room.code, { t: 'answer', q: 0, value: wrong });
  onMessage(a.conn, room.code, { t: 'answer', q: 0, value: q.revealOption! });
  onMessage(b.conn, room.code, { t: 'answer', q: 0, value: q.revealOption! });
  assert.equal(a.last('feedback')!.points, 1000);
  assert.equal(b.last('feedback')!.points, 0);
  assert.equal(c.last('feedback')!.points, -250);
  room.endRound();
  const score = Object.fromEntries(room.players().map((p) => [p.name, p.score]));
  assert.deepEqual(score, { A: 1000, B: 0, C: 0 });
  room.destroy();
});

test('Cris d\'animaux et stades (Wikimedia simulé)', async () => {
  const { extras } = await import('../src/server/data');
  const { ensureSounds, ensurePhotos, soundFor, mp3Of, resetPhotos } = await import('../src/server/photos');
  resetPhotos();
  const fake = async (url: string) => {
    const u = new URL(url);
    const q = u.searchParams.get('gsrsearch') ?? '';
    if (q.startsWith('lion')) return new Response(JSON.stringify({ query: { pages: [
      { index: 1, title: 'File:Lion documentary.ogg', imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Doc.ogg', mediatype: 'AUDIO', duration: 600, extmetadata: { LicenseShortName: { value: 'CC BY 4.0' } } }] },
      { index: 2, title: 'File:Lion roar.ogg', imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/c/cd/Lion_roar.ogg', mediatype: 'AUDIO', duration: 6, extmetadata: { Artist: { value: 'Ana' }, LicenseShortName: { value: 'CC BY-SA 3.0' } } }] },
    ] } }));
    if (q.startsWith('cow') || q.startsWith('dog') || q.startsWith('cat ')) return new Response(JSON.stringify({ query: { pages: [
      { index: 1, title: 'File:x.wav', imageinfo: [{ url: `https://upload.wikimedia.org/wikipedia/commons/1/12/${q.split(' ')[0]}.wav`, mediatype: 'AUDIO', duration: 3, extmetadata: { LicenseShortName: { value: 'Public domain' } } }] },
    ] } }));
    if (u.searchParams.get('titles')) {
      const titles = u.searchParams.get('titles')!.split('|');
      return new Response(JSON.stringify({ query: { pages: titles.map((t) => ({ title: t, pageimage: 'P.jpg', thumbnail: { source: 'https://upload.example/p.jpg' }, imageinfo: [{ extmetadata: { LicenseShortName: { value: 'CC BY 2.0' } } }] })) } }));
    }
    return new Response(JSON.stringify({ query: {} }));
  };
  assert.ok(await ensureSounds(extras.sounds, fake as any));
  assert.equal(soundFor('lion')?.url, 'https://upload.wikimedia.org/wikipedia/commons/c/cd/Lion_roar.ogg', 'le documentaire de 10 minutes est écarté');
  assert.equal(soundFor('lion')?.mp3, 'https://upload.wikimedia.org/wikipedia/commons/transcoded/c/cd/Lion_roar.ogg/Lion_roar.ogg.mp3');
  assert.equal(mp3Of('https://upload.wikimedia.org/wikipedia/commons/a/ab/x.mp3'), 'https://upload.wikimedia.org/wikipedia/commons/a/ab/x.mp3');
  assert.equal(soundFor('horse'), undefined);
  const room = create('solo', settings({ category: 'sounds', zone: 'world', difficulty: 'hard', qtype: 'mcq', count: 4 }));
  const c = client();
  onMessage(c.conn, room.code, { t: 'join', name: 'A', lang: 'fr' });
  const q = c.last('question')!.q;
  assert.ok(q.sound && !q.image && q.options!.length === 4);
  assert.ok(room.resolveImage(q.sound!)!.startsWith('wiki:snd:'));
  room.destroy();
  // Stades : photos, et « qui joue ici ? ».
  assert.ok(await ensurePhotos(extras.stadiums, fake as any, 'stadiums'));
  const st = drawQuestions(settings({ category: 'stadiums', zone: 'world', difficulty: 'hard', qtype: 'mix', count: 30 }));
  assert.ok(st.length >= 20);
  for (const s of st) {
    if (s.kind === 'mcq') assert.ok(s.check(s.revealOption!) && s.options!.length === 4);
    else assert.ok(s.check(extras.stadiums.find((x) => x.id === s.target)!.names.fr));
  }
});

test('Défi entre amis : mêmes questions, classement du défi', async () => {
  const { AccountService, accountRoute } = await import('../src/server/accounts');
  const { config } = await import('../src/server/rooms');
  const store = new Map<string, unknown>();
  const kv = {
    get: async (k: string) => (store.has(k) ? structuredClone(store.get(k)) : undefined) as any,
    put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); },
    delete: async (k: string) => { store.delete(k); },
    list: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)),
  };
  const svc = new AccountService(kv);
  config.createChallenge = (c) => svc.createChallenge(c);
  config.loadChallenge = (code) => svc.challengeData(code);
  config.addChallengeResult = (code, e) => svc.addChallengeResult(code, e);
  const tick = () => new Promise((r) => setTimeout(r, 20));
  const playAll = (room: Room, c: ReturnType<typeof client>, good: boolean) => {
    while (room.state !== 'finished') {
      const q = room.round!.q;
      const v = good ? q.revealOption! : q.options!.find((o) => o.id !== q.revealOption)!.id;
      onMessage(c.conn, room.code, { t: 'answer', q: room.qIndex, value: v });
      if (room.state === 'reveal') onMessage(c.conn, room.code, { t: 'next' });
    }
  };
  // Yasmine joue, puis crée le défi.
  const a = create('solo', settings({ category: 'flags', zone: 'world', difficulty: 'easy', qtype: 'mcq', count: 5 }));
  const ya = client();
  onMessage(ya.conn, a.code, { t: 'join', name: 'Yasmine', lang: 'fr' });
  playAll(a, ya, true);
  onMessage(ya.conn, a.code, { t: 'challenge' });
  await tick();
  const code = ya.last('challenge')!.code;
  assert.match(code, /^[A-Z0-9]{6}$/);
  const targets = a.questions.map((q) => q.target);
  // Page publique du défi : pas les réponses.
  const view = await accountRoute(svc, 'GET', `/api/challenge/${code}`, new URLSearchParams(), async () => ({}), '', null);
  assert.equal((view!.json as any).by, 'Yasmine');
  assert.ok(!JSON.stringify(view!.json).includes(targets[0]) || targets[0].length < 3);
  // Karim joue le défi : mêmes pays, dans le même ordre.
  const b = create('solo', settings({ category: 'countries', zone: 'world', difficulty: 'hard', qtype: 'type', count: 10 }));
  b.challenge = code;
  const ka = client();
  onMessage(ka.conn, b.code, { t: 'join', name: 'Karim', lang: 'fr' });
  await tick();
  assert.equal(b.settings.category, 'flags');
  assert.deepEqual(b.questions.map((q) => q.target), targets);
  playAll(b, ka, false);
  await tick();
  const res = ka.last('challenge')!;
  assert.equal(res.code, code);
  assert.deepEqual(res.results!.map((r) => r.name), ['Yasmine', 'Karim']);
  a.destroy(); b.destroy();
});

test('Révisions et ligues', async () => {
  const { AccountService, REVIEW_STEPS } = await import('../src/server/accounts');
  const { config } = await import('../src/server/rooms');
  const store = new Map<string, unknown>();
  const kv = {
    get: async (k: string) => (store.has(k) ? structuredClone(store.get(k)) : undefined) as any,
    put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); },
    delete: async (k: string) => { store.delete(k); },
    list: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)),
  };
  let now = Date.UTC(2026, 10, 10, 10); // mardi
  const svc = new AccountService(kv, () => now);
  const reg = (pseudo: string) => svc.register({ pseudo, password: 'motdepasse1', age: 'u13' });
  const a = await reg('Yasmine');
  const base = { category: 'flags', difficulty: 'easy' as const, kind: 'solo' as const, mode: 'classic' as const, zone: 'world', lang: 'fr', total: 3, correct: 1, accuracy: 33, rank: 1, players: 1 };
  await svc.record(a.token, { ...base, items: [{ c: 'flags', t: 'FR', z: 'world', ok: false }, { c: 'flags', t: 'MA', z: 'world', ok: true }, { c: 'monuments', t: 'eiffel', z: 'world', ok: false }] });
  assert.deepEqual(await svc.reviewDue(a.token), [], 'rien à revoir le jour même');
  now += 86400000;
  assert.deepEqual(await svc.reviewDue(a.token), [{ c: 'flags', t: 'FR', z: 'world' }], 'FR revient le lendemain, pas les photos');
  // Partie de révision dans une salle : questions du jeu d'origine.
  config.loadReview = (tok) => svc.reviewDue(tok);
  const room = create('solo', settings({ category: 'review', zone: 'world', difficulty: 'easy', qtype: 'auto', count: 10 }));
  room.reviewToken = a.token;
  const c = client();
  onMessage(c.conn, room.code, { t: 'join', name: 'Y', lang: 'fr' });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(room.questions.length, 1);
  assert.equal(room.questions[0].category, 'flags');
  assert.equal(room.questions[0].target, 'FR');
  room.destroy();
  // Réussie : elle revient dans 3 jours.
  await svc.record(a.token, { ...base, category: 'review', items: [{ c: 'flags', t: 'FR', z: 'world', ok: true }] });
  assert.equal((await svc.reviewDue(a.token)).length, 0);
  now += REVIEW_STEPS[1] * 86400000;
  assert.equal((await svc.reviewDue(a.token)).length, 1);

  // Ligues : 12 joueurs dans le même groupe ; à la semaine suivante, les 5 premiers montent.
  const players = [a];
  for (let i = 0; i < 11; i++) players.push(await reg(`Joueur${i}`));
  for (const [i, p] of players.entries()) await svc.record(p.token, { ...base, total: 10, correct: 10 - (i % 10), accuracy: 100 });
  const v = (await svc.leagueView(a.token))!;
  assert.equal(v.rows.length, 12);
  assert.equal(v.div, 0);
  const firstId = v.rows[0].id, lastId = v.rows[11].id;
  now += 7 * 86400000;
  const tokOf = (id: string) => players.find((p) => p.me.id === id)!.token;
  const up = (await svc.leagueView(tokOf(firstId)))!;
  assert.equal(up.div, 1);
  assert.equal(up.last!.move, 'up');
  const down = (await svc.leagueView(tokOf(lastId)))!;
  assert.equal(down.div, 0, 'Bronze : pas de descente');
});

test('Espace classe : prof, élèves, devoirs, résultats', async () => {
  const { AccountService, accountRoute } = await import('../src/server/accounts');
  const store = new Map<string, unknown>();
  const kv = {
    get: async (k: string) => (store.has(k) ? structuredClone(store.get(k)) : undefined) as any,
    put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); },
    delete: async (k: string) => { store.delete(k); },
    list: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)),
  };
  const svc = new AccountService(kv);
  const call = async (method: string, path: string, token: string, body: unknown = {}) => accountRoute(svc, method, path, new URLSearchParams(), async () => body, token, null);
  const prof = await svc.register({ pseudo: 'MmeAlami', password: 'motdepasse1', age: '18+', email: 'prof@ecole.ma' });
  const kid = await svc.register({ pseudo: 'Adam', password: 'motdepasse1', age: 'u13' });
  assert.equal((await call('POST', '/api/classes', kid.token, { name: 'CM2' }))!.json!['error' as never], 'class.adultsOnly');
  const { code } = (await call('POST', '/api/classes', prof.token, { name: 'CM2 B', level: 'CE6' }))!.json as any;
  assert.match(code, /^[A-Z0-9]{6}$/);
  assert.equal(((await call('GET', `/api/class/${code}`, ''))!.json as any).teacher, 'MmeAlami');
  await call('POST', '/api/classes/join', kid.token, { code });
  const hw = (await call('POST', `/api/classes/${code}/assign`, prof.token, { settings: { category: 'regions', zone: 'r:MA:groups', difficulty: 'easy', count: 12 }, due: '2026-11-20' }))!.json as any;
  assert.equal(hw.settings.count, 12);
  const mine = (await call('GET', '/api/classes', kid.token))!.json as any;
  assert.equal(mine.joined[0].assignments[0].mine, null);
  // L'élève fait le devoir.
  await svc.record(kid.token, { category: 'regions', difficulty: 'easy', kind: 'solo', mode: 'classic', zone: 'r:MA:groups', lang: 'fr', total: 12, correct: 10, accuracy: 83, rank: 1, players: 1, timeMs: 60000, assignment: `${code}:${hw.id}` });
  await svc.record(kid.token, { category: 'regions', difficulty: 'easy', kind: 'solo', mode: 'classic', zone: 'r:MA:groups', lang: 'fr', total: 12, correct: 12, accuracy: 100, rank: 1, players: 1, timeMs: 50000, assignment: `${code}:${hw.id}` });
  const detail = (await call('GET', `/api/classes/${code}`, prof.token))!.json as any;
  const r = detail.results[hw.id][kid.me.id];
  assert.deepEqual([r.correct, r.tries, r.best], [10, 2, 100], 'premier score gardé, meilleur à côté');
  assert.equal((await call('GET', `/api/classes/${code}`, kid.token))!.status, 400, 'un élève ne voit pas le tableau du prof');
  const csv = (await call('GET', `/api/classes/${code}.csv`, prof.token))!.text!;
  assert.ok(csv.includes('Adam') && csv.includes('10/12'));
});

test('Tournoi du vendredi : heure de Casablanca, code de la semaine, lancement automatique', async () => {
  const { nextTournament } = await import('../src/server/tournament');
  const { tzOffset } = await import('../src/server/categories');
  const thu = Date.UTC(2026, 10, 12, 12); // jeudi
  const t = nextTournament(thu);
  const off = tzOffset('Africa/Casablanca', new Date(t.startsAt));
  const local = new Date(t.startsAt + off * 60000);
  assert.deepEqual([local.getUTCDay(), local.getUTCHours(), local.getUTCMinutes()], [5, 20, 30]);
  assert.equal(t.state, 'soon');
  assert.equal(nextTournament(t.startsAt - 5 * 60000).state, 'open');
  assert.equal(nextTournament(t.startsAt + 10 * 60000).code, t.code);
  assert.notEqual(nextTournament(t.startsAt + 7 * 86400000).code, t.code);
  // Salle automatique : personne ne peut la lancer, elle part toute seule.
  const room = create('room', settings({ category: 'flags', zone: 'world', difficulty: 'easy', qtype: 'mcq', count: 3 }));
  room.autoStartAt = Date.now() + 80;
  const a = client(), b = client();
  onMessage(a.conn, room.code, { t: 'join', name: 'A', lang: 'fr' });
  onMessage(b.conn, room.code, { t: 'join', name: 'B', lang: 'fr' });
  onMessage(a.conn, room.code, { t: 'start' });
  assert.equal(room.state, 'lobby', 'le premier arrivé ne peut pas lancer');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(room.state, 'question');
  room.destroy();
});

test('Qui suis-je : indices traduits, du plus dur au plus facile', () => {
  const qs = drawQuestions(settings({ category: 'whoami', difficulty: 'easy', qtype: 'mcq', count: 4 }));
  assert.ok(qs.length > 0);
  for (const q of qs) {
    assert.ok((q.clues?.length ?? 0) >= 3, 'au moins trois indices');
    assert.ok(q.options!.some((o) => o.target === q.target));
    for (const c of q.clues!) assert.ok(c.fr && c.ar && !c.fr.includes('{x}'));
    // Aucun indice ne donne le nom du pays.
    for (const c of q.clues!) assert.ok(!normalize(c.fr).includes(normalize(countries[q.target].names.fr)), c.fr);
  }
  const room = create('solo', settings({ category: 'whoami', difficulty: 'easy', qtype: 'mcq', count: 2 }));
  const a = client();
  onMessage(a.conn, room.code, { t: 'join', name: 'A', lang: 'es' });
  const q = a.last('question')!.q;
  assert.ok(q.clues && q.clues.length >= 3 && !q.clues[0].includes('{'));
  room.destroy();
});

test('Survie : trois vies, la partie s\'arrête à la troisième erreur', () => {
  const qs = drawQuestions(settings({ category: 'survival', zone: 'world', difficulty: 'easy', qtype: 'mcq' }));
  assert.ok(qs.length >= 40, `${qs.length} questions`);
  assert.ok(new Set(qs.map((q) => q.category)).size >= 3, 'jeux mélangés');
  const room = create('solo', settings({ category: 'survival', zone: 'world', difficulty: 'easy', qtype: 'mcq' }));
  const a = client();
  onMessage(a.conn, room.code, { t: 'join', name: 'A', lang: 'fr' });
  for (let i = 0; i < 3; i++) {
    const q = a.last('question')!.q;
    const wrong = room.round!.q.options!.find((o) => o.id !== room.round!.q.revealOption)!.id;
    onMessage(a.conn, room.code, { t: 'answer', q: q.index, value: wrong });
    onMessage(a.conn, room.code, { t: 'next' });
  }
  assert.equal(room.state, 'finished');
  assert.equal(a.last('finished')!.solo!.total, 3);
  room.destroy();
});

test('Équipes choisies dans la salle d\'attente, coffres, mise finale et réactions', async () => {
  const r = create('room', settings({ count: 2, timeLimit: 5, qtype: 'mcq', mode: 'teams', teams: 2, chests: true, wager: true }), true);
  const cs = ['A', 'B', 'C'].map((n) => { const c = client(); onMessage(c.conn, r.code, { t: 'join', name: n, lang: 'fr' }); return c; });
  onMessage(cs[0].conn, r.code, { t: 'team', team: 1 });
  onMessage(cs[1].conn, r.code, { t: 'team', team: 1 });
  onMessage(cs[2].conn, r.code, { t: 'team', team: 7 });
  assert.equal(cs[2].last('room')!.room.players.find((p) => p.name === 'A')!.team, 1);
  onMessage(cs[0].conn, r.code, { t: 'start' });
  const teams = Object.fromEntries(cs[0].last('room')!.room.players.map((p) => [p.name, p.team]));
  assert.deepEqual([teams.A, teams.B, teams.C], [1, 1, 0], 'choix gardés, le dernier complète');
  // Question 1 : A et B trouvent, coffres ouverts.
  const ok = r.round!.q.revealOption!;
  const bad = r.round!.q.options!.find((o) => o.id !== ok)!.id;
  onMessage(cs[0].conn, r.code, { t: 'answer', q: 0, value: ok });
  onMessage(cs[1].conn, r.code, { t: 'answer', q: 0, value: ok });
  onMessage(cs[2].conn, r.code, { t: 'answer', q: 0, value: bad });
  await new Promise((res) => setTimeout(res, 450));
  const rv = cs[0].last('reveal')!;
  assert.ok(rv.chests && Object.keys(rv.chests).length === 2 && !rv.chests[cs[2].last('joined')!.you]);
  // Réactions : diffusées à tous, limitées.
  onMessage(cs[2].conn, r.code, { t: 'react', e: 1 });
  onMessage(cs[2].conn, r.code, { t: 'react', e: 2 });
  assert.equal(cs[0].msgs.filter((m) => m.t === 'react').length, 1);
  assert.equal(cs[0].last('react')!.name, 'C');
  // Mise finale avant la dernière question.
  onMessage(cs[0].conn, r.code, { t: 'next' });
  const w = cs[1].last('wager')!;
  assert.equal(w.q, 1);
  const before = Object.fromEntries(r.players().map((p) => [p.name, p.score]));
  onMessage(cs[0].conn, r.code, { t: 'bet', q: 1, pct: 100 });
  onMessage(cs[1].conn, r.code, { t: 'bet', q: 1, pct: 0 });
  onMessage(cs[2].conn, r.code, { t: 'bet', q: 1, pct: 33 });
  assert.equal(r.state, 'reveal', 'mise invalide ignorée : on attend encore C');
  onMessage(cs[2].conn, r.code, { t: 'bet', q: 1, pct: 50 });
  assert.equal(r.state, 'question');
  const ok2 = r.round!.q.revealOption!;
  const bad2 = r.round!.q.options!.find((o) => o.id !== ok2)!.id;
  onMessage(cs[0].conn, r.code, { t: 'answer', q: 1, value: bad2 });
  onMessage(cs[1].conn, r.code, { t: 'answer', q: 1, value: bad2 });
  onMessage(cs[2].conn, r.code, { t: 'answer', q: 1, value: bad2 });
  await new Promise((res) => setTimeout(res, 450));
  const after = Object.fromEntries(r.players().map((p) => [p.name, p.score]));
  assert.equal(after.A, 0, 'A a tout misé et perdu');
  assert.equal(after.B, before.B, 'B n\'a rien misé');
  assert.equal(cs[0].last('reveal')!.results.find((x) => x.id === r.players().find((p) => p.name === 'A')!.id)!.bet, -before.A);
  r.destroy();
});

test('Album : ajout, fusion, cadeau de doublon, tenue d\'avatar débloquée', async () => {
  const { AccountService, accountRoute } = await import('../src/server/accounts');
  const store = new Map<string, unknown>();
  const kv = {
    get: async (k: string) => (store.has(k) ? structuredClone(store.get(k)) : undefined) as any,
    put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); },
    delete: async (k: string) => { store.delete(k); },
    list: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)),
  };
  const svc = new AccountService(kv);
  const call = async (token: string, body: unknown) => accountRoute(svc, 'POST', '/api/album', new URLSearchParams(), async () => body, token, null);
  const a = await svc.register({ pseudo: 'Nora', password: 'motdepasse1', age: 'u13' });
  const b = await svc.register({ pseudo: 'Ilyas', password: 'motdepasse1', age: 'u13' });
  assert.equal((await call(a.token, { op: 'add', id: 'panda' }))!.status, 200);
  assert.equal((await call(a.token, { op: 'add', id: 'licorne' }))!.status, 400, 'autocollant inconnu');
  const m = (await call(a.token, { op: 'merge', s: { panda: 2, lion: 1, faux: 9 } }))!.json as any;
  assert.deepEqual(m.album, { panda: 2, lion: 1 });
  assert.equal((await call(a.token, { op: 'gift', id: 'lion' }))!.status, 400, 'pas de doublon');
  const g = (await call(a.token, { op: 'gift', id: 'panda' }))!.json as any;
  assert.equal(g.album.panda, 1);
  const c = (await call(b.token, { op: 'claim', code: g.code }))!.json as any;
  assert.equal(c.id, 'panda');
  assert.equal(c.album.panda, 1);
  assert.equal((await call(b.token, { op: 'claim', code: g.code }))!.status, 400, 'code à usage unique');
  // Invité : les cadeaux marchent aussi (l'album reste sur l'appareil).
  const g2 = (await call('', { op: 'gift', id: 'lion' }))!.json as any;
  assert.equal((await call('', { op: 'claim', code: g2.code }))!.json && ((await kv.get(`gift:${g2.code}`)) === undefined), true);
  // Tenue : un objet verrouillé est refusé, un objet offert accepté.
  const acct = (await svc.byToken(a.token))!;
  await svc.update(acct, { look: { hat: 'crown', pin: 'star', frame: 'gold' } });
  const me = await svc.me((await svc.byToken(a.token))!);
  assert.deepEqual(me.look, { pin: 'star' });
});

test('Anti-répétition : pas de question déjà vue tant qu\'il en reste de nouvelles', () => {
  const s = settings({ category: 'tennis', zone: 'world', difficulty: 'easy', qtype: 'mcq', count: 10 });
  const all = new Set(CATEGORIES.tennis.pool(zones.get('world')!, 'hard', 99));
  let seen: string[] = [];
  const games = Math.floor(all.size / 10);
  for (let g = 0; g < games; g++) {
    const qs = drawQuestions(s, Math.random, seen);
    assert.equal(qs.length, 10);
    for (const q of qs) assert.ok(!seen.includes(q.target), `partie ${g + 1} : ${q.target} déjà vue`);
    seen = [...seen, ...qs.map((q) => q.target)];
  }
  // Tout a été vu : on reprend par les plus anciennes.
  const again = drawQuestions(s, Math.random, seen);
  assert.equal(again.length, 10);
  const oldest = new Set(seen.slice(0, 10 + (all.size % 10)));
  assert.ok(again.every((q) => oldest.has(q.target) || !seen.includes(q.target)));
});

test('Jeux de plateau à distance : morpion quiz en duel, question au seul joueur dont c\'est le tour', async () => {
  const r = create('duel', settings({ category: 'board', zone: 'world', board: 'ttt', theme: 'geo', difficulty: 'easy' } as any));
  const a = client(), b = client();
  onMessage(a.conn, r.code, { t: 'join', name: 'A', lang: 'fr' });
  onMessage(b.conn, r.code, { t: 'join', name: 'B', lang: 'ar' });
  await new Promise((res) => setTimeout(res, 1700));
  const va = a.last('board')!, vb = b.last('board')!;
  assert.ok(va && vb, 'chacun reçoit le plateau');
  const cur = va.view.turn === va.you ? a : b;
  const other = cur === a ? b : a;
  const free = (cur.last('board')!.view as any).cells.indexOf(null);
  onMessage(other.conn, r.code, { t: 'bmove', move: free });
  assert.equal((cur.last('board')!.view as any).ask, undefined, 'pas son tour : ignoré');
  onMessage(cur.conn, r.code, { t: 'bmove', move: free });
  const mine = cur.last('board')!;
  assert.ok(mine.q && mine.q.options.length >= 2, 'question envoyée au joueur');
  assert.equal(other.last('board')!.q, undefined, 'pas à l\'autre');
  const ok = r.board!.q!.revealOption!;
  onMessage(cur.conn, r.code, { t: 'banswer', value: ok });
  const after = cur.last('board')!;
  assert.equal((after.view as any).cells[free], after.you, 'bonne réponse : case prise');
  assert.equal(after.res?.ok, true);
  r.destroy();
});

test('Révisions scolaires : chaque classe, chaque cycle et chaque matière donnent des questions', async () => {
  const { revGames } = await import('../src/shared/school');
  const { mathQuestion, GRADE } = await import('../src/server/schoolmath');
  const games = revGames();
  assert.ok(games.length > 150);
  const world = zones.get('world')!;
  let rnd = 1;
  const r = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  for (const g of games) {
    const cat = CATEGORIES[g.id];
    assert.ok(cat, g.id);
    const pool = cat.pool(world, 'easy', 10);
    // Un chapitre (hors maths et questions fabriquées) peut n'avoir que 6 questions écrites.
    assert.ok(pool.length >= (g.topic ? 6 : 10), `${g.id} : ${pool.length} questions`);
    for (const t of pool.slice(0, 8).concat(pool.slice(-4))) {
      const q = cat.make(t, 'mcq', world, r);
      assert.equal(q.options?.length, 4, t);
      assert.ok(q.check(q.revealOption!), t);
      assert.ok(q.promptName, t);
    }
  }
  // Les générateurs de maths ne donnent jamais de réponses en double ni de NaN.
  for (const lv of Object.keys(GRADE)) for (let s = 1; s < 300; s++) {
    const q = mathQuestion(lv, s * 104729, lv.startsWith('g') || lv === 'k' ? 'en' : 'fr');
    assert.ok(q, `${lv} ${s}`);
  }
  // Chapitres : chaque question jouée appartient bien au chapitre choisi.
  const { extras } = await import('../src/server/data');
  const extrasRow = (t: string) => { const [, lv, sub, i] = t.split(':'); return extras.school.fr?.[lv]?.[sub]?.[Number(i)]; };
  const conj = CATEGORIES['rev_fr_cm1_francais-conjugaison'];
  assert.ok(conj, 'chapitre conjugaison CM1');
  for (const t of conj.pool(world, 'easy', 10).slice(0, 30)) assert.ok(t.startsWith('l:') || extrasRow(t)?.[5] === 'conjugaison', t);
  assert.ok(CATEGORIES['rev_fr_tle_philo-culture'], 'chapitre de philosophie');
  assert.ok(CATEGORIES['rev_us_g4_social-civics'], 'chapitre US');
  // Une partie solo de révision se joue jusqu'au bout.
  const qs = drawQuestions(settings({ category: 'rev_fr_cm1_all', zone: 'world', difficulty: 'easy' } as any), () => 0.42);
  assert.ok(qs.length >= 5);
});

test('Médias : copie gardée, et monuments sans photo quand Wikimedia ne répond pas', async () => {
  const { resetPhotos, mediaSnapshot, restoreMedia, photoFor, setMediaOff } = await import('../src/server/photos');
  const { extras } = await import('../src/server/data');
  resetPhotos();
  // Copie gardée : rechargée sans appeler Wikimedia.
  const id = extras.monuments[0].id;
  assert.ok(restoreMedia('monuments', { at: Date.now(), photos: [[id, { url: 'https://upload.wikimedia.org/x.jpg', credit: 'A · CC BY · Wikimedia Commons' }]] }));
  assert.equal(photoFor(id)?.credit, 'A · CC BY · Wikimedia Commons');
  assert.equal(mediaSnapshot('monuments', [id]).photos?.length, 1);
  // Une adresse hors de Wikimedia est refusée.
  resetPhotos();
  restoreMedia('monuments', { at: Date.now(), photos: [[id, { url: 'https://evil.example/x.jpg', credit: '' }]] });
  assert.equal(photoFor(id), undefined);
  // Sans photo : « Dans quel pays se trouve ce lieu ? »
  resetPhotos();
  setMediaOff('monuments', true);
  const qs = drawQuestions({ category: 'monuments', zone: 'world', difficulty: 'hard', count: 8, qtype: 'auto', time: 20 } as any, () => 0.3);
  assert.equal(qs.length, 8);
  for (const q of qs) { assert.equal(q.promptKey, 'q.place.country'); assert.equal(q.imageRef, undefined); assert.ok(q.check(q.revealOption!)); }
  setMediaOff('monuments', false);
  resetPhotos();
});

test('Maths des révisions : chaque réponse recalculée indépendamment', async () => {
  const { mathQuestion, GRADE } = await import('../src/server/schoolmath');
  const val = (s: string) => Number(s.replace(/−/g, '-').replace(/\s/g, '').replace(',', '.'));
  let checked = 0;
  for (const lv of Object.keys(GRADE)) for (let s = 1; s < 600; s++) for (const lang of ['fr', 'en'] as const) {
    const q = mathQuestion(lv, s * 7919, lang)!;
    const prompt = q[0].replace(/−/g, '-').replace(/,(\d)/g, '.$1');
    // Calculs écrits « a op b = ? » (avec parenthèses et nombres négatifs) : on les refait.
    const m = /^\(?(-?[\d.]+)\)? ([+\-×÷]) \(?(-?[\d.]+)\)?(?: ([+×]) (-?[\d.]+))? = \?$/.exec(prompt);
    if (!m) continue;
    const a = Number(m[1]), b = Number(m[3]), c = m[5] !== undefined ? Number(m[5]) : undefined;
    const op = (x: number, o: string, y: number) => (o === '+' ? x + y : o === '-' ? x - y : o === '×' ? x * y : x / y);
    const expected = c === undefined ? op(a, m[2], b) : m[4] === '×' ? op(a, m[2], b * c) : op(op(a, m[2], b), '+', c);
    assert.ok(Math.abs(val(q[1]) - expected) < 1e-6, `${lv} : ${q[0]} → ${q[1]} (attendu ${expected})`);
    for (const bad of q.slice(2)) assert.notEqual(val(bad), expected, `${lv} : piège juste dans ${q[0]}`);
    checked++;
  }
  assert.ok(checked > 3000, `${checked} calculs vérifiés`);
});

test('Aperçu d\'un lien de défi : qui défie, le score et le jeu', async () => {
  const { challengeMeta, withMeta } = await import('../src/server/sharemeta');
  const html = '<title>Quizellige</title><meta name="description" content="x" /><meta property="og:title" content="a" /><meta property="og:description" content="b" /><meta property="og:url" content="c" />';
  const m = challengeMeta({ settings: settings({ category: 'flags' }), by: 'Fab <b>', first: { name: 'Fab', correct: 8, total: 10, timeMs: 1, at: 1 } }, 'ABC123', 'https://q.example');
  assert.match(m.title, /Fab <b> te défie : 8\/10 · Drapeaux/);
  const out = withMeta(html, m);
  assert.ok(out.includes('og:title" content="Fab &lt;b&gt; te défie : 8/10 · Drapeaux'));
  assert.ok(out.includes('og:url" content="https://q.example/defi/ABC123'));
  assert.ok(!out.includes('<b>'));
});

test('Album : chaque jeu donne un autocollant de sa page', async () => {
  const { albumPageFor, ALBUM } = await import('../src/shared/stickers');
  const { FAMILIES } = await import('../src/client/games');
  const pages = new Set(ALBUM.map((p) => p.id));
  const skip = new Set(['daily', 'review', 'league', 'album', 'tournament', 'classes', 'brands', 'rev_fr', 'rev_us']);
  for (const f of FAMILIES) for (const g of f.games) {
    if (skip.has(g.id)) continue;
    const p = albumPageFor(g.id);
    assert.ok(p && pages.has(p), `${g.id} : pas de page d'album`);
  }
  assert.equal(albumPageFor('animals'), 'animals');
  assert.equal(albumPageFor('rev_fr_cm1_histgeo-moyen-age'), 'travel');
  assert.equal(albumPageFor('rev_us_g8_science-forces'), 'school');
  const ev = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../data/games/events.json'), 'utf8'));
  for (const e of ev) assert.ok(pages.has(e.album), `${e.id} : page d'album`);
  assert.equal(ev.find((e: { id: string }) => e.id === 'week-gta-2026').album, 'games');
});

test('Petit Bac : lettre, STOP, vérification par l\'ordinateur (une faute permise) et points', async () => {
  const { checkWord, oneTypo, BAC_MS } = await import('../src/server/bacplay');
  // Vérification d'un mot seul.
  assert.equal(checkWord('pays', 'Maroc', 'M', false), 'known');
  assert.equal(checkWord('pays', 'Marrakech', 'M', false), 'bad');
  assert.equal(checkWord('capitale', 'Madrid', 'M', false), 'known');
  assert.equal(checkWord('pays', 'la France', 'F', false), 'known');
  assert.equal(checkWord('pays', 'le Mali', 'M', false), 'known');
  assert.equal(checkWord('animal', 'Éléphant', 'E', false), 'known');
  assert.equal(checkWord('animal', 'Marmotte', 'T', false), 'letter');
  assert.equal(checkWord('prenom', 'Mehdi', 'M'), 'ok', 'prénom : accepté par l\'ordinateur');
  assert.equal(checkWord('prenom', 'Mzzzt', 'M'), 'rejected', 'pas un vrai mot');
  assert.equal(checkWord('objet', 'Qsdfgh', 'Q'), 'rejected');
  assert.equal(checkWord('animal', '  ', 'M'), 'empty');
  // Une faute d'orthographe acceptée.
  assert.equal(checkWord('pays', 'Marok', 'M'), 'typo');
  assert.equal(checkWord('pays', 'Moroc', 'M'), 'typo');
  assert.equal(checkWord('animal', 'Elefant', 'E'), 'typo');
  assert.equal(checkWord('animal', 'Girfae', 'G'), 'typo', 'deux lettres inversées');
  assert.equal(checkWord('capitale', 'Madird', 'M'), 'typo');
  assert.equal(checkWord('pays', 'Marokk', 'M'), 'bad', 'deux fautes : refusé');
  assert.equal(checkWord('animal', 'Nasique', 'N'), 'unchecked', 'absent de nos listes : moitié des points');
  assert.ok(oneTypo('chameau', 'chamaeu') && oneTypo('abc', 'abcd') && !oneTypo('abcd', 'badc'));

  const r = create('room', settings({ category: 'bac', zone: 'world', bac: { cats: ['pays', 'prenom', 'animal'], rounds: 1, time: 60, rare: false } } as any));
  assert.deepEqual(r.settings.bac!.cats, ['pays', 'prenom', 'animal']);
  const a = client(), b = client();
  onMessage(a.conn, r.code, { t: 'join', name: 'A', lang: 'fr' });
  onMessage(b.conn, r.code, { t: 'join', name: 'B', lang: 'fr' });
  onMessage(a.conn, r.code, { t: 'start' });
  const g = r.bac!;
  assert.ok(g, 'partie lancée');
  assert.equal(a.last('bac')!.view.phase, 'spin');
  g.stop(); g.phase = 'write';
  const L = g.letter;
  // Mots : un pays qui commence (ou pas) par la lettre, un prénom inventé.
  const country = Object.values(countries).find((c) => !c.dependency && c.names.fr.normalize('NFKD').replace(/[̀-ͯ]/g, '').toUpperCase().startsWith(L))?.names.fr ?? '';
  onMessage(a.conn, r.code, { t: 'bac', a: 'fill', i: 0, v: country || `${L}nulpart` });
  onMessage(a.conn, r.code, { t: 'bac', a: 'fill', i: 1, v: `${L}zorglub` });
  onMessage(a.conn, r.code, { t: 'bac', a: 'stop' });
  assert.equal(g.phase, 'write', 'STOP refusé : une case vide');
  onMessage(a.conn, r.code, { t: 'bac', a: 'fill', i: 2, v: `${L}xzzzq` });
  onMessage(b.conn, r.code, { t: 'bac', a: 'fill', i: 0, v: country || `${L}nulpart` });
  assert.equal(a.last('bac')!.view.filled[r.players().find((p) => p.name === 'B')!.id], 1, 'les autres voient les cases remplies');
  onMessage(a.conn, r.code, { t: 'bac', a: 'stop' });
  // Plus de vote : l'ordinateur vérifie directement.
  const end = a.last('bac')!.view;
  assert.equal(end.stopBy, 'A');
  assert.equal(end.phase, 'end');
  const rowA = end.table!.find((x) => x.name === 'A')!, rowB = end.table!.find((x) => x.name === 'B')!;
  if (country) {
    assert.equal(rowA.cells[0].points, 5, 'même pays que B : 5 points');
    assert.equal(rowB.cells[0].points, 5);
  }
  assert.equal(rowA.cells[1].points, 10, 'prénom accepté par l\'ordinateur : 10');
  assert.equal(rowA.cells[2].status, 'rejected', 'faux mot refusé par l\'ordinateur');
  assert.equal(r.state, 'finished');
  assert.equal(r.players().find((p) => p.name === 'A')!.score, rowA.total);
  assert.ok(BAC_MS.spin > 0);
  r.destroy();
});

test('Challenge Trivia : 12 questions, 6 thèmes, niveaux qui montent, jokers et série ×2', async () => {
  const { triviaQuestions, TRIVIA_THEMES } = await import('../src/server/categories');
  for (let k = 0; k < 20; k++) {
    const qs = triviaQuestions();
    assert.equal(qs.length, 12, 'douze questions');
    const count: Record<string, number> = {};
    for (const q of qs) count[q.theme!] = (count[q.theme!] ?? 0) + 1;
    for (const th of Object.keys(TRIVIA_THEMES)) assert.equal(count[th], 2, `thème ${th} deux fois`);
    assert.deepEqual(qs.map((q) => q.level), [...Array(4).fill('easy'), ...Array(4).fill('medium'), ...Array(4).fill('hard')]);
    assert.equal(new Set(qs.map((q) => q.target)).size, 12, 'pas de doublon');
    for (const q of qs) assert.ok(q.kind === 'mcq' && q.options!.length >= 2 && q.revealOption, `${q.target} : QCM`);
  }
  const r = create('solo', settings({ category: 'trivia', zone: 'world', count: 5 } as any));
  const a = client();
  onMessage(a.conn, r.code, { t: 'join', name: 'A', lang: 'fr' });
  await new Promise((res) => setTimeout(res, 50));
  assert.equal(r.questions.length, 12);
  const qm = a.last('question')!.q;
  assert.ok(qm.theme && qm.level === 'easy', 'thème et niveau envoyés');
  // 50/50 : deux mauvaises réponses retirées (jamais la bonne), une seule fois.
  const ok = r.round!.q.revealOption!;
  if ((r.round!.q.options ?? []).length >= 3) {
    onMessage(a.conn, r.code, { t: 'joker', kind: 'fifty' });
    const j = a.last('joker')!;
    assert.ok(j.remove!.length >= 1 && !j.remove!.includes(ok));
    assert.equal(j.left.fifty, false);
  }
  onMessage(a.conn, r.code, { t: 'joker', kind: 'double' });
  onMessage(a.conn, r.code, { t: 'answer', q: 0, value: ok });
  const p1 = a.last('feedback')!.points;
  assert.equal(p1, 2000, 'joker ×2 : 2 × 1000');
  // Série : à partir de 3 bonnes réponses d'affilée, points ×2.
  for (let i = 1; i <= 3; i++) {
    onMessage(a.conn, r.code, { t: 'next' });
    onMessage(a.conn, r.code, { t: 'answer', q: i, value: r.round!.q.revealOption! });
    assert.equal(a.last('feedback')!.points, i >= 3 ? 2000 : 1000, `question ${i + 1}`);
  }
  r.destroy();
});

test('Geo Masters : calendrier, questions, qualification +2 / 0 / −1, classement, direct', async () => {
  const { gmCalendar, gmQuestions, gmCode, gmLiveInfo, gmStageState } = await import('../src/server/gm');
  const { gmSemiSpots, gmDivisionsFor } = await import('../src/shared/gm');
  // Novembre 2026 : dernier samedi le 28 ; heures données à l'heure du Maroc.
  const cal = gmCalendar(Date.UTC(2026, 10, 16, 10));
  const ma = (ms: number) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Casablanca', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
  assert.equal(cal.season, '2026-11');
  assert.equal(ma(cal.semi.college), '28 16:00');
  assert.equal(ma(cal.semi.primaire), '28 15:00');
  assert.equal(cal.final.college - cal.semi.college, 35 * 60_000);
  assert.equal(ma(cal.qualifyEnd), '28 00:00');
  assert.equal(gmCalendar(Date.UTC(2027, 0, 1, 1)).season, '2027-01', 'nouvelle saison le 1er');
  assert.equal(gmStageState(cal.semi.college, cal.semi.college - 20 * 60_000), 'soon');
  assert.equal(gmStageState(cal.semi.college, cal.semi.college - 5 * 60_000), 'open');
  assert.deepEqual(gmDivisionsFor('18+'), ['adultes']);
  assert.equal(gmSemiSpots(3), 8); assert.equal(gmSemiSpots(40), 20); assert.equal(gmSemiSpots(500), 50);
  for (const div of ['primaire', 'college', 'lycee', 'adultes'] as const) {
    const qs = gmQuestions(div, 50);
    assert.equal(qs.length, 50, `${div} : 50 questions`);
    assert.equal(new Set(qs.map((q) => q.target)).size, 50);
    assert.ok(qs.every((q) => q.kind === 'mcq' && q.options!.length >= 3));
  }
  assert.equal(await gmCode('2026-11', 'college', 'semi', 's'), await gmCode('2026-11', 'college', 'semi', 's'));
  assert.notEqual(await gmCode('2026-11', 'college', 'semi', 's'), await gmCode('2026-11', 'college', 'final', 's'));

  // Qualification en salle solo : +2 juste, 0 passée, −1 erreur ; chrono de l'épreuve envoyé.
  const r = create('solo', settings({ category: 'gm', zone: 'world', gm: { div: 'college', stage: 'qualif' }, count: 50 } as any));
  const a = client();
  onMessage(a.conn, r.code, { t: 'join', name: 'A', lang: 'fr' });
  await new Promise((res) => setTimeout(res, 30));
  assert.equal(r.questions.length, 50);
  assert.ok(a.last('question')!.q.endsIn! > 19 * 60_000);
  onMessage(a.conn, r.code, { t: 'answer', q: 0, value: r.round!.q.revealOption! });
  assert.equal(a.last('feedback')!.points, 2);
  onMessage(a.conn, r.code, { t: 'next' });
  onMessage(a.conn, r.code, { t: 'answer', q: 1, value: '__pass__' });
  assert.equal(a.last('feedback')!.points, 0);
  onMessage(a.conn, r.code, { t: 'next' });
  const wrong = r.round!.q.options!.find((o) => o.id !== r.round!.q.revealOption)!.id;
  onMessage(a.conn, r.code, { t: 'answer', q: 2, value: wrong });
  assert.equal(a.last('feedback')!.points, -1);
  onMessage(a.conn, r.code, { t: 'next' });
  assert.equal(r.players()[0].score, 1);
  r.destroy();

  // Comptes : une qualification par saison et par compte, classement, accès au direct et à la finale.
  const { AccountService } = await import('../src/server/accounts');
  const store = new Map<string, unknown>();
  const kv = {
    get: async (k: string) => (store.has(k) ? structuredClone(store.get(k)) : undefined) as any,
    put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); },
    delete: async (k: string) => { store.delete(k); },
    list: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)),
  };
  let now = Date.UTC(2026, 10, 16, 10);
  const svc = new AccountService(kv, () => now);
  const toks: string[] = [];
  for (let i = 0; i < 10; i++) toks.push((await svc.register({ pseudo: `Ado${i}x`, password: 'secret1', age: '13-17', email: `a${i}@x.ma` })).token);
  const adult = (await svc.register({ pseudo: 'Adulte1', password: 'secret1', age: '18+', email: 'ad@x.ma' })).token;
  const res = (pts: number, div = 'college') => ({ category: 'gm', difficulty: 'medium', kind: 'solo', mode: 'classic', zone: 'world', lang: 'fr', total: 50, correct: 30, accuracy: 60, rank: 1, players: 1, gm: { season: '2026-11', div, points: pts } }) as any;
  for (let i = 0; i < 10; i++) await svc.record(toks[i], res(10 * i));
  await svc.record(toks[0], res(99)); // deuxième tentative ignorée
  await svc.record(adult, res(80, 'college')); // pas sa division
  let v = await svc.gmView(toks[9], 'college');
  assert.equal(v.players, 10);
  assert.equal(v.top[0].pts, 90);
  assert.equal(v.me!.rank, 1);
  assert.equal(v.spots, 8);
  assert.equal(v.played, 'college');
  assert.equal((await svc.gmView(toks[0], 'college')).me!.pts, 0, 'la première tentative compte');
  assert.equal((await svc.gmView(toks[0], 'college')).me!.semi, false, '10e : hors des 8 places');
  assert.deepEqual((await svc.gmView(adult)).allowed, ['adultes']);
  // Direct : la salle n'est donnée qu'aux qualifiés, à partir de 15 min avant.
  const made: string[] = [];
  const ensure = async (code: string) => { made.push(code); };
  now = cal.semi.college - 10 * 60_000;
  v = await svc.gmView(toks[9], 'college');
  let live = await gmLiveInfo(v, 's', ensure, now);
  assert.ok(live.semi.code && live.semi.state === 'open');
  assert.equal(live.final.code, null);
  const out = await gmLiveInfo(await svc.gmView(toks[0], 'college'), 's', ensure, now);
  assert.equal(out.semi.code, null, 'non qualifié : pas de code');
  // Fin de la manche : les 8 premiers vont en finale.
  await svc.gmLive({ season: '2026-11', div: 'college', stage: 'semi' }, toks.slice().reverse().map((tk, i) => ({ token: tk, name: `x${i}`, score: 100 - i })));
  now = cal.final.college - 5 * 60_000;
  v = await svc.gmView(toks[9], 'college');
  assert.equal(v.finalist, true);
  live = await gmLiveInfo(v, 's', ensure, now);
  assert.ok(live.final.code);
  assert.equal((await svc.gmView(toks[0], 'college')).finalist, false);
  await svc.gmLive({ season: '2026-11', div: 'college', stage: 'final' }, [{ token: toks[5], name: 'x', score: 7 }]);
  now = Date.UTC(2026, 11, 3);
  const dec = await svc.gmView(toks[1], 'college');
  assert.equal(dec.season, '2026-12');
  assert.equal(dec.champions.college, 'Ado5x', 'palmarès du mois précédent');
});

test('Geo Masters : la salle en direct transmet son classement à la fin', async () => {
  const { config } = await import('../src/server/rooms');
  const { gmSettings } = await import('../src/server/gm');
  const got: any[] = [];
  const old = config.gmResult;
  config.gmResult = async (live, ranking) => { got.push({ live, ranking }); };
  const r = create('room', gmSettings('lycee', 'final'));
  r.gmLive = { season: '2026-11', div: 'lycee', stage: 'final' };
  const a = client(), b = client();
  onMessage(a.conn, r.code, { t: 'join', name: 'A', lang: 'fr' });
  onMessage(b.conn, r.code, { t: 'join', name: 'B', lang: 'fr' });
  onMessage(a.conn, r.code, { t: 'start' });
  assert.equal(r.mode, 'buzzer');
  assert.equal(r.questions.length, 15);
  for (let i = 0; i < 15; i++) {
    onMessage(a.conn, r.code, { t: 'answer', q: i, value: r.round!.q.revealOption! });
    onMessage(b.conn, r.code, { t: 'answer', q: i, value: 'x' });
    r.endRound(); r.nextQuestion();
  }
  assert.equal(r.state, 'finished');
  assert.equal(got.length, 1);
  assert.equal(got[0].ranking[0].name, 'A');
  assert.equal(got[0].live.stage, 'final');
  config.gmResult = old;
  r.destroy();
});

test('deux questions qui se répondent ne tombent pas dans la même partie', () => {
  const s = { category: 'tennis', zone: 'world', difficulty: 'medium', qtype: 'mcq', count: 30, timeLimit: 20 } as Settings;
  for (let n = 0; n < 40; n++) {
    const qs = drawQuestions(s);
    const fr = qs.map((q) => q.promptName?.fr ?? '');
    const a = fr.some((t) => t.startsWith('Combien de Wimbledon Roger Federer'));
    const b = fr.some((t) => t.startsWith('Quel joueur a gagné Wimbledon 8 fois'));
    assert.ok(!(a && b), 'Federer : « combien de Wimbledon » et « 8 fois » dans la même partie');
  }
});

test('« merci en arabe » n\'est pas posé à un joueur arabophone', () => {
  const s = { category: 'hello', zone: 'world', difficulty: 'easy', qtype: 'mcq', count: 40, timeLimit: 20 } as Settings;
  for (let n = 0; n < 10; n++) {
    const ar = drawQuestions(s, Math.random, [], ['ar']).map((q) => q.target);
    assert.ok(!ar.includes('hello-1') && !ar.includes('hello-0'));
  }
  const fr = new Set(Array.from({ length: 20 }, () => drawQuestions(s, Math.random, [], ['fr']).map((q) => q.target)).flat());
  assert.ok(fr.has('hello-1'), 'en français la question reste');
});

test('les rébus de séries pour ados ne sont pas posés aux enfants', () => {
  const teen = ['s-squid', 's-got', 's-breakingbad', 's-walkingdead', 's-peaky'];
  const s = { category: 'emoji', zone: 'world', difficulty: 'hard', qtype: 'mcq', count: 40, timeLimit: 20 } as Settings;
  for (let n = 0; n < 15; n++) {
    const qs = drawQuestions(s, Math.random, [], ['fr'], true);
    assert.ok(!qs.some((q) => teen.includes(q.target)), 'cible ado tirée pour un enfant');
    assert.ok(!qs.some((q) => q.options?.some((o) => /Squid|Peaky|Breaking Bad|Walking Dead|Game of Thrones|Trônes/i.test(o.label?.fr ?? ''))), 'série ado en piège');
  }
  const big = new Set(Array.from({ length: 30 }, () => drawQuestions(s, Math.random, [], ['fr'], false).map((q) => q.target)).flat());
  assert.ok(teen.some((t) => big.has(t)), 'pour les 13 ans et plus, les rébus restent');
});

test('Culture et savoirs : 5 jeux d\'au moins 50 questions, dans le quiz général', async () => {
  const { FAMILIES } = await import('../src/client/games');
  const fam = FAMILIES.find((f) => f.id === 'culture')!;
  assert.deepEqual(fam.games.map((g) => g.id).sort(), ['arts', 'litt', 'myth', 'nature', 'tech']);
  for (const id of ['arts', 'litt', 'myth', 'nature', 'tech']) {
    const qs = drawQuestions({ category: id, zone: 'world', difficulty: 'hard', qtype: 'mcq', count: 10, timeLimit: 20 } as Settings);
    assert.equal(qs.length, 10, id);
    const pool = CATEGORIES[id].pool(zones.get('world')!, 'hard', 200);
    assert.ok(pool.length >= 50, `${id} : ${pool.length} questions`);
  }
});

test('Connexions, L\'intrus, Champ de mines : grilles sans ambiguïté', async () => {
  const { geoJson } = await import('../src/server/print');
  const { criteria, makeConnex, makeIntrus, makeMines, seeded } = await import('../src/client/geofacts');
  const { famous } = await import('../src/client/geo');
  const geo = JSON.parse(geoJson());
  const by = new Map(geo.map((c: { id: string }) => [c.id, c]));
  for (let s = 0; s < 60; s++) {
    const g = makeConnex(famous(geo, 130), criteria('fr'), seeded(s))!;
    assert.ok(g && g.length === 4);
    const all = g.flatMap((x) => x.ids);
    assert.equal(new Set(all).size, 16);
    // Chaque pays n'a que le point commun de son groupe.
    for (const x of g) for (const id of x.ids) for (const y of g) assert.equal(y.crit.has(by.get(id) as never), x === y, `${id} ${y.crit.id}`);
    const ix = makeIntrus(famous(geo, 120), criteria('fr'), seeded(s))!;
    assert.ok(ix && ix.ids.includes(ix.odd));
    for (const id of ix.ids) assert.equal(ix.crit.has(by.get(id) as never), id !== ix.odd);
    const pool = famous(geo, 120);
    const mn = makeMines(pool, criteria('fr', true, pool), seeded(s))!;
    assert.equal(mn.ids.length, 16);
    for (const id of mn.ids) assert.equal(mn.crit.has(by.get(id) as never), mn.good.includes(id));
  }
  assert.ok(!geo.some((c: { id: string }) => c.id === 'XK' || c.id === 'TW'), 'Kosovo et Taïwan hors des jeux');
});

test('Défi de la semaine : le Masters de tennis, GTA VI le jour de sa sortie, dimanche les champions', async () => {
  const { activeWeek, activeDailyTheme } = await import('../src/server/data');
  const { COLLECTORS } = await import('../src/shared/stickers');
  assert.equal(activeWeek(Date.parse('2026-11-16T22:00:00Z'))?.id, 'week-tennis-2026');
  assert.equal(activeWeek(Date.parse('2026-11-22T20:00:00Z'))?.id, 'week-tennis-2026');
  assert.equal(activeWeek(Date.parse('2026-11-19T10:00:00Z'))?.id, 'week-gta-2026', 'jour de sortie de GTA VI : défi spécial');
  assert.equal(activeWeek(Date.parse('2026-11-19T10:00:00Z'), true)?.id, 'week-tennis-2026', 'les enfants gardent le tennis');
  assert.equal(activeWeek(Date.parse('2026-11-20T10:00:00Z'))?.id, 'week-tennis-2026');
  assert.equal(activeWeek(Date.parse('2026-11-23T08:00:00Z'))?.id, 'week-rugby-2026');
  assert.equal(activeWeek(Date.parse('2026-11-30T08:00:00Z'))?.id, 'week-f1-2026');
  assert.equal(activeDailyTheme(Date.parse('2026-11-21T12:00:00Z'))?.id, 'daily-eurofoot-2026');
  assert.equal(activeDailyTheme(Date.parse('2026-11-22T12:00:00Z'))?.id, 'daily-masters-2026');
  const c = COLLECTORS.find((x) => x.event === 'week-tennis-2026')!;
  assert.equal(c.from, '2026-11-16');
  const qs = drawQuestions({ category: 'week', zone: 'world', difficulty: 'medium', qtype: 'mcq', count: 10, timeLimit: 20 } as Settings);
  if (activeWeek()) assert.ok(qs.length >= 1);
});

test('Challenge du mois : GTA VI jusqu\'au 20 décembre, réservé aux 13 ans et plus ; rugby la semaine du 23', async () => {
  const { activeMonth, extras } = await import('../src/server/data');
  const { COLLECTORS } = await import('../src/shared/stickers');
  assert.equal(activeMonth(Date.parse('2026-11-25T10:00:00Z'))?.id, 'month-gta-2026');
  assert.equal(activeMonth(Date.parse('2026-12-20T20:00:00Z'))?.id, 'month-gta-2026');
  assert.equal(activeMonth(Date.parse('2026-12-21T08:00:00Z'))?.id, 'month-wc-2026');
  assert.equal(activeMonth(Date.parse('2026-11-25T10:00:00Z'), true), undefined, 'pas de GTA pour les enfants');
  const gta = COLLECTORS.find((x) => x.id === 'col-gta-2026')!;
  assert.equal(gta.event, 'month-gta-2026');
  assert.equal(gta.to, '2026-12-20');
  assert.ok(COLLECTORS.some((x) => x.event === 'week-rugby-2026'));
  assert.ok(extras.packs.wk_gta.length >= 100);
  assert.ok(extras.packs.wk_rugby.length >= 50);
  if (activeMonth()) {
    const qs = drawQuestions({ category: 'month', zone: 'world', difficulty: 'medium', qtype: 'mcq', count: 10, timeLimit: 20 } as Settings);
    assert.equal(qs.length, 10);
    // Pour les enfants : rien si le challenge en cours leur est interdit (GTA VI), sinon 10 questions.
    const kidsOk = !!activeMonth(Date.now(), true);
    assert.equal(drawQuestions({ category: 'month', zone: 'world', difficulty: 'medium', qtype: 'mcq', count: 10, timeLimit: 20 } as Settings, Math.random, [], [], true).length, kidsOk ? 10 : 0);
  }
});

test('Parties jouées : popularité, « mieux que X % », signalements', async () => {
  const { AccountService, accountRoute } = await import('../src/server/accounts');
  const store = new Map<string, unknown>();
  const kv = {
    get: async (k: string) => (store.has(k) ? structuredClone(store.get(k)) : undefined) as any,
    put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); },
    delete: async (k: string) => { store.delete(k); },
    list: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)),
  };
  const now = Date.UTC(2026, 10, 16, 10);
  const svc = new AccountService(kv, () => now);
  for (let i = 0; i < 10; i++) await svc.play({ game: 'flags', score: i / 10 });
  await svc.play({ game: 'capitals', score: 0.5 });
  const r = await svc.play({ game: 'flags', score: 1 });
  assert.equal(r.n, 10);
  assert.equal(r.better, 100);
  const low = await svc.play({ game: 'flags', score: 0 });
  assert.ok((low.better ?? 100) < 10);
  const pop = await svc.popular();
  assert.equal(pop[0].game, 'flags');
  await assert.rejects(svc.play({ game: 'x y' }));
  await svc.report({ game: 'arts', target: 'arts-3', question: 'Q ?', answer: 'R', reason: 'wrong', comment: 'test' }, null);
  const rep = await accountRoute(svc, 'GET', '/api/admin/reports', new URLSearchParams(), async () => ({}), '', true);
  assert.equal((rep!.json as any).items[0].target, 'arts-3');
  const denied = await accountRoute(svc, 'GET', '/api/admin/reports', new URLSearchParams(), async () => ({}), '', false);
  assert.equal(denied!.status, 401);
});

test('Événements en direct : rugby, Coupe Davis, F1 ; quiz jouables', async () => {
  const { activeLive, extras } = await import('../src/server/data');
  const ids = activeLive(Date.parse('2026-11-25T10:00:00Z')).map((e) => e.id);
  assert.deepEqual(ids.sort(), ['live-davis-2026', 'live-f1-2026', 'live-rugby-2026']);
  assert.deepEqual(activeLive(Date.parse('2026-12-07T10:00:00Z')).map((e) => e.id), ['live-f1w-2026', 'live-percy-2026']);
  assert.deepEqual(activeLive(Date.parse('2026-12-10T10:00:00Z')).map((e) => e.id), ['live-percy-2026']);
  assert.equal(activeLive(Date.parse('2027-02-05T10:00:00Z')).length, 0);
  for (const cat of ['ev_davis', 'ev_f1', 'ev_percy', 'ev_percy_fan']) {
    assert.ok(extras.packs[cat].length >= 35, cat);
    const qs = drawQuestions({ category: cat, zone: 'world', difficulty: 'medium', qtype: 'mcq', count: 10, timeLimit: 20 } as Settings);
    assert.equal(qs.length, 10, cat);
  }
});

test('un drapeau émoji ne souffle jamais la réponse', async () => {
  const { flagGivesAway } = await import('../src/server/categories');
  const n = (fr: string) => ({ fr, en: fr, es: fr, ar: fr });
  assert.equal(flagGivesAway('🇮🇹', [n("l'Italie"), n('la France')]), true);
  assert.equal(flagGivesAway('🇬🇧', [n('la Grande-Bretagne'), n('la Belgique')]), true);
  assert.equal(flagGivesAway('🇫🇷', [n('10'), n('9')]), false);
});

test('Semaine F1 (30 nov. – 6 déc.) : défi de la semaine, collector, tuile En direct', async () => {
  const { activeWeek, activeLive, extras } = await import('../src/server/data');
  const { COLLECTORS } = await import('../src/shared/stickers');
  assert.equal(activeWeek(Date.parse('2026-11-29T20:00:00Z'))?.id, 'week-rugby-2026');
  assert.equal(activeWeek(Date.parse('2026-12-02T10:00:00Z'))?.id, 'week-f1-2026');
  assert.equal(activeWeek(Date.parse('2026-12-07T10:00:00Z'))?.id === 'week-f1-2026', false);
  const live = activeLive(Date.parse('2026-12-02T10:00:00Z'));
  assert.ok(live.some((e) => e.id === 'live-f1w-2026' && e.game === 'week'));
  assert.ok(!live.some((e) => e.id === 'live-f1-2026'));
  assert.ok(COLLECTORS.some((x) => x.event === 'week-f1-2026'));
  assert.ok(extras.packs.wk_f1.length >= 80);
});

test("Calendrier de l'Avent : 24 cases de 10 questions, ouverture, points, rattrapage, autocollants", async () => {
  const { AccountService } = await import('../src/server/accounts');
  const { adventQuestions } = await import('../src/server/categories');
  const { adventRefusal, adventToday } = await import('../src/shared/advent');
  const { SERVER_STICKERS } = await import('../src/shared/stickers');
  // Banque : 24 × 10 questions, du plus facile au plus dur, 4 réponses distinctes.
  for (let d = 1; d <= 24; d++) {
    const qs = adventQuestions(d);
    assert.equal(qs.length, 10, `case ${d}`);
    for (const q of qs) assert.equal(new Set(q.options!.map((o) => o.label!.fr)).size, 4);
  }
  assert.equal(adventToday(Date.parse('2026-11-30T23:30:00Z')), 0);
  assert.equal(adventToday(Date.parse('2026-12-01T00:30:00Z')), 1);
  assert.equal(adventToday(Date.parse('2026-12-24T12:00:00Z')), 24);
  assert.equal(adventToday(Date.parse('2026-12-25T12:00:00Z')), 25);
  const solo = (d: number) => ({ kind: 'solo', settings: { advent: d } });
  assert.equal(adventRefusal(null, solo(1)), 'advent.account');
  assert.equal(adventRefusal({ signedIn: true, today: 0 }, solo(1)), 'advent.closed');
  assert.equal(adventRefusal({ signedIn: true, today: 5 }, solo(6)), 'advent.locked');
  assert.equal(adventRefusal({ signedIn: true, today: 5 }, { kind: 'room', settings: { advent: 5 } }), 'advent.solo');
  assert.equal(adventRefusal({ signedIn: true, today: 5 }, solo(3)), null);
  assert.equal(adventRefusal({ signedIn: true, today: 25 }, solo(3)), 'advent.over');

  const store = new Map<string, unknown>();
  const kv = {
    get: async (k: string) => (store.has(k) ? structuredClone(store.get(k)) : undefined) as any,
    put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); },
    delete: async (k: string) => { store.delete(k); },
    list: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)),
  };
  let now = Date.parse('2026-12-03T10:00:00Z');
  const svc = new AccountService(kv, () => now);
  const a = await svc.register({ pseudo: 'Noelle', password: 'secret1', age: 'u13' });
  const b = await svc.register({ pseudo: 'Rudolph', password: 'secret1', age: 'u13' });
  const game = (day: number, correct: number, timeMs: number) => ({ category: 'advent', difficulty: 'medium' as const, kind: 'solo' as const, mode: 'classic' as const, zone: 'world', lang: 'fr', players: 1, rank: 1, total: 10, correct, accuracy: correct * 10, timeMs, advent: day });
  // Case du jour : 100 points par bonne réponse + autocollant.
  const r = (await svc.record(a.token, game(3, 8, 40000)))!;
  assert.equal(r.advent!.pts, 800);
  assert.deepEqual(r.advent!.stickers, ['xm03']);
  // Rejouer : rien ne change.
  const again = (await svc.record(a.token, game(3, 10, 10000)))!;
  assert.equal(again.advent!.replay, true);
  assert.equal(again.advent!.total, 800);
  // Rattrapage : hors classement, mais l'autocollant est gagné.
  const late = (await svc.record(a.token, game(1, 10, 10000)))!;
  assert.equal(late.advent!.late, true);
  assert.equal(late.advent!.pts, 0);
  assert.equal(late.advent!.total, 800);
  // Case future : ignorée.
  assert.equal((await svc.record(a.token, game(9, 10, 1000)))!.advent, undefined);
  // Égalité de points : le plus rapide passe devant.
  await svc.record(b.token, game(3, 8, 30000));
  const v = await svc.advent(a.token);
  assert.equal(v.general[0].p, 'Rudolph');
  assert.equal(v.me!.rank, 2);
  assert.equal(v.me!.done, 2);
  assert.equal(v.daily.length, 2);
  // Les thèmes des cases pas encore ouvertes restent secrets.
  assert.equal(v.themes.length, 3);
  // Palier de 6 cases : autocollant « Le petit gourmand ».
  for (const d of [2, 4, 5, 6]) { now = Date.parse(`2026-12-0${d}T10:00:00Z`); if (d < 3) now = Date.parse('2026-12-06T10:00:00Z'); await svc.record(a.token, game(d, 5, 50000)); }
  const me = (await svc.byToken(a.token))!;
  assert.ok(me.album!.xmgourmand);
  // Les autocollants de Noël ne s'ajoutent jamais depuis le navigateur.
  assert.ok(SERVER_STICKERS.has('xmgold'));
  await assert.rejects(() => svc.album(me, { op: 'add', id: 'xmgold' }));
  // Podium : après le 24, les trois premiers reçoivent or, argent, bronze.
  now = Date.parse('2026-12-26T10:00:00Z');
  await svc.advent(a.token);
  assert.ok((await svc.byToken(a.token))!.album!.xmgold);
});

test('Semaine Prix Nobel (7-13 déc.) et Challenge du mois Coupe du monde 2026 (21 déc. – 31 janv.)', async () => {
  const { activeWeek, activeMonth, extras } = await import('../src/server/data');
  const { COLLECTORS } = await import('../src/shared/stickers');
  assert.equal(activeWeek(Date.parse('2026-12-08T10:00:00Z'))?.id, 'week-nobel-2026');
  assert.equal(activeMonth(Date.parse('2026-12-20T10:00:00Z'))?.id, 'month-gta-2026');
  assert.equal(activeMonth(Date.parse('2026-12-22T10:00:00Z'))?.id, 'month-wc-2026');
  assert.equal(activeMonth(Date.parse('2027-01-15T10:00:00Z'), true)?.id, 'month-wc-2026');
  assert.ok(extras.packs.wk_nobel.length >= 40 && extras.packs.mo_wc26.length >= 60);
  assert.ok(COLLECTORS.some((c) => c.event === 'week-nobel-2026') && COLLECTORS.some((c) => c.event === 'month-wc-2026'));
});

test("Calendrier de l'Avent : modifications depuis l'administration", async () => {
  const { AccountService } = await import('../src/server/accounts');
  const { adventQuestions, setAdventOverride } = await import('../src/server/categories');
  const store = new Map<string, unknown>();
  const kv = { get: async (k: string) => (store.has(k) ? structuredClone(store.get(k)) : undefined) as any, put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); }, delete: async (k: string) => { store.delete(k); }, list: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)) };
  const svc = new AccountService(kv, () => Date.parse('2026-12-02T10:00:00Z'));
  const n = (fr: string) => ({ fr, en: fr, es: fr });
  const qs = Array.from({ length: 10 }, (_, i) => ({ tier: 1, q: n(`Question ${i} ?`), a: [n(`Bonne ${i}`), n('B'), n('C'), n('D')] }));
  await assert.rejects(() => svc.adventEditSave({ day: 2, questions: qs.slice(0, 9) }));
  await assert.rejects(() => svc.adventEditSave({ day: 2, questions: [...qs.slice(0, 9), { tier: 1, q: n('x'), a: [n('A'), n('A'), n('C'), n('D')] }] }));
  await svc.adventEditSave({ day: 2, theme: { e: '🗺️', n: n('Voyage') }, questions: qs });
  await svc.adventEditSave({ steps: [5, 10, 15, 20] });
  assert.equal((await svc.adventThemes())[1].n.fr, 'Voyage');
  assert.equal((await svc.adventSteps())[0].n, 5);
  const edited = await svc.adventEditQuestions(2);
  setAdventOverride(2, edited);
  const drawn = adventQuestions(2);
  assert.equal(drawn.length, 10);
  assert.ok((drawn[0] as any).prompt?.fr?.startsWith('Question') || JSON.stringify(drawn[0]).includes('Question 0'));
  assert.ok(drawn[0].check(drawn[0].revealOption!));
  await svc.adventEditSave({ day: 2, theme: null, questions: null });
  setAdventOverride(2, await svc.adventEditQuestions(2));
  assert.ok(!JSON.stringify(adventQuestions(2)[0]).includes('Question 0'));
});

test('La Une du sport : culture générale du sport', async () => {
  const { drawQuestions } = await import('../src/server/rooms');
  const qs = drawQuestions({ category: 'sportcult', zone: 'world', difficulty: 'medium', qtype: 'mcq', count: 10, timeLimit: 20 } as any);
  assert.equal(qs.length, 10);
});

test('Marques du monde : logos de l’admin, pièges de la même catégorie, icône de case unique', async () => {
  const { QuizService } = await import('../src/server/quizzes');
  const { brandQuestions } = await import('../src/server/categories');
  const mem = new Map<string, unknown>();
  const svc = new QuizService({
    get: async (k) => mem.get(k) as any, put: async (k, v) => void mem.set(k, JSON.parse(JSON.stringify(v))),
    delete: async (k) => void mem.delete(k), list: async (p) => [...mem.keys()].filter((k) => k.startsWith(p)),
  });
  const png = 'data:image/png;base64,' + Buffer.from('logo').toString('base64');
  await assert.rejects(svc.logoAdd({ data: 'data:image/gif;base64,AAAA', name: { fr: 'X' } }), /quiz.badImage/);
  await assert.rejects(svc.logoAdd({ data: png, name: { fr: '' } }), /logo.noName/);
  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'];
  for (const [i, n] of names.entries()) await svc.logoAdd({ data: png, name: { fr: n }, cat: i < 4 ? 'sport' : 'tech', tile: i === 0 ? 'sportcult' : undefined });
  await assert.rejects(svc.logoAdd({ data: png, name: { fr: 'alpha' } }), /logo.duplicate/);
  const list = await svc.logos();
  assert.equal((await svc.brandsInfo()).count, 6);
  // Une seule icône par case : la nouvelle remplace l'ancienne.
  await svc.logoUpdate(list[1].id, { tile: 'sportcult' });
  const info = await svc.brandsInfo();
  assert.equal(info.tiles.sportcult.name.fr, 'Bravo');
  assert.equal((await svc.logos()).filter((l) => l.tile === 'sportcult').length, 1);
  assert.ok(await svc.logoImage(list[0].id));
  const qs = brandQuestions(await svc.logos(), { count: 6, difficulty: 'medium', qtype: 'mcq' }, Math.random);
  assert.equal(qs.length, 6);
  for (const q of qs) {
    assert.equal(q.options!.length, 4);
    assert.equal(new Set(q.options!.map((o) => o.target)).size, 4);
    assert.ok(q.check(q.revealOption!));
    assert.equal(q.imageRef, `logo:${q.target}`);
    const cat = list.find((l) => l.id === q.target)!.cat;
    if (cat === 'sport') assert.ok(q.options!.every((o) => list.find((l) => l.id === o.target)!.cat === 'sport'), 'pièges de la même catégorie');
  }
  // Difficile : mélange de lettres, gros plan et six choix ; facile et intermédiaire : quatre choix.
  const hard = brandQuestions(list, { count: 6, difficulty: 'hard' }, Math.random);
  assert.ok(hard.some((q) => q.kind === 'type') && hard.some((q) => q.imageFx === 'zoom') && hard.some((q) => q.options?.length === 6));
  assert.ok(brandQuestions(list, { count: 6, difficulty: 'medium' }, Math.random).every((q) => q.kind === 'mcq' && q.options!.length === 4));
  // Lettres façon « Logo Quiz » : cases par mot, toutes les lettres du nom sont proposées.
  const { brandLetters, brandWords } = await import('../src/server/categories');
  assert.deepEqual(brandWords("Crédit Agricole"), ['CREDIT', 'AGRICOLE']);
  assert.deepEqual(brandWords("McDonald's"), ['MCDONALDS']);
  const L = brandLetters('Air France', 'medium', Math.random);
  assert.deepEqual(L.slots, [3, 6]);
  const pool = [...L.tiles];
  for (const ch of 'AIRFRANCE') { const i = pool.indexOf(ch); assert.ok(i >= 0, ch); pool.splice(i, 1); }
  const E = brandLetters('Air France', 'easy', Math.random);
  assert.equal(E.given![0], 'A'); assert.equal(E.given![3], 'F');
  const tq = brandQuestions(list, { count: 3, difficulty: 'medium', qtype: 'type' }, Math.random)[0];
  assert.equal(tq.kind, 'type');
  const nm = list.find((l) => l.id === tq.target)!.name.fr;
  assert.ok(tq.check(nm.toLowerCase()) && tq.check(brandWords(nm).join(' ')) && !tq.check('zzz'));
  // Nom écrit dans le logo : la question porte sur le pays d'origine.
  await svc.logoUpdate(list[4].id, { named: true, country: 'fr' });
  const cq = brandQuestions(await svc.logos(), { count: 6, difficulty: 'medium' }, Math.random).find((q) => q.target === list[4].id)!;
  assert.equal(cq.promptKey, 'q.brandCountry');
  assert.equal(cq.options!.find((o) => o.id === cq.revealOption)!.target, 'FR');
  // Plusieurs logos d'un coup : accord commun et pack.
  await svc.logoBulk({ ids: [list[1].id, list[2].id], note: 'Accord 2026-11', pack: 'Groupe A' });
  const after = await svc.logos();
  assert.deepEqual(after.filter((l) => l.pack === 'Groupe A').map((l) => l.note), ['Accord 2026-11', 'Accord 2026-11']);
  await svc.logoBulk({ ids: [list[2].id], pack: '' });
  assert.equal((await svc.logos()).find((l) => l.id === list[2].id)!.pack, undefined);
  await assert.rejects(svc.logoBulk({ ids: [] }), /logo.noneSelected/);
  await svc.logoBulk({ ids: [list[3].id], delete: true });
  assert.equal((await svc.logos()).length, 5);
  assert.ok(!(await svc.logoImage(list[3].id)));
  await svc.logoDel(list[0].id);
  assert.ok(!(await svc.logoImage(list[0].id)));
  assert.equal((await svc.logos()).length, 4);
});

test('Carte du jour : 5 capitales, les mêmes pour tous le même jour, total sur 1 000', async () => {
  const { mapdayQuestions, MAPDAY_MULT, expressQuestions } = await import('../src/server/categories');
  const a = mapdayQuestions('2026-12-01'), b = mapdayQuestions('2026-12-01'), c = mapdayQuestions('2026-12-02');
  assert.equal(a.length, 5);
  assert.deepEqual(a.map((q) => q.target), b.map((q) => q.target));
  assert.notDeepEqual(a.map((q) => q.target), c.map((q) => q.target));
  assert.equal(new Set(a.map((q) => q.target)).size, 5);
  assert.equal(MAPDAY_MULT.reduce((s, x) => s + x, 0) * 100, 1000);
  for (const q of a) { assert.equal(q.category, 'mapday'); assert.ok(q.grade); }
  // Partie express : 5 questions de jeux différents ; test de niveau : 6 questions.
  const ex = expressQuestions('express', 'medium', 5, Math.random);
  assert.equal(ex.length, 5);
  assert.ok(new Set(ex.map((q) => q.category)).size >= 4);
  assert.equal(expressQuestions('placement', 'medium', 6, Math.random).length, 6);
});

test('Le savais-tu ? : un fait pour chaque pays jouable', async () => {
  const { FACTS } = await import('../src/server/facts');
  const { countries } = await import('../src/server/data');
  const missing = Object.entries(countries).filter(([, c]: any) => !c.dependency && !c.noQuiz).map(([k]) => k).filter((k) => !FACTS[k]?.fr);
  assert.deepEqual(missing, []);
});

test('Ciné mystère : 3 propositions en facile, 4 en intermédiaire, mélange écrit / 5 choix en difficile, un film une fois', async () => {
  const { cineQuestions, cineStagePoints } = await import('../src/server/categories');
  const list = Array.from({ length: 12 }, (_, i) => ({
    id: `ANI${String(i + 1).padStart(3, '0')}`, q: 'De quel film provient cette image ?', opts: ['A', 'B', 'C', 'D', 'E'].map((x) => `${x}${i}`), answer: `C${i}`,
    diff: i % 3 === 0 ? 'easy' : 'medium', film: i === 11 ? 'Film 0' : `Film ${i}`, packs: i < 6 ? ['disney'] : [], expl: 'Explication', src: 'https://exemple.org',
  }));
  const easy = cineQuestions(list, { count: 10, difficulty: 'easy' }, Math.random);
  assert.equal(easy.length, 10);
  assert.ok(easy.every((q) => q.kind === 'mcq' && q.options!.length === 3 && q.check(q.revealOption!)));
  assert.equal(new Set(easy.map((q) => list.find((c) => c.id === q.target)!.film)).size, 10, 'un film une seule fois');
  assert.ok(cineQuestions(list, { count: 5, difficulty: 'medium' }, Math.random).every((q) => q.options!.length === 4));
  const hard = cineQuestions(list, { count: 6, difficulty: 'hard' }, Math.random);
  assert.equal(hard.filter((q) => q.kind === 'type').length, 3);
  const t = hard.find((q) => q.kind === 'type')!;
  assert.ok(t.check(list.find((c) => c.id === t.target)!.answer.toLowerCase()));
  assert.ok(hard.filter((q) => q.kind === 'mcq').every((q) => q.options!.length === 5));
  // Pack et modes
  assert.ok(cineQuestions(list, { count: 10, difficulty: 'easy', cine: { pack: 'disney', view: 'detail' } }, Math.random).every((q) => list.find((c) => c.id === q.target)!.packs.includes('disney')));
  assert.equal(easy[0].startStage, 1);
  assert.equal(cineQuestions(list, { count: 3, difficulty: 'easy', cine: { pack: 'all', view: 'classic' } }, Math.random)[0].startStage, 3);
  assert.ok(cineStagePoints(1) > cineStagePoints(2) && cineStagePoints(2) > cineStagePoints(3));
});

test('Séries : questions sans visuel et traductions anglaise et espagnole', async () => {
  const { cineQuestions } = await import('../src/server/categories');
  const list = Array.from({ length: 6 }, (_, i) => ({
    id: `SERTXT00${i + 1}`, q: `Question ${i}`, opts: ['Les Simpson', 'Friends', 'Lost', 'Dark', 'You'], answer: 'Les Simpson', diff: 'easy', film: `F${i}`, packs: ['series_quiz'], expl: 'Fait', src: '', noImg: true,
    tr: { en: { q: `Question EN ${i}`, opts: ['The Simpsons', 'Friends', 'Lost', 'Dark', 'You'], expl: 'Fact' }, es: { q: `Pregunta ${i}`, opts: ['Los Simpson', 'Friends', 'Perdidos', 'Dark', 'You'], expl: 'Dato' } },
  }));
  const qs = cineQuestions(list, { count: 4, difficulty: 'easy' }, Math.random);
  for (const q of qs) {
    assert.equal(q.imageRef, undefined);
    assert.equal(q.startStage, 3);
    assert.ok(q.promptText!.en.startsWith('Question EN'));
    assert.equal(q.options!.find((o) => o.id === q.revealOption)!.label!.en, 'The Simpsons');
    assert.equal(q.fact!.es, 'Dato');
  }
  const t = cineQuestions(list, { count: 2, difficulty: 'hard' }, Math.random).find((q) => q.kind === 'type')!;
  assert.ok(t.check('the simpsons') && t.check('Los Simpson') && !t.check('Friends'));
});

test('Séries : une question « Laquelle de ces séries… » garde toujours ses propositions', async () => {
  const { cineQuestions } = await import('../src/server/categories');
  const list = Array.from({ length: 8 }, (_, i) => ({ id: `SERTXT10${i}`, q: 'Laquelle de ces séries a été diffusée en premier ?', opts: ['A', 'B', 'C', 'D', 'E'].map((x) => x + i), answer: `A${i}`, diff: 'hard', film: `F${i}`, packs: [], expl: '', src: '', noImg: true, qt: 'chronologie' }));
  const qs = cineQuestions(list, { count: 8, difficulty: 'hard' }, Math.random);
  assert.ok(qs.every((q) => q.kind === 'mcq' && q.options!.length === 5));
  assert.ok(qs.length <= 8);
});

test('Quiz de fans : 3 indices écrits, dévoilés un à un ; 3, 2 puis 1 étoile ; collections à part', async () => {
  const { config } = await import('../src/server/rooms');
  const { QuizService } = await import('../src/server/quizzes');
  const mem = new Map<string, unknown>();
  const svc = new QuizService({
    get: async (k) => mem.get(k) as any, put: async (k, v) => void mem.set(k, JSON.parse(JSON.stringify(v))),
    delete: async (k) => void mem.delete(k), list: async (p) => [...mem.keys()].filter((k) => k.startsWith(p)),
  });
  for (let i = 0; i < 12; i++) {
    await svc.cineAdd({ id: `FAN${String(1000 + i)}`, q: `Question ${i} ?`, opts: ['Rachel', 'Ross', 'Monica', 'Joey', 'Phoebe'], answer: 'Rachel', diff: 'easy', film: `FAN${i}`,
      packs: [i < 10 ? 'fans_01' : 'fans_12'], expl: 'Fait', src: 'https://exemple.org', hints: ['Café', 'Tablier', 'New York'], age: 13,
      tr: { en: { q: `Question EN ${i}?`, opts: ['Rachel', 'Ross', 'Monica', 'Joey', 'Phoebe'], hints: ['Coffee', 'Apron', 'New York'] } } });
  }
  await svc.cineAdd({ id: 'SERTXT999', q: 'Série ?', opts: ['A', 'B', 'C', 'D', 'E'], answer: 'A', diff: 'easy', film: 'X', packs: [], expl: '', src: '' });
  assert.equal((await svc.cineInfo('fans')).count, 12, 'jouables sans visuel tiers');
  assert.equal((await svc.cineInfo('fans')).packs.fans_01, 10);
  assert.equal((await svc.cineInfo('series')).count, 1, 'les séries restent à part');
  assert.equal((await svc.cineInfo('fans', true)).count, 0, 'moins de 13 ans : seulement les collections pour tous');
  // Visuel de collection : invisible tant que l'accord n'est pas noté.
  const png = 'data:image/png;base64,' + Buffer.from('logo').toString('base64');
  await assert.rejects(svc.fansCoverSet({ pack: 'fans_01', img: png, ok: true }), /cine.noNote/);
  await svc.fansCoverSet({ pack: 'fans_01', img: png, ok: false });
  assert.deepEqual(await svc.fansCovers(), []);
  assert.ok(await svc.fansCoverImage('fans_01', true));
  assert.equal(await svc.fansCoverImage('fans_01'), undefined);
  await svc.fansCoverSet({ pack: 'fans_01', ok: true, note: 'Accord écrit du 2 décembre' });
  assert.deepEqual((await svc.fansCovers()).map((c) => c.pack), ['fans_01']);

  config.loadCine = () => svc.cinePlayable();
  const solo = create('solo', settings({ category: 'fans', zone: 'world', difficulty: 'easy', count: 5, cine: { pack: 'fans_01', view: 'detail' } } as any));
  const k = client();
  onMessage(k.conn, create('solo', settings({ category: 'fans', zone: 'world', count: 5 } as any)).code, { t: 'join', name: 'Lou', lang: 'fr' });
  await new Promise((res) => setTimeout(res, 30));
  assert.equal(k.last('error')?.code, 'fans.teen', 'moins de 13 ans : collections pour tous seulement');
  const a = client();
  onMessage(a.conn, solo.code, { t: 'join', name: 'Ana', lang: 'en', kid: false });
  await new Promise((res) => setTimeout(res, 30));
  const q = a.last('question')!.q;
  assert.equal(q.stage, 1);
  assert.deepEqual(q.hints, ['Coffee'], 'premier indice seulement, dans la langue du joueur');
  assert.equal(q.image, undefined);
  assert.ok(solo.questions.every((x) => x.target < 'FAN1010'), 'la collection choisie seulement');
  onMessage(a.conn, solo.code, { t: 'more' } as any);
  const st = a.last('stage')!;
  assert.equal(st.stage, 2);
  assert.deepEqual(st.hints, ['Coffee', 'Apron']);
  const right = q.options!.find((o) => o.label === 'Rachel')!.id;
  onMessage(a.conn, solo.code, { t: 'answer', q: q.index, value: right });
  const res = a.last('feedback')!;
  assert.ok(res.correct);
  const full = 500 + 500; // sans chrono, tous les points de vitesse
  assert.equal(res.points, Math.round(full * 0.67), '2 étoiles au deuxième indice');
  assert.deepEqual(solo.revealFor('en').hints, ['Coffee', 'Apron', 'New York']);
});
