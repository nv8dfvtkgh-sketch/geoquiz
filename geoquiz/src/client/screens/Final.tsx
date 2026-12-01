import { useEffect, useMemo, useState } from 'react';
import { formatTime } from '../i18n';
import { calm } from '../fx';
import { sfx } from '../sound';
import { useApp } from '../state';
import { Leaderboard, TeamBars, TeamChip } from './common';
import { RewardCard } from './Account';
import { DailyBoard } from './Setup';
import { countGame, FeedbackPrompt } from '../Feedback';
import { Confetti } from '../Celebrate';
import { ReactionBar, ReactionLayer } from '../Party';
import { FAMILIES } from '../games';

/** Jeu suivant dans la même famille (le premier si on était au dernier). */
function nextGame(cat: string): string | null {
  const fam = FAMILIES.find((f) => f.games.some((g) => g.id === cat));
  const list = fam?.games.filter((g) => !g.soon && !g.screen).map((g) => g.id) ?? [];
  if (list.length < 2) return null;
  return list[(list.indexOf(cat) + 1) % list.length];
}
import { ChallengeShare, ResultShare } from '../Challenge';
import { openWhatsApp } from '../geo';
import { api } from '../account';
import { LEVEL_PICKS, adjustLevel, levelFromPlacement, myLevel, setLevel, startExpress } from '../level';
import type { RecapItem } from '../../shared/protocol';

