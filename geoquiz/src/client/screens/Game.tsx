import { useEffect, useMemo, useRef, useState } from 'react';
import type { QuestionMsg, Reveal } from '../../shared/protocol';
import { MapView, type Mark } from '../MapView';
import { isMuted, sfx } from '../sound';
import { TriviaBar, TriviaWheel, winCrown } from './Trivia';
import { GmBar } from './GeoMasters';
import { useApp } from '../state';
import { markDailyDone } from '../dailyLock';
import { RoadSign } from '../RoadSign';
import { Jersey, MysteryFlag, OrderBoard, RaceTrack, SoundClip } from '../GameExtras';
import { autoRead, hasVoice, speak, stopSpeaking } from '../speech';
import { burst, floatText } from '../fx';
import { FlagImg, Hearts, Leaderboard, TeamBars, TeamChip } from './common';
import { ChestCard, ChestNews, ReactionBar, ReactionLayer, WagerPanel } from '../Party';

export function Game() {
  const { s } = useApp();
  const q = s.question;
  // Défi du jour commencé : il ne pourra être rejoué que demain.
  const isDaily = s.room?.settings.category === 'daily' && !(s.isHost && !s.room.hostPlays);
  useEffect(() => { if (isDaily) markDailyDone(); }, [isDaily]);
  if (!q || !s.room) return <div className="loading" />;
  const presenter = s.isHost && !s.room.hostPlays;
  const multi = s.room.kind !== 'solo';
  // Mise finale : avant la dernière question, chacun mise une part de ses points.
  if (s.wager && s.wager.q > q.index) return <><WagerPanel />{multi && <ReactionLayer big={presenter} />}</>;
  return <>{presenter ? <Presenter q={q} /> : <Play q={q} />}{multi && <ReactionLayer big={presenter} />}</>;
}

/** Question courte + nom du lieu en grand (évite les accords : « la Chine », « de la Chine »…). */
function Prompt({ q, open = false }: { q: QuestionMsg; open?: boolean }) {
  const { t } = useApp();
  const label = t(q.promptKey, q.params);
  return (
    <div className="prompt" key={q.index} data-cat={q.category}>
      {q.category === 'mapday' && Number(q.params.x) > 1 && <span className="mult-chip">× {q.params.x}</span>}
      <p className="sr" aria-live="polite">{t('play.question', { i: q.index + 1, n: q.total })} : {label}{q.params.name ? ` ${q.params.name}` : ''}</p>
      <ReadAloud q={q} label={label} />
      <div className="prompt-text">
        {q.params.name ? (<><p className="ask">{label}</p><h1 dir="auto" className={q.category === 'emoji' ? 'rebus' : q.category === 'truefalse' || q.params.name.length > 40 ? 'long' : ''}>{q.params.name}</h1></>) : <h1 dir="auto">{label}</h1>}
      </div>
      {q.emoji && <span className="prompt-emoji" aria-hidden="true">{q.emoji}</span>}
      {q.sign && <RoadSign id={q.sign} />}
      {q.kit && <Jersey kit={q.kit} />}
      {q.sound && <SoundClip key={q.index} token={q.sound} />}
      {q.flag && (q.category === 'flagreveal'
        ? <MysteryFlag q={q} open={open}><FlagImg token={q.flag} className="flag big" /></MysteryFlag>
        : <FlagImg token={q.flag} className="flag big" />)}
      {q.aid && !q.flag && !q.map && !q.shape && !q.image && (
        <div className="q-aid">
          {q.aid.flag && <FlagImg token={q.aid.flag} className="flag aid" />}
          {q.aid.region && <span className="q-aid-region"><span aria-hidden="true">🌍</span> {t(`zone.s.${q.aid.region}`)}</span>}
        </div>
      )}
      {q.image && q.category === 'cine' && <div className={`cine-frame st-${q.stage ?? 3}`} key={q.image}><img src={`/api/img/${q.image}`} alt="" draggable={false} /></div>}
      {q.image && q.category !== 'cine' && q.imageFx && <div className={`brand-frame fx-${q.imageFx}`} key={q.image}><img className="brand-logo" src={`/api/img/${q.image}`} alt="" draggable={false} /></div>}
      {q.image && q.category !== 'cine' && !q.imageFx && <img className={`quiz-photo ${q.kind === 'pin' ? 'with-map' : ''}`} src={`/api/img/${q.image}`} alt="" draggable={false} />}
      {q.shape && <Shape shape={q.shape} small={q.kind === 'map'} />}
      {q.clues && <Clues q={q} open={open} />}
      {q.hints && <HintCards q={q} />}
    </div>
  );
}

/** Quiz de fans : trois cartes d'indices ; les cartes encore fermées montrent ce qu'elles rapportent. */
function HintCards({ q }: { q: QuestionMsg }) {
  const { t } = useApp();
  const shown = q.hints ?? [];
  return (
    <ol className="fan-hints" aria-live="polite">
      {[0, 1, 2].map((i) => (
        <li key={i} className={i < shown.length ? 'on' : ''} style={{ '--i': i } as React.CSSProperties}>
          <b aria-hidden="true">{i + 1}</b>
          {i < shown.length ? <span dir="auto">{shown[i]}</span> : <span className="fan-locked">{t('fans.locked')}</span>}
        </li>
      ))}
    </ol>
  );
}

