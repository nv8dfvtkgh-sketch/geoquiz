// Marques du monde : nombre de logos et logos utilisés comme icône de case (accords de marque).
import { useEffect, useState } from 'react';

export interface BrandsInfo { count: number; cats: Record<string, number>; tiles: Record<string, { id: string; name: { fr: string; en: string; es: string } }> }
let cache: Promise<BrandsInfo> | null = null;
export function loadBrands(fresh = false): Promise<BrandsInfo> {
  if (!cache || fresh) cache = fetch('/api/brands').then((r) => r.json()).catch(() => ({ count: 0, cats: {}, tiles: {} }));
  return cache;
}
export function useBrands(): BrandsInfo | null {
  const [b, setB] = useState<BrandsInfo | null>(null);
  useEffect(() => { loadBrands().then(setB); }, []);
  return b;
}

/** Ciné mystère : nombre de questions jouables (images avec accord). Le jeu n'apparaît qu'à partir de 5. */
let cineCache: Promise<number> | null = null;
/** Moins de 13 ans (ou âge pas donné) : Séries limitées au pack Pour toute la famille. */
export const kidAge = () => { try { const a = localStorage.getItem('gq.age'); return a !== '13-17' && a !== '18+'; } catch { return true; } };
const seriesCacheBox: Record<string, Promise<number> | undefined> = {};
export function useCineCount(domain: 'cine' | 'series' | 'fans' = 'cine'): number | null {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (domain !== 'cine') {
      seriesCacheBox[domain] ??= fetch(`/api/cine?d=${domain}${kidAge() ? '&kids=1' : ''}`).then((r) => r.json()).then((j) => j.count ?? 0).catch(() => 0);
      seriesCacheBox[domain]!.then(setN);
      return;
    }
    cineCache ??= fetch('/api/cine').then((r) => r.json()).then((j) => j.count ?? 0).catch(() => 0);
    cineCache.then(setN);
  }, []);
  return n;
}