export function Final() {
  const { t, s, send, leave, openGame, go } = useApp();
  const f = s.finished;
  const room = s.room;
  useEffect(() => { sfx.end(); }, []);
  const best = useBest();
  useState(() => countGame()); // une fois par fin de partie, avant la carte d'avis
  if (!f || !room) return <div className="loading" />;
  const kind = room.kind;
  // Fête : 100 % (ou victoire) = grands confettis ; 80 % ou podium = petite pluie.
  const myRank = f.players.findIndex((p) => p.id === s.you) + 1;
  const party: 'big' | 'small' | null = kind === 'solo' && f.solo
    ? (f.solo.total >= 5 && f.solo.accuracy === 100 ? 'big' : f.solo.accuracy >= 80 ? 'small' : null)
    : f.players.length >= 2 && myRank === 1 ? 'big' : kind === 'room' && myRank > 0 && myRank <= 3 ? 'small' : null;
  const fx = party && <Confetti size={party} />;

  if (kind === 'solo' && f.solo) {
    const { correct, total, accuracy } = f.solo;
    // Étoiles de la partie : 50 %, 80 %, 100 %.
    const stars = accuracy >= 100 ? 3 : accuracy >= 80 ? 2 : accuracy >= 50 ? 1 : 0;
    const nextAt = [0.5, 0.8, 1][stars];
    const missing = nextAt ? Math.max(1, Math.ceil(nextAt * total - 1e-9) - correct) : 0;
    const wrong = f.recap.filter((r) => !r.results.find((x) => x.id === s.you)?.correct).length;
    const daily = room.settings.category === 'daily';
    const next = nextGame(room.settings.category);
    if (room.settings.category === 'survival') return <SurvivalEnd correct={correct} total={total} fx={fx} />;
    if (room.settings.category === 'express' || room.settings.category === 'placement') return <ExpressEnd fx={fx} />;
    if (room.settings.category === 'mapday') return <MapdayEnd fx={fx} />;
    if (room.settings.category === 'gm') {
      const me = room.players.find((p) => p.id === s.you);
      return (
        <div className="final panel final-solo">
          <div className="final-top">
            <p className="survival-big" aria-hidden="true">🌍</p>
            <h1>{t('gm.final', { pts: me?.score ?? 0 })}</h1>
            <p className="muted">{t('final.scoreOf', { c: correct, n: total })} · {formatTime(f.solo.timeMs)}{s.reward ? ` · +${s.reward.xp} XP` : ''}</p>
            <p>{t('gm.finalHint')}</p>
          </div>
          <div className="final-actions">
            <button type="button" className="btn primary big" onClick={() => { leave(); setTimeout(() => go('geomasters'), 60); }}>{t('gm.seeRanking')}</button>
          </div>
          <RewardCard />
        </div>
      );
    }
    return (
      <div className="final panel final-solo">
        {fx}
        <div className="final-top">
          <p className="final-stars" aria-label={t('final.starsLabel', { n: stars })}>
            {[0, 1, 2].map((i) => <span key={i} className={i < stars ? 'on' : ''} style={{ '--i': i } as React.CSSProperties}>★</span>)}
          </p>
          <h1 className={party === 'big' ? 'perfect' : ''}>{party === 'big' ? t('final.perfect') : <CountUp to={correct}>{(c) => t('final.scoreOf', { c, n: total })}</CountUp>}</h1>
          <p className="muted">{accuracy} % · {formatTime(f.solo.timeMs)}{s.reward ? ` · +${s.reward.xp} XP` : ''}</p>
          {stars < 3 && total >= 3 && <p className="next-star">{t(missing > 1 ? 'final.nextStarMany' : 'final.nextStarOne', { n: missing })}</p>}
          {room.settings.soloMode === 'timed' && best && (
            <p className={best.isNew ? 'record stamp-new' : 'muted'}>{best.isNew ? t('final.newBest') : t('final.best', { acc: best.acc, time: formatTime(best.time) })}</p>
          )}
        </div>
        <div className="final-actions">
          {!daily && <button type="button" className="btn primary big" onClick={() => send({ t: 'rematch' })}>{t('final.again')}</button>}
          {wrong > 0 && wrong < total && <button type="button" className="btn ghost" onClick={() => send({ t: 'retry' })}>{t('final.retryMistakes', { n: wrong })}</button>}
          {next && <button type="button" className="btn ghost" onClick={() => { leave(); setTimeout(() => openGame(next), 60); }}>{t('final.nextGame', { game: t(`cat.${next}`) })}</button>}
        </div>
        {daily && <DailyShare />}
        <ChallengeShare />
        <RewardCard />
        <FeedbackPrompt game={room.settings.category} />
        {daily && <DailyBoard refresh={1} />}
        <Recap />
        <button type="button" className="text-btn final-home" onClick={leave}>{t('final.home')}</button>
      </div>
    );
  }

  const [first, second] = f.players;
  if (kind === 'duel') {
    const draw = second && first.score === second.score;
    const iWin = !draw && first.id === s.you;
    const voted = room.rematchVotes?.includes(s.you!);
    const asked = (room.rematchVotes?.length ?? 0) > 0 && !voted;
    return (
      <div className="final panel">
        {fx}
        <h1 className={draw ? '' : iWin ? 'win' : 'lose'}>{draw ? t('final.draw') : iWin ? t('final.youWin') : t('final.youLose')}</h1>
        {!draw && <p className="muted" dir="auto">{t('final.win', { name: first.name })}</p>}
        <Leaderboard players={f.players} you={s.you} />
        <ReactionBar />
        <ReactionLayer />
        <RewardCard />
        <ResultShare />
        <FeedbackPrompt game={room.settings.category} />
        <Recap />
        {asked && <p className="record">{t('final.rematchAsked')}</p>}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={leave}>{t('final.home')}</button>
          <button type="button" className="btn primary" disabled={voted} onClick={() => send({ t: 'rematch' })}>
            {voted ? t('final.rematchWaiting') : t('final.rematch')}
          </button>
        </div>
      </div>
    );
  }

  const podium = f.players.slice(0, 3);
  return (
    <div className="final panel">
      {fx}
      <h1>{t('final.title')}</h1>
      {f.teams && f.teams.length > 0 && (
        <>
          <p className="record"><TeamChip team={f.teams[0].id} /> {t('team.wins')}</p>
          <TeamBars teams={f.teams} myTeam={f.players.find((p) => p.id === s.you)?.team} />
        </>
      )}
      {room.settings.mode === 'battle' && f.players[0] && !f.players[0].out && (
        <p className="record" dir="auto">{t('battle.winner', { name: f.players[0].name })}</p>
      )}
      <div className="podium">
        {[1, 0, 2].map((i) => podium[i] && (
          <div key={podium[i].id} className={`step s${i + 1} ${podium[i].id === s.you ? 'me' : ''}`}>
            <span className="pname" dir="auto">{podium[i].name}</span>
            <span className="pts">{t('play.score', { n: podium[i].score })}</span>
            <span className="block">{i + 1}</span>
          </div>
        ))}
      </div>
      <Leaderboard players={f.players} you={s.you} />
      <ReactionBar />
      <ReactionLayer big={s.isHost && !room.hostPlays} />
      <RewardCard />
      <ResultShare />
      <FeedbackPrompt game={room.settings.category} />
      <div className="actions">
        <button type="button" className="btn ghost" onClick={leave}>{t('final.home')}</button>
        {s.isHost ? (
          <button type="button" className="btn primary" onClick={() => send({ t: 'rematch' })}>{t('final.backLobby')}</button>
        ) : <p className="waiting">{t('final.waitHost')}</p>}
      </div>
    </div>
  );
}

