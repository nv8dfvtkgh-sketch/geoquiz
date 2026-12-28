// Tests de sécurité : en-têtes, protection de l'espace admin, verrouillage des connexions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FailGuard, isAdminPath } from '../src/server/guard';
import { SECURITY_HEADERS } from '../src/server/headers';
import { headersFile } from '../scripts/headers-file';

test('public/_headers reprend les en-têtes de src/server/headers.ts', () => {
  const file = fs.readFileSync(path.join(__dirname, '../public/_headers'), 'utf8');
  assert.equal(file, headersFile(), 'relancer : npx tsx scripts/headers-file.ts');
  assert.match(SECURITY_HEADERS['Content-Security-Policy'], /frame-ancestors 'none'/);
  assert.ok(!/googleapis|gstatic/.test(SECURITY_HEADERS['Content-Security-Policy']), 'polices hébergées sur le site');
});

test('Admin : 10 mauvais mots de passe bloquent l’appareil 30 minutes, pas les autres', () => {
  let now = 0;
  const g = new FailGuard(10, 15 * 60_000, 30 * 60_000, () => now);
  for (let i = 0; i < 9; i++) assert.equal(g.check('1.1.1.1', false), false);
  assert.equal(g.check('1.1.1.1', false), false); // 10e échec : blocage posé
  assert.equal(g.check('1.1.1.1', true), true, 'même le bon mot de passe est refusé pendant le blocage');
  assert.equal(g.check('2.2.2.2', true), false, 'un autre appareil passe');
  now += 31 * 60_000;
  assert.equal(g.check('1.1.1.1', true), false, 'débloqué après 30 minutes');
  assert.ok(isAdminPath('/api/admin/users') && isAdminPath('/api/advent-preview') && !isAdminPath('/api/account'));
});

test('Connexion : un tiers ne peut plus verrouiller le compte d’un autre joueur', async () => {
  const { AccountService } = await import('../src/server/accounts');
  const store = new Map<string, unknown>();
  const kv = {
    get: async (k: string) => (store.has(k) ? structuredClone(store.get(k)) : undefined) as any,
    put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); },
    delete: async (k: string) => { store.delete(k); },
    list: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)),
  };
  let now = Date.UTC(2026, 11, 27, 10);
  const svc = new AccountService(kv, () => now);
  await svc.register({ pseudo: 'Yasmine', password: 'secret1', age: '18+', email: 'y@x.ma' });
  const err = async (f: () => Promise<unknown>) => { try { await f(); return ''; } catch (e) { return (e as Error).message; } };
  for (let i = 0; i < 10; i++) assert.equal(await err(() => svc.login({ pseudo: 'Yasmine', password: 'faux' }, '6.6.6.6')), 'account.wrong');
  assert.equal(await err(() => svc.login({ pseudo: 'Yasmine', password: 'secret1' }, '6.6.6.6')), 'account.locked', 'l’appareil qui insiste est bloqué');
  assert.equal(await err(() => svc.login({ pseudo: 'Yasmine', password: 'secret1' }, '7.7.7.7')), '', 'Yasmine se connecte depuis son téléphone');
  now += 11 * 60_000;
  assert.equal(await err(() => svc.login({ pseudo: 'Yasmine', password: 'secret1' }, '6.6.6.6')), '', 'débloqué après 10 minutes');
  // 30 échecs tous pseudos confondus depuis un même appareil : 30 minutes d'attente.
  for (let i = 0; i < 30; i++) await err(() => svc.login({ pseudo: `Inconnu${i}`, password: 'x' }, '8.8.8.8'));
  assert.equal(await err(() => svc.login({ pseudo: 'Yasmine', password: 'secret1' }, '8.8.8.8')), 'account.locked');
});

test('Collectors : donnés par le serveur, seulement pour le bon défi et pendant sa période', async () => {
  const { AccountService } = await import('../src/server/accounts');
  const store = new Map<string, unknown>();
  const kv = {
    get: async (k: string) => (store.has(k) ? structuredClone(store.get(k)) : undefined) as any,
    put: async (k: string, v: unknown) => { store.set(k, structuredClone(v)); },
    delete: async (k: string) => { store.delete(k); },
    list: async (p: string) => [...store.keys()].filter((k) => k.startsWith(p)),
  };
  let now = Date.UTC(2026, 11, 28, 12); // 28 décembre : challenge du mois Coupe du monde
  const svc = new AccountService(kv, () => now);
  const { token } = await svc.register({ pseudo: 'Ilyas', password: 'secret1', age: '18+', email: 'i@x.ma' });
  const base = { difficulty: 'easy', kind: 'solo', mode: 'classic', zone: 'world', lang: 'fr', accuracy: 50, rank: 1, players: 1 } as const;
  const album = async () => (await svc.album(await (svc as any).byToken(token), { op: 'get' })).album ?? {};
  // Le navigateur ne peut pas s'ajouter un collector.
  const acc = await (svc as any).byToken(token);
  await assert.rejects(() => svc.album(acc, { op: 'add', id: 'col-wc-2026' }));
  await svc.album(acc, { op: 'merge', s: { 'col-wc-2026': 1 } });
  assert.equal((await album())['col-wc-2026'], undefined, 'pas de collector par fusion d’album');
  // Moins de la moitié juste : rien.
  let r = await svc.record(token, { ...base, category: 'month', event: 'month-wc-2026', total: 10, correct: 4 });
  assert.equal(r?.collector, undefined);
  // Un autre questionnaire (version enfants, autre défi) : pas ce collector.
  r = await svc.record(token, { ...base, category: 'month', event: 'week-nobel-2026', total: 10, correct: 9 });
  assert.equal(r?.collector, undefined);
  // Le bon défi, au moins la moitié juste, pendant la période : le collector Mondial.
  r = await svc.record(token, { ...base, category: 'month', event: 'month-wc-2026', total: 10, correct: 5 });
  assert.equal(r?.collector, 'col-wc-2026');
  assert.equal((await album())['col-wc-2026'], 1);
  // Une seule fois.
  r = await svc.record(token, { ...base, category: 'month', event: 'month-wc-2026', total: 10, correct: 10 });
  assert.equal(r?.collector, undefined);
  // Après la période : plus de collector Nobel possible.
  r = await svc.record(token, { ...base, category: 'week', event: 'week-nobel-2026', total: 10, correct: 10 });
  assert.equal(r?.collector, undefined);
  now = Date.UTC(2026, 11, 10, 12);
  r = await svc.record(token, { ...base, category: 'week', event: 'week-nobel-2026', total: 10, correct: 10 });
  assert.equal(r?.collector, 'col-nobel-2026');
});
