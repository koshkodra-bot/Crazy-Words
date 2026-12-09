import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { MODES } from '../../../shared/modes';
import type { Difficulty, GameResult, GameSettings, ModeId, Term, TermStatus } from '../../../shared/types';
import { Logo } from '../components/ui';
import { api, ApiError, adminToken } from '../lib/api';
import './admin.css';

type Tab = 'review' | 'terms' | 'ai' | 'settings' | 'results' | 'backup';
const DIFF = ['', 'Leicht', 'Mittel', 'Schwer'];
const STATUS_LABEL: Record<TermStatus, string> = { approved: 'Freigegeben', pending: 'Zu prüfen', rejected: 'Abgelehnt' };

export default function Admin() {
  const [authed, setAuthed] = useState(!!adminToken.get());
  const [tab, setTab] = useState<Tab>('review');
  const [terms, setTerms] = useState<Term[]>([]);
  const [toast, setToast] = useState('');

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 3500);
  };
  const load = useCallback(async () => {
    try {
      setTerms((await api<{ terms: Term[] }>('/terms')).terms);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setAuthed(false);
    }
  }, []);
  useEffect(() => {
    if (authed) load();
  }, [authed, load]);

  if (!authed) return <Login onDone={() => setAuthed(true)} />;
  const pending = terms.filter((t) => t.status === 'pending').length;

  const ctx = { terms, reload: load, flash };
  return (
    <main className="admin">
      <header className="admin-top">
        <Link to="/">
          <Logo size={32} />
        </Link>
        <span className="pill">Admin</span>
        <span className="spacer" />
        <button className="btn small ghost" onClick={() => (adminToken.clear(), setAuthed(false))}>
          Abmelden
        </button>
      </header>
      <nav className="admin-tabs">
        {(
          [
            ['review', `Freigabe${pending ? ` (${pending})` : ''}`],
            ['terms', 'Begriffe'],
            ['ai', 'KI-Assistent'],
            ['settings', 'Spiel-Standards'],
            ['results', 'Ergebnisse'],
            ['backup', 'Sicherung'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      <section className="admin-body">
        {tab === 'review' && <Review {...ctx} />}
        {tab === 'terms' && <Terms {...ctx} />}
        {tab === 'ai' && <AiPanel {...ctx} goReview={() => setTab('review')} />}
        {tab === 'settings' && <SettingsPanel flash={flash} />}
        {tab === 'results' && <Results />}
        {tab === 'backup' && <Backup {...ctx} />}
      </section>
      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}

interface Ctx {
  terms: Term[];
  reload: () => Promise<void>;
  flash: (m: string) => void;
}

function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  return (
    <main className="admin login">
      <Logo size={48} />
      <form
        className="card login-card"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const r = await api<{ token: string }>('/login', { body: { password: pw } });
            adminToken.set(r.token);
            onDone();
          } catch (e: any) {
            setErr(e.message);
          }
        }}
      >
        <h1>Adminbereich</h1>
        <label className="field">
          <span>Passwort</span>
          <input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus autoComplete="current-password" />
        </label>
        {err && <p className="error">{err}</p>}
        <button className="btn pink block">Anmelden</button>
      </form>
    </main>
  );
}

// ---------------------------------------------------------------- Bearbeitbare Zeile
function TermRow({ t, selected, onSelect, onChanged, actions }: { t: Term; selected: boolean; onSelect: (v: boolean) => void; onChanged: () => void; actions: React.ReactNode }) {
  const [text, setText] = useState(t.text);
  const [cat, setCat] = useState(t.category);
  useEffect(() => {
    setText(t.text);
    setCat(t.category);
  }, [t.text, t.category]);
  const save = async (patch: Partial<Term>) => {
    await api(`/terms/${t.id}`, { method: 'PATCH', body: patch });
    onChanged();
  };
  return (
    <tr>
      <td>
        <input type="checkbox" checked={selected} onChange={(e) => onSelect(e.target.checked)} aria-label={`${t.text} auswählen`} />
      </td>
      <td>
        <input className="cell" value={text} onChange={(e) => setText(e.target.value)} onBlur={() => text !== t.text && save({ text })} />
        {t.note && <small className="note">{t.note}</small>}
      </td>
      <td>
        <input className="cell" value={cat} list="cats" onChange={(e) => setCat(e.target.value)} onBlur={() => cat !== t.category && save({ category: cat })} />
      </td>
      <td>
        <select className="cell" value={t.difficulty} onChange={(e) => save({ difficulty: Number(e.target.value) as Difficulty })}>
          <option value={1}>Leicht</option>
          <option value={2}>Mittel</option>
          <option value={3}>Schwer</option>
        </select>
      </td>
      <td className="actions">{actions}</td>
    </tr>
  );
}

