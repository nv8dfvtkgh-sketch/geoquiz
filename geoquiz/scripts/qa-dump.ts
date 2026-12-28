// Audit : construit toutes les questions de toutes les catégories et les écrit en JSONL (une par ligne).
import fs from 'node:fs';
import path from 'node:path';
import { CATEGORIES } from '../src/server/categories';
import { zones, initData, EXTRA_FILES } from '../src/server/data';

const BUILD = path.join(__dirname, '../data/build');
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(BUILD, f), 'utf8'));
initData(read('world.json'), read('countries.json'), (iso) => (fs.existsSync(path.join(BUILD, `regions/${iso}.json`)) ? read(`regions/${iso}.json`) : null), Object.fromEntries(EXTRA_FILES.map((k) => [k, read(`${k}.json`)])));
const loc: Record<string, Record<string, string>> = Object.fromEntries(['fr', 'en', 'es'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(__dirname, `../src/client/locales/${l}.json`), 'utf8'))]));
const fmt = (l: string, key: string, p: Record<string, string>) => (loc[l][key] ?? key).replace(/\{(\w+)\}/g, (_, k) => p[k] ?? `{${k}}`);
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const out = fs.createWriteStream(process.argv[2]);
const world = zones.get('world')!;
const skip = new Set(process.argv.slice(3));
let n = 0;
for (const [id, cat] of Object.entries(CATEGORIES)) {
  if (skip.has(id)) continue;
  const seen = new Set<string>();
  for (const diff of ['easy', 'medium', 'hard'] as const) {
    let targets: string[] = [];
    try { targets = cat.pool(world, diff, 10); } catch (e) { out.write(JSON.stringify({ cat: id, diff, error: String(e) }) + '\n'); continue; }
    for (const t of targets) {
      if (seen.has(t)) continue; seen.add(t);
      const kind = cat.qtypes.includes('mcq') ? 'mcq' : cat.qtypes[0];
      let q;
      try { q = cat.make(t, kind as any, world, rnd); } catch (e) { out.write(JSON.stringify({ cat: id, diff, target: t, error: String(e) }) + '\n'); continue; }
      const row: any = { cat: id, diff, target: t, kind: q.kind, emoji: q.emoji, flag: q.flagIso, aid: q.aidIso, sign: q.sign };
      for (const l of ['fr', 'en', 'es']) {
        const p: Record<string, string> = { ...(q.extraParams ?? {}) };
        if (q.promptName) p.name = (q.promptName as any)[l] ?? (q.promptName as any).fr;
        if (q.promptText) p.text = (q.promptText as any)[l] ?? (q.promptText as any).fr;
        const base = fmt(l, q.promptKey, p);
        const usesName = (loc[l][q.promptKey] ?? '').includes('{name}') || (loc[l][q.promptKey] ?? '').includes('{text}');
        row[`q_${l}`] = usesName ? base : [base, p.name, p.text].filter(Boolean).join(' ');
        row[`a_${l}`] = (q.answer as any)?.[l] ?? (q.answer as any)?.fr;
        if (q.options) row[`o_${l}`] = q.options.map((o: any) => o.label?.[l] ?? o.label?.fr ?? o.flagIso ?? o.target);
        if (q.hintStages) row[`h_${l}`] = q.hintStages.map((h: any) => h[l] ?? h.fr);
      }
      if (q.options) row.correct = q.options.findIndex((o: any) => o.target === q.target || (o.label && q.answer && o.label.fr === (q.answer as any).fr) || o.id === (q as any).revealOption);
      row.promptKey = q.promptKey;
      out.write(JSON.stringify(row) + '\n'); n++;
    }
  }
}
out.end(() => console.log('questions', n));
