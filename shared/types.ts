// Gemeinsame Typen für Server und Client.
// Alles, was über Socket.IO oder die REST-API geht, ist hier definiert.

export type Phase = 'lobby' | 'writing' | 'guessing' | 'reveal' | 'scores' | 'final';
export type ModeId = 'classic' | 'teams' | 'blitz' | 'freestyle';
export type Difficulty = 1 | 2 | 3;

export interface GameSettings {
  mode: ModeId;
  rounds: number;
  writeSeconds: number;
  guessSeconds: number;
  /** 0 = Host klickt selbst weiter */
  revealSeconds: number;
  letterOnce: boolean;
  minWords: number;
  boardSize: number;
  categories: string[]; // leer = alle
  difficulties: Difficulty[]; // leer = alle
}

export interface PublicPlayer {
  id: string;
  name: string;
  team: string | null;
  color: string;
  connected: boolean;
  score: number;
  /** Status in der aktuellen Phase */
  done: boolean;
  /** Spielt in dieser Runde mit (nicht erst später beigetreten) */
  active: boolean;
}

export interface TeamScore {
  name: string;
  score: number;
  members: string[];
}

export interface BoardTerm {
  n: number; // 1-basiert, wie auf dem TV
  text: string;
}

export interface ClueCard {
  id: string; // "A", "B", ...
  words: string[];
}

export interface RevealCard extends ClueCard {
  letters: string;
  authorId: string;
  authorName: string;
  authorColor: string;
  team: string | null;
  termN: number;
  termText: string;
  correct: { id: string; name: string; color: string }[];
  wrong: { id: string; name: string; color: string; guessN: number }[];
  authorPoints: number;
  allLettersBonus: boolean;
}

export interface Timer {
  /** Server-Zeitpunkt (ms), an dem die Phase endet; null = kein Timer */
  endsAt: number | null;
  /** Restzeit in ms, wenn pausiert */
  remaining: number | null;
  total: number;
}

export interface ScoreDelta {
  id: string;
  delta: number;
}

export interface HostState {
  code: string;
  phase: Phase;
  paused: boolean;
  round: number;
  settings: GameSettings;
  players: PublicPlayer[];
  teams: TeamScore[];
  board: BoardTerm[];
  clues: ClueCard[];
  reveals: RevealCard[]; // bis und mit aktueller Karte
  revealTotal: number;
  deltas: ScoreDelta[];
  timer: Timer;
  serverNow: number;
  notice: string | null;
}

export interface PlayerState {
  code: string;
  you: { id: string; name: string; team: string | null; color: string; score: number; rank: number };
  needsTeam: boolean;
  teams: string[];
  phase: Phase;
  paused: boolean;
  round: number;
  rounds: number;
  mode: ModeId;
  active: boolean;
  letterOnce: boolean;
  minWords: number;
  board: BoardTerm[];
  myTermN: number | null;
  myLetters: string;
  myClue: string | null;
  toGuess: ClueCard[];
  myGuesses: Record<string, number>;
  reveal: RevealCard | null;
  lastDelta: number;
  timer: Timer;
  serverNow: number;
  totalPlayers: number;
}

export interface Ack<T = unknown> {
  ok: boolean;
  error?: string;
  data?: T;
}

// ---------- Socket-Verträge ----------
export interface ClientToServer {
  'host:create': (cb: (a: Ack<{ code: string; hostToken: string }>) => void) => void;
  'host:resume': (p: { code: string; hostToken: string }, cb: (a: Ack) => void) => void;
  'host:settings': (p: Partial<GameSettings>, cb?: (a: Ack) => void) => void;
  'host:start': (cb?: (a: Ack) => void) => void;
  'host:pause': () => void;
  'host:unpause': () => void;
  'host:skip': () => void;
  'host:next': () => void;
  'host:kick': (p: { playerId: string }) => void;
  'host:end': () => void;
  'host:lobby': () => void;
  'player:join': (
    p: { code: string; name: string; team?: string | null; playerId?: string; token?: string },
    cb: (a: Ack<{ playerId: string; token: string }>) => void,
  ) => void;
  'player:team': (p: { team: string }, cb?: (a: Ack) => void) => void;
  'player:clue': (p: { text: string }, cb: (a: Ack) => void) => void;
  'player:unsubmit': () => void;
  'player:guess': (p: { clueId: string; termN: number }) => void;
  'player:leave': () => void;
}

export interface ServerToClient {
  'host:state': (s: HostState) => void;
  'player:state': (s: PlayerState) => void;
  kicked: () => void;
  'room:closed': () => void;
}

// ---------- Datenbank / Admin ----------
export type TermStatus = 'approved' | 'pending' | 'rejected';
export type TermSource = 'seed' | 'ai' | 'manual' | 'import';

export interface Term {
  id: string;
  text: string;
  category: string;
  difficulty: Difficulty;
  status: TermStatus;
  source: TermSource;
  note: string | null;
  createdAt: string;
}

export interface GameResult {
  id: string;
  code: string;
  mode: ModeId;
  playedAt: string;
  rounds: number;
  players: { name: string; team: string | null; score: number }[];
  teams: { name: string; score: number }[];
}

export interface MetaInfo {
  categories: { name: string; count: number }[];
  defaults: GameSettings;
  aiEnabled: boolean;
}
