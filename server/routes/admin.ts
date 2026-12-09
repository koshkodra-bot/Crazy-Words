import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { sanitizeSettings, DEFAULT_SETTINGS } from '../../shared/modes';
import type { GameSettings, Term, TermStatus } from '../../shared/types';
import { findTask, TASKS, type AiContext } from '../ai/tasks';
import type { Store } from '../db/store';
import { cleanCategory, cleanDifficulty, cleanTermText, normalizeTerm, type TermService } from '../terms';

interface Deps {
  store: Store;
  terms: TermService;
  ai: AiContext;
  adminPassword: string | null;
  secret: string;
  getDefaults(): GameSettings;
  setDefaults(s: GameSettings): void;
}

const TOKEN_HOURS = 12;
const STATUSES: TermStatus[] = ['approved', 'pending', 'rejected'];

export function adminRouter(d: Deps) {
  const r = Router();
  const sign = (exp: number) => crypto.createHmac('sha256', d.secret).update(`admin.${exp}`).digest('base64url');
  const safeEq = (a: string, b: string) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  };

  // --- Anmeldung (mit Bremse gegen Durchprobieren) ---
  const attempts = new Map<string, { n: number; until: number }>();
  r.post('/login', (req, res) => {
    if (!d.adminPassword) return res.status(503).json({ error: 'Adminbereich ist gesperrt: ADMIN_PASSWORD ist auf dem Server nicht gesetzt.' });
    const ip = req.ip ?? 'x';
    const a = attempts.get(ip);
    if (a && a.until > Date.now()) return res.status(429).json({ error: 'Zu viele Versuche – bitte eine Minute warten.' });
    const pw = String(req.body?.password ?? '');
    const hash = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
    if (!safeEq(hash(pw), hash(d.adminPassword))) {
      const n = (a?.n ?? 0) + 1;
      attempts.set(ip, { n, until: n >= 5 ? Date.now() + 60_000 : 0 });
      return res.status(401).json({ error: 'Falsches Passwort.' });
    }
    attempts.delete(ip);
    const exp = Date.now() + TOKEN_HOURS * 3600_000;
    res.json({ token: `${exp}.${sign(exp)}` });
  });

  const auth = (req: Request, res: Response, next: NextFunction) => {
    const [exp, sig] = String(req.headers.authorization ?? '').replace(/^Bearer /, '').split('.');
    if (!exp || !sig || Number(exp) < Date.now() || !safeEq(sig, sign(Number(exp))))
      return res.status(401).json({ error: 'Bitte neu anmelden.' });
    next();
  };
  r.use(auth);

  // --- Begriffe ---
  r.get('/terms', async (_req, res) => {
    res.json({ terms: await d.terms.all() });
  });

  r.post('/terms', async (req, res) => {
    const input = Array.isArray(req.body?.terms) ? req.body.terms : [];
    const known = new Set((await d.terms.all()).map((t) => normalizeTerm(t.text)));
    const rows = [];
    const skipped: string[] = [];
    for (const x of input.slice(0, 500)) {
      const text = cleanTermText(x?.text);
      if (!text) continue;
      if (known.has(normalizeTerm(text))) {
        skipped.push(text);
        continue;
      }
      known.add(normalizeTerm(text));
      rows.push({
        text,
        category: cleanCategory(x?.category),
        difficulty: cleanDifficulty(x?.difficulty),
        status: STATUSES.includes(x?.status) ? x.status : 'approved',
        source: x?.source === 'import' ? ('import' as const) : ('manual' as const),
        note: null,
      });
    }
    const created = rows.length ? await d.terms.add(rows) : [];
    res.json({ created, skipped });
  });

  const patchFrom = (b: any): Partial<Term> => {
    const p: Partial<Term> = {};
    if (b?.text !== undefined) p.text = cleanTermText(b.text);
    if (b?.category !== undefined) p.category = cleanCategory(b.category);
    if (b?.difficulty !== undefined) p.difficulty = cleanDifficulty(b.difficulty);
    if (STATUSES.includes(b?.status)) p.status = b.status;
    if (b?.note !== undefined) p.note = b.note === null ? null : cleanTermText(b.note).slice(0, 120);
    if (p.text === '') delete p.text;
    return p;
  };

  r.patch('/terms/:id', async (req, res) => {
    const t = await d.terms.update(String(req.params.id), patchFrom(req.body));
    if (!t) return res.status(404).json({ error: 'Begriff nicht gefunden.' });
    res.json({ term: t });
  });

  r.post('/terms/bulk', async (req, res) => {
    const ids: string[] = (Array.isArray(req.body?.ids) ? req.body.ids : []).filter((x: unknown) => typeof x === 'string').slice(0, 2000);
    if (req.body?.action === 'delete') return res.json({ deleted: await d.terms.remove(ids) });
    // Entweder ein gemeinsamer Patch oder einzelne Patches pro Begriff
    const each: Record<string, unknown> | null = req.body?.each && typeof req.body.each === 'object' ? req.body.each : null;
    let updated = 0;
    for (const id of each ? Object.keys(each).slice(0, 2000) : ids) {
      const t = await d.terms.update(id, patchFrom(each ? each[id] : req.body?.patch));
      if (t) updated++;
    }
    res.json({ updated });
  });

  r.delete('/terms/:id', async (req, res) => {
    res.json({ deleted: await d.terms.remove([String(req.params.id)]) });
  });

  // --- Einstellungen ---
  r.get('/settings', (_req, res) => res.json({ settings: d.getDefaults() }));
  r.put('/settings', async (req, res) => {
    const s = sanitizeSettings(req.body?.settings ?? {}, { ...DEFAULT_SETTINGS, ...d.getDefaults() });
    await d.store.setSettings({ defaults: s });
    d.setDefaults(s);
    res.json({ settings: s });
  });

  // --- Ergebnisse ---
  r.get('/results', async (_req, res) => res.json({ results: await d.store.listResults(200) }));

  // --- Sicherung ---
  r.get('/export', async (_req, res) => {
    res.setHeader('Content-Disposition', `attachment; filename="crazy-words-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json({
      version: 1,
      exportedAt: new Date().toISOString(),
      terms: await d.terms.all(),
      settings: d.getDefaults(),
      results: await d.store.listResults(500),
    });
  });

  // --- KI ---
  let window = { start: Date.now(), n: 0 };
  r.get('/ai', (_req, res) =>
    res.json({
      enabled: d.ai.claude.enabled,
      model: d.ai.claude.model,
      tasks: TASKS.map(({ id, title, description }) => ({ id, title, description })),
    }),
  );
  r.post('/ai/:task', async (req, res) => {
    const task = findTask(String(req.params.task));
    if (!task) return res.status(404).json({ error: 'Unbekannte KI-Aufgabe.' });
    if (!d.ai.claude.enabled) return res.status(503).json({ error: 'KI ist nicht eingerichtet: ANTHROPIC_API_KEY fehlt auf dem Server.' });
    if (Date.now() - window.start > 60_000) window = { start: Date.now(), n: 0 };
    if (++window.n > 20) return res.status(429).json({ error: 'Kurz durchatmen – höchstens 20 KI-Anfragen pro Minute.' });
    try {
      res.json(await task.run(req.body ?? {}, d.ai));
    } catch (e: any) {
      console.error('[ai]', task.id, e?.message ?? e);
      const status = e?.status === 401 ? 'Der API-Schlüssel wird nicht akzeptiert.' : e?.status === 429 ? 'Die Claude API ist gerade ausgelastet – gleich nochmals versuchen.' : e?.message;
      res.status(502).json({ error: status || 'KI-Anfrage fehlgeschlagen.' });
    }
  });

  return r;
}
