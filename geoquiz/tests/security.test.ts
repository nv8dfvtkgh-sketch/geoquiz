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
