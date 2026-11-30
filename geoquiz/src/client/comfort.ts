// Confort de lecture et de jeu : taille du texte, police lisible, contraste, animations, ✓/✗, temps adapté.
// Gardé sur l'appareil, et dans le compte quand le joueur est connecté (voir Settings).
export interface Comfort { text: 0 | 1 | 2; legible: boolean; contrast: boolean; calm: boolean; marks: boolean; pace: 1 | 1.5 | 2 }
export const COMFORT_DEFAULT: Comfort = { text: 0, legible: false, contrast: false, calm: false, marks: true, pace: 1 };
const KEY = 'gq.comfort';

export function loadComfort(): Comfort {
  try { return { ...COMFORT_DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...COMFORT_DEFAULT }; }
}
export function saveComfort(c: Comfort) {
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* stockage indisponible */ }
  applyComfort(c);
  window.dispatchEvent(new CustomEvent('gq:comfort', { detail: c }));
}
let fontAsked = false;
export function applyComfort(c = loadComfort()) {
  const r = document.documentElement;
  r.dataset.text = String(c.text);
  r.toggleAttribute('data-legible', c.legible);
  r.toggleAttribute('data-contrast', c.contrast);
  r.toggleAttribute('data-calm', c.calm);
  r.toggleAttribute('data-marks', c.marks);
  // Police Atkinson Hyperlegible : chargée seulement si on la demande.
  if (c.legible && !fontAsked) {
    fontAsked = true;
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&display=swap';
    document.head.appendChild(l);
  }
}
/** Moins d'animations : réglage du téléphone ou réglage Quizellige. */
export const calmPref = () => loadComfort().calm;
export const pacePref = () => loadComfort().pace;
