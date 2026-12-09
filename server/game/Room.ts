import crypto from 'node:crypto';
import { checkClue, dealLetters, splitWords } from '../../shared/letters';
import { MODES, sanitizeSettings } from '../../shared/modes';
import type {
  BoardTerm,
  ClueCard,
  GameResult,
  GameSettings,
  HostState,
  Phase,
  PlayerState,
  PublicPlayer,
  RevealCard,
  TeamScore,
} from '../../shared/types';

const COLORS = [
  '#ff3d7f', '#ffd23f', '#2de1c2', '#ff8a3d', '#8c6bff', '#3ddc84', '#4cc9f0', '#f72585',
  '#b5e48c', '#ffafcc', '#90e0ef', '#fca311', '#06d6a0', '#ef476f', '#c77dff', '#80ffdb',
  '#ffb4a2', '#a0c4ff', '#e9ff70', '#ff9e00', '#00bbf9', '#f15bb5', '#9b5de5', '#00f5d4',
];

interface Player {
  id: string;
  token: string;
  name: string;
  team: string | null;
  color: string;
  socketId: string | null;
  connected: boolean;
  score: number;
}
interface Assignment {
  termN: number;
  letters: string;
}
interface Clue {
  id: string;
  authorId: string;
  text: string;
  words: string[];
  allLetters: boolean;
}
interface ComputedReveal {
  card: RevealCard;
  points: [string, number][];
}

export interface RoomDeps {
  pickTerms(count: number, s: GameSettings, exclude: Set<string>): Promise<{ id: string; text: string }[]>;
  saveResult(r: GameResult): Promise<void>;
  emitHost(code: string, s: HostState): void;
  emitPlayer(socketId: string, s: PlayerState): void;
  emitKicked(socketId: string): void;
  maxPlayers: number;
}

const rid = (n = 12) => crypto.randomBytes(n).toString('base64url');
const shuffle = <T>(a: T[]) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
export const cleanName = (s: unknown, max = 16) =>
  String(s ?? '')
    .replace(/[\u0000-\u001f​-‏‪-‮]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
const label = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(65 + (i % 26)) + Math.floor(i / 26));

export class Room {
  readonly hostToken = rid(18);
  readonly createdAt = Date.now();
  hostSockets = new Set<string>();
  players = new Map<string, Player>();
  phase: Phase = 'lobby';
  paused = false;
  round = 0;
  board: BoardTerm[] = [];
  lastActivity = Date.now();
  private usedTermIds = new Set<string>();
  private assign = new Map<string, Assignment>();
  private clues = new Map<string, Clue>(); // nach Autor
  private clueOrder: Clue[] = [];
  private guesses = new Map<string, Map<string, number>>(); // Ratende → Karte → Begriffsnummer
  private computed: ComputedReveal[] = [];
  private revealIdx = -1;
  private roundStart = new Map<string, number>();
  private timer = { endsAt: null as number | null, remaining: null as number | null, total: 0 };
  private timerFn: (() => void) | null = null;
  private handle: NodeJS.Timeout | null = null;
  private busy = false;
  private flushTimer: NodeJS.Timeout | null = null;
  private resultSaved = false;
  notice: string | null = null;

  constructor(
    readonly code: string,
    public settings: GameSettings,
    private deps: RoomDeps,
  ) {}

