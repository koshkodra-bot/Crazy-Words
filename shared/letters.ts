// Buchstaben ziehen und Erklärungen prüfen – vom Server UND vom Handy benutzt,
// damit die Live-Prüfung auf dem Handy exakt der Prüfung auf dem Server entspricht.

export const VOWELS = 'AEIOU';

// Gewichtung grob nach Häufigkeit von Wortanfängen im Deutschen.
const VOWEL_WEIGHTS: Record<string, number> = { A: 6, E: 6, I: 3, O: 3, U: 4 };
const CONSONANT_WEIGHTS: Record<string, number> = {
  S: 10, B: 8, K: 7, M: 7, G: 7, H: 6, W: 6, F: 6, T: 6, L: 6, D: 6, R: 5,
  P: 5, Z: 4, N: 4, V: 3, J: 1, C: 1,
};

function weightedPick(weights: Record<string, number>, n: number, rnd: () => number): string[] {
  const pool = Object.entries(weights);
  const out: string[] = [];
  while (out.length < n && pool.length) {
    const total = pool.reduce((s, [, w]) => s + w, 0);
    let x = rnd() * total;
    let i = 0;
    for (; i < pool.length - 1; i++) {
      x -= pool[i][1];
      if (x <= 0) break;
    }
    out.push(pool[i][0]);
    pool.splice(i, 1);
  }
  return out;
}

/** 3 verschiedene Vokale + 6 verschiedene Konsonanten */
export function dealLetters(rnd: () => number = Math.random): string {
  return weightedPick(VOWEL_WEIGHTS, 3, rnd).join('') + weightedPick(CONSONANT_WEIGHTS, 6, rnd).join('');
}

export const isVowel = (c: string) => VOWELS.includes(c);

const UMLAUT: Record<string, string> = { Ä: 'A', Ö: 'O', Ü: 'U' };
export const initialOf = (word: string) => {
  const c = word.charAt(0).toUpperCase();
  return UMLAUT[c] ?? c;
};

export function splitWords(text: string): string[] {
  return String(text ?? '')
    .split(/[\s\-–—,.;:!?/()"'„“«»+&]+/)
    .map((w) => w.replace(/^[^\p{L}]+/u, ''))
    .filter(Boolean);
}

export interface WordCheck {
  word: string;
  ok: boolean;
  reason?: 'letter' | 'used';
}

export interface ClueCheck {
  words: WordCheck[];
  used: Record<string, number>;
  ok: boolean;
  allLetters: boolean;
  error: string | null;
}

export const MAX_CLUE_LENGTH = 160;

export function checkClue(text: string, letters: string, opts: { once: boolean; minWords: number }): ClueCheck {
  const raw = splitWords(text);
  const left: Record<string, number> = {};
  for (const c of letters) left[c] = (left[c] ?? 0) + 1;
  const used: Record<string, number> = {};
  const words: WordCheck[] = raw.map((w) => {
    const f = initialOf(w);
    if (!letters.includes(f)) return { word: w, ok: false, reason: 'letter' };
    if (opts.once && !(left[f] > 0)) return { word: w, ok: false, reason: 'used' };
    left[f] = (left[f] ?? 0) - 1;
    used[f] = (used[f] ?? 0) + 1;
    return { word: w, ok: true };
  });
  const allLetters = letters.length > 0 && [...letters].every((c) => used[c] > 0);
  let error: string | null = null;
  if (String(text).length > MAX_CLUE_LENGTH) error = `Höchstens ${MAX_CLUE_LENGTH} Zeichen.`;
  else if (words.some((w) => w.reason === 'letter')) error = 'Jedes Wort muss mit einem deiner Buchstaben beginnen.';
  else if (words.some((w) => w.reason === 'used')) error = 'Jeder Buchstabe darf nur einmal als Wortanfang vorkommen.';
  else if (words.length < opts.minWords) error = `Mindestens ${opts.minWords} ${opts.minWords === 1 ? 'Wort' : 'Wörter'}.`;
  return { words, used, ok: error === null, allLetters, error };
}
