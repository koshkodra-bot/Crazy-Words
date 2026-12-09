/**
 * Simuliert einen kompletten Spielabend: 1 TV + N Handys (Standard 15).
 * Aufruf (Server muss laufen):  npm test   oder   PLAYERS=20 URL=https://dein-spiel.onrender.com npm test
 * Prüft: Beitritt, Schreiben, Raten, Auflösung, Punkte, Pause, Reconnect, Spielende.
 */
import { io, type Socket } from 'socket.io-client';
import { checkClue } from '../shared/letters';
import type { HostState, PlayerState } from '../shared/types';

const URL = process.env.URL || 'http://localhost:3001';
const N = Number(process.env.PLAYERS) || 15;
const ROUNDS = Number(process.env.ROUNDS) || 2;
const MODE = process.env.MODE === 'teams' ? 'teams' : 'classic';
const TEAMS = ['Füchse', 'Eulen', 'Dachse'];

const WORDS: Record<string, string[]> = {};
// kleines Wörterbuch: zu jedem Anfangsbuchstaben ein paar Wörter
'Apfel Affe Eis Esel Igel Insel Ofen Oma Uhr Ufo Sonne Sand Baum Ball Katze Kuh Maus Mond Gras Gold Hut Haus Wind Wald Fisch Feuer Tisch Tag Licht Luft Dach Dose Rad Regen Pilz Post Zug Zahn Nase Nacht Vogel Velo Jacke Clown'
  .split(' ')
  .forEach((w) => (WORDS[w[0]] ??= []).push(w));

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const assert = (c: unknown, m: string) => {
  if (!c) throw new Error('❌ ' + m);
};
function connect(): Promise<Socket> {
  return new Promise((res, rej) => {
    const s = io(URL, { transports: ['websocket'], forceNew: true });
    s.once('connect', () => res(s));
    s.once('connect_error', rej);
  });
}
const emit = <T = any>(s: Socket, ev: string, ...args: any[]) =>
  new Promise<T>((res) => s.emit(ev, ...args, (a: T) => res(a)));

function clueFor(letters: string, once: boolean, min: number) {
  const out: string[] = [];
  for (const c of letters) if (WORDS[c] && out.length < 4) out.push(WORDS[c][0]);
  const text = out.join(' ');
  return checkClue(text, letters, { once, minWords: min }).ok ? text : null;
}