  // ---------------- Hilfen ----------------
  get teamMode() {
    return MODES[this.settings.mode].teams;
  }
  private connectedPlayers() {
    return [...this.players.values()].filter((p) => p.connected);
  }
  private touch() {
    this.lastActivity = Date.now();
  }
  /** Zustand an alle schicken – mehrere Änderungen kurz hintereinander werden gebündelt */
  markDirty() {
    this.touch();
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, 25);
  }
  flush() {
    const hs = this.hostState();
    this.deps.emitHost(this.code, hs);
    for (const p of this.players.values()) if (p.socketId && p.connected) this.deps.emitPlayer(p.socketId, this.playerState(p));
  }
  private startTimer(seconds: number, fn: () => void) {
    this.clearTimer();
    const ms = seconds * 1000;
    this.timer = { endsAt: Date.now() + ms, remaining: null, total: ms };
    this.timerFn = fn;
    if (this.paused) {
      this.timer.remaining = ms;
      this.timer.endsAt = null;
    } else this.handle = setTimeout(() => this.fireTimer(), ms);
  }
  private fireTimer() {
    const fn = this.timerFn;
    this.clearTimer();
    fn?.();
  }
  private clearTimer() {
    if (this.handle) clearTimeout(this.handle);
    this.handle = null;
    this.timerFn = null;
    this.timer = { endsAt: null, remaining: null, total: 0 };
  }

  // ---------------- Spieler ----------------
  join(p: { name: unknown; team?: unknown; playerId?: unknown; token?: unknown; socketId: string }) {
    if (typeof p.playerId === 'string' && typeof p.token === 'string') {
      const existing = this.players.get(p.playerId);
      if (existing && existing.token === p.token) {
        if (existing.socketId && existing.socketId !== p.socketId) this.deps.emitKicked(existing.socketId);
        existing.socketId = p.socketId;
        existing.connected = true;
        this.markDirty();
        return { ok: true as const, player: existing };
      }
    }
    let name = cleanName(p.name);
    if (!name) return { ok: false as const, error: 'Bitte gib einen Namen ein.' };
    if (this.players.size >= this.deps.maxPlayers) return { ok: false as const, error: 'Dieser Raum ist voll.' };
    const taken = new Set([...this.players.values()].map((x) => x.name.toLowerCase()));
    if (taken.has(name.toLowerCase())) {
      let i = 2;
      while (taken.has(`${name} ${i}`.toLowerCase())) i++;
      name = `${name.slice(0, 13)} ${i}`;
    }
    const used = new Set([...this.players.values()].map((x) => x.color));
    const player: Player = {
      id: rid(9),
      token: rid(18),
      name,
      team: this.teamMode ? cleanName(p.team, 18) || null : null,
      color: COLORS.find((c) => !used.has(c)) ?? COLORS[this.players.size % COLORS.length],
      socketId: p.socketId,
      connected: true,
      score: 0,
    };
    this.players.set(player.id, player);
    this.roundStart.set(player.id, 0);
    // Wer während der Schreibphase kommt, spielt sofort mit
    if (this.phase === 'writing' && this.board.length) this.assignPlayer(player.id);
    this.markDirty();
    return { ok: true as const, player };
  }

  setTeam(playerId: string, team: unknown) {
    const p = this.players.get(playerId);
    const t = cleanName(team, 18);
    if (!p || !t) return 'Bitte gib einen Teamnamen ein.';
    if (!['lobby', 'scores', 'final'].includes(this.phase) && p.team) return 'Teams können nur zwischen den Runden gewechselt werden.';
    // Gross-/Kleinschreibung an bestehendes Team angleichen
    const existing = [...this.players.values()].find((x) => x.team && x.team.toLowerCase() === t.toLowerCase());
    p.team = existing?.team ?? t;
    this.markDirty();
    return null;
  }

  socketGone(socketId: string) {
    this.hostSockets.delete(socketId);
    for (const p of this.players.values())
      if (p.socketId === socketId) {
        p.connected = false;
        p.socketId = null;
      }
    this.checkProgress();
    this.markDirty();
  }

  leave(playerId: string) {
    this.removePlayer(playerId);
  }
  kick(playerId: string) {
    const p = this.players.get(playerId);
    if (p?.socketId) this.deps.emitKicked(p.socketId);
    this.removePlayer(playerId);
  }
  private removePlayer(playerId: string) {
    this.players.delete(playerId);
    this.assign.delete(playerId);
    this.clues.delete(playerId);
    this.guesses.delete(playerId);
    this.clueOrder = this.clueOrder.filter((c) => c.authorId !== playerId);
    this.checkProgress();
    this.markDirty();
  }

  // ---------------- Host-Steuerung ----------------
  updateSettings(input: Partial<GameSettings>) {
    if (this.phase !== 'lobby') return 'Einstellungen können nur in der Lobby geändert werden.';
    const before = this.teamMode;
    this.settings = sanitizeSettings(input, this.settings);
    if (before !== this.teamMode) for (const p of this.players.values()) p.team = null;
    this.markDirty();
    return null;
  }

  async start() {
    if (this.phase !== 'lobby' && this.phase !== 'final') return 'Das Spiel läuft schon.';
    const ps = this.connectedPlayers();
    if (ps.length < 2) return 'Es braucht mindestens 2 Handys.';
    if (this.teamMode) {
      for (const p of ps) if (!p.team) p.team = p.name; // ohne Team = eigenes Team
      if (new Set(ps.map((p) => p.team)).size < 2) return 'Im Teamduell braucht es mindestens 2 Teams.';
    }
    for (const p of this.players.values()) p.score = 0;
    this.round = 0;
    this.resultSaved = false;
    this.paused = false;
    await this.nextRound();
    return null;
  }

  pause() {
    if (this.paused || this.phase === 'lobby' || this.phase === 'final') return;
    this.paused = true;
    if (this.timer.endsAt) {
      this.timer.remaining = Math.max(0, this.timer.endsAt - Date.now());
      this.timer.endsAt = null;
      if (this.handle) clearTimeout(this.handle);
      this.handle = null;
    }
    this.markDirty();
  }
  unpause() {
    if (!this.paused) return;
    this.paused = false;
    if (this.timer.remaining !== null && this.timerFn) {
      this.timer.endsAt = Date.now() + this.timer.remaining;
      this.handle = setTimeout(() => this.fireTimer(), this.timer.remaining);
      this.timer.remaining = null;
    }
    this.markDirty();
  }

  skip() {
    if (this.phase === 'writing') this.startGuessing();
    else if (this.phase === 'guessing') this.startReveal();
    else void this.next();
  }

  async next() {
    if (this.phase === 'reveal') {
      if (this.revealIdx < this.computed.length - 1) this.showReveal(this.revealIdx + 1);
      else this.showScores();
    } else if (this.phase === 'scores') {
      if (this.round >= this.settings.rounds) await this.finish();
      else await this.nextRound();
    }
  }

  async end() {
    if (this.phase === 'lobby') return;
    await this.finish();
  }

  toLobby() {
    this.clearTimer();
    this.phase = 'lobby';
    this.paused = false;
    this.round = 0;
    this.board = [];
    this.assign.clear();
    this.clues.clear();
    this.guesses.clear();
    this.computed = [];
    this.notice = null;
    for (const p of this.players.values()) p.score = 0;
    for (const [id, p] of this.players) if (!p.connected) this.players.delete(id);
    this.markDirty();
  }

  // ---------------- Ablauf ----------------
  private assignPlayer(id: string) {
    // Begriffe möglichst gleichmässig verteilen: erst wenn alle vergeben sind, doppelt
    const counts = new Map(this.board.map((b) => [b.n, 0]));
    for (const a of this.assign.values()) counts.set(a.termN, (counts.get(a.termN) ?? 0) + 1);
    const min = Math.min(...counts.values());
    const options = [...counts].filter(([, c]) => c === min).map(([n]) => n);
    this.assign.set(id, { termN: options[crypto.randomInt(options.length)], letters: dealLetters() });
  }

  private async nextRound() {
    if (this.busy) return;
    this.busy = true;
    try {
      this.round++;
      const ps = this.connectedPlayers();
      const size = Math.max(4, Math.min(this.settings.boardSize, 12));
      const terms = await this.deps.pickTerms(size, this.settings, this.usedTermIds);
      terms.forEach((t) => this.usedTermIds.add(t.id));
      this.board = terms.map((t, i) => ({ n: i + 1, text: t.text }));
      this.assign.clear();
      this.clues.clear();
      this.guesses.clear();
      this.clueOrder = [];
      this.computed = [];
      this.revealIdx = -1;
      this.notice = null;
      for (const p of shuffle(ps)) this.assignPlayer(p.id);
      this.roundStart = new Map([...this.players].map(([id, p]) => [id, p.score]));
      this.phase = 'writing';
      this.startTimer(this.settings.writeSeconds, () => this.startGuessing());
      this.markDirty();
    } finally {
      this.busy = false;
    }
  }

  submitClue(playerId: string, text: unknown) {
    if (this.phase !== 'writing') return 'Gerade wird nicht geschrieben.';
    if (this.paused) return 'Das Spiel ist pausiert.';
    const a = this.assign.get(playerId);
    if (!a) return 'Du bist ab der nächsten Runde dabei.';
    const t = String(text ?? '').replace(/\s+/g, ' ').trim();
    const c = checkClue(t, a.letters, { once: this.settings.letterOnce, minWords: this.settings.minWords });
    if (!c.ok) return c.error ?? 'Ungültige Erklärung.';
    this.clues.set(playerId, { id: '', authorId: playerId, text: t, words: splitWords(t), allLetters: c.allLetters });
    this.checkProgress();
    this.markDirty();
    return null;
  }
  unsubmit(playerId: string) {
    if (this.phase !== 'writing' || this.paused) return;
    this.clues.delete(playerId);
    this.markDirty();
  }

  private eligible(guesserId: string) {
    const g = this.players.get(guesserId);
    return this.clueOrder.filter((c) => {
      if (c.authorId === guesserId) return false;
      if (this.teamMode && g?.team) return this.players.get(c.authorId)?.team !== g.team;
      return true;
    });
  }

  private startGuessing() {
    if (this.phase !== 'writing') return;
    this.clearTimer();
    this.clueOrder = shuffle([...this.clues.values()].filter((c) => this.players.has(c.authorId)));
    this.clueOrder.forEach((c, i) => (c.id = label(i)));
    if (!this.clueOrder.length) {
      this.notice = 'Diese Runde hat niemand eine Erklärung abgeschickt.';
      this.showScores();
      return;
    }
    this.phase = 'guessing';
    const anyGuesser = this.connectedPlayers().some((p) => this.eligible(p.id).length);
    if (!anyGuesser) return this.startReveal();
    this.startTimer(this.settings.guessSeconds, () => this.startReveal());
    this.markDirty();
  }

  guess(playerId: string, clueId: unknown, termN: unknown) {
    if (this.phase !== 'guessing' || this.paused) return;
    const n = Number(termN);
    if (!this.board.some((b) => b.n === n)) return;
    if (!this.eligible(playerId).some((c) => c.id === clueId)) return;
    let m = this.guesses.get(playerId);
    if (!m) this.guesses.set(playerId, (m = new Map()));
    m.set(String(clueId), n);
    this.checkProgress();
    this.markDirty();
  }

  private hasGuessedAll(id: string) {
    const m = this.guesses.get(id);
    const el = this.eligible(id);
    return el.every((c) => m?.has(c.id));
  }

  /** Automatisch weiter, sobald alle verbundenen Spieler fertig sind */
  private checkProgress() {
    const writingDone = () => {
      const writers = this.connectedPlayers().filter((p) => this.assign.has(p.id));
      return writers.length > 0 && writers.every((p) => this.clues.has(p.id));
    };
    const guessingDone = () => {
      const ps = this.connectedPlayers();
      return ps.length > 0 && ps.every((p) => this.hasGuessedAll(p.id));
    };
    // kurze Verzögerung, damit das letzte ✓ noch sichtbar wird; danach nochmals prüfen
    if (this.paused) return;
    if (this.phase === 'writing' && writingDone())
      setTimeout(() => !this.paused && this.phase === 'writing' && writingDone() && this.startGuessing(), 700);
    else if (this.phase === 'guessing' && guessingDone())
      setTimeout(() => !this.paused && this.phase === 'guessing' && guessingDone() && this.startReveal(), 700);
  }

  private startReveal() {
    if (this.phase !== 'guessing') return;
    this.clearTimer();
    const pub = (id: string) => {
      const p = this.players.get(id);
      return { id, name: p?.name ?? '?', color: p?.color ?? '#999' };
    };
    this.computed = this.clueOrder.map((c) => {
      const a = this.assign.get(c.authorId)!;
      const author = this.players.get(c.authorId);
      const correct: RevealCard['correct'] = [];
      const wrong: RevealCard['wrong'] = [];
      for (const [gid, m] of this.guesses) {
        const g = m.get(c.id);
        if (g === undefined || !this.players.has(gid)) continue;
        if (g === a.termN) correct.push(pub(gid));
        else wrong.push({ ...pub(gid), guessN: g });
      }
      const authorPoints = correct.length + (c.allLetters ? 1 : 0);
      const points: [string, number][] = [[c.authorId, authorPoints], ...correct.map((x) => [x.id, 1] as [string, number])];
      const card: RevealCard = {
        id: c.id,
        words: c.words,
        letters: a.letters,
        authorId: c.authorId,
        authorName: author?.name ?? '?',
        authorColor: author?.color ?? '#999',
        team: author?.team ?? null,
        termN: a.termN,
        termText: this.board.find((b) => b.n === a.termN)?.text ?? '',
        correct,
        wrong,
        authorPoints,
        allLettersBonus: c.allLetters,
      };
      return { card, points };
    });
    this.phase = 'reveal';
    this.showReveal(0);
  }

  private showReveal(i: number) {
    this.revealIdx = i;
    for (const [id, pts] of this.computed[i].points) {
      const p = this.players.get(id);
      if (p) p.score += pts;
    }
    if (this.settings.revealSeconds > 0) this.startTimer(this.settings.revealSeconds, () => void this.next());
    else this.clearTimer();
    this.markDirty();
  }

  private showScores() {
    this.clearTimer();
    // noch nicht aufgedeckte Karten trotzdem werten
    for (let i = this.revealIdx + 1; i < this.computed.length; i++)
      for (const [id, pts] of this.computed[i].points) {
        const p = this.players.get(id);
        if (p) p.score += pts;
      }
    this.revealIdx = this.computed.length - 1;
    this.phase = 'scores';
    this.markDirty();
  }

  private async finish() {
    this.clearTimer();
    if (this.phase === 'reveal') this.showScores();
    this.phase = 'final';
    this.paused = false;
    this.markDirty();
    if (this.resultSaved || this.round === 0) return;
    this.resultSaved = true;
    const result: GameResult = {
      id: crypto.randomUUID(),
      code: this.code,
      mode: this.settings.mode,
      playedAt: new Date().toISOString(),
      rounds: this.round,
      players: [...this.players.values()]
        .map((p) => ({ name: p.name, team: p.team, score: p.score }))
        .sort((a, b) => b.score - a.score),
      teams: this.teamMode ? this.teamScores().map((t) => ({ name: t.name, score: t.score })) : [],
    };
    try {
      await this.deps.saveResult(result);
    } catch (e) {
      console.error('[room] Ergebnis konnte nicht gespeichert werden', e);
    }
  }

  // ---------------- Zustände für die Ansichten ----------------
  private teamScores(): TeamScore[] {
    const m = new Map<string, TeamScore>();
    for (const p of this.players.values()) {
      if (!p.team) continue;
      const t = m.get(p.team) ?? { name: p.team, score: 0, members: [] };
      t.score += p.score;
      t.members.push(p.name);
      m.set(p.team, t);
    }
    return [...m.values()].sort((a, b) => b.score - a.score);
  }

  private publicPlayers(): PublicPlayer[] {
    return [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      color: p.color,
      connected: p.connected,
      score: p.score,
      active: this.phase === 'lobby' || this.assign.has(p.id) || this.phase !== 'writing',
      done:
        this.phase === 'writing'
          ? this.clues.has(p.id)
          : this.phase === 'guessing'
            ? this.hasGuessedAll(p.id)
            : false,
    }));
  }

  private clueCards(list: Clue[]): ClueCard[] {
    return list.map((c) => ({ id: c.id, words: c.words }));
  }

  private timerState() {
    return { ...this.timer };
  }

  hostState(): HostState {
    const showDeltas = this.phase === 'scores' || this.phase === 'final';
    return {
      code: this.code,
      phase: this.phase,
      paused: this.paused,
      round: this.round,
      settings: this.settings,
      players: this.publicPlayers(),
      teams: this.teamMode ? this.teamScores() : [],
      board: this.board,
      clues: this.phase === 'guessing' || this.phase === 'reveal' ? this.clueCards(this.clueOrder) : [],
      reveals: this.phase === 'reveal' ? this.computed.slice(0, this.revealIdx + 1).map((c) => c.card) : [],
      revealTotal: this.computed.length,
      deltas: showDeltas
        ? [...this.players].map(([id, p]) => ({ id, delta: p.score - (this.roundStart.get(id) ?? 0) }))
        : [],
      timer: this.timerState(),
      serverNow: Date.now(),
      notice: this.notice,
    };
  }

  playerState(p: Player): PlayerState {
    const a = this.assign.get(p.id);
    const sorted = [...this.players.values()].sort((x, y) => y.score - x.score);
    const rank = sorted.findIndex((x) => x.score === p.score) + 1;
    const teams = [...new Set([...this.players.values()].map((x) => x.team).filter(Boolean))] as string[];
    const card = this.phase === 'reveal' ? this.computed[this.revealIdx]?.card ?? null : null;
    return {
      code: this.code,
      you: { id: p.id, name: p.name, team: p.team, color: p.color, score: p.score, rank },
      needsTeam: this.teamMode && !p.team,
      teams,
      phase: this.phase,
      paused: this.paused,
      round: this.round,
      rounds: this.settings.rounds,
      mode: this.settings.mode,
      active: !!a,
      letterOnce: this.settings.letterOnce,
      minWords: this.settings.minWords,
      board: this.board,
      myTermN: a?.termN ?? null,
      myLetters: a?.letters ?? '',
      myClue: this.clues.get(p.id)?.text ?? null,
      toGuess: this.phase === 'guessing' ? this.clueCards(this.eligible(p.id)) : [],
      myGuesses: Object.fromEntries(this.guesses.get(p.id) ?? []),
      reveal: card,
      lastDelta: p.score - (this.roundStart.get(p.id) ?? 0),
      timer: this.timerState(),
      serverNow: Date.now(),
      totalPlayers: this.players.size,
    };
  }

  dispose() {
    this.clearTimer();
    if (this.flushTimer) clearTimeout(this.flushTimer);
  }
}
