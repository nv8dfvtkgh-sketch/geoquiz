// « Crée ton quiz » : mes quiz, éditeur, fiche d'un quiz à jouer, et espace de validation (admin).
import { loadBrands } from '../brands';
const loadBrandsFresh = () => loadBrands(true);
import { setAdventDemo } from './Advent';
import { FANS_PACKS, fansPackName } from './Setup';
import { Fragment, useEffect, useState } from 'react';
import { DEFAULT_SETTINGS, type RoomKind, type Settings } from '../../shared/protocol';
import { createGame } from '../net';
import { useApp } from '../state';
import { download, fileSafe, photoKey, quizToRows, readQuizHtml, readDelimited, readTableFile, rowsToQuiz, writeXlsx, type SheetLabels, type SheetQuestion } from '../sheet';

// ------------------------------------------------------------------ outils
interface MyQuiz { id: string; token: string; title: string }
const MINE = 'gq.myQuizzes';
export function myQuizzes(): MyQuiz[] {
  try { return JSON.parse(localStorage.getItem(MINE) ?? '[]'); } catch { return []; }
}
function saveMine(list: MyQuiz[]) {
  try { localStorage.setItem(MINE, JSON.stringify(list)); } catch {}
}
const tokenFor = (id: string) => myQuizzes().find((q) => q.id === id)?.token;

async function api<T = any>(path: string, opts: RequestInit = {}): Promise<{ ok: boolean; status: number; data: T }> {
  const r = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers ?? {}) } });
  let data: any = {};
  try { data = await r.json(); } catch {}
  return { ok: r.ok, status: r.status, data };
}

