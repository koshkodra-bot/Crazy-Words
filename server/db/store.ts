import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import type { Difficulty, GameResult, Term, TermSource, TermStatus } from '../../shared/types';
import { seedTerms } from './seed';

export interface NewTerm {
  text: string;
  category: string;
  difficulty: Difficulty;
  status: TermStatus;
  source: TermSource;
  note?: string | null;
}
export type TermPatch = Partial<Pick<Term, 'text' | 'category' | 'difficulty' | 'status' | 'note'>>;

/** Alles, was das Spiel speichert. Neue Speicher-Backends implementieren nur dieses Interface. */
export interface Store {
  readonly kind: string;
  init(): Promise<void>;
  listTerms(): Promise<Term[]>;
  addTerms(terms: NewTerm[]): Promise<Term[]>;
  updateTerm(id: string, patch: TermPatch): Promise<Term | null>;
  deleteTerms(ids: string[]): Promise<number>;
  getSettings(): Promise<Record<string, unknown>>;
  setSettings(values: Record<string, unknown>): Promise<void>;
  addResult(r: GameResult): Promise<void>;
  listResults(limit: number): Promise<GameResult[]>;
}

const newId = () => crypto.randomUUID();
const now = () => new Date().toISOString();

const toTerm = (t: NewTerm): Term => ({
  id: newId(),
  text: t.text,
  category: t.category,
  difficulty: t.difficulty,
  status: t.status,
  source: t.source,
  note: t.note ?? null,
  createdAt: now(),
});

// ---------------- JSON-Datei (lokal / ohne Datenbank) ----------------
interface JsonData {
  terms: Term[];
  settings: Record<string, unknown>;
  results: GameResult[];
}

export class JsonStore implements Store {
  readonly kind = 'json-file';
  private data: JsonData = { terms: [], settings: {}, results: [] };
  private file: string;
  private writing: Promise<void> = Promise.resolve();
  constructor(dir: string) {
    this.file = path.resolve(dir, 'crazy-words.json');
  }
  async init() {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try {
      this.data = { terms: [], settings: {}, results: [], ...JSON.parse(await fs.readFile(this.file, 'utf8')) };
    } catch {
      /* neue Datei */
    }
    if (!this.data.terms.length) {
      this.data.terms = seedTerms().map((t) => toTerm({ ...t, status: 'approved', source: 'seed' }));
      await this.save();
    }
  }
  private save() {
    // Schreibvorgänge nacheinander und atomar (tmp + rename)
    this.writing = this.writing.then(async () => {
      const tmp = this.file + '.tmp';
      await fs.writeFile(tmp, JSON.stringify(this.data));
      await fs.rename(tmp, this.file);
    });
    return this.writing;
  }
  async listTerms() {
    return [...this.data.terms];
  }
  async addTerms(terms: NewTerm[]) {
    const created = terms.map(toTerm);
    this.data.terms.push(...created);
    await this.save();
    return created;
  }
  async updateTerm(id: string, patch: TermPatch) {
    const t = this.data.terms.find((x) => x.id === id);
    if (!t) return null;
    Object.assign(t, patch);
    await this.save();
    return { ...t };
  }
  async deleteTerms(ids: string[]) {
    const set = new Set(ids);
    const before = this.data.terms.length;
    this.data.terms = this.data.terms.filter((t) => !set.has(t.id));
    await this.save();
    return before - this.data.terms.length;
  }
  async getSettings() {
    return { ...this.data.settings };
  }
  async setSettings(values: Record<string, unknown>) {
    this.data.settings = { ...this.data.settings, ...values };
    await this.save();
  }
  async addResult(r: GameResult) {
    this.data.results.unshift(r);
    this.data.results = this.data.results.slice(0, 500);
    await this.save();
  }
  async listResults(limit: number) {
    return this.data.results.slice(0, limit);
  }
}

