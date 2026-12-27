// Protection de l'espace admin contre les essais de mot de passe en rafale.
// Compté par appareil (adresse IP) : après `max` mauvais mots de passe en `windowMs`,
// cet appareil est bloqué `blockMs`, même s'il finit par donner le bon mot de passe.

export class FailGuard {
  private seen = new Map<string, { n: number; first: number; until: number }>();
  constructor(private max = 10, private windowMs = 15 * 60_000, private blockMs = 30 * 60_000, private now = () => Date.now()) {}

  /** Enregistre une tentative ; renvoie true si l'appareil est (désormais) bloqué. */
  check(key: string, ok: boolean): boolean {
    const t = this.now();
    let e = this.seen.get(key);
    if (e && e.until <= t && t - e.first > this.windowMs) { this.seen.delete(key); e = undefined; }
    if (e && e.until > t) return true;
    if (ok) return false;
    if (!e) { e = { n: 0, first: t, until: 0 }; this.seen.set(key, e); }
    e.n++;
    if (e.n >= this.max) { e.until = t + this.blockMs; e.n = 0; e.first = t; }
    if (this.seen.size > 5000) for (const [k, v] of this.seen) if (v.until <= t && t - v.first > this.windowMs) this.seen.delete(k);
    return false;
  }
}

/** Chemins qui demandent le mot de passe admin. */
export const isAdminPath = (p: string) => p.startsWith('/api/admin') || p === '/api/advent-preview';
