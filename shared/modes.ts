import type { GameSettings, ModeId } from './types';

// Spielmodi sind reine Konfiguration: ein neuer Modus = ein neuer Eintrag hier.
// Der Server liest daraus die Regeln, der Client die Beschreibung.

export interface GameModeDef {
  id: ModeId;
  name: string;
  tagline: string;
  rules: string[];
  teams: boolean;
  preset: Partial<GameSettings>;
}

export const MODES: Record<ModeId, GameModeDef> = {
  classic: {
    id: 'classic',
    name: 'Klassisch',
    tagline: 'Jede:r für sich – wer erklärt am cleversten?',
    rules: [
      'Alle bekommen geheim einen Begriff von der Tafel und 9 Buchstaben.',
      'Jedes Wort der Erklärung beginnt mit einem eigenen Buchstaben.',
      'Danach raten alle, welche Erklärung zu welchem Begriff gehört.',
    ],
    teams: false,
    preset: { writeSeconds: 120, guessSeconds: 90, letterOnce: true, minWords: 2 },
  },
  teams: {
    id: 'teams',
    name: 'Teamduell',
    tagline: 'Punkte sammeln fürs Team – Teammitglieder raten sich nicht gegenseitig.',
    rules: [
      'Beim Beitreten wählt man ein Team (oder gründet eins).',
      'Alle Punkte der Mitglieder zählen fürs Team.',
      'Erklärungen aus dem eigenen Team werden nicht geraten.',
    ],
    teams: true,
    preset: { writeSeconds: 120, guessSeconds: 90, letterOnce: true, minWords: 2 },
  },
  blitz: {
    id: 'blitz',
    name: 'Blitzrunde',
    tagline: 'Wenig Zeit, schnelle Köpfe.',
    rules: ['45 Sekunden zum Schreiben, 45 zum Raten.', 'Ein einziges Wort reicht schon.'],
    teams: false,
    preset: { writeSeconds: 45, guessSeconds: 45, letterOnce: true, minWords: 1 },
  },
  freestyle: {
    id: 'freestyle',
    name: 'Freistil',
    tagline: 'Buchstaben dürfen mehrfach vorkommen – dafür mindestens 4 Wörter.',
    rules: ['Jeder Buchstabe darf beliebig oft als Wortanfang dienen.', 'Mindestens 4 Wörter.'],
    teams: false,
    preset: { writeSeconds: 120, guessSeconds: 90, letterOnce: false, minWords: 4 },
  },
};

export const DEFAULT_SETTINGS: GameSettings = {
  mode: 'classic',
  rounds: 4,
  writeSeconds: 120,
  guessSeconds: 90,
  revealSeconds: 0,
  letterOnce: true,
  minWords: 2,
  boardSize: 8,
  categories: [],
  difficulties: [],
};

const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};

/** Bereinigt (unsichere) Einstellungen vom Client */
export function sanitizeSettings(input: Partial<GameSettings>, base: GameSettings): GameSettings {
  const mode: ModeId = input.mode && input.mode in MODES ? input.mode : base.mode;
  const s: GameSettings = { ...base };
  if (input.mode && input.mode !== base.mode) Object.assign(s, MODES[mode].preset);
  s.mode = mode;
  if (input.rounds !== undefined) s.rounds = clamp(input.rounds, 1, 15, base.rounds);
  if (input.writeSeconds !== undefined) s.writeSeconds = clamp(input.writeSeconds, 20, 600, base.writeSeconds);
  if (input.guessSeconds !== undefined) s.guessSeconds = clamp(input.guessSeconds, 20, 600, base.guessSeconds);
  if (input.revealSeconds !== undefined) s.revealSeconds = clamp(input.revealSeconds, 0, 60, base.revealSeconds);
  if (input.minWords !== undefined) s.minWords = clamp(input.minWords, 1, 9, base.minWords);
  if (input.boardSize !== undefined) s.boardSize = clamp(input.boardSize, 4, 12, base.boardSize);
  if (input.letterOnce !== undefined) s.letterOnce = !!input.letterOnce;
  if (Array.isArray(input.categories))
    s.categories = input.categories.filter((c) => typeof c === 'string').map((c) => c.slice(0, 40)).slice(0, 50);
  if (Array.isArray(input.difficulties))
    s.difficulties = input.difficulties.filter((d): d is 1 | 2 | 3 => d === 1 || d === 2 || d === 3);
  return s;
}
