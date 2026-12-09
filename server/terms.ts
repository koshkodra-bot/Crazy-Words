import type { Difficulty, Term } from '../shared/types';
import type { NewTerm, Store, TermPatch } from './db/store';

/** Für Duplikat-Erkennung: Kleinschreibung, Umlaute vereinheitlicht, Satzzeichen weg */
export function normalizeTerm(s: string) {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanTermText(s: unknown) {
  return String(s ?? '')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

export const cleanCategory = (s: unknown) => cleanTermText(s).slice(0, 40) || 'Eigene';
export const cleanDifficulty = (d: unknown): Difficulty => (d === 1 || d === 3 ? d : Number(d) === 1 ? 1 : Number(d) === 3 ? 3 : 2);

/** Zwischenspeicher über dem Store – das Spiel fragt Begriffe sehr oft ab. */
export class TermService {
  private cache: Term[] | null = null;
  constructor(private store: Store) {}

  async all() {
    if (!this.cache) this.cache = await this.store.listTerms();
    return this.cache;
  }
  private invalidate() {
    this.cache = null;
  }
  async add(terms: NewTerm[]) {
    const r = await this.store.addTerms(terms);
    this.invalidate();
    return r;
  }
  async update(id: string, patch: TermPatch) {
    const r = await this.store.updateTerm(id, patch);
    this.invalidate();
    return r;
  }
  async remove(ids: string[]) {
    const n = await this.store.deleteTerms(ids);
    this.invalidate();
    return n;
  }

  async categories() {
    const counts = new Map<string, number>();
    for (const t of await this.all()) if (t.status === 'approved') counts.set(t.category, (counts.get(t.category) ?? 0) + 1);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }

  /** Zufällige freigegebene Begriffe, bereits gespielte möglichst vermeiden */
  async pick(count: number, filter: { categories: string[]; difficulties: Difficulty[] }, exclude: Set<string>) {
    const approved = (await this.all()).filter((t) => t.status === 'approved');
    let pool = approved.filter(
      (t) =>
        (!filter.categories.length || filter.categories.includes(t.category)) &&
        (!filter.difficulties.length || filter.difficulties.includes(t.difficulty)),
    );
    if (pool.length < count) pool = approved; // Filter zu eng → alles nehmen
    let fresh = pool.filter((t) => !exclude.has(t.id));
    if (fresh.length < count) fresh = pool;
    const shuffled = [...fresh].sort(() => Math.random() - 0.5);
    // Keine zwei gleichlautenden Begriffe auf einer Tafel
    const seen = new Set<string>();
    const out: Term[] = [];
    for (const t of shuffled) {
      const k = normalizeTerm(t.text);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(t);
      if (out.length === count) break;
    }
    return out;
  }
}
