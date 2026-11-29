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
