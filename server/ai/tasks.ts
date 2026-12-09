import type { Difficulty, Term } from '../../shared/types';
import { MODES } from '../../shared/modes';
import { cleanCategory, cleanDifficulty, cleanTermText, normalizeTerm, type TermService } from '../terms';
import type { ClaudeClient } from './claude';

/**
 * KI-Aufgaben des Adminbereichs.
 * Eine neue Aufgabe = ein neuer Eintrag in TASKS. Der Adminbereich ruft sie über
 * POST /api/admin/ai/<id> auf; die Antwort geht unverändert als JSON zurück.
 */
export interface AiContext {
  claude: ClaudeClient;
  terms: TermService;
}
export interface AiTask {
  id: string;
  title: string;
  description: string;
  run(input: any, ctx: AiContext): Promise<unknown>;
}

const SYSTEM = `Du bist Redaktion und Spieldesign für «Crazy Words», ein deutschsprachiges Partyspiel für Erwachsene unter Freunden in der Schweiz.
Spielprinzip: Auf dem TV steht eine Tafel mit 4–12 Begriffen. Jede Person bekommt geheim einen davon plus 3 Vokale und 6 Konsonanten.
Sie erklärt ihren Begriff, wobei jedes Wort mit einem ihrer Buchstaben beginnen muss. Die anderen raten, welcher Begriff gemeint ist.
Gute Begriffe: allgemein bekannt, bildhaft, auf viele Arten umschreibbar, 1–3 Wörter, nicht beleidigend, nicht anzüglich, nicht politisch heikel.
Besonders beliebt sind kuriose Kombinationen aus Adjektiv und Nomen, z. B. «unangenehmes Kind», «romantischer Roboter».
Schreibe in Schweizer Hochdeutsch (ss statt ß). Schwierigkeit: 1 = leicht (Alltag, sofort klar), 2 = mittel, 3 = schwer (abstrakt, Redewendung, speziell).`;

const termLine = (t: Term, i: number) => `${i + 1}|${t.text}|${t.category}|${t.difficulty}`;

async function scopeTerms(ctx: AiContext, scope: unknown, ids: unknown) {
  const all = await ctx.terms.all();
  if (Array.isArray(ids) && ids.length) {
    const set = new Set(ids);
    return all.filter((t) => set.has(t.id));
  }
  if (scope === 'pending') return all.filter((t) => t.status === 'pending');
  if (scope === 'all') return all.filter((t) => t.status !== 'rejected');
  return all.filter((t) => t.status === 'approved');
}

const chunk = <T>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