/** « Qui suis-je ? » : les indices arrivent un par un (plus on répond tôt, plus on marque). */
function Clues({ q, open }: { q: QuestionMsg; open: boolean }) {
  const { t, s } = useApp();
  const clues = q.clues!;
  const [n, setN] = useState(1);
  useEffect(() => {
    setN(1);
    // Avec chrono : tous les indices sont donnés avant les trois quarts du temps ; sans chrono, un toutes les 4 s.
    const step = q.timeLimit ? (q.timeLimit * 0.75) / Math.max(1, clues.length - 1) : 4000;
    const start = s.qAt - (q.timeLimit && q.remaining !== null ? q.timeLimit - q.remaining : 0);
    const id = setInterval(() => setN(Math.min(clues.length, 1 + Math.floor((performance.now() - start) / step))), 250);
    return () => clearInterval(id);
  }, [q.index]);
  const shown = open ? clues.length : n;
  return (
    <div className="clues">
      <ol>
        {clues.map((c, i) => (
          <li key={i} className={i < shown ? 'on' : ''} style={{ '--i': i } as React.CSSProperties} dir="auto">
            <b>{i + 1}</b><span>{i < shown ? c : t('clue.hidden')}</span>
          </li>
        ))}
      </ol>
      {!open && shown < clues.length && <button type="button" className="text-btn" onClick={() => setN(shown + 1)}>💡 {t('clue.next')}</button>}
    </div>
  );
}

/** Lecture à voix haute de la question et des choix (voix de l'appareil). */
function ReadAloud({ q, label }: { q: QuestionMsg; label: string }) {
  const { t, lang } = useApp();
  const parts = () => {
    const name = q.params.name && !/^[\p{Extended_Pictographic}\s\u200d\ufe0f]+$/u.test(q.params.name) ? q.params.name : '';
    const opts = q.kind === 'mcq' || q.kind === 'order' ? (q.options ?? []).map((o) => o.label ?? '') : [];
    return [label, name, ...opts];
  };
  // Les voix de l'appareil arrivent parfois après l'affichage ; sans vraie voix pour la langue, pas de bouton.
  const [ok, setOk] = useState(() => hasVoice(lang));
  useEffect(() => {
    const upd = () => setOk(hasVoice(lang));
    upd();
    window.speechSynthesis?.addEventListener?.('voiceschanged', upd);
    return () => window.speechSynthesis?.removeEventListener?.('voiceschanged', upd);
  }, [lang]);
  useEffect(() => { if (autoRead() && ok) speak(parts(), lang); return () => stopSpeaking(); }, [q.index, ok]);
  if (!ok) return null;
  return (
    <div className="read-aloud">
      <button type="button" className="speak-btn" aria-label={t('play.readAloud')} title={t('play.readAloud')} onClick={() => speak(parts(), lang)}>🔊</button>
    </div>
  );
}

