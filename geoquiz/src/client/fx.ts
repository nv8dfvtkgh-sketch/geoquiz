import { calmPref } from './comfort';
// Petites animations d'interface : éclats d'étoiles sur une bonne réponse, etc.
// Rien ne se joue si l'appareil demande moins d'animations.

export const calm = () => { try { return calmPref() || matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

/** Étoiles qui jaillissent du centre d'un élément puis s'effacent. */
export function burst(el: Element | null | undefined, chars = ['✨', '⭐', '🎉', '💫'], count = 14) {
  if (!el || calm()) return;
  const r = el.getBoundingClientRect();
  for (let i = 0; i < count; i++) {
    const e = document.createElement('span');
    e.className = 'fx-burst';
    e.setAttribute('aria-hidden', 'true');
    e.textContent = chars[i % chars.length];
    const a = Math.random() * Math.PI * 2, d = 70 + Math.random() * 90;
    e.style.left = `${r.left + r.width / 2}px`;
    e.style.top = `${r.top + r.height / 2}px`;
    e.style.setProperty('--x', `${Math.cos(a) * d}px`);
    e.style.setProperty('--y', `${Math.sin(a) * d}px`);
    e.style.setProperty('--r', `${Math.random() * 360}deg`);
    document.body.appendChild(e);
    setTimeout(() => e.remove(), 1200);
  }
}

/** Petit texte (« +100 points ») qui s'envole au-dessus d'un élément. */
export function floatText(el: Element | null | undefined, text: string) {
  if (!el || calm()) return;
  const r = el.getBoundingClientRect();
  const e = document.createElement('span');
  e.className = 'fx-float';
  e.setAttribute('aria-hidden', 'true');
  e.textContent = text;
  e.style.left = `${r.left + r.width / 2}px`;
  e.style.top = `${r.top - 6}px`;
  document.body.appendChild(e);
  setTimeout(() => e.remove(), 1300);
}

/** Onde au toucher sur les tuiles, cartes et boutons (installée une fois au démarrage). */
let rippleOn = false;
export function installRipple() {
  if (rippleOn || typeof document === 'undefined') return;
  rippleOn = true;
  document.addEventListener('pointerdown', (ev) => {
    if (calm()) return;
    const t = (ev.target as Element | null)?.closest?.('.tile, .ch-card, .lv-chip, .lv-card, .event-card, .continue-card');
    if (!t) return;
    const r = document.createElement('span');
    r.className = 'fx-ripple';
    r.setAttribute('aria-hidden', 'true');
    r.style.left = `${ev.clientX}px`;
    r.style.top = `${ev.clientY}px`;
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 600);
  }, { capture: true, passive: true });
}