export const TASKS: AiTask[] = [
  {
    id: 'generate-terms',
    title: 'Neue Begriffe erfinden',
    description: 'Erzeugt Begriffe zu einem Thema. Sie landen zur Prüfung in der Freigabe.',
    async run(input, ctx) {
      const count = Math.min(40, Math.max(3, Number(input?.count) || 15));
      const topic = cleanTermText(input?.topic).slice(0, 80) || 'gemischt, quer durch den Alltag';
      const style =
        input?.style === 'combo'
          ? 'Nur kuriose Kombinationen aus Adjektiv + Nomen.'
          : input?.style === 'classic'
            ? 'Nur einzelne Begriffe (Nomen oder kurze Wortgruppen), keine Adjektiv-Kombis.'
            : 'Mische einzelne Begriffe und kuriose Adjektiv-Nomen-Kombis.';
      const diff = [1, 2, 3].includes(Number(input?.difficulty))
        ? `Alle mit Schwierigkeit ${input.difficulty}.`
        : 'Verteile die Schwierigkeit gemischt.';
      const category = input?.category ? cleanCategory(input.category) : null;
      const all = await ctx.terms.all();
      const known = new Set(all.map((t) => normalizeTerm(t.text)));
      const prompt = `Erfinde ${count} neue Begriffe zum Thema «${topic}». ${style} ${diff}
${category ? `Alle gehören in die Kategorie «${category}».` : 'Gib jedem Begriff eine kurze Kategorie (1–2 Wörter); verwende wenn passend bestehende Kategorien: ' + [...new Set(all.map((t) => t.category))].join(', ') + '.'}
Vermeide diese bereits vorhandenen Begriffe: ${all
        .slice(-400)
        .map((t) => t.text)
        .join(', ')}
Format: {"terms":[{"text":"…","category":"…","difficulty":1,"why":"warum er sich gut erklären lässt (max. 12 Wörter)"}]}`;
      const r = await ctx.claude.json<{ terms?: any[] }>(SYSTEM, prompt, 4000);
      const created = [];
      const skipped: { text: string; reason: string }[] = [];
      const batch = [];
      for (const x of Array.isArray(r?.terms) ? r.terms : []) {
        const text = cleanTermText(x?.text);
        if (!text) continue;
        const k = normalizeTerm(text);
        if (known.has(k)) {
          skipped.push({ text, reason: 'gibt es schon' });
          continue;
        }
        known.add(k);
        batch.push({
          text,
          category: category ?? cleanCategory(x?.category),
          difficulty: cleanDifficulty(x?.difficulty),
          status: 'pending' as const,
          source: 'ai' as const,
          note: cleanTermText(x?.why).slice(0, 120) || null,
        });
      }
      if (batch.length) created.push(...(await ctx.terms.add(batch)));
      return { created, skipped };
    },
  },
  {
    id: 'suggest-categories',
    title: 'Neue Kategorien vorschlagen',
    description: 'Schlägt Kategorien mit Beispielbegriffen vor – mit einem Klick lassen sich Begriffe dazu erzeugen.',
    async run(input, ctx) {
      const theme = cleanTermText(input?.theme).slice(0, 80);
      const existing = (await ctx.terms.categories()).map((c) => c.name);
      const r = await ctx.claude.json<{ categories?: any[] }>(
        SYSTEM,
        `Schlage 8 neue Begriffskategorien vor${theme ? ` rund um «${theme}»` : ''}, die es noch nicht gibt (vorhanden: ${existing.join(', ')}).
Format: {"categories":[{"name":"…","description":"ein Satz","examples":["…","…","…"]}]}`,
        2000,
      );
      return {
        categories: (Array.isArray(r?.categories) ? r.categories : []).map((c) => ({
          name: cleanCategory(c?.name),
          description: cleanTermText(c?.description).slice(0, 140),
          examples: (Array.isArray(c?.examples) ? c.examples : []).map(cleanTermText).filter(Boolean).slice(0, 5),
        })),
      };
    },
  },
  {
    id: 'rate-difficulty',
    title: 'Schwierigkeit einstufen',
    description: 'Prüft die Schwierigkeit (1–3) und schlägt Änderungen vor. Nichts wird ohne deine Bestätigung geändert.',
    async run(input, ctx) {
      const list = await scopeTerms(ctx, input?.scope, input?.ids);
      const suggestions: { id: string; text: string; from: Difficulty; to: Difficulty; reason: string }[] = [];
      for (const part of chunk(list, 120)) {
        const r = await ctx.claude.json<{ ratings?: any[] }>(
          SYSTEM,
          `Stufe die Schwierigkeit dieser Begriffe neu ein (Nummer|Begriff|Kategorie|aktuelle Stufe):
${part.map(termLine).join('\n')}
Gib NUR die Begriffe zurück, deren Stufe du ändern würdest.
Format: {"ratings":[{"n":1,"difficulty":2,"reason":"max. 8 Wörter"}]}`,
          4000,
        );
        for (const x of Array.isArray(r?.ratings) ? r.ratings : []) {
          const t = part[Number(x?.n) - 1];
          const to = cleanDifficulty(x?.difficulty);
          if (t && to !== t.difficulty)
            suggestions.push({ id: t.id, text: t.text, from: t.difficulty, to, reason: cleanTermText(x?.reason).slice(0, 100) });
        }
      }
      return { checked: list.length, suggestions };
    },
  },
  {
    id: 'review-terms',
    title: 'Ungeeignete & doppelte Begriffe finden',
    description: 'Findet Duplikate (auch sinngleiche), heikle, unklare oder zu spezielle Begriffe.',
    async run(input, ctx) {
      const list = await scopeTerms(ctx, input?.scope, input?.ids);
      type Issue = { id: string; text: string; problem: string; reason: string; duplicateOf?: string };
      const issues: Issue[] = [];
      // 1) exakte Duplikate lokal – kostet nichts
      const seen = new Map<string, Term>();
      for (const t of list) {
        const k = normalizeTerm(t.text);
        const first = seen.get(k);
        if (first) issues.push({ id: t.id, text: t.text, problem: 'duplikat', reason: 'gleich geschrieben', duplicateOf: first.text });
        else seen.set(k, t);
      }
      // 2) sinngleiche Duplikate und ungeeignete Begriffe per KI
      for (const part of chunk(list, 150)) {
        const r = await ctx.claude.json<{ issues?: any[] }>(
          SYSTEM,
          `Prüfe diese Begriffsliste (Nummer|Begriff|Kategorie|Stufe):
${part.map(termLine).join('\n')}
Melde nur echte Probleme:
- "duplikat": bedeutet praktisch dasselbe wie ein anderer Begriff der Liste (gib dessen Nummer in duplicateOf an)
- "ungeeignet": beleidigend, anzüglich, politisch/religiös heikel oder verletzend
- "unklar": mehrdeutig oder kaum erklärbar
- "zu speziell": nur Fachleuten bekannt
- "falsche Kategorie": passt nicht zur Kategorie
Format: {"issues":[{"n":3,"problem":"duplikat","reason":"max. 10 Wörter","duplicateOf":7}]}`,
          4000,
        );
        for (const x of Array.isArray(r?.issues) ? r.issues : []) {
          const t = part[Number(x?.n) - 1];
          if (!t || issues.some((i) => i.id === t.id)) continue;
          const dup = part[Number(x?.duplicateOf) - 1];
          issues.push({
            id: t.id,
            text: t.text,
            problem: cleanTermText(x?.problem).slice(0, 30) || 'unklar',
            reason: cleanTermText(x?.reason).slice(0, 120),
            duplicateOf: dup?.text,
          });
        }
      }
      return { checked: list.length, issues };
    },
  },
  {
    id: 'game-ideas',
    title: 'Spielmodi & Mechaniken',
    description: 'Brainstorming für neue Spielmodi, Regeln, Sonderkarten und Ereignisse.',
    async run(input, ctx) {
      const question = cleanTermText(input?.question).slice(0, 600) || 'Schlage 3 neue Spielmodi vor.';
      const history = (Array.isArray(input?.history) ? input.history : [])
        .slice(-6)
        .map((h: any) => `${h?.role === 'assistant' ? 'Du' : 'Admin'}: ${String(h?.content ?? '').slice(0, 2000)}`)
        .join('\n\n');
      const modes = Object.values(MODES)
        .map((m) => `- ${m.name}: ${m.tagline} ${m.rules.join(' ')}`)
        .join('\n');
      const answer = await ctx.claude.text(
        SYSTEM +
          `\n\nAktuelle Punkte: +1 pro richtigem Tipp; wer erklärt, bekommt +1 pro Person, die richtig rät, und +1, wenn alle 9 Buchstaben benutzt wurden.
Vorhandene Modi:\n${modes}
Technik: React-Frontend, Node/Socket.IO-Server. Ein Modus ist im Code ein Eintrag in shared/modes.ts mit Einstellungen; neue Mechaniken brauchen Anpassungen in server/game/Room.ts.
Antworte konkret und gut strukturiert in kurzen Absätzen und Aufzählungen. Beschreibe bei jedem Vorschlag: Ablauf, Punkte, warum es Spass macht, und was technisch geändert werden müsste.`,
        `${history ? `Bisheriges Gespräch:\n${history}\n\n` : ''}Admin: ${question}`,
        2500,
      );
      return { answer };
    },
  },
];

export const findTask = (id: string) => TASKS.find((t) => t.id === id);