function useSelection(ids: string[]) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  useEffect(() => setSel((s) => new Set([...s].filter((id) => ids.includes(id)))), [ids.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    sel,
    has: (id: string) => sel.has(id),
    set: (id: string, v: boolean) => setSel((s) => (v ? new Set([...s, id]) : new Set([...s].filter((x) => x !== id)))),
    all: (v: boolean) => setSel(v ? new Set(ids) : new Set()),
    clear: () => setSel(new Set()),
  };
}

function CategoryList({ terms }: { terms: Term[] }) {
  const cats = [...new Set(terms.map((t) => t.category))].sort();
  return (
    <datalist id="cats">
      {cats.map((c) => (
        <option key={c} value={c} />
      ))}
    </datalist>
  );
}

// ---------------------------------------------------------------- Freigabe
function Review({ terms, reload, flash }: Ctx) {
  const pending = terms.filter((t) => t.status === 'pending');
  const s = useSelection(pending.map((t) => t.id));
  const bulk = async (status: TermStatus | 'delete', ids = [...s.sel]) => {
    if (!ids.length) return;
    await api('/terms/bulk', { body: status === 'delete' ? { ids, action: 'delete' } : { ids, patch: { status } } });
    s.clear();
    await reload();
    flash(`${ids.length} Begriff(e) ${status === 'approved' ? 'freigegeben' : status === 'rejected' ? 'abgelehnt' : 'gelöscht'}.`);
  };
  if (!pending.length)
    return (
      <div className="empty card">
        <h2>Nichts zu prüfen 🎉</h2>
        <p>Neue Begriffe von der KI landen hier. Du kannst sie bearbeiten und dann freigeben oder ablehnen.</p>
      </div>
    );
  return (
    <div className="stack-a">
      <div className="row">
        <h2>{pending.length} Begriffe warten auf Freigabe</h2>
        <span className="spacer" />
        <button className="btn small mint" onClick={() => bulk('approved', s.sel.size ? [...s.sel] : pending.map((t) => t.id))}>
          {s.sel.size ? `${s.sel.size} freigeben` : 'Alle freigeben'}
        </button>
        <button className="btn small ghost" disabled={!s.sel.size} onClick={() => bulk('rejected')}>
          Ablehnen
        </button>
      </div>
      <p className="muted">Text, Kategorie und Schwierigkeit direkt in der Tabelle anpassen – gespeichert wird beim Verlassen des Feldes.</p>
      <CategoryList terms={terms} />
      <table className="tbl">
        <thead>
          <tr>
            <th>
              <input type="checkbox" checked={s.sel.size === pending.length} onChange={(e) => s.all(e.target.checked)} aria-label="alle auswählen" />
            </th>
            <th>Begriff</th>
            <th>Kategorie</th>
            <th>Stufe</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {pending.map((t) => (
            <TermRow
              key={t.id}
              t={t}
              selected={s.has(t.id)}
              onSelect={(v) => s.set(t.id, v)}
              onChanged={reload}
              actions={
                <>
                  <button className="icon ok" title="Freigeben" onClick={() => bulk('approved', [t.id])}>✓</button>
                  <button className="icon no" title="Ablehnen" onClick={() => bulk('rejected', [t.id])}>✕</button>
                </>
              }
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- Alle Begriffe
function Terms({ terms, reload, flash }: Ctx) {
  const [status, setStatus] = useState<TermStatus | ''>('approved');
  const [cat, setCat] = useState('');
  const [diff, setDiff] = useState(0);
  const [q, setQ] = useState('');
  const list = useMemo(
    () =>
      terms.filter(
        (t) =>
          (!status || t.status === status) &&
          (!cat || t.category === cat) &&
          (!diff || t.difficulty === diff) &&
          (!q || t.text.toLowerCase().includes(q.toLowerCase())),
      ),
    [terms, status, cat, diff, q],
  );
  const s = useSelection(list.map((t) => t.id));
  const cats = [...new Set(terms.map((t) => t.category))].sort();
  const bulk = async (body: object, msg: string) => {
    await api('/terms/bulk', { body: { ids: [...s.sel], ...body } });
    s.clear();
    await reload();
    flash(msg);
  };

  return (
    <div className="stack-a">
      <AddTerms reload={reload} flash={flash} terms={terms} />
      <div className="filters">
        <select className="cell" value={status} onChange={(e) => setStatus(e.target.value as TermStatus | '')}>
          <option value="">Alle Status</option>
          <option value="approved">Freigegeben</option>
          <option value="pending">Zu prüfen</option>
          <option value="rejected">Abgelehnt</option>
        </select>
        <select className="cell" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Alle Kategorien</option>
          {cats.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select className="cell" value={diff} onChange={(e) => setDiff(Number(e.target.value))}>
          <option value={0}>Alle Stufen</option>
          <option value={1}>Leicht</option>
          <option value={2}>Mittel</option>
          <option value={3}>Schwer</option>
        </select>
        <input className="cell" placeholder="Suchen …" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="muted">{list.length} Begriffe</span>
      </div>
      {s.sel.size > 0 && (
        <div className="bulkbar">
          <b>{s.sel.size} ausgewählt:</b>
          {[1, 2, 3].map((d) => (
            <button key={d} className="btn small ghost" onClick={() => bulk({ patch: { difficulty: d } }, 'Schwierigkeit geändert.')}>
              → {DIFF[d]}
            </button>
          ))}
          <button className="btn small ghost" onClick={() => bulk({ patch: { status: 'approved' } }, 'Freigegeben.')}>Freigeben</button>
          <button className="btn small ghost" onClick={() => bulk({ patch: { status: 'rejected' } }, 'Abgelehnt.')}>Ablehnen</button>
          <button className="btn small pink" onClick={() => bulk({ action: 'delete' }, 'Gelöscht.')}>Löschen</button>
        </div>
      )}
      <CategoryList terms={terms} />
      <table className="tbl">
        <thead>
          <tr>
            <th>
              <input type="checkbox" checked={!!list.length && s.sel.size === list.length} onChange={(e) => s.all(e.target.checked)} aria-label="alle auswählen" />
            </th>
            <th>Begriff</th>
            <th>Kategorie</th>
            <th>Stufe</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {list.map((t) => (
            <TermRow key={t.id} t={t} selected={s.has(t.id)} onSelect={(v) => s.set(t.id, v)} onChanged={reload} actions={<span className={`status ${t.status}`}>{STATUS_LABEL[t.status]}</span>} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AddTerms({ reload, flash }: Ctx) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [cat, setCat] = useState('Eigene');
  const [diff, setDiff] = useState<Difficulty>(2);
  if (!open)
    return (
      <button className="btn small mint add-btn" onClick={() => setOpen(true)}>
        + Begriffe von Hand hinzufügen
      </button>
    );
  return (
    <form
      className="card stack-a"
      onSubmit={async (e) => {
        e.preventDefault();
        const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
        const r = await api<{ created: Term[]; skipped: string[] }>('/terms', { body: { terms: lines.map((l) => ({ text: l, category: cat, difficulty: diff })) } });
        await reload();
        flash(`${r.created.length} hinzugefügt${r.skipped.length ? `, ${r.skipped.length} gab es schon` : ''}.`);
        setText('');
        setOpen(false);
      }}
    >
      <label className="field">
        <span>Ein Begriff pro Zeile</span>
        <textarea className="input" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={'tanzender Hausmeister\nKaffeemaschine'} />
      </label>
      <div className="row">
        <label className="field">
          <span>Kategorie</span>
          <input className="input" list="cats" value={cat} onChange={(e) => setCat(e.target.value)} />
        </label>
        <label className="field">
          <span>Schwierigkeit</span>
          <select className="input" value={diff} onChange={(e) => setDiff(Number(e.target.value) as Difficulty)}>
            <option value={1}>Leicht</option>
            <option value={2}>Mittel</option>
            <option value={3}>Schwer</option>
          </select>
        </label>
      </div>
      <div className="row">
        <button className="btn pink small">Hinzufügen</button>
        <button type="button" className="btn ghost-ink small" onClick={() => setOpen(false)}>Abbrechen</button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- KI
function useAi<T>() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [data, setData] = useState<T | null>(null);
  const run = async (task: string, body: object) => {
    setBusy(true);
    setErr('');
    try {
      const r = await api<T>(`/ai/${task}`, { body });
      setData(r);
      return r;
    } catch (e: any) {
      setErr(e.message);
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { busy, err, data, setData, run };
}

function AiPanel({ terms, reload, flash, goReview }: Ctx & { goReview: () => void }) {
  const [info, setInfo] = useState<{ enabled: boolean; model: string } | null>(null);
  useEffect(() => {
    api('/ai').then(setInfo).catch(() => {});
  }, []);
  if (info && !info.enabled)
    return (
      <div className="card empty">
        <h2>KI ist noch nicht eingerichtet</h2>
        <p>
          Lege in Render unter <b>Environment</b> die Variable <code>ANTHROPIC_API_KEY</code> mit deinem Schlüssel aus der Claude Console an und starte den Dienst neu. Der Schlüssel bleibt auf dem
          Server und ist im Browser nie sichtbar.
        </p>
      </div>
    );
  return (
    <div className="ai-grid">
      <Generate reload={reload} flash={flash} goReview={goReview} terms={terms} />
      <Categories reload={reload} flash={flash} goReview={goReview} terms={terms} />
      <Rate reload={reload} flash={flash} terms={terms} />
      <ReviewAi reload={reload} flash={flash} terms={terms} />
      <Ideas />
      {info && <p className="muted small">Modell: {info.model}</p>}
    </div>
  );
}

function Generate({ reload, flash, goReview }: Ctx & { goReview: () => void }) {
  const ai = useAi<{ created: Term[]; skipped: { text: string; reason: string }[] }>();
  const [f, setF] = useState({ topic: '', count: 15, difficulty: 'mixed', style: 'mixed' });
  return (
    <div className="card ai-card">
      <h2>✨ Neue Begriffe</h2>
      <p className="muted-ink">Die KI erfindet Begriffe zu einem Thema. Nichts kommt ins Spiel, bevor du es in der Freigabe bestätigst.</p>
      <label className="field">
        <span>Thema</span>
        <input className="input" value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} placeholder="z. B. Weihnachten, Büroalltag, 90er-Jahre" />
      </label>
      <div className="row">
        <label className="field">
          <span>Anzahl</span>
          <select className="input" value={f.count} onChange={(e) => setF({ ...f, count: Number(e.target.value) })}>
            {[10, 15, 25, 40].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Schwierigkeit</span>
          <select className="input" value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: e.target.value })}>
            <option value="mixed">Gemischt</option>
            <option value="1">Leicht</option>
            <option value="2">Mittel</option>
            <option value="3">Schwer</option>
          </select>
        </label>
        <label className="field">
          <span>Art</span>
          <select className="input" value={f.style} onChange={(e) => setF({ ...f, style: e.target.value })}>
            <option value="mixed">Gemischt</option>
            <option value="combo">Kuriose Kombis</option>
            <option value="classic">Einzelbegriffe</option>
          </select>
        </label>
      </div>
      <button
        className="btn pink"
        disabled={ai.busy}
        onClick={async () => {
          const r = await ai.run('generate-terms', f);
          if (r) {
            await reload();
            flash(`${r.created.length} neue Begriffe warten auf Freigabe.`);
          }
        }}
      >
        {ai.busy ? 'Die KI denkt nach …' : 'Begriffe erfinden'}
      </button>
      {ai.err && <p className="error">{ai.err}</p>}
      {ai.data && (
        <div className="result">
          <p>
            <b>{ai.data.created.length}</b> neue Begriffe in der Freigabe.{' '}
            {ai.data.created.length > 0 && <button className="link" onClick={goReview}>Jetzt prüfen →</button>}
          </p>
          <p className="chips-ink">{ai.data.created.map((t) => <span key={t.id}>{t.text}</span>)}</p>
          {ai.data.skipped.length > 0 && <p className="muted-ink small">Übersprungen (gab es schon): {ai.data.skipped.map((s) => s.text).join(', ')}</p>}
        </div>
      )}
    </div>
  );
}

function Categories({ reload, flash, goReview }: Ctx & { goReview: () => void }) {
  const ai = useAi<{ categories: { name: string; description: string; examples: string[] }[] }>();
  const gen = useAi<{ created: Term[] }>();
  const [theme, setTheme] = useState('');
  return (
    <div className="card ai-card">
      <h2>🗂️ Neue Kategorien</h2>
      <label className="field">
        <span>Leitthema (optional)</span>
        <input className="input" value={theme} onChange={(e) => setTheme(e.target.value)} placeholder="z. B. Hochzeit, Schule, Ferien" />
      </label>
      <button className="btn pink" disabled={ai.busy} onClick={() => ai.run('suggest-categories', { theme })}>
        {ai.busy ? 'Sammle Ideen …' : 'Kategorien vorschlagen'}
      </button>
      {ai.err && <p className="error">{ai.err}</p>}
      {ai.data?.categories.map((c) => (
        <div key={c.name} className="cat-idea">
          <b>{c.name}</b>
          <span className="muted-ink">{c.description}</span>
          <span className="small">z. B. {c.examples.join(', ')}</span>
          <button
            className="btn small mint"
            disabled={gen.busy}
            onClick={async () => {
              const r = await gen.run('generate-terms', { topic: `${c.name}: ${c.description}`, category: c.name, count: 15 });
              if (r) {
                await reload();
                flash(`${r.created.length} Begriffe für «${c.name}» warten auf Freigabe.`);
                goReview();
              }
            }}
          >
            15 Begriffe dazu erzeugen
          </button>
        </div>
      ))}
      {gen.err && <p className="error">{gen.err}</p>}
    </div>
  );
}

function Rate({ reload, flash }: Ctx) {
  const ai = useAi<{ checked: number; suggestions: { id: string; text: string; from: Difficulty; to: Difficulty; reason: string }[] }>();
  const [scope, setScope] = useState('approved');
  const [skip, setSkip] = useState<Set<string>>(new Set());
  return (
    <div className="card ai-card">
      <h2>📊 Schwierigkeit einstufen</h2>
      <p className="muted-ink">Die KI prüft die Stufen. Du entscheidest, welche Änderungen übernommen werden.</p>
      <div className="row">
        <select className="input" value={scope} onChange={(e) => setScope(e.target.value)} style={{ maxWidth: 240 }}>
          <option value="approved">Freigegebene Begriffe</option>
          <option value="pending">Begriffe in der Freigabe</option>
          <option value="all">Alle</option>
        </select>
        <button className="btn pink" disabled={ai.busy} onClick={() => (setSkip(new Set()), ai.run('rate-difficulty', { scope }))}>
          {ai.busy ? 'Prüfe …' : 'Einstufen'}
        </button>
      </div>
      {ai.err && <p className="error">{ai.err}</p>}
      {ai.data && (
        <>
          <p>
            {ai.data.checked} geprüft, <b>{ai.data.suggestions.length}</b> Änderungsvorschläge.
          </p>
          <ul className="suggest">
            {ai.data.suggestions.map((x) => (
              <li key={x.id}>
                <input type="checkbox" checked={!skip.has(x.id)} onChange={(e) => setSkip((s) => (e.target.checked ? new Set([...s].filter((i) => i !== x.id)) : new Set([...s, x.id])))} />
                <b>{x.text}</b> {DIFF[x.from]} → <b>{DIFF[x.to]}</b> <span className="muted-ink">{x.reason}</span>
              </li>
            ))}
          </ul>
          {ai.data.suggestions.length > 0 && (
            <button
              className="btn mint small"
              onClick={async () => {
                const each = Object.fromEntries(ai.data!.suggestions.filter((x) => !skip.has(x.id)).map((x) => [x.id, { difficulty: x.to }]));
                await api('/terms/bulk', { body: { each } });
                await reload();
                flash(`${Object.keys(each).length} Stufen übernommen.`);
                ai.setData(null);
              }}
            >
              Ausgewählte übernehmen
            </button>
          )}
        </>
      )}
    </div>
  );
}

function ReviewAi({ reload, flash }: Ctx) {
  const ai = useAi<{ checked: number; issues: { id: string; text: string; problem: string; reason: string; duplicateOf?: string }[] }>();
  const [scope, setScope] = useState('all');
  const [handled, setHandled] = useState<Set<string>>(new Set());
  const act = async (id: string, action: 'reject' | 'delete') => {
    if (action === 'delete') await api('/terms/bulk', { body: { ids: [id], action: 'delete' } });
    else await api(`/terms/${id}`, { method: 'PATCH', body: { status: 'rejected' } });
    setHandled((h) => new Set([...h, id]));
    await reload();
    flash(action === 'delete' ? 'Gelöscht.' : 'Abgelehnt.');
  };
  const open = ai.data?.issues.filter((i) => !handled.has(i.id)) ?? [];
  return (
    <div className="card ai-card">
      <h2>🧹 Prüfen: ungeeignet &amp; doppelt</h2>
      <p className="muted-ink">Findet gleiche und sinngleiche Begriffe sowie heikle, unklare oder zu spezielle.</p>
      <div className="row">
        <select className="input" value={scope} onChange={(e) => setScope(e.target.value)} style={{ maxWidth: 240 }}>
          <option value="all">Freigegebene + zu prüfende</option>
          <option value="approved">Nur freigegebene</option>
          <option value="pending">Nur zu prüfende</option>
        </select>
        <button className="btn pink" disabled={ai.busy} onClick={() => (setHandled(new Set()), ai.run('review-terms', { scope }))}>
          {ai.busy ? 'Prüfe …' : 'Prüfen'}
        </button>
      </div>
      {ai.err && <p className="error">{ai.err}</p>}
      {ai.data && (
        <>
          <p>
            {ai.data.checked} geprüft, <b>{open.length}</b> offene Hinweise.
          </p>
          <ul className="issues">
            {open.map((i) => (
              <li key={i.id}>
                <span className={`tag ${i.problem.replace(/\s/g, '-')}`}>{i.problem}</span>
                <b>{i.text}</b>
                {i.duplicateOf && <span className="muted-ink"> ≈ {i.duplicateOf}</span>}
                <span className="muted-ink"> – {i.reason}</span>
                <span className="issue-actions">
                  <button className="link" onClick={() => act(i.id, 'reject')}>Ablehnen</button>
                  <button className="link" onClick={() => act(i.id, 'delete')}>Löschen</button>
                  <button className="link" onClick={() => setHandled((h) => new Set([...h, i.id]))}>Behalten</button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Ideas() {
  const ai = useAi<{ answer: string }>();
  const [q, setQ] = useState('');
  const [chat, setChat] = useState<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const ask = async (question: string) => {
    if (!question.trim()) return;
    const history = chat;
    setChat([...history, { role: 'user', content: question }]);
    setQ('');
    const r = await ai.run('game-ideas', { question, history });
    if (r) setChat((c) => [...c, { role: 'assistant', content: r.answer }]);
  };
  return (
    <div className="card ai-card wide">
      <h2>🎲 Spielmodi &amp; Mechaniken</h2>
      <div className="row">
        {['Schlage 3 neue Spielmodi vor', 'Ideen für Sonderkarten oder Ereignisse', 'Wie wird das Spiel mit 15+ Leuten noch besser?', 'Wie machen wir die Punkte fairer?'].map((x) => (
          <button key={x} className="chip-ink" onClick={() => ask(x)} disabled={ai.busy}>
            {x}
          </button>
        ))}
      </div>
      <div className="chat">
        {chat.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.content}
          </div>
        ))}
        {ai.busy && <div className="msg assistant muted-ink">Denke nach …</div>}
      </div>
      {ai.err && <p className="error">{ai.err}</p>}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
      >
        <input className="input" style={{ flex: 1 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Frag nach Regeln, Modi, Ideen …" />
        <button className="btn pink" disabled={ai.busy}>Fragen</button>
      </form>
      <p className="muted-ink small">Tipp: Gute Ideen kannst du als Spielmodus in <code>shared/modes.ts</code> ergänzen (siehe README).</p>
    </div>
  );
}

// ---------------------------------------------------------------- Einstellungen, Ergebnisse, Sicherung
function SettingsPanel({ flash }: { flash: (m: string) => void }) {
  const [s, setS] = useState<GameSettings | null>(null);
  useEffect(() => {
    api<{ settings: GameSettings }>('/settings').then((r) => setS(r.settings));
  }, []);
  if (!s) return null;
  const num = (k: keyof GameSettings, label: string, min: number, max: number) => (
    <label className="field">
      <span>{label}</span>
      <input className="input" type="number" min={min} max={max} value={s[k] as number} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} />
    </label>
  );
  return (
    <form
      className="card stack-a settings-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await api<{ settings: GameSettings }>('/settings', { method: 'PUT', body: { settings: s } });
        setS(r.settings);
        flash('Gespeichert – gilt für neu erstellte Spielräume.');
      }}
    >
      <h2>Standard-Einstellungen für neue Spiele</h2>
      <label className="field">
        <span>Modus</span>
        <select className="input" value={s.mode} onChange={(e) => setS({ ...s, mode: e.target.value as ModeId })}>
          {Object.values(MODES).map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <div className="settings-cols">
        {num('rounds', 'Runden', 1, 15)}
        {num('writeSeconds', 'Schreibzeit (s)', 20, 600)}
        {num('guessSeconds', 'Ratezeit (s)', 20, 600)}
        {num('revealSeconds', 'Auto-Auflösung (s, 0 = manuell)', 0, 60)}
        {num('minWords', 'Mindestens Wörter', 1, 9)}
        {num('boardSize', 'Begriffe auf der Tafel', 4, 12)}
      </div>
      <label className="switch">
        <input type="checkbox" checked={s.letterOnce} onChange={(e) => setS({ ...s, letterOnce: e.target.checked })} />
        <span>Jeder Buchstabe nur einmal</span>
      </label>
      <button className="btn pink">Speichern</button>
    </form>
  );
}

function Results() {
  const [list, setList] = useState<GameResult[] | null>(null);
  useEffect(() => {
    api<{ results: GameResult[] }>('/results').then((r) => setList(r.results));
  }, []);
  if (!list) return null;
  if (!list.length) return <div className="card empty"><h2>Noch keine Spiele</h2><p>Nach jedem fertigen Spiel erscheint hier die Rangliste.</p></div>;
  return (
    <div className="results">
      {list.map((r) => (
        <div key={r.id} className="card">
          <p className="muted-ink">
            {new Date(r.playedAt).toLocaleString('de-CH')} · {MODES[r.mode]?.name ?? r.mode} · {r.rounds} Runden · Raum {r.code}
          </p>
          <ol>
            {(r.teams.length ? r.teams : r.players).slice(0, 5).map((p, i) => (
              <li key={i}>
                <b>{p.name}</b> – {p.score}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}

function Backup({ reload, flash }: Ctx) {
  const download = async () => {
    const data = await api('/export');
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `crazy-words-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="card stack-a">
      <h2>Sicherung</h2>
      <p className="muted-ink">
        Lade regelmässig eine Sicherung herunter – besonders mit einer kostenlosen Render-Datenbank, die nach 30 Tagen abläuft. Beim Import werden nur Begriffe übernommen, die es noch nicht gibt.
      </p>
      <div className="row">
        <button className="btn mint" onClick={download}>Sicherung herunterladen</button>
        <label className="btn ghost-ink">
          Sicherung importieren
          <input
            type="file"
            accept="application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                const data = JSON.parse(await f.text());
                const terms = (data.terms ?? []).map((t: Term) => ({ text: t.text, category: t.category, difficulty: t.difficulty, status: t.status, source: 'import' }));
                const r = await api<{ created: Term[]; skipped: string[] }>('/terms', { body: { terms } });
                if (data.settings) await api('/settings', { method: 'PUT', body: { settings: data.settings } });
                await reload();
                flash(`${r.created.length} Begriffe importiert, ${r.skipped.length} gab es schon.`);
              } catch (err: any) {
                flash('Import fehlgeschlagen: ' + err.message);
              }
              e.target.value = '';
            }}
          />
        </label>
      </div>
    </div>
  );
}