/** Défi du jour : résultat en carrés de couleur, à partager sans dévoiler les réponses. */
function DailyShare() {
  const { t, s, lang } = useApp();
  const [done, setDone] = useState(false);
  const f = s.finished!;
  const mine = f.recap.map((x) => x.results.find((r) => r.id === s.you));
  const grid = mine.map((r) => (r?.correct ? '🟩' : '🟥')).join('');
  const ok = mine.filter((r) => r?.correct).length;
  const day = new Date().toLocaleDateString(lang === 'ar' ? 'ar-MA' : lang, { day: 'numeric', month: 'short' });
  const text = `${t('daily.shareTitle', { day })}\n${grid} ${ok}/${mine.length}\n${location.origin}`;
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); setDone(true); }
    } catch { /* partage annulé */ }
  };
  return (
    <div className="daily-share">
      <p className="daily-grid" aria-label={`${ok}/${mine.length}`}>{grid}</p>
      <button type="button" className="btn primary" onClick={share}>{done ? t('daily.copied') : t('daily.share')}</button>
    </div>
  );
}

const REASONS = ['wrong', 'unclear', 'typo', 'translation', 'other'];
/** Signaler une question : réponse fausse, énoncé pas clair, faute, traduction… (vu par l'administrateur). */
function ReportForm({ item, onClose }: { item: RecapItem; onClose: () => void }) {
  const { t, s, lang, auth } = useApp();
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'edit' | 'sending' | 'sent' | 'error'>('edit');
  const question = item.pk ? t(item.pk, item.pp as Record<string, string>) : '';
  const send = async () => {
    setState('sending');
    const r = await api('/api/report', { token: auth, body: { game: s.room?.settings.category, target: item.target, question, answer: item.label, reason, comment, lang } });
    setState(r.ok ? 'sent' : 'error');
    if (r.ok) setTimeout(onClose, 1800);
  };
  if (state === 'sent') return <div className="report-form done" role="status">✅ {t('report.thanks')}</div>;
  return (
    <div className="report-form">
      <p className="muted small" dir="auto">{question ? `${question} → ` : ''}<strong>{item.label}</strong></p>
      <div className="fb-tags">{REASONS.map((x) => <button type="button" key={x} aria-pressed={reason === x} onClick={() => setReason(x)}>{t(`report.r.${x}`)}</button>)}</div>
      <label className="field">
        <span className="sr">{t('report.comment')}</span>
        <textarea rows={2} maxLength={600} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('report.comment')} dir="auto" />
      </label>
      {state === 'error' && <p className="error">{t('err.net')}</p>}
      <div className="row-actions">
        <button type="button" className="btn ghost" onClick={onClose}>{t('report.cancel')}</button>
        <button type="button" className="btn primary" disabled={!reason || state === 'sending'} onClick={send}>{t('report.send')}</button>
      </div>
    </div>
  );
}