/** Silhouette d'un pays (Silhouettes de pays). */
function Shape({ shape, small }: { shape: NonNullable<QuestionMsg['shape']>; small?: boolean }) {
  const pad = Math.max(shape.w, shape.h) * 0.06;
  return (
    <svg
      className={`shape ${small ? 'small' : ''}`}
      viewBox={`${-pad} ${-pad} ${shape.w + pad * 2} ${shape.h + pad * 2}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="?"
    >
      <path d={shape.d} />
    </svg>
  );
}

/** Révélation de la bonne réponse : immédiate en solo, en fin de manche à plusieurs. */
function useReveal(q: QuestionMsg): Reveal | undefined {
  const { s } = useApp();
  if (s.room?.kind === 'solo') return s.fb?.q === q.index ? s.fb.reveal : undefined;
  return s.reveal?.q === q.index ? s.reveal.reveal : undefined;
}

// ------------------------------------------------------------------ joueur
function Play({ q }: { q: QuestionMsg }) {
  const { t, s, send } = useApp();
  const fb = s.fb?.q === q.index ? s.fb : undefined;
  const reveal = useReveal(q);
  const solo = s.room!.kind === 'solo';
  const trivia = s.room!.settings.category === 'trivia';
  const me = s.room!.players.find((p) => p.id === s.you);
  // Battle Royale : un joueur éliminé regarde la partie sans pouvoir répondre.
  const locked = !!fb?.done || !!reveal || (q.remaining !== null && s.reveal?.q === q.index) || !!me?.out;

  const [crown, setCrown] = useState<string | null>(null);
  useEffect(() => setCrown(null), [q.index]);
  // Sons au retour du serveur.
  const lastSeen = useRef('');
  useEffect(() => {
    if (!fb) return;
    const k = `${fb.q}:${fb.tried.length}`;
    if (k === lastSeen.current) return;
    lastSeen.current = k;
    if (fb.value !== '__pass__') fb.correct ? sfx.good() : sfx.bad();
    // Challenge Trivia : bonne réponse à une question difficile = couronne du thème.
    if (fb.done && fb.correct && trivia && q.level === 'hard' && q.theme && winCrown(q.theme)) setCrown(q.theme);
    // Petite vibration sur téléphone (sauf son coupé).
    if (fb.done && !isMuted()) try { navigator.vibrate?.(fb.correct ? 30 : [60, 40, 60]); } catch { /* non pris en charge */ }
  }, [fb]);

  // Entraînement solo : après la réponse, un toucher n'importe où passe à la suite.
  const tapNext = solo && !!fb?.done && s.room!.settings.soloMode !== 'timed';
  // Clavier : Entrée ou espace pour passer à la question suivante.
  useEffect(() => {
    if (!tapNext) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Enter' || e.key === ' ') && !(e.target as Element)?.closest?.('button, a, input, textarea, select')) { e.preventDefault(); send({ t: 'next' }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tapNext]);
  const answer = (value: string) => {
    if (locked || fb?.tried.includes(value)) return;
    send({ t: 'answer', q: q.index, value });
  };

  const marks = useMemo(() => {
    const m: Record<string, Mark> = {};
    for (const v of fb?.tried ?? []) m[v] = 'picked';
    if (fb?.lastBad && !fb.done) m[fb.lastBad] = 'bad';
    if (fb?.done && fb.correct && fb.value) m[fb.value] = 'good';
    if (reveal?.id && !(fb?.correct)) m[reveal.id] = 'reveal';
    if (reveal?.id && fb?.correct) m[reveal.id] = 'good';
    return m;
  }, [fb, reveal]);

  return (
    <div
      className={`play kind-${q.kind} ${tapNext ? 'tap-next' : ''}`}
      onClick={(e) => { if (tapNext && !(e.target as Element).closest('button, a, input, select, textarea, .mapbox')) send({ t: 'next' }); }}
    >
      <div className="hud">
        <Progress q={q} />
        {!solo && me && <span className="myscore">{t('play.score', { n: me.score })}</span>}
        <Timer q={q} stopped={locked} />
      </div>

      <ModeBar />

      {trivia && <TriviaBar q={q} locked={locked} />}
      {q.endsIn !== undefined && <GmBar endsIn={q.endsIn} qAt={s.qAt ?? performance.now()} locked={locked} onPass={() => send({ t: 'answer', q: q.index, value: '__pass__' })} />}
      {trivia && <TriviaWheel q={q} />}

      {q.category === 'tables' && <RaceTrack players={s.room!.players} you={s.you} total={q.total} />}

      <Prompt q={reveal?.full ? { ...q, image: reveal.full, stage: 3 } : reveal?.hints ? { ...q, hints: reveal.hints, stage: 3 } : q} open={locked} />
      {q.category === 'cine' && (q.stage ?? 3) < 3 && !locked && (
        <div className="cine-more">
          <span className="cine-pts">{t('cine.pts', { s: '⭐'.repeat(4 - (q.stage ?? 3)) })}</span>
          <button type="button" className="btn ghost" onClick={() => send({ t: 'more' })}>{q.hints ? `💡 ${t('fans.more')}` : `🔍 ${t('cine.more')}`}</button>
        </div>
      )}

      {q.kind === 'pin' && q.map && <PinPlay q={q} locked={locked} reveal={reveal} mine={fb?.value} onSubmit={answer} />}

      {q.kind === 'order' && <OrderBoard q={q} locked={locked} reveal={reveal} onSubmit={answer} />}

      {q.kind === 'map' && q.map && (
        <MapView spec={q.map} marks={marks} onPick={locked ? undefined : answer} t={t} />
      )}

      {q.kind !== 'map' && q.map && q.highlight && (
        <MapView spec={q.map} highlight={q.highlight} marks={reveal?.id ? { [reveal.id]: fb?.correct ? 'good' : 'reveal' } : {}} t={t} />
      )}

      {q.kind === 'mcq' && <Options q={q} chosen={fb?.value} correctId={reveal?.optionId ?? (fb?.correct ? fb.value : undefined)} wrongId={fb && !fb.correct ? fb.value : undefined} onPick={locked ? undefined : answer} hidden={s.jokers?.q === q.index ? s.jokers.removed : undefined} gain={fb?.correct && fb.points > 0 ? t('play.points', { n: fb.points }) : undefined} />}

      {q.kind === 'type' && q.letters && <LetterBox key={q.index} letters={q.letters} disabled={locked} wrong={!!fb && !fb.correct} solved={reveal?.label} onSubmit={answer} />}
      {q.kind === 'type' && !q.letters && <TypeBox key={q.index} disabled={locked} onSubmit={answer} numeric={q.category === 'calc'} />}

      {crown && <p className="trivia-crown-won" role="status">👑 {t('trivia.newCrown', { theme: t(`trivia.theme.${crown}`) })}</p>}
      <Status q={q} />
    </div>
  );
}

/** Barre de progression en cases (vert = juste, rouge = faux) et série en cours. */
function Progress({ q }: { q: QuestionMsg }) {
  const { t, s } = useApp();
  const hist = s.hist ?? {};
  let streak = 0;
  for (let i = q.index; i >= 0; i--) {
    if (hist[i] === undefined) { if (i === q.index) continue; break; }
    if (!hist[i]) break;
    streak++;
  }
  const many = q.total > 20;
  if (s.room?.settings.category === 'survival') {
    return <div className="qprogress"><div className="qprogress-top"><span className="qnum">{t('survival.q', { i: q.index + 1 })}</span>{streak >= 2 && <span className="streak" key={streak}>🔥 {streak}</span>}</div></div>;
  }
  return (
    <div className="qprogress">
      <div className="qprogress-top">
        <span className="qnum">{t('play.question', { i: q.index + 1, n: q.total })}</span>
        {streak >= 2 && <span className="streak" key={streak}>🔥 {streak}</span>}
      </div>
      <div className={`qbar ${many ? 'thin' : ''}`} aria-hidden="true">
        {Array.from({ length: q.total }, (_, i) => <i key={i} className={hist[i] === true ? 'g' : hist[i] === false ? 'r' : i === q.index ? 'c' : ''} />)}
      </div>
    </div>
  );
}

function Options({ q, chosen, correctId, wrongId, onPick, hidden, gain }: { q: QuestionMsg; chosen?: string; correctId?: string; wrongId?: string; onPick?: (v: string) => void; hidden?: string[]; gain?: string }) {
  const flags = q.options!.some((o) => o.flag);
  const box = useRef<HTMLDivElement>(null);
  // Clavier : touches 1 à 6 (ou A à F) pour choisir une réponse.
  useEffect(() => {
    if (!onPick) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as Element)?.closest?.('input, textarea, select, [contenteditable]')) return;
      const i = /^[1-9]$/.test(e.key) ? +e.key - 1 : /^[a-fA-F]$/.test(e.key) && q.kind === 'mcq' && !q.letters ? e.key.toLowerCase().charCodeAt(0) - 97 : -1;
      const o = q.options![i];
      if (!o || hidden?.includes(o.id)) return;
      e.preventDefault();
      onPick(o.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onPick, q.index, hidden?.join()]);
  // Bonne réponse de ma part : la case « saute » et des étoiles jaillissent.
  useEffect(() => {
    if (!correctId || chosen !== correctId) return;
    const el = box.current?.querySelector('.opt.good');
    burst(el);
    if (gain) floatText(el, gain);
  }, [correctId, chosen]);
  return (
    <div ref={box} className={`options ${flags ? 'flags' : ''}`}>
      {q.options!.map((o, i) => {
        const cls = o.id === correctId ? 'good' : o.id === wrongId ? 'bad' : o.id === chosen ? 'chosen' : '';
        // 50/50 : les réponses retirées restent à leur place, barrées.
        if (hidden?.includes(o.id) && !cls) return <button type="button" key={o.id} className="opt gone" disabled aria-hidden="true" style={{ '--i': i } as React.CSSProperties}><span>{o.label}</span></button>;
        return (
          <button type="button" key={o.id} className={`opt ${cls}`} disabled={!onPick && !cls} onClick={() => onPick?.(o.id)} style={{ '--i': i } as React.CSSProperties} aria-keyshortcuts={String(i + 1)} aria-label={o.label && o.flag && q.category !== 'higher' ? `${i + 1}. ${o.label}` : undefined}>
            <kbd className="opt-key" aria-hidden="true">{i + 1}</kbd>
            {o.flag && <FlagImg token={o.flag} />}
            {o.label && (!o.flag || q.category === 'higher') && <span dir="auto" className={o.flag ? 'opt-sub' : ''}>{o.label}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** « Où est-ce ? » : toucher la carte pose l'épingle, puis on valide. */
function PinPlay({ q, locked, reveal, mine, onSubmit }: { q: QuestionMsg; locked: boolean; reveal?: Reveal; mine?: string; onSubmit: (v: string) => void }) {
  const { t } = useApp();
  const [pin, setPin] = useState<[number, number] | null>(null);
  useEffect(() => setPin(null), [q.index]);
  const sent = mine ? (mine.split(',').map(Number) as [number, number]) : undefined;
  return (
    <>
      <MapView spec={q.map!} onPin={locked ? undefined : setPin} pins={{ mine: sent ?? pin ?? undefined, target: reveal?.point }} t={t} />
      {!locked && (
        <div className="pin-actions">
          <span className="muted">{pin ? t('play.pinMove') : t('play.pinHint')}</span>
          <button type="button" className="btn primary" disabled={!pin} onClick={() => pin && onSubmit(`${pin[0]},${pin[1]}`)}>{t('play.validate')}</button>
        </div>
      )}
    </>
  );
}

function TypeBox({ disabled, onSubmit, numeric }: { disabled: boolean; onSubmit: (v: string) => void; numeric?: boolean }) {
  const { t } = useApp();
  const [v, setV] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, []);
  return (
    <form className="typebox" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onSubmit(v.trim()); }}>
      <input ref={ref} value={v} onChange={(e) => setV(e.target.value)} disabled={disabled} placeholder={t('play.typeHere')} dir="auto" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="send" inputMode={numeric ? 'numeric' : 'text'} />
      <button className="btn primary" disabled={disabled || !v.trim()}>{t('play.validate')}</button>
    </form>
  );
}

/** Marques : cases à remplir avec les lettres proposées, comme dans les jeux de logos. Envoi automatique quand tout est rempli. */
export function LetterBox({ letters, disabled, wrong, solved, onSubmit }: { letters: NonNullable<QuestionMsg['letters']>; disabled: boolean; wrong: boolean | number; solved?: string; onSubmit: (v: string) => void }) {
  const { t } = useApp();
  const size = letters.slots.reduce((a, b) => a + b, 0);
  const given = letters.given ?? [];
  // fill[i] : index de la lettre posée dans la case i (null = vide) ; les cases « données » sont fixes.
  const [fill, setFill] = useState<(number | null)[]>(() => Array(size).fill(null));
  const [shake, setShake] = useState(0);
  const sent = useRef('');
  const used = new Set(fill.filter((x): x is number => x !== null));
  const charAt = (i: number) => given[i] ?? (fill[i] !== null ? letters.tiles[fill[i]!] : '');
  const word = () => {
    let k = 0;
    return letters.slots.map((n) => Array.from({ length: n }, () => charAt(k++)).join('')).join(' ');
  };
  const full = Array.from({ length: size }, (_, i) => !!given[i] || fill[i] !== null).every(Boolean);
  useEffect(() => {
    if (!full || disabled) return;
    const w = word();
    if (w === sent.current) return;
    sent.current = w;
    onSubmit(w);
  }, [full, fill]);
  useEffect(() => { if (wrong) setShake((n) => n + 1); }, [wrong]);
  const put = (tile: number) => {
    if (disabled || used.has(tile)) return;
    const i = fill.findIndex((x, j) => x === null && !given[j]);
    if (i < 0) return;
    sfx.tick();
    setFill((f) => f.map((x, j) => (j === i ? tile : x)));
  };
  const take = (i: number) => { if (!disabled && !given[i] && fill[i] !== null) { sent.current = ''; setFill((f) => f.map((x, j) => (j === i ? null : x))); } };
  const clear = () => { if (!disabled) { sent.current = ''; setFill(Array(size).fill(null)); } };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (disabled || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Backspace') {
        const i = [...fill.keys()].reverse().find((j) => fill[j] !== null && !given[j]);
        if (i !== undefined) take(i);
        return;
      }
      const ch = e.key.length === 1 ? e.key.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase() : '';
      const tile = letters.tiles.findIndex((x, j) => x === ch && !used.has(j));
      if (tile >= 0) put(tile);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  let k = 0;
  return (
    <div className={`letterbox ${shake ? 'shake' : ''}`} key={shake}>
      <div className="lb-slots" aria-label={solved ?? t('play.typeHere')}>
        {letters.slots.map((n, w) => (
          <div className="lb-word" key={w}>
            {Array.from({ length: n }, () => {
              const i = k++;
              return <button type="button" key={i} className={`lb-slot ${given[i] ? 'given' : ''} ${charAt(i) ? 'on' : ''}`} onClick={() => take(i)} disabled={disabled || !!given[i]}>{charAt(i)}</button>;
            })}
          </div>
        ))}
      </div>
      <div className="lb-tiles">
        {letters.tiles.map((ch, j) => (
          <button type="button" key={j} className={`lb-tile ${used.has(j) ? 'used' : ''}`} onClick={() => put(j)} disabled={disabled || used.has(j)} aria-label={ch}>{ch}</button>
        ))}
      </div>
      <button type="button" className="text-btn lb-clear" onClick={clear} disabled={disabled || !used.size}>{t('logo.clear')}</button>
    </div>
  );
}

/** Ligne d'état sous la question + panneau de fin de manche. */
function Status({ q }: { q: QuestionMsg }) {
  const { t, s, send } = useApp();
  const fb = s.fb?.q === q.index ? s.fb : undefined;
  const room = s.room!;
  const solo = room.kind === 'solo';
  const reveal = useReveal(q);
  const roundEnd = !solo && s.reveal?.q === q.index ? s.reveal : undefined;

  if (solo && fb?.done) {
    const last = q.index + 1 >= q.total;
    return (
      <div className={`result-bar ${fb.correct ? 'ok' : 'ko'}`} role="status">
        <div>
          <strong>{fb.correct ? t('play.correct') : fb.value === '__pass__' ? t('gm.passed') : t('play.wrong')}</strong>
          {fb.km !== undefined && <span className="km">{t('play.km', { n: fb.km.toLocaleString() })} · {t('play.points', { n: fb.points })}</span>}
          {!fb.correct && reveal && <span dir="auto">{t('play.answerWas', { label: reveal.label })}</span>}
          {fb.correct && q.kind === 'type' && reveal && <span dir="auto">{t('play.spelling', { label: reveal.label })}</span>}
          {fb.correct && q.kind !== 'type' && ['monuments', 'truefalse', 'stadiums', 'higher', 'timeline', 'pin', 'chain', 'timezones', 'whereami'].includes(q.category) && reveal && <span dir="auto">{reveal.label}</span>}
          {reveal?.credit && <small className="credit" dir="auto">{t('play.photo', { credit: reveal.credit })}</small>}
        </div>
        {reveal?.flag && <FlagImg token={reveal.flag} className="flag small" />}
        {(!fb.correct || q.category === 'mapday' || q.category === 'cine') && reveal?.fact && <Fact text={reveal.fact} cat={q.category} source={reveal.source} />}
        {room.settings.soloMode !== 'timed' && (
          <AutoNext key={q.index} label={last ? t('play.finish') : t('play.next')} onGo={() => send({ t: 'next' })} />
        )}
      </div>
    );
  }

  if (roundEnd) {
    const mine = roundEnd.results.find((r) => r.id === s.you);
    const deltas = Object.fromEntries(roundEnd.results.map((r) => [r.id, r.points]));
    return (
      <div className={`sheet ${mine?.correct ? 'ok' : 'ko'}`} role="status">
        <div className="sheet-head">
          <div>
            <strong>{mine?.correct ? t('play.correct') : fb ? t('play.wrong') : t('play.timeUp')}</strong>
            {mine?.km !== undefined && <span className="km">{t('play.km', { n: mine.km.toLocaleString() })}</span>}
            <span dir="auto">{t('play.answerWas', { label: roundEnd.reveal.label })}</span>
            {roundEnd.reveal.credit && <small className="credit" dir="auto">{t('play.photo', { credit: roundEnd.reveal.credit })}</small>}
          </div>
          {roundEnd.reveal.flag && <FlagImg token={roundEnd.reveal.flag} className="flag small" />}
          {mine && mine.points > 0 && <span className="gain">{t('play.points', { n: mine.points })}</span>}
          {mine && mine.points < 0 && <span className="loss">{mine.points}</span>}
        </div>
        {(!mine?.correct || q.category === 'mapday' || q.category === 'cine') && roundEnd.reveal.fact && <Fact text={roundEnd.reveal.fact} cat={q.category} source={roundEnd.reveal.source} />}
        {mine?.bet !== undefined && mine.bet !== 0 && <p className={`bet-line ${mine.bet > 0 ? 'up' : 'down'}`}>{t(mine.bet > 0 ? 'wager.won' : 'wager.lost', { n: Math.abs(mine.bet).toLocaleString() })}</p>}
        {roundEnd.chests?.[s.you!] && <ChestCard chest={roundEnd.chests[s.you!]} q={q.index} />}
        {roundEnd.chests && <ChestNews chests={roundEnd.chests} you={s.you} />}
        {roundEnd.battle && <p className="battle-line">{battleLine(t, roundEnd.battle, s.you!, room)}</p>}
        {roundEnd.teams ? <TeamBars teams={roundEnd.teams} myTeam={room.players.find((p) => p.id === s.you)?.team} />
          : <Leaderboard players={roundEnd.players} you={s.you} limit={room.kind === 'duel' ? 2 : 5} deltas={deltas} />}
        {roundEnd.next !== null && <Countdown from={roundEnd.next} at={roundEnd.at} />}
        <ReactionBar />
      </div>
    );
  }

  return (
    <div className="status" role="status" aria-live="polite">
      {q.kind === 'map' && !fb?.done && <span className="tries">{Array.from({ length: q.attempts }, (_, i) => <i key={i} className={i < (fb?.attemptsLeft ?? q.attempts) ? 'on' : ''} />)}<span className="sr">{t('play.attempts', { n: fb?.attemptsLeft ?? q.attempts })}</span></span>}
      {fb && !fb.done && !fb.correct && <span className="bad-txt">{t('play.wrong')}</span>}
      {fb?.done && !solo && (
        <span>
          <strong className={fb.correct ? 'good-txt' : 'bad-txt'}>{fb.correct ? t('play.correct') : t('play.wrong')}</strong>{' '}
          {s.progress && t('play.waiting', { a: s.progress.answered, n: s.progress.total })}
        </span>
      )}
    </div>
  );
}

function Countdown({ from, at }: { from: number; at: number }) {
  const { t } = useApp();
  const [n, setN] = useState(Math.ceil(from / 1000));
  useEffect(() => {
    const id = setInterval(() => setN(Math.max(0, Math.ceil((from - (performance.now() - at)) / 1000))), 200);
    return () => clearInterval(id);
  }, [from, at]);
  return <p className="countdown">{t('play.nextIn', { n })}</p>;
}

function Timer({ q, stopped }: { q: QuestionMsg; stopped: boolean }) {
  const { s } = useApp();
  const [left, setLeft] = useState(q.remaining ?? 0);
  const tickRef = useRef(-1);
  useEffect(() => {
    if (q.remaining === null) return;
    const end = s.qAt + q.remaining;
    const id = setInterval(() => {
      const l = Math.max(0, end - performance.now());
      setLeft(l);
      const sec = Math.ceil(l / 1000);
      if (!stopped && sec <= 3 && sec > 0 && sec !== tickRef.current) { tickRef.current = sec; sfx.tick(); }
    }, 100);
    return () => clearInterval(id);
  }, [q, s.qAt, stopped]);
  if (q.timeLimit === null || q.remaining === null) return <span className="timer-none" />;
  const frac = left / q.timeLimit;
  // Chrono circulaire : l'anneau se vide, devient orange puis rouge.
  return (
    <span className={`timer ring ${frac < 0.25 ? 'low' : frac < 0.5 ? 'mid' : ''}`} role="timer" style={{ '--p': frac } as React.CSSProperties}>
      <span className="timer-n">{Math.ceil(left / 1000)}</span>
    </span>
  );
}

// ------------------------------------------------------------------ animateur (écran principal)
/** Bandeau du mode de salle : duel en cours (Battle Royale) ou équipe du joueur. */
function ModeBar() {
  const { t, s } = useApp();
  const room = s.room!;
  const me = room.players.find((p) => p.id === s.you);
  if (!me) return null;
  if (room.settings.mode === 'battle' && room.kind === 'room') {
    if (me.out) return <p className="out-banner">{t('battle.youOut')}</p>;
    const pair = room.pairs?.find((p) => p.includes(me.id));
    const oppId = pair ? (pair[0] === me.id ? pair[1] : pair[0]) : null;
    const opp = oppId ? room.players.find((p) => p.id === oppId) : undefined;
    return (
      <div className="versus">
        <div className="side"><strong>{t('battle.you')}</strong><Hearts lives={me.lives} /></div>
        <span className="vs">{t('battle.vs')}</span>
        <div className="side right">
          {opp ? <><strong dir="auto">{opp.name}</strong><Hearts lives={opp.lives} /></> : <strong>{t('battle.bye')}</strong>}
        </div>
      </div>
    );
  }
  if (room.settings.mode === 'teams' && room.kind === 'room' && me.team !== undefined) return <TeamChip team={me.team} />;
  if (room.settings.category === 'survival' && me.lives !== undefined) {
    return (
      <div className="survival-bar">
        <Hearts lives={me.lives} />
        <span>{me.out ? t('survival.out') : t('survival.streak', { n: room.qIndex })}</span>
      </div>
    );
  }
  return null;
}

/** Résultat du duel pour ce joueur. */
function battleLine(t: (k: string, p?: Record<string, string | number>) => string, b: { lost: string[]; out: string[] }, me: string, room: NonNullable<ReturnType<typeof useApp>['s']['room']>) {
  const pair = room.pairs?.find((p) => p.includes(me));
  if (!pair) return '';
  const oppId = pair[0] === me ? pair[1] : pair[0];
  const opp = room.players.find((p) => p.id === oppId);
  if (b.out.includes(me)) return t('battle.eliminated');
  if (b.lost.includes(me) && opp && b.lost.includes(opp.id)) return t('battle.bothLost');
  if (b.lost.includes(me)) return opp ? t('battle.lostTo', { name: opp.name }) : t('battle.lostHeart');
  if (opp && b.lost.includes(opp.id)) return t('battle.beat', { name: opp.name });
  return t('battle.safe');
}

/** Mode salon : l'animateur touche la réponse donnée à voix haute par chaque équipe. */
function SalonPanel({ q }: { q: QuestionMsg }) {
  const { t, s, send } = useApp();
  const [picked, setPicked] = useState<Record<number, string>>({});
  useEffect(() => setPicked({}), [q.index]);
  const teams = Math.min(4, s.room?.settings.teams ?? 2);
  const pick = (team: number, id: string) => { setPicked((p) => ({ ...p, [team]: id })); send({ t: 'salon', team, value: id }); };
  return (
    <div className="salon-panel">
      <p className="salon-hint">{t('salon.hint')}</p>
      {Array.from({ length: teams }, (_, i) => (
        <div className="salon-row" key={i}>
          <span className={`team-chip team-${i}`}>{t(`team.${i}`)}</span>
          <div className="salon-opts" role="radiogroup" aria-label={t(`team.${i}`)}>
            {q.options!.map((o, k) => (
              <button type="button" key={o.id} role="radio" aria-checked={picked[i] === o.id} className={picked[i] === o.id ? 'on' : ''} onClick={() => pick(i, o.id)} title={o.label}>{k + 1}</button>
            ))}
          </div>
        </div>
      ))}
      <p className="muted small">{t('salon.count', { n: Object.keys(picked).length, total: teams })}</p>
    </div>
  );
}

function Presenter({ q }: { q: QuestionMsg }) {
  const { t, s, send } = useApp();
  const reveal = useReveal(q);
  const roundEnd = s.reveal?.q === q.index ? s.reveal : undefined;
  const last = q.index + 1 >= q.total;
  const marks: Record<string, Mark> = reveal?.id ? { [reveal.id]: 'reveal' } : {};
  return (
    <div className="presenter-game">
      <div className="hud">
        <span className="qnum">{t('play.question', { i: q.index + 1, n: q.total })}</span>
        <span className="answered">{s.progress ? t('play.answered', { a: s.progress.answered, n: s.progress.total }) : ''}</span>
        <Timer q={q} stopped={!!roundEnd} />
      </div>
      <Prompt q={reveal?.full ? { ...q, image: reveal.full, stage: 3 } : reveal?.hints ? { ...q, hints: reveal.hints, stage: 3 } : q} open={!!roundEnd} />
      <div className="presenter-body">
        {q.map && <MapView spec={q.map} highlight={q.highlight} marks={marks} pins={q.kind === 'pin' ? { target: reveal?.point } : undefined} t={t} />}
        {q.kind === 'mcq' && <Options q={q} correctId={reveal?.optionId} />}
        {q.kind === 'order' && <OrderBoard q={q} locked reveal={reveal} />}
        {s.room?.settings.mode === 'salon' && q.options && !roundEnd && <SalonPanel q={q} />}
        {roundEnd && (
          <aside className="presenter-board">
            <p className="answer" dir="auto">{t('play.answerWas', { label: roundEnd.reveal.label })}</p>
            {roundEnd.reveal.credit && <small className="credit" dir="auto">{t('play.photo', { credit: roundEnd.reveal.credit })}</small>}
            {roundEnd.reveal.flag && <FlagImg token={roundEnd.reveal.flag} className="flag small" />}
            {roundEnd.battle && (
              <p className="battle-line">
                {t('battle.alive', { n: roundEnd.players.filter((p) => !p.out).length })}
                {roundEnd.battle.out.length > 0 && <> · {t('battle.outNames', { names: roundEnd.players.filter((p) => roundEnd.battle!.out.includes(p.id)).map((p) => p.name).join(', ') })}</>}
              </p>
            )}
            {roundEnd.teams && <><h2>{t('team.title')}</h2><TeamBars teams={roundEnd.teams} /></>}
            <h2>{t('play.leaderboard')}</h2>
            <Leaderboard players={roundEnd.players} limit={10} deltas={Object.fromEntries(roundEnd.results.map((r) => [r.id, r.points]))} />
          </aside>
        )}
      </div>
      <div className="actions">
        {roundEnd ? (
          <button type="button" className="btn primary" onClick={() => send({ t: 'next' })}>{last ? t('play.finish') : t('play.next')}</button>
        ) : (
          <button type="button" className="btn ghost" onClick={() => send({ t: 'next' })}>{t('play.closeQuestion')}</button>
        )}
      </div>
    </div>
  );
}

/** « Question suivante » : passe tout seul après 3 s, avec une barre qui se remplit.
 *  Un toucher avance tout de suite. */
/** « Le savais-tu ? » après une erreur ; la question revient ensuite dans les révisions (compte). */
const REVIEWED = new Set(['flags', 'capitals', 'countries', 'silhouettes', 'currencies', 'languages']);
function Fact({ text, cat, source }: { text: string; cat?: string; source?: string }) {
  const { t, me } = useApp();
  return (
    <div className="fact-card">
      <strong>{cat === 'cine' ? `🎬 ${t('cine.about')}` : `💡 ${t('fact.title')}`}</strong>
      <p dir="auto">{text}</p>
      {source && /^https:\/\//.test(source) && <a className="small" href={source} target="_blank" rel="noopener noreferrer">{t('cine.source')} ↗</a>}
      {me && cat && REVIEWED.has(cat) && <small>🔁 {t('fact.review')}</small>}
    </div>
  );
}

/** Bouton « Question suivante » avec compte à rebours ; seconds = 0 : pas de passage automatique (le temps de lire). */
export function AutoNext({ label, onGo, seconds = 3 }: { label: string; onGo: () => void; seconds?: number }) {
  const [left, setLeft] = useState(seconds);
  const done = useRef(false);
  const go = () => { if (done.current) return; done.current = true; onGo(); };
  useEffect(() => {
    if (!seconds) return;
    const iv = setInterval(() => setLeft((n) => n - 1), 1000);
    const to = setTimeout(go, seconds * 1000);
    return () => { clearInterval(iv); clearTimeout(to); };
  }, []);
  return (
    <button type="button" className={`btn primary auto-next ${seconds ? '' : 'still'}`} autoFocus onClick={go}>
      {label}{left > 0 ? ` · ${left} s` : ''}
      <span className="auto-next-bar" aria-hidden="true" />
    </button>
  );
}