// ---------------- PostgreSQL (Render Postgres, Neon, Supabase …) ----------------
export class PgStore implements Store {
  readonly kind = 'postgres';
  private pool: pg.Pool;
  constructor(url: string, ssl: boolean) {
    this.pool = new pg.Pool({ connectionString: url, ssl: ssl ? { rejectUnauthorized: false } : undefined, max: 5 });
  }
  async init() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS terms (
        id UUID PRIMARY KEY,
        text TEXT NOT NULL,
        category TEXT NOT NULL,
        difficulty SMALLINT NOT NULL DEFAULT 2,
        status TEXT NOT NULL DEFAULT 'approved',
        source TEXT NOT NULL DEFAULT 'manual',
        note TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value JSONB NOT NULL);
      CREATE TABLE IF NOT EXISTS results (id UUID PRIMARY KEY, played_at TIMESTAMPTZ NOT NULL, data JSONB NOT NULL);
    `);
    const { rows } = await this.pool.query('SELECT count(*)::int AS n FROM terms');
    if (rows[0].n === 0) await this.addTerms(seedTerms().map((t) => ({ ...t, status: 'approved', source: 'seed' })));
  }
  private row = (r: any): Term => ({
    id: r.id,
    text: r.text,
    category: r.category,
    difficulty: r.difficulty,
    status: r.status,
    source: r.source,
    note: r.note,
    createdAt: new Date(r.created_at).toISOString(),
  });
  async listTerms() {
    const { rows } = await this.pool.query('SELECT * FROM terms ORDER BY created_at, text');
    return rows.map(this.row);
  }
  async addTerms(terms: NewTerm[]) {
    const created = terms.map(toTerm);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (const t of created)
        await client.query(
          'INSERT INTO terms (id,text,category,difficulty,status,source,note,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
          [t.id, t.text, t.category, t.difficulty, t.status, t.source, t.note, t.createdAt],
        );
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
    return created;
  }
  async updateTerm(id: string, patch: TermPatch) {
    const cols = Object.entries(patch).filter(([, v]) => v !== undefined);
    if (!cols.length) {
      const { rows } = await this.pool.query('SELECT * FROM terms WHERE id=$1', [id]);
      return rows[0] ? this.row(rows[0]) : null;
    }
    const sets = cols.map(([k], i) => `${k}=$${i + 2}`).join(',');
    const { rows } = await this.pool.query(`UPDATE terms SET ${sets} WHERE id=$1 RETURNING *`, [
      id,
      ...cols.map(([, v]) => v),
    ]);
    return rows[0] ? this.row(rows[0]) : null;
  }
  async deleteTerms(ids: string[]) {
    if (!ids.length) return 0;
    const r = await this.pool.query('DELETE FROM terms WHERE id = ANY($1::uuid[])', [ids]);
    return r.rowCount ?? 0;
  }
  async getSettings() {
    const { rows } = await this.pool.query('SELECT key, value FROM settings');
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }
  async setSettings(values: Record<string, unknown>) {
    for (const [k, v] of Object.entries(values))
      await this.pool.query(
        'INSERT INTO settings (key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value',
        [k, JSON.stringify(v)],
      );
  }
  async addResult(r: GameResult) {
    await this.pool.query('INSERT INTO results (id, played_at, data) VALUES ($1,$2,$3)', [r.id, r.playedAt, r]);
  }
  async listResults(limit: number) {
    const { rows } = await this.pool.query('SELECT data FROM results ORDER BY played_at DESC LIMIT $1', [limit]);
    return rows.map((r) => r.data as GameResult);
  }
}

export async function createStore(opts: { databaseUrl: string; ssl: boolean; dataDir: string }): Promise<Store> {
  const store: Store = opts.databaseUrl ? new PgStore(opts.databaseUrl, opts.ssl) : new JsonStore(opts.dataDir);
  await store.init();
  console.log(`[db] Speicher: ${store.kind}`);
  return store;
}