async function main() {
  const t0 = Date.now();
  const host = await connect();
  let hs: HostState | null = null;
  host.on('host:state', (s: HostState) => (hs = s));
  const created = await emit(host, 'host:create');
  assert(created.ok, 'Raum erstellen');
  const code = created.data.code;
  console.log(`Raum ${code} erstellt, verbinde ${N} Handys …`);
  await emit(host, 'host:settings', { mode: MODE });
  await emit(host, 'host:settings', { rounds: ROUNDS, writeSeconds: 30, guessSeconds: 30, minWords: 2 });

  const players: { s: Socket; st: PlayerState | null; id: string; token: string; name: string }[] = [];
  await Promise.all(
    Array.from({ length: N }, async (_, i) => {
      const s = await connect();
      const p = { s, st: null as PlayerState | null, id: '', token: '', name: `Spieler${i + 1}` };
      s.on('player:state', (st: PlayerState) => (p.st = st));
      const a = await emit(s, 'player:join', { code, name: p.name, team: MODE === 'teams' ? TEAMS[i % 3] : undefined });
      assert(a.ok, 'Beitritt ' + p.name + ' ' + a.error);
      p.id = a.data.playerId;
      p.token = a.data.token;
      players.push(p);
    }),
  );
  await wait(300);
  assert(hs!.players.length === N, `alle ${N} in der Lobby (ist: ${hs!.players.length})`);
  console.log(`✓ ${N} Handys in der Lobby (${Date.now() - t0} ms)`);

  const start = await emit(host, 'host:start');
  assert(start.ok, 'Start: ' + start.error);

  let unsolvable = 0;
  for (let round = 1; round <= ROUNDS; round++) {
    await wait(300);
    assert(hs!.phase === 'writing', 'Schreibphase');
    assert(hs!.board.length >= 4, 'Tafel hat Begriffe');

    if (round === 1) {
      // Pause testen
      host.emit('host:pause');
      await wait(150);
      assert(hs!.paused && hs!.timer.remaining !== null, 'Pause friert Timer ein');
      const blocked = await emit(players[0].s, 'player:clue', { text: 'x' });
      assert(!blocked.ok, 'Während Pause keine Abgabe');
      host.emit('host:unpause');
      await wait(150);
      assert(!hs!.paused && hs!.timer.endsAt, 'Fortsetzen');
      // Reconnect testen: ein Handy verliert die Verbindung und kommt zurück
      const p = players[1];
      p.s.disconnect();
      await wait(200);
      assert(hs!.players.find((x) => x.id === p.id)?.connected === false, 'Verbindungsabbruch erkannt');
      p.s = await connect();
      p.s.on('player:state', (st: PlayerState) => (p.st = st));
      const back = await emit(p.s, 'player:join', { code, name: p.name, playerId: p.id, token: p.token });
      assert(back.ok && back.data.playerId === p.id, 'Reconnect mit gleicher Identität');
      await wait(200);
      assert(p.st?.myLetters.length === 9, 'Buchstaben nach Reconnect noch da');
      console.log('✓ Pause, Fortsetzen und Reconnect funktionieren');
    }

    // falsche Erklärung muss abgelehnt werden
    const bad = await emit(players[0].s, 'player:clue', { text: 'Qqq Xxx' });
    assert(!bad.ok, 'ungültige Erklärung abgelehnt');

    await Promise.all(
      players.map(async (p) => {
        const st = p.st!;
        const text = clueFor(st.myLetters, st.letterOnce, st.minWords);
        if (!text) {
          unsolvable++;
          return;
        }
        const r = await emit(p.s, 'player:clue', { text });
        assert(r.ok, `Abgabe ${p.name}: ${r.error} (${text} / ${st.myLetters})`);
      }),
    );
    if (hs!.phase === 'writing') host.emit('host:skip'); // falls jemand keine passende Erklärung fand
    await wait(1200);
    assert(hs!.phase === 'guessing', 'Ratephase (ist ' + hs!.phase + ')');
    console.log(`✓ Runde ${round}: ${hs!.clues.length} Erklärungen auf dem TV`);
    if (MODE === 'teams') {
      // niemand darf Erklärungen aus dem eigenen Team raten
      const own = players[0].st!.toGuess.length;
      const mates = hs!.players.filter((x) => x.team === hs!.players.find((y) => y.id === players[0].id)!.team).length;
      assert(own === hs!.clues.length - mates, `Teammitglieder ausgeschlossen (${own} vs ${hs!.clues.length - mates})`);
      assert(hs!.teams.length === 3, '3 Teams');
      console.log('✓ Teamduell: eigene Teamkarten werden nicht geraten');
    }

    // Alle raten zufällig
    for (const p of players) for (const c of p.st!.toGuess) p.s.emit('player:guess', { clueId: c.id, termN: 1 + Math.floor(Math.random() * hs!.board.length) });
    await wait(1500);
    assert(hs!.phase === 'reveal', 'Auflösung startet automatisch, wenn alle geraten haben (ist ' + hs!.phase + ')');
    const total = hs!.revealTotal;
    for (let i = 1; i < total; i++) {
      host.emit('host:next');
      await wait(60);
    }
    await wait(200);
    assert(hs!.reveals.length === total, 'alle Karten aufgedeckt');
    // Punkte kontrollieren
    const expected = new Map<string, number>();
    for (const r of hs!.reveals) {
      expected.set(r.authorId, (expected.get(r.authorId) ?? 0) + r.authorPoints);
      for (const c of r.correct) expected.set(c.id, (expected.get(c.id) ?? 0) + 1);
    }
    host.emit('host:next');
    await wait(200);
    assert(hs!.phase === 'scores', 'Rangliste');
    for (const d of hs!.deltas) assert(d.delta === (expected.get(d.id) ?? 0), 'Punkte stimmen für ' + d.id);
    console.log(`✓ Runde ${round}: Auflösung & Punkte korrekt`);
    host.emit('host:next');
    await wait(400);
  }
  assert(hs!.phase === 'final', 'Spielende');
  const top = [...hs!.players].sort((a, b) => b.score - a.score)[0];
  console.log(`✓ Spielende – Sieger: ${top.name} mit ${top.score} Punkten`);
  if (unsolvable) console.log(`(Hinweis: ${unsolvable}× hatte der Test-Bot keine passenden Wörter – Host hat übersprungen)`);

  host.emit('host:lobby');
  await wait(200);
  assert(hs!.phase === 'lobby', 'zurück zur Lobby');
  for (const p of players) p.s.close();
  host.close();
  console.log(`\nAlles grün ✅ (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