const MAX_B64 = 150_000;
/** Réduit une photo dans le navigateur (800 px max, JPEG) pour qu'elle reste légère. */
async function shrinkImage(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
    for (const [side, quality] of [[800, 0.82], [800, 0.7], [640, 0.65], [480, 0.6], [360, 0.55]] as const) {
      const k = Math.min(1, side / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/jpeg', quality);
      if (data.length - 23 <= MAX_B64) return data;
    }
    throw new Error('too big');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function BackLink({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" className="back-link" onClick={onClick}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      {label}
    </button>
  );
}

function StatusBadge({ status }: { status: string }) {
  const { t } = useApp();
  return <span className={`badge st-${status}`}>{t(`quiz.status.${status}`)}</span>;
}

// ------------------------------------------------------------------ mes quiz
export function MyQuizzes() {
  const { t, go, openQuiz } = useApp();
  const [code, setCode] = useState('');
  const [list, setList] = useState<(MyQuiz & { status?: string; reason?: string; playable?: boolean; gone?: boolean })[]>(myQuizzes);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    Promise.all(myQuizzes().map(async (q) => {
      const r = await api(`/api/quizzes/${q.id}?token=${encodeURIComponent(q.token)}`).catch(() => null);
      return r?.ok ? { ...q, title: r.data.title, status: r.data.status, reason: r.data.reason, playable: r.data.playable } : { ...q, gone: r?.status === 404 };
    })).then(setList);
  }, []);

  const copy = async (id: string) => {
    const link = `${location.origin}/quiz/${id}`;
    try { await navigator.clipboard.writeText(link); } catch {}
    setCopied(id);
    setTimeout(() => setCopied(''), 1800);
  };

  return (
    <div className="quizzes panel">
      <BackLink onClick={() => go('home')} label={t('setup.backHome')} />
      <h1>{t('quiz.mine')}</h1>

      <form className="join" onSubmit={(e) => { e.preventDefault(); if (code.length === 6) openQuiz('quizsheet', { id: code, token: tokenFor(code) }); }}>
        <h2>{t('quiz.playCode')}</h2>
        <div className="join-row">
          <label htmlFor="quiz-code" className="sr">{t('quiz.code')}</label>
          <input id="quiz-code" className="code-input" value={code} placeholder="QZ4K7P" autoComplete="off" spellCheck={false}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} />
          <button className="btn primary" disabled={code.length !== 6}>{t('quiz.open')}</button>
        </div>
      </form>

      <button type="button" className="btn primary wide" onClick={() => openQuiz('editor')}>{t('quiz.new')}</button>

      {list.length > 0 && (
        <ul className="quiz-list">
          {list.map((q) => (
            <li key={q.id}>
              <div className="quiz-head">
                <strong dir="auto">{q.title}</strong>
                {q.gone ? <span className="badge st-rejected">{t('quiz.gone')}</span> : q.status && <StatusBadge status={q.status} />}
              </div>
              <p className="muted">{t('quiz.codeIs', { code: q.id })}{q.playable && q.status === 'pending' ? ` · ${t('quiz.oldLive')}` : ''}</p>
              {q.status === 'rejected' && q.reason && <p className="reason">{t('quiz.reason', { reason: q.reason })}</p>}
              {!q.gone && (
                <div className="row-actions">
                  <button type="button" className="btn ghost" onClick={() => openQuiz('quizsheet', { id: q.id, token: q.token })}>{q.playable ? t('quiz.play') : t('quiz.test')}</button>
                  <button type="button" className="btn ghost" onClick={() => openQuiz('editor', { id: q.id, token: q.token })}>{t('quiz.edit')}</button>
                  {q.playable && <button type="button" className="text-btn" onClick={() => copy(q.id)}>{copied === q.id ? t('lobby.copied') : t('lobby.copy')}</button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">{t('quiz.reviewNote')}</p>
    </div>
  );
}

// ------------------------------------------------------------------ éditeur
interface EditQ { text: string; answers: string[]; correct: number; image?: string | { data: string } | null; preview?: string; wantPhoto?: string }
const emptyQ = (): EditQ => ({ text: '', answers: ['', '', '', ''], correct: 0, image: null });

/** Libellés du modèle Excel, dans la langue du joueur. */
function sheetLabels(t: (k: string, p?: Record<string, string | number>) => string): SheetLabels {
  return {
    title: t('sheet.titleCell'), question: t('sheet.question'), good: t('sheet.good'), bad: t('sheet.bad'), photo: t('sheet.photo'),
    example: [[t('sheet.ex1q'), t('sheet.ex1a'), t('sheet.ex1b'), t('sheet.ex1c'), t('sheet.ex1d'), ''], [t('sheet.ex3q'), t('sheet.ex3a'), t('sheet.ex3b'), t('sheet.ex3c'), '', t('sheet.ex3photo')], [t('sheet.ex2q'), t('sheet.ex2a'), t('sheet.ex2b'), t('sheet.ex2c'), '', '']],
    help: [t('sheet.help1'), t('sheet.help2'), t('sheet.help3'), t('sheet.help5'), t('sheet.help4')],
  };
}
/** Classeur : feuille « Quiz » (à remplir) et feuille « Mode d'emploi ». */
function quizWorkbook(t: (k: string, p?: Record<string, string | number>) => string, title: string, qs: SheetQuestion[]) {
  const l = sheetLabels(t);
  const rows = quizToRows(l, title, qs);
  if (!qs.length) rows.push(...l.example);
  return writeXlsx([
    { name: 'Quiz', rows, widths: [60, 28, 28, 28, 28, 26], bold: [0, 2] },
    { name: t('sheet.helpSheet'), rows: l.help.map((h) => [h]), widths: [110] },
  ]);
}

/** Import et export Excel / CSV / HTML / copier-coller dans l'éditeur. */
function SheetTools({ title, qs, onImport, onPhotos }: { title: string; qs: EditQ[]; onImport: (title: string, qs: SheetQuestion[]) => void | Promise<void>; onPhotos: (files: File[]) => Promise<{ matched: number; added: number; failed: number }> }) {
  const { t, lang } = useApp();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [paste, setPaste] = useState('');
  const apply = (rows: string[][], images?: Map<number, Blob>, ready?: ReturnType<typeof rowsToQuiz>) => {
    const r = ready ?? rowsToQuiz(rows, 50, images);
    if (!r.questions.length) return setMsg({ ok: false, text: t('sheet.none') });
    void onImport(r.title, r.questions);
    const ph = r.questions.filter((q) => q.image).length;
    setMsg({ ok: true, text: t('sheet.done', { n: r.questions.length }) + (ph ? ` ${t('sheet.withPhotos', { n: ph })}` : '') + (r.skipped ? ` ${t('sheet.skipped', { n: r.skipped })}` : '') });
  };
  const pick = async (f?: File) => {
    if (!f) return;
    try {
      // Modèle HTML de Quizellige : les questions et les photos sont dans le fichier.
      if (/\.html?$/i.test(f.name)) { const h = readQuizHtml(await f.text()); if (h) return apply([], undefined, h); }
      const tb = await readTableFile(f); apply(tb.rows, tb.images);
    }
    catch (e) { setMsg({ ok: false, text: t((e as Error).message === 'oldFormat' ? 'sheet.oldFormat' : 'sheet.unreadable') }); }
  };
  const waiting = qs.filter((q) => q.wantPhoto && !q.preview).map((q) => q.wantPhoto!);
  const filled = qs.filter((q) => q.text.trim()).map((q) => {
    const kept = q.answers.map((a, i) => ({ a: a.trim(), i })).filter((x) => x.a);
    return { text: q.text.trim(), answers: kept.map((x) => x.a), correct: Math.max(0, kept.findIndex((x) => x.i === q.correct)) };
  });
  return (
    <details className="sheet-tools">
      <summary>📊 {t('sheet.summary')}</summary>
      <p className="muted small">{t('sheet.intro')}</p>
      <div className="row-actions">
        <button type="button" className="btn ghost" onClick={() => download(quizWorkbook(t, '', []), 'quizellige-modele.xlsx')}>⬇️ {t('sheet.template')}</button>
        <button type="button" className="btn ghost" onClick={async () => {
          // Modèle HTML, dans la langue du joueur.
          const r = await fetch('/quizellige-modele.html');
          if (!r.ok) return;
          const html = (await r.text()).replace('{"v":1,"title":"","lang":"","questions":[]}', JSON.stringify({ v: 1, title: '', lang, questions: [] }));
          download(new Blob([html], { type: 'text/html' }), 'quizellige-modele.html');
        }}>⬇️ {t('sheet.templateHtml')}</button>
        <label className="btn primary sheet-file">
          <input type="file" className="sr" accept=".xlsx,.csv,.txt,.html,.htm" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          ⬆️ {t('sheet.import')}
        </label>
        {filled.length > 0 && <button type="button" className="btn ghost" onClick={() => download(quizWorkbook(t, title, filled), `${fileSafe(title)}.xlsx`)}>{t('sheet.export')}</button>}
      </div>
      <label className="field">
        <span>{t('sheet.paste')}</span>
        <textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={t('sheet.pasteHint')} dir="auto" />
      </label>
      <button type="button" className="btn ghost" disabled={!paste.trim()} onClick={() => { apply(readDelimited(paste)); setPaste(''); }}>{t('sheet.pasteBtn')}</button>
      <div className="sheet-photos">
        <strong>📷 {t('sheet.photosTitle')}</strong>
        <p className="muted small">{waiting.length ? t('sheet.photosWaiting', { n: waiting.length, names: waiting.slice(0, 4).join(', ') + (waiting.length > 4 ? '…' : '') }) : t('sheet.photosHint')}</p>
        <label className="btn ghost sheet-file">
          <input type="file" className="sr" multiple accept="image/jpeg,image/png,image/webp" onChange={async (e) => {
            const files = Array.from(e.target.files ?? []); e.target.value = '';
            if (!files.length) return;
            const r = await onPhotos(files);
            setMsg({ ok: r.failed === 0, text: t('sheet.photosDone', { n: r.matched, m: r.added }) + (r.failed ? ` ${t('sheet.photosFailed', { n: r.failed })}` : '') });
          }} />
          {t('sheet.photosBtn')}
        </label>
      </div>
      {msg && <p className={msg.ok ? 'record' : 'error'} role="status">{msg.text}</p>}
    </details>
  );
}

export function QuizEditor() {
  const { t, s, openQuiz } = useApp();
  const editing = s.quiz?.token ? s.quiz : undefined;
  const [title, setTitle] = useState('');
  const [qs, setQs] = useState<EditQ[]>(() => [emptyQ(), emptyQ(), emptyQ()]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(!!editing);

  useEffect(() => {
    if (!editing) return;
    api(`/api/quizzes/${editing.id}?token=${encodeURIComponent(editing.token!)}`).then((r) => {
      if (r.ok) {
        setTitle(r.data.draft.title);
        setQs(r.data.draft.questions.map((q: any) => ({
          text: q.text, correct: q.correct, image: q.image ?? null,
          answers: [...q.answers, '', '', ''].slice(0, 4),
          preview: q.image ? `/api/quizzes/${editing.id}/img/${q.image}?token=${encodeURIComponent(editing.token!)}` : undefined,
        })));
      }
      setLoading(false);
    });
  }, [editing?.id]);

  const patch = (i: number, p: Partial<EditQ>) => setQs((l) => l.map((q, k) => (k === i ? { ...q, ...p } : q)));
  const pickImage = async (i: number, file?: File) => {
    if (!file) return;
    try {
      const data = await shrinkImage(file);
      patch(i, { image: { data }, preview: data });
      setErr('');
    } catch { setErr('quiz.imageTooBig'); }
  };

  const save = async () => {
    setErr('');
    const draft = {
      title,
      questions: qs.map((q) => {
        const answers = q.answers.map((a) => a.trim());
        const kept = answers.map((a, i) => ({ a, i })).filter((x) => x.a);
        return { text: q.text, image: q.image ?? null, answers: kept.map((x) => x.a), correct: kept.findIndex((x) => x.i === q.correct) };
      }),
    };
    if (!title.trim()) return setErr('quiz.noTitle');
    if (draft.questions.some((q) => !q.text.trim() || q.answers.length < 2 || q.correct < 0)) return setErr('quiz.incomplete');
    setBusy(true);
    const r = editing
      ? await api(`/api/quizzes/${editing.id}`, { method: 'PUT', body: JSON.stringify({ token: editing.token, draft }) })
      : await api('/api/quizzes', { method: 'POST', body: JSON.stringify({ draft }) });
    setBusy(false);
    if (!r.ok) return setErr(r.data?.error ?? 'server');
    const id = editing?.id ?? r.data.id;
    const token = editing?.token ?? r.data.token;
    saveMine([{ id, token, title: title.trim() }, ...myQuizzes().filter((q) => q.id !== id)]);
    openQuiz('myquizzes');
  };

  if (loading) return <div className="loading" />;

  return (
    <div className="quizzes editor panel">
      <BackLink onClick={() => openQuiz('myquizzes')} label={t('quiz.mine')} />
      <h1>{editing ? t('quiz.editTitle') : t('quiz.new')}</h1>

      <SheetTools title={title} qs={qs} onPhotos={async (files) => {
        // Chaque photo va à la question qui porte son nom (colonne « Photo » du fichier) ;
        // les autres créent une nouvelle question avec la photo, à compléter.
        let next = [...qs];
        let matched = 0, added = 0, failed = 0;
        for (const f of files) {
          let data: string;
          try { data = await shrinkImage(f); } catch { failed++; continue; }
          const k = photoKey(f.name);
          const i = next.findIndex((q) => q.wantPhoto && photoKey(q.wantPhoto) === k && !q.preview);
          if (i >= 0) { next[i] = { ...next[i], image: { data }, preview: data }; matched++; continue; }
          const blank = next.findIndex((q) => !q.text.trim() && !q.preview);
          const q: EditQ = { ...emptyQ(), image: { data }, preview: data };
          if (blank >= 0) next[blank] = q; else if (next.length < 50) next.push(q); else { failed++; continue; }
          added++;
        }
        setQs(next);
        return { matched, added, failed };
      }} onImport={async (tt, list) => {
        if (tt && !title.trim()) setTitle(tt);
        const mine = qs.filter((q) => q.text.trim());
        const added: EditQ[] = [];
        for (const q of list) {
          let image: EditQ['image'] = null, preview: string | undefined;
          // Photo collée dans le fichier Excel, sur la ligne de la question.
          if (q.image) { try { const data = await shrinkImage(new File([q.image], 'photo', { type: q.image.type })); image = { data }; preview = data; } catch { /* trop grande ou illisible */ } }
          added.push({ text: q.text, answers: [...q.answers, '', '', ''].slice(0, 4), correct: q.correct, image, preview, wantPhoto: preview ? undefined : q.photo });
        }
        setQs([...mine, ...added].slice(0, 50).concat(Array.from({ length: Math.max(0, 3 - mine.length - added.length) }, emptyQ)));
      }} />

      <label className="field">
        <span>{t('quiz.title')}</span>
        <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} dir="auto" />
      </label>

      {qs.map((q, i) => (
        <fieldset key={i} className="q-card">
          <div className="q-card-head">
            <legend>{t('quiz.question', { n: i + 1 })}</legend>
            {qs.length > 3 && (
              <button type="button" className="text-btn" onClick={() => setQs((l) => l.filter((_, k) => k !== i))}>{t('quiz.removeQ')}</button>
            )}
          </div>
          <label className="sr" htmlFor={`qt-${i}`}>{t('quiz.questionText')}</label>
          <input id={`qt-${i}`} value={q.text} maxLength={200} placeholder={t('quiz.questionText')} onChange={(e) => patch(i, { text: e.target.value })} dir="auto" />
          {q.preview ? (
            <div className="q-photo">
              <img src={q.preview} alt="" />
              <button type="button" className="text-btn" onClick={() => patch(i, { image: null, preview: undefined })}>{t('quiz.removeImage')}</button>
            </div>
          ) : (
            <label className="q-upload">
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr" onChange={(e) => pickImage(i, e.target.files?.[0])} />
              <span>{t('quiz.addImage')}</span>
              <small>{q.wantPhoto ? t('sheet.photoExpected', { name: q.wantPhoto }) : t('quiz.imageHint')}</small>
            </label>
          )}
          <span className="small muted">{t('quiz.answersHint')}</span>
          {q.answers.map((a, k) => (
            <label key={k} className={`q-answer ${q.correct === k ? 'on' : ''}`}>
              <input type="radio" name={`c-${i}`} checked={q.correct === k} onChange={() => patch(i, { correct: k })} aria-label={t('quiz.markCorrect')} />
              <input value={a} maxLength={80} placeholder={t('quiz.answer', { n: k + 1 })} dir="auto"
                onChange={(e) => patch(i, { answers: q.answers.map((x, j) => (j === k ? e.target.value : x)) })} />
            </label>
          ))}
        </fieldset>
      ))}

      {qs.length < 50 && <button type="button" className="btn ghost wide" onClick={() => setQs((l) => [...l, emptyQ()])}>{t('quiz.addQ')}</button>}

      <p className="notice">{t('quiz.rights')}</p>
      {err && <p className="error" role="alert">{t(`err.${err}`)}</p>}
      <div className="actions">
        <button type="button" className="btn primary" disabled={busy} onClick={save}>{t('quiz.send')}</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ fiche : jouer un quiz
export function QuizSheet() {
  const { t, s, go, name, setName, lang, fail, setSettings, settings } = useApp();
  const id = s.quiz!.id;
  const token = s.quiz?.token ?? tokenFor(id);
  const [info, setInfo] = useState<any>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    api(`/api/quizzes/${id}${token ? `?token=${encodeURIComponent(token)}` : ''}`).then((r) => (r.ok ? setInfo(r.data) : setMissing(true)));
  }, [id]);

  const cfg: Settings = { ...DEFAULT_SETTINGS, timeLimit: settings.timeLimit, soloMode: settings.soloMode, category: 'custom', zone: 'world', quiz: id, qtype: 'mcq', count: 50 };
  const play = (kind: RoomKind) => {
    if (!name.trim()) return;
    setSettings({ ...settings });
    createGame({ kind, settings: cfg, quizToken: !info?.playable && token ? token : undefined }, name, lang).then(fail);
  };

  if (missing) {
    return (
      <div className="quizzes panel">
        <BackLink onClick={() => go('home')} label={t('setup.backHome')} />
        <p className="error">{t('err.quiz.notFound')}</p>
      </div>
    );
  }
  if (!info) return <div className="loading" />;

  return (
    <div className="quizzes panel">
      <BackLink onClick={() => go('home')} label={t('setup.backHome')} />
      <h1 dir="auto">{info.title}</h1>
      <p className="muted">{t('quiz.count', { n: info.count })} · {t('quiz.codeIs', { code: id })}</p>
      {info.owner && <p><StatusBadge status={info.status} /></p>}
      {!info.playable && <p className="notice">{t('quiz.testOnly')}</p>}
      {!name.trim() && (
        <label className="field">
          <span>{t('home.name')}</span>
          <input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} autoComplete="nickname" />
        </label>
      )}
      {s.error && <p className="error" role="alert">{t(`err.${s.error}`)}</p>}
      <div className="how">
        <h2>{t('setup.howToPlay')}</h2>
        <button type="button" className="how-btn primary" disabled={!name.trim()} onClick={() => play('solo')}>
          {info.playable ? t('setup.soloBtn') : t('quiz.test')}<small>{t('solo.training')}</small>
        </button>
        {info.playable && info.owner && info.status === 'pending' && token && (
          <button type="button" className="how-btn" disabled={!name.trim()} onClick={() => createGame({ kind: 'solo', settings: cfg, quizToken: token }, name, lang).then(fail)}>
            {t('quiz.testNew')}<small>{t('quiz.testNewHint')}</small>
          </button>
        )}
        {info.playable && (
          <>
            <button type="button" className="how-btn" disabled={!name.trim()} onClick={() => play('duel')}>{t('setup.duelBtn')}<small>{t('setup.duelHint')}</small></button>
            <button type="button" className="how-btn" disabled={!name.trim()} onClick={() => play('room')}>{t('setup.roomBtn')}<small>{t('mode.title')}</small></button>
          </>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ espace de validation (admin)
export function Admin() {
  const { t, go } = useApp();
  const [pwd, setPwd] = useState(() => { try { return sessionStorage.getItem('gq.admin') ?? ''; } catch { return ''; } });
  const [list, setList] = useState<any[] | null>(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [tab, setTab] = useState<'quizzes' | 'players' | 'feedback' | 'reports' | 'stats' | 'advent' | 'logos' | 'cine'>('stats');
  const [open, setOpen] = useState<any>(null);
  const [imgs, setImgs] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const auth = { Authorization: `Bearer ${pwd}` };

  const load = async () => {
    const r = await api('/api/admin/quizzes', { headers: auth });
    if (!r.ok) { setList(null); setErr(r.data?.error ?? 'server'); return; }
    setErr('');
    try { sessionStorage.setItem('gq.admin', pwd); } catch {}
    setList(r.data);
  };
  useEffect(() => { if (pwd) load(); }, []);

  const view = async (id: string) => {
    const r = await api(`/api/admin/quizzes/${id}`, { headers: auth });
    if (!r.ok) return;
    setOpen(r.data);
    setReason('');
    // Photos chargées avec le mot de passe (une balise <img> ne peut pas l'envoyer).
    const out: Record<string, string> = {};
    for (const q of r.data.draft.questions) {
      if (!q.image) continue;
      const res = await fetch(`/api/admin/quizzes/${id}/img/${q.image}`, { headers: auth });
      if (res.ok) out[q.image] = URL.createObjectURL(await res.blob());
    }
    setImgs(out);
    window.scrollTo(0, 0);
  };
  const act = async (action: 'approve' | 'reject' | 'delete') => {
    if (action === 'delete' && !confirm(t('admin.confirmDelete'))) return;
    const path = `/api/admin/quizzes/${open.id}${action === 'delete' ? '' : `/${action}`}`;
    await api(path, { method: action === 'delete' ? 'DELETE' : 'POST', headers: auth, body: action === 'reject' ? JSON.stringify({ reason }) : undefined });
    setOpen(null);
    load();
  };

  if (!list) {
    return (
      <form className="quizzes panel" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <BackLink onClick={() => { history.replaceState(null, '', '/'); go('home'); }} label={t('setup.backHome')} />
        <h1>{t('admin.title')}</h1>
        <label className="field">
          <span>{t('admin.password')}</span>
          <input type="password" value={pwd} onChange={(e) => setPwd(e.target.value)} autoComplete="current-password" />
        </label>
        {err && <p className="error" role="alert">{t(`err.${err}`)}</p>}
        <div className="actions"><button className="btn primary" disabled={!pwd}>{t('admin.login')}</button></div>
      </form>
    );
  }

  if (open) {
    return (
      <div className="quizzes panel admin-view">
        <BackLink onClick={() => setOpen(null)} label={t('admin.title')} />
        <h1 dir="auto">{open.draft.title}</h1>
        <p><StatusBadge status={open.status} /> <span className="muted">{t('quiz.codeIs', { code: open.id })}</span>
          {' '}<button type="button" className="text-btn" onClick={() => download(quizWorkbook(t, open.draft.title, open.draft.questions), `${open.id}-${fileSafe(open.draft.title)}.xlsx`)}>📊 {t('sheet.export')}</button></p>
        <ol className="admin-questions">
          {open.draft.questions.map((q: any, i: number) => (
            <li key={i}>
              <strong dir="auto">{q.text}</strong>
              {q.image && (imgs[q.image] ? <img src={imgs[q.image]} alt="" /> : <div className="loading" />)}
              <ul>
                {q.answers.map((a: string, k: number) => <li key={k} className={k === q.correct ? 'good-txt' : ''} dir="auto">{k === q.correct ? '✓ ' : ''}{a}</li>)}
              </ul>
            </li>
          ))}
        </ol>
        <label className="field">
          <span>{t('admin.reason')}</span>
          <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder={t('admin.reasonHint')} />
        </label>
        <div className="actions">
          <button type="button" className="text-btn danger" onClick={() => act('delete')}>{t('admin.delete')}</button>
          <button type="button" className="btn ghost" disabled={!reason.trim()} onClick={() => act('reject')}>{t('admin.reject')}</button>
          <button type="button" className="btn primary" onClick={() => act('approve')}>{t('admin.approve')}</button>
        </div>
      </div>
    );
  }

  const shown = list.filter((q) => q.status === filter);
  /** Tous les quiz créés, dans un seul fichier Excel (une ligne par question). */
  const exportAll = async () => {
    const rows: string[][] = [[t('sheet.code'), t('sheet.titleCell'), t('sheet.status'), t('sheet.question'), t('sheet.good'), `${t('sheet.bad')} 1`, `${t('sheet.bad')} 2`, `${t('sheet.bad')} 3`]];
    for (const q of list) {
      const r = await api(`/api/admin/quizzes/${q.id}`, { headers: auth });
      if (!r.ok) continue;
      for (const x of r.data.draft.questions) rows.push([q.id, r.data.draft.title, t(`quiz.status.${r.data.status}`), x.text, x.answers[x.correct], ...x.answers.filter((_: string, i: number) => i !== x.correct)]);
    }
    download(writeXlsx([{ name: 'Quiz', rows, widths: [9, 30, 12, 60, 26, 26, 26, 26], bold: [0] }]), `quizellige-quiz-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };
  const tabs = (
    <div className="seg admin-tabs">
      <button type="button" aria-pressed={tab === 'stats'} onClick={() => setTab('stats')}>📊 {t('admin.tabStats')}</button>
      <button type="button" aria-pressed={tab === 'advent'} onClick={() => setTab('advent')}>🎄 {t('adv.title')}</button>
      <button type="button" aria-pressed={tab === 'logos'} onClick={() => setTab('logos')}>🏷️ {t('admin.tabLogos')}</button>
      <button type="button" aria-pressed={tab === 'cine'} onClick={() => setTab('cine')}>🎬 {t('admin.tabCine')}</button>
      <button type="button" aria-pressed={tab === 'quizzes'} onClick={() => setTab('quizzes')}>{t('admin.tabQuizzes')}</button>
      <button type="button" aria-pressed={tab === 'players'} onClick={() => setTab('players')}>{t('admin.tabPlayers')}</button>
      <button type="button" aria-pressed={tab === 'feedback'} onClick={() => setTab('feedback')}>{t('admin.tabFeedback')}</button>
      <button type="button" aria-pressed={tab === 'reports'} onClick={() => setTab('reports')}>{t('admin.tabReports')}</button>
    </div>
  );
  if (tab === 'players' || tab === 'feedback' || tab === 'reports' || tab === 'stats' || tab === 'advent' || tab === 'logos' || tab === 'cine') {
    return (
      <div className="quizzes panel">
        <BackLink onClick={() => { history.replaceState(null, '', '/'); go('home'); }} label={t('setup.backHome')} />
        <h1>{t('admin.title')}</h1>
        {tabs}
        {tab === 'cine' ? <CineAdmin pwd={pwd} /> : tab === 'logos' ? <LogosAdmin pwd={pwd} /> : tab === 'advent' ? <AdventAdmin pwd={pwd} /> : tab === 'stats' ? <StatsAdmin pwd={pwd} /> : tab === 'players' ? <PlayersAdmin pwd={pwd} /> : tab === 'reports' ? <ReportsAdmin pwd={pwd} /> : <FeedbackAdmin pwd={pwd} />}
      </div>
    );
  }
  return (
    <div className="quizzes panel">
      <BackLink onClick={() => { history.replaceState(null, '', '/'); go('home'); }} label={t('setup.backHome')} />
      <h1>{t('admin.title')}</h1>
      {tabs}
      {list.length > 0 && <div className="row-actions"><button type="button" className="btn" onClick={exportAll}>📊 {t('admin.exportQuizzes')}</button></div>}
      <div className="seg">
        {(['pending', 'approved', 'rejected'] as const).map((f) => (
          <button type="button" key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {t(`quiz.status.${f}`)} ({list.filter((q) => q.status === f).length})
          </button>
        ))}
      </div>
      {shown.length === 0 ? <p className="muted">{t('admin.empty')}</p> : (
        <ul className="quiz-list">
          {shown.map((q) => (
            <li key={q.id}>
              <div className="quiz-head"><strong dir="auto">{q.title}</strong><StatusBadge status={q.status} /></div>
              <p className="muted">{t('quiz.count', { n: q.count })} · {t('quiz.codeIs', { code: q.id })} · {new Date(q.updatedAt).toLocaleString()}</p>
              <div className="row-actions"><button type="button" className="btn ghost" onClick={() => view(q.id)}>{t('admin.review')}</button></div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ admin : joueurs
function PlayersAdmin({ pwd }: { pwd: string }) {
  const { t, lang } = useApp();
  const [data, setData] = useState<any>(null);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const auth = { Authorization: `Bearer ${pwd}` };
  const load = () => api('/api/admin/users', { headers: auth }).then((r) => r.ok && setData(r.data));
  useEffect(() => { load(); }, []);
  const csv = async () => {
    const r = await fetch('/api/admin/users.csv', { headers: auth });
    if (!r.ok) return;
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `quizellige-joueurs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const reset = async (u: any) => {
    const r = await api(`/api/admin/users/${u.id}/reset`, { method: 'POST', headers: auth });
    if (r.ok) setMsg(t('admin.resetDone', { pseudo: u.pseudo, password: r.data.password }));
  };
  const remove = async (u: any) => {
    if (!confirm(t('admin.confirmDeleteUser', { pseudo: u.pseudo }))) return;
    await api(`/api/admin/users/${u.id}`, { method: 'DELETE', headers: auth });
    load();
  };
  if (!data) return <div className="loading" />;
  const st = data.stats;
  const users = (data.users as any[]).filter((u) => !q || u.pseudo.toLowerCase().includes(q.toLowerCase()) || u.email.includes(q.toLowerCase()));
  const topCats = Object.entries(st.cats ?? {}).sort((a: any, b: any) => b[1] - a[1]).slice(0, 6) as [string, number][];
  const date = (ms: number) => new Date(ms).toLocaleDateString(lang);
  return (
    <div className="players-admin">
      <div className="profile-stats">
        <div><strong>{st.users}</strong><span>{t('admin.statUsers')}</span></div>
        <div><strong>{st.active7}</strong><span>{t('admin.statActive')}</span></div>
        <div><strong>{st.games}</strong><span>{t('admin.statGames')}</span></div>
        <div><strong>{st.optin}</strong><span>{t('admin.statOptin')}</span></div>
      </div>
      {topCats.length > 0 && <p className="muted small">{t('admin.topGames')} {topCats.map(([c, n]) => `${t(`cat.${c}`)} (${n})`).join(' · ')}</p>}
      <div className="row-actions">
        <button type="button" className="btn primary" onClick={csv}>{t('admin.exportCsv')}</button>
        <input className="admin-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('admin.search')} aria-label={t('admin.search')} />
      </div>
      <p className="muted small">{t('admin.csvNote')}</p>
      {msg && <p className="notice" role="status">{msg}</p>}
      <div className="table-wrap">
        <table className="admin-table">
          <thead><tr><th>{t('account.pseudo')}</th><th>{t('account.email')}</th><th>{t('admin.colAge')}</th><th>{t('admin.colLevel')}</th><th>{t('admin.colGames')}</th><th>{t('admin.colSince')}</th><th /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td dir="auto">{u.avatar} {u.pseudo} {u.country ? <small className="muted">{u.country}</small> : null}</td>
                <td>{u.email || '—'}{u.optin ? ' ✉️' : ''}</td>
                <td>{t(`account.age.${u.age}`)}</td>
                <td>{u.level}</td>
                <td>{u.games}</td>
                <td>{date(u.createdAt)}</td>
                <td className="nowrap">
                  <button type="button" className="text-btn" onClick={() => reset(u)}>{t('admin.reset')}</button>
                  <button type="button" className="text-btn danger" onClick={() => remove(u)}>{t('admin.delete')}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ admin : questions signalées
function ReportsAdmin({ pwd }: { pwd: string }) {
  const { t, lang } = useApp();
  const [data, setData] = useState<any>(null);
  const auth = { Authorization: `Bearer ${pwd}` };
  const load = () => api('/api/admin/reports', { headers: auth } as never).then((r) => r.ok && setData(r.data));
  useEffect(() => { load(); }, []);
  const remove = async (id: string) => {
    await api(`/api/admin/reports/${id}`, { method: 'DELETE', headers: auth } as never);
    load();
  };
  if (!data) return <div className="loading" />;
  return (
    <div className="players-admin">
      <div className="profile-stats"><div><strong>{data.count}</strong><span>{t('admin.reportsCount')}</span></div></div>
      {data.items.length === 0 ? <p className="muted">{t('admin.reportsEmpty')}</p> : (
        <ul className="fb-list">
          {data.items.map((r: any) => (
            <li key={r.id}>
              <div className="fb-row">
                <span className="fb-face" aria-hidden="true">⚑</span>
                <span className="muted small">{new Date(r.at).toLocaleString(lang)} · {r.game ? t(`cat.${r.game}`) : ''} · {r.target} · {r.lang}{r.pseudo ? ` · ${r.pseudo}` : ''}</span>
                <button type="button" className="text-btn" onClick={() => remove(r.id)}>{t('admin.reportDone')}</button>
              </div>
              <p className="fb-chips"><span>{t(`report.r.${r.reason}`)}</span></p>
              <p className="fb-comment" dir="auto">{r.question}{r.question ? ' → ' : ''}<strong>{r.answer}</strong></p>
              {r.comment && <p className="fb-comment" dir="auto">💬 {r.comment}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ admin : avis des joueurs
function FeedbackAdmin({ pwd }: { pwd: string }) {
  const { t, lang } = useApp();
  const [data, setData] = useState<any>(null);
  const [only, setOnly] = useState(0);
  const auth = { Authorization: `Bearer ${pwd}` };
  const load = () => api('/api/admin/feedback', { headers: auth }).then((r) => r.ok && setData(r.data));
  useEffect(() => { load(); }, []);
  const csv = async () => {
    const r = await fetch('/api/admin/feedback.csv', { headers: auth });
    if (!r.ok) return;
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `quizellige-avis-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const remove = async (id: string) => {
    if (!confirm(t('admin.confirmDeleteFb'))) return;
    await api(`/api/admin/feedback/${id}`, { method: 'DELETE', headers: auth });
    load();
  };
  if (!data) return <div className="loading" />;
  const faces = ['😞', '😕', '😐', '🙂', '🤩'];
  const items = (data.items as any[]).filter((f) => !only || f.rating === only);
  const tags = Object.entries(data.tags as Record<string, number>).sort((a, b) => b[1] - a[1]);
  return (
    <div className="players-admin">
      <div className="profile-stats">
        <div><strong>{data.count}</strong><span>{t('admin.fbCount')}</span></div>
        <div><strong>{data.avg || '–'}</strong><span>{t('admin.fbAvg')}</span></div>
      </div>
      {tags.length > 0 && <p className="muted small">{tags.map(([k, n]) => `${t(`fb.tag.${k}`)} (${n})`).join(' · ')}</p>}
      <div className="row-actions">
        <button type="button" className="btn primary" onClick={csv}>{t('admin.exportCsv')}</button>
        <div className="seg">
          <button type="button" aria-pressed={!only} onClick={() => setOnly(0)}>{t('admin.fbAll')}</button>
          {faces.map((f, i) => <button type="button" key={i} aria-pressed={only === i + 1} onClick={() => setOnly(i + 1)}>{f}</button>)}
        </div>
      </div>
      {items.length === 0 ? <p className="muted">{t('admin.fbEmpty')}</p> : (
        <ul className="fb-list">
          {items.map((f) => (
            <li key={f.id}>
              <div className="fb-row">
                <span className="fb-face" aria-label={`${f.rating}/5`}>{faces[f.rating - 1]}</span>
                <span className="muted small">
                  {new Date(f.at).toLocaleString(lang)} · {f.pseudo ? `${f.pseudo} (${t(`account.age.${f.age}`)})` : t('admin.fbGuest')}
                  {f.game ? ` · ${t(`cat.${f.game}`)}` : ''} · {t('admin.fbGames', { n: f.games })} · {f.lang} · {f.look} · {f.screen}
                </span>
                <button type="button" className="text-btn danger" onClick={() => remove(f.id)}>{t('admin.delete')}</button>
              </div>
              {f.tags.length > 0 && <p className="fb-chips">{f.tags.map((x: string) => <span key={x}>{t(`fb.tag.${x}`)}</span>)}</p>}
              {f.comment && <p className="fb-comment" dir="auto">{f.comment}</p>}
              <p className="muted tiny">{f.device}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ statistiques du site (admin)
const pct = (x: number | null | undefined) => (x == null ? '–' : `${Math.round(x * 100)} %`);
const MODES = ['solo', 'duel', 'room'];

/** Tableau de bord : parties par jour, par jeu, taux de bonnes réponses, heures, langues ; détail des questions. */
function StatsAdmin({ pwd }: { pwd: string }) {
  const { t, lang } = useApp();
  const [data, setData] = useState<any>(null);
  const [sort, setSort] = useState<'d30' | 'd7' | 'today' | 'plays' | 'rate'>('d30');
  const [open, setOpen] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const auth = { Authorization: `Bearer ${pwd}` };
  useEffect(() => { api('/api/admin/stats', { headers: auth } as never).then((r) => (r.ok ? setData(r.data) : setFailed(true))); }, []);
  if (failed) return <p className="error">{t('admin.statsError')}</p>;
  if (!data) return <div className="loading" />;
  const name = (g: string) => { const k = `cat.${g}`; const v = t(k); return v === k ? g : v; };
  const days: { day: string; n: number }[] = data.days.slice(-30);
  const sumDays = (n: number) => data.days.slice(-n).reduce((s: number, d: any) => s + d.n, 0);
  const ok = data.games.reduce((s: number, g: any) => s + g.ok, 0);
  const total = data.games.reduce((s: number, g: any) => s + g.total, 0);
  const max = Math.max(1, ...days.map((d) => d.n));
  const hmax = Math.max(1, ...data.hours);
  const games = [...data.games].sort((a: any, b: any) => (sort === 'rate' ? (a.rate ?? 2) - (b.rate ?? 2) : b[sort] - a[sort]));
  const langTot = Object.values(data.langs as Record<string, number>).reduce((s, n) => s + n, 0) || 1;
  const modeTot = Object.values(data.modes as Record<string, number>).reduce((s, n) => s + n, 0) || 1;
  const exportXlsx = () => {
    const rows = [[t('admin.st.game'), t('admin.st.today'), t('admin.st.d7'), t('admin.st.d30'), t('admin.st.total'), t('admin.st.rate'), t('admin.st.good'), t('admin.st.answers'), ...MODES.map((m) => t(`admin.st.mode.${m}`))]];
    for (const g of games) rows.push([name(g.game), g.today, g.d7, g.d30, g.plays, g.rate == null ? '' : Math.round(g.rate * 100), g.ok, g.total, ...MODES.map((m) => g.modes?.[m] ?? 0)]);
    const daysRows = [[t('admin.st.day'), t('admin.st.plays')], ...data.days.map((d: any) => [d.day, d.n])];
    download(writeXlsx([{ name: t('admin.st.games'), rows: rows.map((r) => r.map(String)), widths: [28, 8, 8, 8, 8, 12, 10, 10, 8, 8, 8], bold: [0] }, { name: t('admin.st.days'), rows: daysRows.map((r: any[]) => r.map(String)), widths: [14, 10], bold: [0] }]), `quizellige-stats-${data.today}.xlsx`);
  };
  return (
    <div className="stats-admin">
      <div className="profile-stats st-kpis">
        <div><strong>{days.find((d) => d.day === data.today)?.n ?? 0}</strong><span>{t('admin.st.kToday')}</span></div>
        <div><strong>{sumDays(7)}</strong><span>{t('admin.st.k7')}</span></div>
        <div><strong>{sumDays(30)}</strong><span>{t('admin.st.k30')}</span></div>
        <div><strong>{pct(total ? ok / total : null)}</strong><span>{t('admin.st.kRate', { n: total })}</span></div>
        {data.players && <div><strong>{data.players.d7.guests}</strong><span>{t('admin.st.kGuests')}</span></div>}
      </div>

      {data.players && (
        <section className="st-card">
          <h2>{t('admin.st.people')}</h2>
          <div className="st-table-wrap">
            <table className="st-table">
              <thead><tr><th>{t('admin.st.period')}</th><th>{t('admin.st.guests')}</th><th>{t('admin.st.withAcct')}</th><th>{t('admin.st.guestShare')}</th></tr></thead>
              <tbody>
                {(['today', 'd7', 'd30'] as const).map((k) => {
                  const p = data.players[k]; const all = p.guests + p.accounts;
                  return (
                    <tr key={k}>
                      <td>{t(`admin.st.row${k === 'today' ? 'Today' : k.slice(1)}`)}</td>
                      <td><strong>{p.guests}</strong></td><td>{p.accounts}</td>
                      <td><span className="st-rate"><span className="st-track"><i style={{ width: `${all ? (p.guests / all) * 100 : 0}%`, background: '#8B5CF6' }} /></span><b>{all ? pct(p.guests / all) : '–'}</b></span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {(() => { const n = data.playsBy.guest, tot = data.playsBy.guest + data.playsBy.acct; return tot ? <p className="small">{t('admin.st.playsSplit', { pct: pct(n / tot), n, total: tot })}</p> : null; })()}
          <p className="small"><strong>{t('admin.st.accounts', { n: data.accounts })}</strong></p>
          <p className="muted small">{t('admin.st.peopleHint', { date: new Date(data.players.since).toLocaleDateString(lang, { day: 'numeric', month: 'long' }) })}</p>
        </section>
      )}

      <section className="st-card">
        <h2>{t('admin.st.perDay')}</h2>
        {days.length === 0 ? <p className="muted">{t('admin.st.empty')}</p> : (
          <div className="st-bars" role="img" aria-label={t('admin.st.perDay')}>
            {days.map((d) => (
              <div key={d.day} className="st-bar" title={`${d.day} : ${d.n}`}>
                <span className="st-n">{d.n || ''}</span>
                <i style={{ height: `${(d.n / max) * 100}%` }} />
                <small>{new Date(d.day).toLocaleDateString(lang, { day: 'numeric', month: 'numeric' })}</small>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="st-card">
        <div className="st-head">
          <h2>{t('admin.st.games')}</h2>
          <button type="button" className="btn" onClick={exportXlsx}>📊 {t('admin.st.export')}</button>
        </div>
        <p className="muted small">{t('admin.st.gamesHint')}</p>
        <div className="st-table-wrap">
          <table className="st-table">
            <thead>
              <tr>
                <th>{t('admin.st.game')}</th>
                {(['today', 'd7', 'd30', 'plays', 'rate'] as const).map((k) => (
                  <th key={k}><button type="button" className={`text-btn ${sort === k ? 'on' : ''}`} onClick={() => setSort(k)}>{t(`admin.st.${k === 'plays' ? 'total' : k}`)}{sort === k ? ' ▾' : ''}</button></th>
                ))}
                <th>{t('admin.st.modes')}</th>
              </tr>
            </thead>
            <tbody>
              {games.map((g: any) => (
                <Fragment key={g.game}>
                  <tr className={open === g.game ? 'open' : ''}>
                    <td>{g.tracked ? <button type="button" className="text-btn" onClick={() => setOpen(open === g.game ? null : g.game)}>{open === g.game ? '▾' : '▸'} {name(g.game)}</button> : name(g.game)}</td>
                    <td>{g.today}</td><td>{g.d7}</td><td>{g.d30}</td><td>{g.plays}</td>
                    <td><span className="st-rate"><span className="st-track"><i style={{ width: `${(g.rate ?? 0) * 100}%`, background: g.rate == null ? 'transparent' : g.rate < 0.4 ? '#DC2626' : g.rate < 0.7 ? '#F59E0B' : '#16A34A' }} /></span><b>{pct(g.rate)}</b></span></td>
                    <td className="muted small">{MODES.filter((m) => g.modes?.[m]).map((m) => `${t(`admin.st.mode.${m}`)} ${g.modes[m]}`).join(' · ')}</td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {open && (
          <div className="st-detail">
            <div className="st-head"><h2>{name(open)}</h2><button type="button" className="text-btn" onClick={() => setOpen(null)}>✕</button></div>
            <GameQuestions game={open} auth={auth} />
          </div>
        )}
      </section>

      <div className="st-grid">
        <section className="st-card">
          <h2>{t('admin.st.hours')}</h2>
          <div className="st-bars st-hours">
            {data.hours.map((n: number, h: number) => (
              <div key={h} className="st-bar" title={`${h} h : ${n}`}><i style={{ height: `${(n / hmax) * 100}%` }} /><small>{h % 3 === 0 ? `${h}h` : ''}</small></div>
            ))}
          </div>
          <p className="muted small">{t('admin.st.hoursHint')}</p>
        </section>
        <section className="st-card">
          <h2>{t('admin.st.langs')}</h2>
          <ul className="st-split">
            {Object.entries(data.langs as Record<string, number>).sort((a, b) => b[1] - a[1]).map(([l, n]) => (
              <li key={l}><span>{l.toUpperCase()}</span><span className="st-rate"><span className="st-track"><i style={{ width: `${(n / langTot) * 100}%` }} /></span><b>{Math.round((n / langTot) * 100)} %</b></span></li>
            ))}
          </ul>
          <h2>{t('admin.st.modes')}</h2>
          <ul className="st-split">
            {Object.entries(data.modes as Record<string, number>).sort((a, b) => b[1] - a[1]).map(([m, n]) => (
              <li key={m}><span>{t(`admin.st.mode.${m}`)}</span><span className="st-rate"><span className="st-track"><i style={{ width: `${(n / modeTot) * 100}%` }} /></span><b>{Math.round((n / modeTot) * 100)} %</b></span></li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/** Questions d'un jeu : les plus ratées (à vérifier) et les plus réussies (trop faciles ?). */
function GameQuestions({ game, auth }: { game: string; auth: Record<string, string> }) {
  const { t } = useApp();
  const [list, setList] = useState<any[] | null>(null);
  const [view, setView] = useState<'hard' | 'easy' | 'most'>('hard');
  useEffect(() => { api(`/api/admin/stats/${game}`, { headers: auth } as never).then((r) => setList(r.ok ? r.data : [])); }, [game]);
  if (!list) return <div className="loading" />;
  const MIN = 3;
  const enough = list.filter((q) => q.n >= MIN);
  const shown = (view === 'most' ? list : view === 'hard' ? [...enough].sort((a, b) => a.rate - b.rate) : [...enough].sort((a, b) => b.rate - a.rate)).slice(0, 15);
  const text = (q: any) => { if (!q.pk) return q.id; const v = t(q.pk, q.pp ?? {}); return v === q.pk ? q.id : v; };
  return (
    <div className="st-questions">
      <div className="seg">
        {(['hard', 'easy', 'most'] as const).map((v) => <button type="button" key={v} aria-pressed={view === v} onClick={() => setView(v)}>{t(`admin.st.q.${v}`)}</button>)}
      </div>
      <p className="muted small">{t('admin.st.q.hint', { n: list.length, min: MIN })}</p>
      {shown.length === 0 ? <p className="muted">{t('admin.st.empty')}</p> : (
        <ol className="st-qlist">
          {shown.map((q) => (
            <li key={q.id}>
              <span className="st-rate"><span className="st-track"><i style={{ width: `${q.rate * 100}%`, background: q.rate < 0.4 ? '#DC2626' : q.rate < 0.7 ? '#F59E0B' : '#16A34A' }} /></span><b>{pct(q.rate)}</b></span>
              <span dir="auto">{text(q)}{q.a ? <> → <strong>{q.a}</strong></> : null} <span className="muted small">({t('admin.st.q.n', { n: q.n })})</span></span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Logo : garde la transparence (PNG, 400 px max) ; JPEG sur fond blanc si trop lourd. Les SVG passent aussi par le canvas. */
async function shrinkLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
    const w0 = img.naturalWidth || 400, h0 = img.naturalHeight || 400;
    for (const [side, type, q] of [[400, 'image/png', 1], [320, 'image/png', 1], [400, 'image/webp', 0.9], [400, 'image/jpeg', 0.85], [300, 'image/jpeg', 0.75]] as const) {
      const k = Math.min(side / Math.max(w0, h0), file.type === 'image/svg+xml' ? 99 : 1);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w0 * k));
      c.height = Math.max(1, Math.round(h0 * k));
      const ctx = c.getContext('2d')!;
      if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL(type, q);
      if (data.startsWith(`data:${type}`) && data.length - 23 <= MAX_B64) return data;
    }
    throw new Error('too big');
  } finally {
    URL.revokeObjectURL(url);
  }
}

const LOGO_CATS = ['sport', 'tech', 'auto', 'food', 'fashion', 'media', 'travel', 'other'];
const LOGO_TILES = ['', 'sportcult', 'brands'];

/** Image protégée par le mot de passe admin, chargée en blob. */
function AdminImg({ src, pwd }: { src: string; pwd: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let u = '';
    fetch(src, { headers: { Authorization: `Bearer ${pwd}` } }).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b) { u = URL.createObjectURL(b); setUrl(u); } });
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [src]);
  return url ? <img src={url} alt="" /> : <div className="loading" />;
}

/** Marques du monde : logos fournis par les marques (accords), utilisés par le jeu et comme icônes de case. */
function LogosAdmin({ pwd }: { pwd: string }) {
  const { t } = useApp();
  const auth = { Authorization: `Bearer ${pwd}` };
  const [list, setList] = useState<any[] | null>(null);
  const [data, setData] = useState('');
  const [form, setForm] = useState({ fr: '', en: '', es: '', cat: 'other', note: '', tile: '', named: false, country: '' });
  const [prog, setProg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // Sélection de plusieurs logos : accord commun, pack, suppression.
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [flt, setFlt] = useState({ q: '', cat: '', pack: '', noAgr: false });
  const [bulk, setBulk] = useState({ note: '', pack: '' });
  const [sure, setSure] = useState(false);
  const load = () => api('/api/admin/logos', { headers: auth } as never).then((r) => setList(r.ok ? r.data : []));
  useEffect(() => { load(); }, []);
  const pickFile = async (f?: File) => {
    setErr('');
    if (!f) return;
    try { setData(await shrinkLogo(f)); } catch { setErr(t('logo.err')); }
    if (!form.fr) setForm((x) => ({ ...x, fr: f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ') }));
  };
  const add = async () => {
    setBusy(true); setErr('');
    const r = await api('/api/admin/logos', { method: 'POST', headers: auth, body: JSON.stringify({ data, name: { fr: form.fr, en: form.en, es: form.es }, cat: form.cat, note: form.note, tile: form.tile || null, named: form.named, country: form.country }) } as never);
    setBusy(false);
    if (!r.ok) return setErr(t('logo.err'));
    setData(''); setForm({ fr: '', en: '', es: '', cat: form.cat, note: '', tile: '', named: false, country: '' });
    loadBrandsFresh(); load();
  };
  const save = async (l: any) => {
    const r = await api(`/api/admin/logos/${l.id}`, { method: 'PUT', headers: auth, body: JSON.stringify({ name: l.name, cat: l.cat, note: l.note ?? '', tile: l.tile || null, named: !!l.named, country: l.country ?? '', pack: l.pack ?? '' }) } as never);
    if (!r.ok) setErr(t('logo.err'));
    loadBrandsFresh(); load();
  };
  const del = async (id: string) => { await api(`/api/admin/logos/${id}`, { method: 'DELETE', headers: auth } as never); loadBrandsFresh(); load(); };
  // Lot préparé à partir d'un dossier de logos : { format: 'quizellige-logos', logos: [{ data, name, cat, named, country, note }] }.
  const importBatch = async (f?: File) => {
    if (!f) return;
    setErr(''); setProg('');
    let batch: any;
    try { batch = JSON.parse(await f.text()); } catch { batch = null; }
    if (batch?.format !== 'quizellige-logos' || !Array.isArray(batch.logos)) return setErr(t('logo.badFile'));
    let ok = 0, skip = 0, ko = 0;
    for (const [i, l] of batch.logos.entries()) {
      setProg(t('logo.importing', { n: i + 1, total: batch.logos.length }));
      const r = await api('/api/admin/logos', { method: 'POST', headers: auth, body: JSON.stringify(l) } as never);
      if (r.ok) ok++; else if ((r.data as any)?.error === 'logo.duplicate') skip++; else ko++;
    }
    setProg(t('logo.imported', { ok, skip, ko }));
    loadBrandsFresh(); load();
  };
  const runBulk = async (patch: any) => {
    setErr(''); setBusy(true);
    const r = await api('/api/admin/logos/bulk', { method: 'POST', headers: auth, body: JSON.stringify({ ids: [...sel], ...patch }) } as never);
    setBusy(false); setSure(false);
    if (!r.ok) return setErr(t('logo.err'));
    setProg(t('logo.bulkDone', { n: sel.size }));
    if (patch.delete) setSel(new Set());
    loadBrandsFresh(); load();
  };
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const edit = (id: string, patch: any) => setList((xs) => xs!.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  if (!list) return <div className="loading" />;
  const packs = [...new Set(list.map((l) => l.pack).filter(Boolean))].sort() as string[];
  const q = flt.q.trim().toLowerCase();
  const shown = list.filter((l) => (!q || [l.name.fr, l.name.en, l.name.es, l.note ?? ''].some((x) => x.toLowerCase().includes(q)))
    && (!flt.cat || l.cat === flt.cat) && (!flt.pack || (flt.pack === '-' ? !l.pack : l.pack === flt.pack)) && (!flt.noAgr || !l.note));
  return (
    <div className="stack">
      <p className="muted">{t('logo.hint')}</p>
      <label className="btn ghost" style={{ alignSelf: 'flex-start' }}>📦 {t('logo.import')}<input type="file" accept="application/json,.json" hidden onChange={(e) => { importBatch(e.target.files?.[0]); e.target.value = ''; }} /></label>
      {prog && <p role="status">{prog}</p>}
      <h3>{t('logo.add')}</h3>
      <div className="logo-admin-form">
        <label>{t('logo.file')}<input type="file" accept="image/png,image/svg+xml,image/jpeg,image/webp" onChange={(e) => pickFile(e.target.files?.[0])} /></label>
        {data && <img src={data} alt="" style={{ height: 70, objectFit: 'contain', background: '#fff', borderRadius: 10, padding: 4 }} />}
        <label>{t('logo.name')} (FR)<input value={form.fr} maxLength={60} onChange={(e) => setForm({ ...form, fr: e.target.value })} /></label>
        <label>{t('logo.name')} (EN)<input value={form.en} maxLength={60} placeholder={form.fr} onChange={(e) => setForm({ ...form, en: e.target.value })} /></label>
        <label>{t('logo.name')} (ES)<input value={form.es} maxLength={60} placeholder={form.fr} onChange={(e) => setForm({ ...form, es: e.target.value })} /></label>
        <label>{t('logo.cat')}<select value={form.cat} onChange={(e) => setForm({ ...form, cat: e.target.value })}>{LOGO_CATS.map((c) => <option key={c} value={c}>{t(`logo.c.${c}`)}</option>)}</select></label>
        <label>{t('logo.note')}<input value={form.note} maxLength={200} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
        <label>{t('logo.country')}<input value={form.country} maxLength={2} onChange={(e) => setForm({ ...form, country: e.target.value.toUpperCase() })} /></label>
        <label className="row"><input type="checkbox" checked={form.named} onChange={(e) => setForm({ ...form, named: e.target.checked })} /> {t('logo.named')}</label>
        <label>{t('logo.tile')}<select value={form.tile} onChange={(e) => setForm({ ...form, tile: e.target.value })}>{LOGO_TILES.map((g) => <option key={g} value={g}>{g ? t(`cat.${g}`) : t('logo.tileNone')}</option>)}</select></label>
        <button type="button" className="btn primary" disabled={!data || !form.fr.trim() || busy} onClick={add}>{t('logo.add')}</button>
      </div>
      {err && <p className="error">{err}</p>}
      <h3>{t('logo.count', { n: list.length })}</h3>
      <div className="logo-filters">
        <input type="search" value={flt.q} placeholder={t('logo.search')} onChange={(e) => setFlt({ ...flt, q: e.target.value })} />
        <select value={flt.cat} onChange={(e) => setFlt({ ...flt, cat: e.target.value })} aria-label={t('logo.cat')}><option value="">{t('logo.allCats')}</option>{LOGO_CATS.map((c) => <option key={c} value={c}>{t(`logo.c.${c}`)}</option>)}</select>
        <select value={flt.pack} onChange={(e) => setFlt({ ...flt, pack: e.target.value })} aria-label={t('logo.pack')}><option value="">{t('logo.allPacks')}</option><option value="-">{t('logo.noPack')}</option>{packs.map((p) => <option key={p} value={p}>📦 {p} ({list.filter((l) => l.pack === p).length})</option>)}</select>
        <label className="row"><input type="checkbox" checked={flt.noAgr} onChange={(e) => setFlt({ ...flt, noAgr: e.target.checked })} /> {t('logo.onlyNoAgr', { n: list.filter((l) => !l.note).length })}</label>
      </div>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        <button type="button" className="text-btn" onClick={() => setSel(new Set([...sel, ...shown.map((l) => l.id)]))}>{t('logo.selectShown', { n: shown.length })}</button>
        {sel.size > 0 && <button type="button" className="text-btn" onClick={() => setSel(new Set())}>{t('logo.selectNone')}</button>}
      </div>
      {sel.size > 0 && (
        <div className="logo-bulk" role="region" aria-label={t('logo.selected', { n: sel.size })}>
          <strong>{t('logo.selected', { n: sel.size })}</strong>
          <div className="logo-bulk-row">
            <input value={bulk.note} maxLength={200} placeholder={t('logo.note')} onChange={(e) => setBulk({ ...bulk, note: e.target.value })} />
            <button type="button" className="btn primary" disabled={busy || !bulk.note.trim()} onClick={() => runBulk({ note: bulk.note })}>{t('logo.applyNote')}</button>
          </div>
          <div className="logo-bulk-row">
            <input value={bulk.pack} maxLength={40} list="logo-packs" placeholder={t('logo.packName')} onChange={(e) => setBulk({ ...bulk, pack: e.target.value })} />
            <datalist id="logo-packs">{packs.map((p) => <option key={p} value={p} />)}</datalist>
            <button type="button" className="btn primary" disabled={busy || !bulk.pack.trim()} onClick={() => runBulk({ pack: bulk.pack })}>{t('logo.savePack')}</button>
          </div>
          <div className="logo-bulk-row">
            <button type="button" className="text-btn" disabled={busy} onClick={() => runBulk({ pack: '' })}>{t('logo.removePack')}</button>
            {!sure ? <button type="button" className="text-btn danger" onClick={() => setSure(true)}>{t('logo.deleteSel', { n: sel.size })}</button>
              : <><span>{t('logo.sure', { n: sel.size })}</span><button type="button" className="btn primary danger" disabled={busy} onClick={() => runBulk({ delete: true })}>{t('logo.delete')}</button><button type="button" className="text-btn" onClick={() => setSure(false)}>{t('logo.cancel')}</button></>}
          </div>
        </div>
      )}
      <div className="logo-admin-grid">
        {shown.map((l) => (
          <div key={l.id} className={`logo-admin-card ${sel.has(l.id) ? 'picked' : ''}`}>
            <label className="logo-pick"><input type="checkbox" checked={sel.has(l.id)} onChange={() => toggle(l.id)} /> {l.pack ? `📦 ${l.pack}` : t('logo.select')}</label>
            <AdminImg src={`/api/admin/logos/${l.id}/img`} pwd={pwd} />
            <input value={l.name.fr} maxLength={60} onChange={(e) => edit(l.id, { name: { ...l.name, fr: e.target.value } })} aria-label={`${t('logo.name')} FR`} />
            <input value={l.name.en} maxLength={60} onChange={(e) => edit(l.id, { name: { ...l.name, en: e.target.value } })} aria-label={`${t('logo.name')} EN`} />
            <input value={l.name.es} maxLength={60} onChange={(e) => edit(l.id, { name: { ...l.name, es: e.target.value } })} aria-label={`${t('logo.name')} ES`} />
            <select value={l.cat} onChange={(e) => edit(l.id, { cat: e.target.value })} aria-label={t('logo.cat')}>{LOGO_CATS.map((c) => <option key={c} value={c}>{t(`logo.c.${c}`)}</option>)}</select>
            <input value={l.note ?? ''} maxLength={200} placeholder={t('logo.noAgreement')} className={l.note ? '' : 'missing'} onChange={(e) => edit(l.id, { note: e.target.value })} />
            <input value={l.country ?? ''} maxLength={2} placeholder={t('logo.country')} onChange={(e) => edit(l.id, { country: e.target.value.toUpperCase() })} />
            <label className="logo-named"><input type="checkbox" checked={!!l.named} onChange={(e) => edit(l.id, { named: e.target.checked })} /> {t('logo.named')}</label>
            <select value={l.tile ?? ''} onChange={(e) => edit(l.id, { tile: e.target.value })} aria-label={t('logo.tile')}>{LOGO_TILES.map((g) => <option key={g} value={g}>{g ? `🖼️ ${t(`cat.${g}`)}` : `🖼️ ${t('logo.tileNone')}`}</option>)}</select>
            <div className="row"><button type="button" className="btn primary" onClick={() => save(l)}>{t('logo.save')}</button><button type="button" className="text-btn danger" onClick={() => del(l.id)}>{t('logo.delete')}</button></div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Ciné mystère : import du dossier (lots .json), accord de l'ayant droit par groupe d'images. */
/** Quiz de fans : logo ou affiche de chaque collection, montré dans le jeu une fois l'accord noté. */
async function coverData(f: File): Promise<string> {
  // Toute image (SVG compris) est redessinée en WebP, 800 px au plus : fichier léger et sans script.
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    await new Promise((ok, ko) => { img.onload = ok; img.onerror = ko; img.src = url; });
    for (const max of [800, 600, 420]) {
      const k = Math.min(1, max / Math.max(img.naturalWidth || max, img.naturalHeight || max));
      const c = document.createElement('canvas');
      c.width = Math.round((img.naturalWidth || max) * k); c.height = Math.round((img.naturalHeight || max) * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      const d = c.toDataURL('image/webp', 0.88);
      if (d.length < 650_000) return d.startsWith('data:image/webp') ? d : c.toDataURL('image/png');
    }
    throw new Error('big');
  } finally { URL.revokeObjectURL(url); }
}
function FansCovers({ pwd, counts }: { pwd: string; counts: Record<string, number> }) {
  const { t, lang } = useApp();
  const auth = { Authorization: `Bearer ${pwd}` };
  const [list, setList] = useState<{ pack: string; ok: boolean; note?: string; at: number }[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
  const load = () => api('/api/admin/fans/covers', { headers: auth } as never).then((r) => setList(r.ok ? (r.data as any[]) : []));
  useEffect(() => { load(); }, []);
  const save = async (pack: string, b: { img?: string; ok?: boolean }) => {
    setMsg('');
    const cur = list?.find((c) => c.pack === pack);
    const r = await api('/api/admin/fans/cover', { method: 'POST', headers: auth, body: JSON.stringify({ pack, ok: b.ok ?? cur?.ok ?? false, note: notes[pack] ?? cur?.note ?? '', img: b.img }) } as never);
    setMsg(r.ok ? t('admin.fansSaved') : t('logo.err'));
    load();
  };
  const upload = async (pack: string, f?: File) => { if (f) try { await save(pack, { img: await coverData(f) }); } catch { setMsg(t('logo.err')); } };
  const del = async (pack: string) => { await api(`/api/admin/fans/cover/${pack}`, { method: 'DELETE', headers: auth } as never); load(); };
  return (
    <details className="fans-admin" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary><strong>⭐ {t('admin.fansCovers')}</strong> <span className="muted">({list?.filter((c) => c.ok).length ?? 0}/{Object.keys(FANS_PACKS).length})</span></summary>
      <p className="muted">{t('admin.fansCoversHint')}</p>
      {msg && <p role="status">{msg}</p>}
      {open && list && (
        <div className="cine-admin-grid">
          {Object.keys(FANS_PACKS).map((p) => {
            const c = list.find((x) => x.pack === p);
            return (
              <div key={p} className="cine-card">
                {c ? <AdminImg src={`/api/admin/fans/cover/${p}?v=${c.at}`} pwd={pwd} /> : <div className="fans-cover"><b>{t('admin.fansNone')}</b></div>}
                <b>{fansPackName(p, lang)}</b>
                <span className="muted">{t('fans.count', { n: counts[p] ?? 0 })}</span>
                <label className="text-btn">🖼️ {t('admin.fansUpload')}<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(e) => { upload(p, e.target.files?.[0]); e.target.value = ''; }} /></label>
                {c && <>
                  <input value={notes[p] ?? c.note ?? ''} maxLength={200} placeholder={t('admin.fansNote')} onChange={(e) => setNotes({ ...notes, [p]: e.target.value })} />
                  <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={c.ok} disabled={!c.ok && !(notes[p] ?? c.note ?? '').trim()} onChange={(e) => save(p, { ok: e.target.checked })} /> {t('admin.fansOk')}</label>
                  <span className={`st ${c.ok ? 'ok' : ''}`}>{c.ok ? `✅ ${t('cine.a.ok')}` : `⏳ ${t('cine.a.wait')}`}</span>
                  <button type="button" className="text-btn danger" onClick={() => del(p)}>{t('admin.fansRemove')}</button>
                </>}
              </div>
            );
          })}
        </div>
      )}
    </details>
  );
}

function CineAdmin({ pwd }: { pwd: string }) {
  const { t, lang } = useApp();
  const auth = { Authorization: `Bearer ${pwd}` };
  const [list, setList] = useState<any[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [flt, setFlt] = useState({ q: '', prov: '', pack: '', st: '' });
  const [note, setNote] = useState('');
  const [prog, setProg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(60);
  const load = () => api('/api/admin/cine', { headers: auth } as never).then((r) => setList(r.ok ? (r.data as any[]) : []));
  useEffect(() => { load(); }, []);
  const importFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setErr(''); setBusy(true);
    let ok = 0, ko = 0, n = 0, total = 0;
    const batches: any[][] = [];
    for (const f of [...files]) {
      try { const b = JSON.parse(await f.text()); if (b?.format === 'quizellige-cine' && Array.isArray(b.items)) { batches.push(b.items); total += b.items.length; } else ko++; } catch { ko++; }
    }
    for (const items of batches) for (const it of items) {
      setProg(t('cine.a.importing', { n: ++n, total }));
      const r = await api('/api/admin/cine', { method: 'POST', headers: auth, body: JSON.stringify(it) } as never);
      if (r.ok) ok++; else ko++;
    }
    setBusy(false);
    setProg(t('cine.a.imported', { ok, ko }));
    load();
  };
  const rights = async (ok: boolean) => {
    setErr(''); setBusy(true);
    const r = await api('/api/admin/cine/rights', { method: 'POST', headers: auth, body: JSON.stringify({ ids: [...sel], ok, note }) } as never);
    setBusy(false);
    if (!r.ok) return setErr(t('logo.err'));
    setProg(t('cine.a.bulkDone', { n: sel.size }));
    load();
  };
  if (!list) return <div className="loading" />;
  // Filtre par ayant droit quand le dossier l'indique (accords demandés par groupe), sinon par provenance du visuel.
  const src = (c: any) => c.holder || c.prov;
  const provs = [...new Set(list.map(src).filter(Boolean))].sort() as string[];
  const packs = [...new Set(list.flatMap((c) => c.packs))].sort() as string[];
  const q = flt.q.trim().toLowerCase();
  const shown = list.filter((c) => (!q || `${c.id} ${c.film} ${c.answer} ${c.note ?? ''} ${c.holder ?? ''}`.toLowerCase().includes(q))
    && (!flt.prov || src(c) === flt.prov) && (!flt.pack || c.packs.includes(flt.pack)) && (!flt.st || (flt.st === 'ok' ? c.ok : !c.ok)));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <div className="stack">
      <p className="muted">{t('cine.a.hint')}</p>
      <label className="btn ghost" style={{ alignSelf: 'flex-start' }}>📦 {t('cine.a.import')}<input type="file" accept="application/json,.json" multiple hidden disabled={busy} onChange={(e) => { importFiles(e.target.files); e.target.value = ''; }} /></label>
      {prog && <p role="status">{prog}</p>}
      {err && <p className="error">{err}</p>}
      <h3>{t('cine.a.stats', { ok: list.filter((c) => c.ok).length, total: list.length })}</h3>
      <div className="logo-filters">
        <input type="search" value={flt.q} placeholder={t('cine.a.search')} onChange={(e) => setFlt({ ...flt, q: e.target.value })} />
        <select value={flt.prov} onChange={(e) => setFlt({ ...flt, prov: e.target.value })}><option value="">{t('cine.a.allProv')}</option>{provs.map((p) => <option key={p} value={p}>{p} ({list.filter((c) => src(c) === p).length})</option>)}</select>
        <select value={flt.pack} onChange={(e) => setFlt({ ...flt, pack: e.target.value })}><option value="">{t('cine.a.allPacks')}</option>{packs.map((p) => <option key={p} value={p}>{p.startsWith('fans_') ? `⭐ ${fansPackName(p, lang)}` : t(`cine.p.${p}`)} ({list.filter((c) => c.packs.includes(p)).length})</option>)}</select>
        <select value={flt.st} onChange={(e) => setFlt({ ...flt, st: e.target.value })}><option value="">{t('cine.a.allStatus')}</option><option value="ok">{t('cine.a.okOnly')}</option><option value="wait">{t('cine.a.waitOnly')}</option></select>
      </div>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        <button type="button" className="text-btn" onClick={() => setSel(new Set([...sel, ...shown.map((c) => c.id)]))}>{t('logo.selectShown', { n: shown.length })}</button>
        {sel.size > 0 && <button type="button" className="text-btn" onClick={() => setSel(new Set())}>{t('logo.selectNone')}</button>}
      </div>
      {sel.size > 0 && (
        <div className="logo-bulk">
          <strong>{t('cine.a.selected', { n: sel.size })}</strong>
          <div className="logo-bulk-row">
            <input value={note} maxLength={200} placeholder={t('cine.a.note')} onChange={(e) => setNote(e.target.value)} />
            <button type="button" className="btn primary" disabled={busy || !note.trim()} onClick={() => rights(true)}>✅ {t('cine.a.grant')}</button>
          </div>
          <div className="logo-bulk-row"><button type="button" className="text-btn danger" disabled={busy} onClick={() => rights(false)}>{t('cine.a.revoke')}</button></div>
        </div>
      )}
      <FansCovers pwd={pwd} counts={Object.fromEntries(Object.keys(FANS_PACKS).map((p) => [p, list.filter((c) => c.packs.includes(p)).length]))} />
      <div className="cine-admin-grid">
        {shown.slice(0, more).map((c) => (
          <label key={c.id} className={`cine-card ${sel.has(c.id) ? 'picked' : ''}`}>
            {c.noImg ? <span className="cine-txt" dir="auto">{c.hints ? `💡 ${c.hints.join(' · ')}` : c.q}</span> : <AdminImg src={`/api/admin/cine/${c.id}/3`} pwd={pwd} />}
            <span className="row" style={{ gap: 6 }}><input type="checkbox" checked={sel.has(c.id)} onChange={() => toggle(c.id)} /> <b>{c.id}</b></span>
            <span>{c.answer}</span>
            <span className="muted">{src(c)}</span>
            <span className={`st ${c.ok ? 'ok' : ''}`} title={c.note ?? c.rights}>{c.ok ? `✅ ${t('cine.a.ok')}` : `⏳ ${t('cine.a.wait')}`}</span>
          </label>
        ))}
      </div>
      {shown.length > more && <button type="button" className="btn ghost" onClick={() => setMore(more + 120)}>+ {shown.length - more}</button>}
    </div>
  );
}

/** Calendrier de l'Avent : participation par case, classement complet (Excel), aperçu des questions, mode démo. */
function AdventAdmin({ pwd }: { pwd: string }) {
  const { t, lang, go } = useApp();
  const [data, setData] = useState<any>(null);
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState(1);
  const [prev, setPrev] = useState<any>(null);
  const auth = { Authorization: `Bearer ${pwd}` };
  useEffect(() => { api('/api/admin/stats/advent-board', { headers: auth } as never).then((r) => (r.ok ? setData(r.data) : setFailed(true))); }, []);
  useEffect(() => { setPrev(null); api(`/api/advent-preview?day=${day}`, { headers: auth } as never).then((r) => r.ok && setPrev(r.data)); }, [day]);
  if (failed) return <p className="error">{t('admin.statsError')}</p>;
  if (!data) return <div className="loading" />;
  const nm = (n: any) => n?.[lang] ?? n?.fr ?? '';
  const exportXlsx = () => {
    const rows = [[t('adv.a.rank'), t('adv.a.player'), t('adv.a.country'), t('adv.pts'), t('adv.a.time'), t('adv.a.done')], ...data.general.map((r: any) => [r.rank, r.p, r.c ?? '', r.pts, Math.round(r.ms / 1000), r.n])];
    const days = [[t('adv.h.day'), t('adv.h.theme'), t('adv.a.players'), t('adv.a.official'), t('adv.a.avg')], ...data.days.map((d: any) => [d.day, nm(data.themes[d.day - 1]?.n), d.players, d.official, d.avg])];
    download(writeXlsx([{ name: t('adv.tab.general'), rows: rows.map((r: any[]) => r.map(String)), widths: [8, 24, 8, 10, 10, 10], bold: [0] }, { name: t('adv.a.days'), rows: days.map((r: any[]) => r.map(String)), widths: [8, 36, 10, 10, 10], bold: [0] }]), `quizellige-avent-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };
  const demo = () => { setAdventDemo(day, data.themes); go('advent'); window.scrollTo(0, 0); };
  return (
    <div className="stats-admin adv-admin">
      <div className="profile-stats st-kpis">
        <div><strong>{data.players}</strong><span>{t('adv.a.players')}</span></div>
        <div><strong>{data.today < 1 ? '—' : Math.min(data.today, 24)}</strong><span>{t('adv.a.today')}</span></div>
        <div><strong>{data.days.reduce((s: number, d: any) => s + d.players, 0)}</strong><span>{t('adv.a.plays')}</span></div>
      </div>
      <div className="st-actions"><button type="button" className="btn ghost" onClick={exportXlsx}>📊 {t('adv.a.export')}</button></div>
      <h3>{t('adv.a.days')}</h3>
      <div className="st-table-wrap"><table className="st-table">
        <thead><tr><th>{t('adv.h.day')}</th><th>{t('adv.h.theme')}</th><th>{t('adv.a.players')}</th><th>{t('adv.a.official')}</th><th>{t('adv.a.avg')}</th></tr></thead>
        <tbody>{data.days.map((d: any) => <tr key={d.day}><td>{d.day}</td><td>{data.themes[d.day - 1]?.e} {nm(data.themes[d.day - 1]?.n)}</td><td>{d.players}</td><td>{d.official}</td><td>{d.avg}/10</td></tr>)}</tbody>
      </table></div>
      <h3>{t('adv.tab.general')}</h3>
      {data.general.length ? <ol className="adv-list">{data.general.slice(0, 20).map((r: any) => <li key={r.rank}><span>{r.rank}</span><span>{r.p}</span><span>{r.pts}</span><span className="muted">{Math.round(r.ms / 1000)} s</span></li>)}</ol> : <p className="muted">{t('adv.noRanking')}</p>}
      <h3>{t('adv.a.preview')}</h3>
      <div className="adv-admin-pick">
        <label>{t('adv.h.day')} <select value={day} onChange={(e) => setDay(Number(e.target.value))}>{Array.from({ length: 24 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>
        <button type="button" className="btn primary" onClick={demo}>▶️ {t('adv.a.demo')}</button>
      </div>
      <p className="muted small">{t('adv.a.demoHint')}</p>
      {prev ? <AdventEditor key={day} day={day} pwd={pwd} original={prev} edit={data.edit} onSaved={(e) => setData({ ...data, edit: e, themes: data.themes.map((x: any, i: number) => e.themes?.[i + 1] ?? (i + 1 === day ? prev.theme : x)) })} /> : <div className="loading" />}
      <AdventSteps pwd={pwd} steps={data.edit?.steps} onSaved={(e) => setData({ ...data, edit: e })} />
    </div>
  );
}

type AdvQ = { tier: 1 | 2 | 3; q: Record<string, string>; a: Record<string, string>[]; e?: string };
/** Modifier une case : thème et 10 questions (bonne réponse en premier), en français, anglais et espagnol. */
function AdventEditor({ day, pwd, original, edit, onSaved }: { day: number; pwd: string; original: any; edit: any; onSaved: (e: any) => void }) {
  const { t } = useApp();
  const auth = { Authorization: `Bearer ${pwd}` };
  const base = () => ({
    theme: structuredClone(edit?.themes?.[day] ?? original.theme),
    questions: structuredClone((edit?.questions?.[day] ?? original.questions.map((q: any) => ({ tier: q.tier, q: q.q, a: q.a, e: q.emoji })))) as AdvQ[],
  });
  const [d, setD] = useState(base);
  const [msg, setMsg] = useState('');
  const changed = !!(edit?.themes?.[day] || edit?.questions?.[day]);
  const upd = (f: (x: typeof d) => void) => setD((x) => { const y = structuredClone(x); f(y); return y; });
  const save = async (body: any) => {
    setMsg('');
    const r = await api('/api/admin/stats/advent-edit', { headers: auth, body } as never);
    if (r.ok) { onSaved(r.data); setMsg(t('adv.e.saved')); } else setMsg(t('adv.e.error'));
  };
  const L = ['fr', 'en', 'es'];
  return (
    <div className="adv-edit">
      <div className="adv-edit-theme">
        <label>{t('adv.e.emoji')} <input value={d.theme.e} onChange={(e) => upd((x) => { x.theme.e = e.target.value; })} maxLength={8} size={3} /></label>
        {L.map((l) => <label key={l}>{t('adv.h.theme')} ({l.toUpperCase()}) <input value={d.theme.n[l] ?? ''} onChange={(e) => upd((x) => { x.theme.n[l] = e.target.value; })} /></label>)}
      </div>
      <ol className="adv-edit-qs">
        {d.questions.map((q, i) => (
          <li key={i}>
            <div className="adv-edit-row">
              <select value={q.tier} onChange={(e) => upd((x) => { x.questions[i].tier = Number(e.target.value) as 1 | 2 | 3; })}>
                {[1, 2, 3].map((n) => <option key={n} value={n}>{[t('diff.easy'), t('diff.medium'), t('diff.hard')][n - 1]}</option>)}
              </select>
              <input className="adv-edit-e" value={q.e ?? ''} onChange={(e) => upd((x) => { x.questions[i].e = e.target.value; })} maxLength={8} size={3} aria-label={t('adv.e.emoji')} />
              <input className="adv-edit-q" value={q.q.fr} onChange={(e) => upd((x) => { x.questions[i].q.fr = e.target.value; })} aria-label={t('adv.e.question')} />
            </div>
            <div className="adv-edit-answers">
              {q.a.map((a, k) => <input key={k} className={k === 0 ? 'good' : ''} value={a.fr} onChange={(e) => upd((x) => { x.questions[i].a[k].fr = e.target.value; })} aria-label={k === 0 ? t('adv.e.good') : t('adv.e.bad')} placeholder={k === 0 ? t('adv.e.good') : t('adv.e.bad')} />)}
            </div>
            <details>
              <summary>{t('adv.e.translations')}</summary>
              {['en', 'es'].map((l) => (
                <div key={l} className="adv-edit-tr">
                  <input value={q.q[l] ?? ''} onChange={(e) => upd((x) => { x.questions[i].q[l] = e.target.value; })} placeholder={`${t('adv.e.question')} (${l.toUpperCase()})`} />
                  {q.a.map((a, k) => <input key={k} className={k === 0 ? 'good' : ''} value={a[l] ?? ''} onChange={(e) => upd((x) => { x.questions[i].a[k][l] = e.target.value; })} placeholder={`${k === 0 ? t('adv.e.good') : t('adv.e.bad')} (${l.toUpperCase()})`} />)}
                </div>
              ))}
            </details>
          </li>
        ))}
      </ol>
      <div className="adv-edit-actions">
        <button type="button" className="btn primary" onClick={() => save({ day, theme: d.theme, questions: d.questions })}>💾 {t('adv.e.save')}</button>
        {changed && <button type="button" className="btn ghost" onClick={() => { save({ day, theme: null, questions: null }).then(() => setD({ theme: structuredClone(original.theme), questions: original.questions.map((q: any) => ({ tier: q.tier, q: structuredClone(q.q), a: structuredClone(q.a), e: q.emoji })) })); }}>↩️ {t('adv.e.reset')}</button>}
        {changed && <span className="muted small">{t('adv.e.modified')}</span>}
        {msg && <span role="status">{msg}</span>}
      </div>
      <p className="muted small">{t('adv.e.hint')}</p>
    </div>
  );
}

/** Paliers des autocollants (nombre de cases terminées). */
function AdventSteps({ pwd, steps, onSaved }: { pwd: string; steps?: number[]; onSaved: (e: any) => void }) {
  const { t } = useApp();
  const [s, setS] = useState<number[]>(steps ?? [6, 12, 18, 24]);
  const [msg, setMsg] = useState('');
  const names = ['🍪', '⛄', '🦌', '🎅'];
  const save = async () => {
    const r = await api('/api/admin/stats/advent-edit', { headers: { Authorization: `Bearer ${pwd}` }, body: { steps: s } } as never);
    if (r.ok) { onSaved(r.data); setMsg(t('adv.e.saved')); } else setMsg(t('adv.e.error'));
  };
  return (
    <div className="adv-edit">
      <h3>{t('adv.e.rewards')}</h3>
      <div className="adv-edit-steps">
        {s.map((n, i) => <label key={i}>{names[i]} <input type="number" min={1} max={24} value={n} onChange={(e) => setS(s.map((x, k) => (k === i ? Number(e.target.value) : x)))} /> {t('adv.a.done').toLowerCase()}</label>)}
      </div>
      <div className="adv-edit-actions"><button type="button" className="btn primary" onClick={save}>💾 {t('adv.e.save')}</button>{msg && <span role="status">{msg}</span>}</div>
    </div>
  );
}