function Recap() {
  const { t, s } = useApp();
  const f = s.finished!;
  const [rep, setRep] = useState<number | null>(null);
  const players = s.room!.kind === 'duel' ? f.players : f.players.filter((p) => p.id === s.you);
  const canReport = s.room!.settings.category !== 'custom';
  return (
    <details className="recap" open={s.room!.kind === 'duel'}>
      <summary>{t('final.recap')}</summary>
      <table>
        {players.length > 1 && (
          <thead><tr><th /><th />{players.map((p) => <th key={p.id} dir="auto">{p.name}</th>)}{canReport && <th />}</tr></thead>
        )}
        <tbody>
          {f.recap.map((r) => (
            <tr key={r.index}>
              <td className="n">{r.index + 1}</td>
              <td dir="auto">{r.label}</td>
              {players.map((p) => {
                const res = r.results.find((x) => x.id === p.id);
                return <td key={p.id} className={res?.correct ? 'good-txt' : 'bad-txt'}>{res?.correct ? (s.room!.kind === 'solo' ? '✓' : `+${res.points}`) : '✗'}</td>;
              })}
              {canReport && <td className="rep"><button type="button" className="report-btn" onClick={() => setRep(rep === r.index ? null : r.index)} aria-label={t('report.btn')} title={t('report.btn')}>⚑</button></td>}
            </tr>
          ))}
        </tbody>
      </table>
      {rep !== null && f.recap[rep] && <ReportForm key={rep} item={f.recap[rep]} onClose={() => setRep(null)} />}
    </details>
  );
}

/** Meilleur score solo (mode chrono), enregistré dans le navigateur. */
function useBest() {
  const { s } = useApp();
  return useMemo(() => {
    const f = s.finished;
    const room = s.room;
    if (!f?.solo || room?.kind !== 'solo' || room.settings.soloMode !== 'timed') return null;
    const st = room.settings;
    const key = `gq.best:${st.category}|${st.zone}|${st.difficulty}|${st.qtype}|${st.count}`;
    let prev: { acc: number; time: number } | null = null;
    try { prev = JSON.parse(localStorage.getItem(key) ?? 'null'); } catch {}
    const cur = { acc: f.solo.accuracy, time: f.solo.timeMs };
    const isNew = !prev || cur.acc > prev.acc || (cur.acc === prev.acc && cur.time < prev.time);
    if (isNew) try { localStorage.setItem(key, JSON.stringify(cur)); } catch {}
    return { ...(isNew ? cur : prev!), isNew };
  }, [s.finished]);
}

/** Survie : nombre de bonnes réponses avant la 3e erreur, et record sur l'appareil. */
function SurvivalEnd({ correct, total, fx }: { correct: number; total: number; fx: React.ReactNode }) {
  const { t, send, leave, s } = useApp();
  const [best] = useState(() => {
    let b = 0;
    try { b = Number(localStorage.getItem('gq.best.survival')) || 0; if (correct > b) localStorage.setItem('gq.best.survival', String(correct)); } catch { /* ignoré */ }
    return b;
  });
  const isNew = correct > best && correct > 0;
  return (
    <div className="final panel final-solo">
      {isNew && fx}
      <div className="final-top">
        <p className="survival-big" aria-hidden="true">{isNew ? '🏆' : '💔'}</p>
        <h1>{t('survival.result', { n: correct })}</h1>
        <p className="muted">{t('survival.asked', { n: total })}{s.reward ? ` · +${s.reward.xp} XP` : ''}</p>
        <p className={isNew ? 'record stamp-new' : 'muted'}>{isNew ? t('final.newBest') : t('survival.best', { n: Math.max(best, correct) })}</p>
      </div>
      <div className="final-actions">
        <button type="button" className="btn primary big" onClick={() => send({ t: 'rematch' })}>{t('final.again')}</button>
      </div>
      <RewardCard />
      <Recap />
      <button type="button" className="text-btn final-home" onClick={leave}>{t('final.home')}</button>
    </div>
  );
}

