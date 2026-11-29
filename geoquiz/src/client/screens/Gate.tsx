// Mode invité : fenêtre « Crée ton compte », liste des avantages, petit cadenas.
import { useEffect, useState } from 'react';
import { useApp } from '../state';
import { loadPending, type LockReason } from '../guest';

const PERKS = ['stickers', 'challenges', 'ranking', 'progress', 'badges', 'special', 'duel', 'create', 'profile', 'sync'] as const;
const PERK_ICON: Record<string, string> = { stickers: '🗂️', challenges: '📅', ranking: '🏆', progress: '📈', badges: '🏅', special: '🔥', duel: '⚔️', create: '✏️', profile: '🎨', sync: '📱' };

/** Ce qu'apporte un compte (page de connexion, fenêtre de blocage). */
export function GuestPerks({ compact = false }: { compact?: boolean }) {
  const { t } = useApp();
  return (
    <ul className={`perks ${compact ? 'compact' : ''}`}>
      {PERKS.map((p) => <li key={p}><span aria-hidden="true">{PERK_ICON[p]}</span>{t(`perk.${p}`)}</li>)}
    </ul>
  );
}

/** Petit cadenas posé sur une tuile ou un bouton réservé aux comptes. */
export const Lock = ({ title }: { title?: string }) => <span className="lock-badge" aria-label={title} title={title}>🔒</span>;

/** Fenêtre ouverte quand un invité touche une fonction réservée. */
export function LockSheet() {
  const { t, go } = useApp();
  const [reason, setReason] = useState<LockReason | null>(null);
  useEffect(() => {
    const on = (e: Event) => setReason((e as CustomEvent).detail?.reason ?? 'progress');
    window.addEventListener('gq:needAccount', on);
    return () => window.removeEventListener('gq:needAccount', on);
  }, []);
  useEffect(() => {
    if (!reason) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setReason(null); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [reason]);
  if (!reason) return null;
  const pending = loadPending().length;
  const open = () => { setReason(null); go('signin'); window.scrollTo(0, 0); };
  return (
    <div className="lock-backdrop" onClick={() => setReason(null)}>
      <div className="lock-sheet" role="dialog" aria-modal="true" aria-labelledby="lock-title" onClick={(e) => e.stopPropagation()}>
        <div className="lock-icon" aria-hidden="true">🔒</div>
        <h2 id="lock-title">{t(`lock.${reason}.title`)}</h2>
        <p>{t(`lock.${reason}.text`)}</p>
        {pending > 0 && <p className="lock-pending">🗂️ {t('lock.pending', { n: pending })}</p>}
        <div className="lock-actions">
          <button type="button" className="btn primary wide" onClick={open}>{t('account.create')}</button>
          <button type="button" className="btn ghost wide" onClick={open}>{t('lock.signin')}</button>
          <button type="button" className="text-btn" onClick={() => setReason(null)}>{t('lock.later')}</button>
        </div>
        <p className="muted small">{t('lock.free')}</p>
        <details className="lock-more">
          <summary>{t('lock.more')}</summary>
          <GuestPerks compact />
        </details>
      </div>
    </div>
  );
}
