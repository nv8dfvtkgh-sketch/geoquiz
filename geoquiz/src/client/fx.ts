// Petites animations d'interface : éclats d'étoiles sur une bonne réponse, etc.
// Rien ne se joue si l'appareil demande moins d'animations.

export const calm = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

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