/** Score qui défile de 0 à sa valeur (≈ 0,8 s). */
function CountUp({ to, children }: { to: number; children: (n: number) => string }) {
  const [n, setN] = useState(() => (calm() ? to : 0));
  useEffect(() => {
    if (calm() || to <= 0) { setN(to); return; }
    const start = performance.now(), dur = Math.min(1200, 250 + to * 70);
    let raf = 0;
    const step = (now: number) => { const k = Math.min(1, (now - start) / dur); setN(Math.round(to * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{children(n)}</>;
}

/** Fin de partie express (5 questions) ou du test de niveau (6 questions) : niveau, et des jeux à essayer. */
function ExpressEnd({ fx }: { fx: React.ReactNode }) {
  const { t, s, leave, openGame, name, lang, fail } = useApp();
  const f = s.finished!;
  const room = s.room!;
  const placement = room.settings.category === 'placement';
  const ok = f.recap.map((r) => !!r.results.find((x) => x.id === s.you)?.correct);
  const correct = ok.filter(Boolean).length;
  const [res] = useState(() => {
    const before = myLevel() ?? 'easy';
    const after = placement ? levelFromPlacement(ok) : adjustLevel(before, correct, ok.length);
    setLevel(after);
    return { before, after };
  });
  // Express : on propose les jeux des questions réussies ; test : les jeux du niveau trouvé.
  const liked = [...new Set(f.recap.filter((_, i) => ok[i]).map((r) => r.cat).filter((c): c is string => !!c))];
  const picks = (placement ? LEVEL_PICKS[res.after] : [...liked, ...LEVEL_PICKS[res.after]]).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3);
  const go = (fn: () => void) => { leave(); setTimeout(fn, 60); };
  return (
    <div className="final panel final-solo">
      {fx}
      <div className="final-top">
        <p className="survival-big" aria-hidden="true">{placement ? '🧭' : '⚡'}</p>
        <h1>{t('final.scoreOf', { c: correct, n: ok.length })}</h1>
        <p className="ex-level">{placement ? t('pl.result', { level: t(`diff.${res.after}`) }) : res.after !== res.before ? t(['easy', 'medium', 'hard'].indexOf(res.after) > ['easy', 'medium', 'hard'].indexOf(res.before) ? 'ex.up' : 'ex.down', { level: t(`diff.${res.after}`) }) : t('ex.same', { level: t(`diff.${res.after}`) })}</p>
      </div>
      <div className="final-actions">
        <button type="button" className="btn primary big" onClick={() => go(() => startExpress(name, lang).then(fail))}>⚡ {t('ex.again')}</button>
      </div>
      {picks.length > 0 && (
        <div className="ex-picks">
          <h2>{placement ? t('pl.picks') : t('ex.picks')}</h2>
          {picks.map((id) => <button type="button" key={id} className="ex-pick" onClick={() => go(() => openGame(id))}><span>{t(`cat.${id}`)}</span><small>{t(`game.${id}`)}</small></button>)}
        </div>
      )}
      <Recap />
    </div>
  );
}

/** Carte du jour : total sur 1 000, une case de couleur par lieu, partage. */
function MapdayEnd({ fx }: { fx: React.ReactNode }) {
  const { t, s, leave } = useApp();
  const [copied, setCopied] = useState(false);
  const f = s.finished!;
  const mult = [1, 1, 2, 3, 3];
  const pts = f.recap.map((r) => r.results.find((x) => x.id === s.you)?.points ?? 0);
  const total = pts.reduce((a, b) => a + b, 0);
  // Couleur selon la note du lieu (0 à 100, avant multiplicateur).
  const grid = pts.map((p, i) => { const n = p / (mult[i] ?? 1); return n >= 80 ? '🟩' : n >= 50 ? '🟨' : n >= 20 ? '🟧' : '🟥'; }).join('');
  const day = new Date().toISOString().slice(0, 10);
  const key = `gq.mapday.${day}`;
  const [best] = useState(() => { try { const b = Math.max(total, +(localStorage.getItem(key) ?? 0)); localStorage.setItem(key, String(b)); return b; } catch { return total; } });
  const text = `Quizellige · ${t('cat.mapday')} ${new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'numeric' })}\n${grid}\n${t('mapday.total', { n: total })}\n${location.origin.replace(/^https?:\/\//, '')}`;
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* refusé */ } };
  return (
    <div className="final panel final-solo">
      {fx}
      <div className="final-top">
        <p className="survival-big" aria-hidden="true">🗺️</p>
        <h1>{t('mapday.total', { n: total })}</h1>
        <p className="mapday-grid" aria-hidden="true">{grid}</p>
        {best > total && <p className="muted">{t('mapday.best', { n: best })}</p>}
        <p className="muted">{t('mapday.next')}</p>
      </div>
      <section className="challenge-share">
        <pre className="share-preview">{text}</pre>
        <div className="row-actions">
          <button type="button" className="btn wa" onClick={() => openWhatsApp(text)}>WhatsApp</button>
          <button type="button" className="btn ghost" onClick={copy}>{copied ? t('lobby.copied') : t('share.copy')}</button>
        </div>
      </section>
      <Recap />
      <button type="button" className="text-btn final-home" onClick={leave}>{t('final.home')}</button>
    </div>
  );
}
