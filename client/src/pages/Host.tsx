import { AnimatePresence, motion } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useMemo, useState } from 'react';
import { MODES } from '../../../shared/modes';
import type { Difficulty, GameSettings, HostState, MetaInfo, ModeId, PublicPlayer, RevealCard } from '../../../shared/types';
import { Avatar, Confetti, Logo, TimerRing, Tiles, Words } from '../components/ui';
import { getSocket, request, store, useConnected } from '../lib/socket';
import './host.css';

const HOST_KEY = 'cw:host';

export default function Host() {
  const socket = getSocket();
  const connected = useConnected();
  const [st, setSt] = useState<HostState | null>(null);
  const [meta, setMeta] = useState<MetaInfo | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const onState = (s: HostState) => {
      setSt(s);
      store.set(HOST_KEY, { code: s.code, hostToken: store.get<{ hostToken: string }>(HOST_KEY)?.hostToken });
    };
    // Beim (Wieder-)Verbinden: bestehenden Raum übernehmen, sonst neuen erstellen
    const boot = async () => {
      const saved = store.get<{ code: string; hostToken: string }>(HOST_KEY);
      if (saved?.code && saved.hostToken) {
        const r = await request('host:resume', saved);
        if (r.ok) return;
      }
      const r = await request<{ code: string; hostToken: string }>('host:create');
      if (r.ok && r.data) store.set(HOST_KEY, r.data);
      else setError(r.error ?? 'Raum konnte nicht erstellt werden.');
    };
    socket.on('host:state', onState);
    socket.on('connect', boot);
    if (socket.connected) boot();
    fetch('/api/meta')
      .then((r) => r.json())
      .then(setMeta)
      .catch(() => {});
    return () => {
      socket.off('host:state', onState);
      socket.off('connect', boot);
    };
  }, [socket]);

  if (!st)
    return (
      <main className="host-loading">
        <Logo size={64} />
        <p>{error || (connected ? 'Spielraum wird erstellt …' : 'Verbinde mit dem Server … (das kann beim ersten Aufruf bis zu einer Minute dauern)')}</p>
      </main>
    );

  return (
    <main className="host">
      <TopBar st={st} />
      <section className="host-main">
        <AnimatePresence mode="wait">
          <motion.div
            key={st.phase + st.round}
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -30 }}
            transition={{ duration: 0.35 }}
            className="phase"
          >
            {st.phase === 'lobby' && <Lobby st={st} meta={meta} />}
            {st.phase === 'writing' && <Writing st={st} />}
            {st.phase === 'guessing' && <Guessing st={st} />}
            {st.phase === 'reveal' && <Reveal st={st} />}
            {st.phase === 'scores' && <Scores st={st} />}
            {st.phase === 'final' && <Final st={st} />}
          </motion.div>
        </AnimatePresence>
      </section>
      {st.phase !== 'lobby' && <Controls st={st} />}
      {st.paused && (
        <div className="overlay">
          <motion.div initial={{ scale: 0.6 }} animate={{ scale: 1 }} className="center">
            <h1 className="pause-title">Pause</h1>
            <button className="btn mint" onClick={() => socket.emit('host:unpause')}>
              Weiterspielen
            </button>
          </motion.div>
        </div>
      )}
      {!connected && <div className="host-offline">Verbindung unterbrochen – verbinde neu …</div>}
    </main>
  );
}

// ---------------------------------------------------------------- Kopfzeile
function TopBar({ st }: { st: HostState }) {
  const playing = st.phase !== 'lobby';
  return (
    <header className="host-top">
      <Logo size={36} />
      {playing && (
        <span className="pill">
          Runde {st.round} / {st.settings.rounds} · {MODES[st.settings.mode].name}
        </span>
      )}
      <span className="spacer" />
      <span className="pill join-pill">
        Mitspielen: <b>{location.host}</b> · Code <b className="code">{st.code}</b>
      </span>
      {(st.phase === 'writing' || st.phase === 'guessing' || (st.phase === 'reveal' && st.timer.total > 0)) && (
        <TimerRing timer={st.timer} serverNow={st.serverNow} size={84} />
      )}
    </header>
  );
}

// ---------------------------------------------------------------- Lobby
function Lobby({ st, meta }: { st: HostState; meta: MetaInfo | null }) {
  const socket = getSocket();
  const [msg, setMsg] = useState('');
  const joinUrl = `${location.origin}/join/${st.code}`;
  const set = (p: Partial<GameSettings>) => socket.emit('host:settings', p);
  const s = st.settings;
  const online = st.players.filter((p) => p.connected);
  const mode = MODES[s.mode];

  const start = async () => {
    setMsg('');
    const r = await request('host:start');
    if (!r.ok) setMsg(r.error ?? 'Start nicht möglich.');
  };
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <div className="lobby">
      <div className="lobby-join card">
        <p className="eyebrow">Handy zücken &amp; mitspielen</p>
        <div className="join-grid">
          <div className="qr">
            <QRCodeSVG value={joinUrl} size={220} bgColor="#fff7e8" fgColor="#1b1533" level="M" />
          </div>
          <div>
            <p className="muted-ink">oder auf</p>
            <p className="join-host">{location.host}</p>
            <p className="muted-ink">den Code eingeben:</p>
            <div className="big-code">
              {[...st.code].map((c, i) => (
                <span key={i} className="tile" style={{ '--size': '74px' } as React.CSSProperties}>
                  {c}
                </span>
              ))}
            </div>
          </div>
        </div>
        <PlayersGrid players={st.players} teams={mode.teams} />
      </div>

      <div className="lobby-settings panel">
        <h2>Spielmodus</h2>
        <div className="modes">
          {(Object.keys(MODES) as ModeId[]).map((id) => (
            <button key={id} className={`mode${s.mode === id ? ' on' : ''}`} onClick={() => set({ mode: id })}>
              <b>{MODES[id].name}</b>
              <span>{MODES[id].tagline}</span>
            </button>
          ))}
        </div>
        <div className="settings-grid">
          <Stepper label="Runden" value={s.rounds} min={1} max={15} onChange={(v) => set({ rounds: v })} />
          <Stepper label="Schreiben (s)" value={s.writeSeconds} min={20} max={600} step={15} onChange={(v) => set({ writeSeconds: v })} />
          <Stepper label="Raten (s)" value={s.guessSeconds} min={20} max={600} step={15} onChange={(v) => set({ guessSeconds: v })} />
          <Stepper label="Mind. Wörter" value={s.minWords} min={1} max={9} onChange={(v) => set({ minWords: v })} />
          <Stepper label="Begriffe auf Tafel" value={s.boardSize} min={4} max={12} onChange={(v) => set({ boardSize: v })} />
          <Stepper label="Auflösung auto (s, 0 = manuell)" value={s.revealSeconds} min={0} max={60} step={2} onChange={(v) => set({ revealSeconds: v })} />
        </div>
        <label className="switch">
          <input type="checkbox" checked={s.letterOnce} onChange={(e) => set({ letterOnce: e.target.checked })} />
          <span>Jeder Buchstabe nur einmal als Wortanfang</span>
        </label>
        <h3>Schwierigkeit</h3>
        <div className="chips">
          {([1, 2, 3] as Difficulty[]).map((d) => (
            <button key={d} className={`chip${s.difficulties.includes(d) ? ' on' : ''}`} onClick={() => set({ difficulties: toggle(s.difficulties, d) })}>
              {['', 'Leicht', 'Mittel', 'Schwer'][d]}
            </button>
          ))}
          <span className="muted small-note">{s.difficulties.length ? '' : 'alle'}</span>
        </div>
        <h3>Kategorien</h3>
        <div className="chips">
          {meta?.categories.map((c) => (
            <button key={c.name} className={`chip${s.categories.includes(c.name) ? ' on' : ''}`} onClick={() => set({ categories: toggle(s.categories, c.name) })}>
              {c.name} <small>{c.count}</small>
            </button>
          ))}
          <span className="muted small-note">{s.categories.length ? '' : 'alle'}</span>
        </div>
        <div className="start-row">
          <button className="btn pink start-btn" disabled={online.length < 2} onClick={start}>
            {online.length < 2 ? 'Warte auf mindestens 2 Handys …' : `Los geht's mit ${online.length}!`}
          </button>
          {msg && <p className="error">{msg}</p>}
        </div>
      </div>
    </div>
  );
}

function Stepper({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  return (
    <div className="stepper">
      <span>{label}</span>
      <div>
        <button aria-label={`${label} weniger`} onClick={() => onChange(Math.max(min, value - step))}>−</button>
        <b>{value}</b>
        <button aria-label={`${label} mehr`} onClick={() => onChange(Math.min(max, value + step))}>+</button>
      </div>
    </div>
  );
}

function PlayersGrid({ players, teams }: { players: PublicPlayer[]; teams: boolean }) {
  const socket = getSocket();
  const groups = useMemo(() => {
    if (!teams) return [{ name: '', list: players }];
    const m = new Map<string, PublicPlayer[]>();
    for (const p of players) m.set(p.team ?? 'Noch ohne Team', [...(m.get(p.team ?? 'Noch ohne Team') ?? []), p]);
    return [...m].map(([name, list]) => ({ name, list }));
  }, [players, teams]);
  if (!players.length) return <p className="waiting-players">Noch niemand da … ✨</p>;
  return (
    <div className="players">
      {groups.map((g) => (
        <div key={g.name} className="player-group">
          {g.name && <p className="team-name">{g.name}</p>}
          <div className="player-list">
            <AnimatePresence>
              {g.list.map((p) => (
                <motion.div
                  key={p.id}
                  className="player-chip"
                  initial={{ scale: 0, rotate: -10 }}
                  animate={{ scale: 1, rotate: 0 }}
                  exit={{ scale: 0 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 16 }}
                >
                  <Avatar name={p.name} color={p.color} off={!p.connected} size={36} />
                  <span>{p.name}</span>
                  <button className="kick" title={`${p.name} entfernen`} onClick={() => socket.emit('host:kick', { playerId: p.id })}>
                    ×
                  </button>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Spielphasen
function Status({ players, label }: { players: PublicPlayer[]; label: string }) {
  const relevant = players.filter((p) => p.connected && p.active);
  const done = relevant.filter((p) => p.done).length;
  return (
    <div className="status">
      <p className="status-label">
        {label} <b>{done}</b> / {relevant.length}
      </p>
      <div className="status-avatars">
        {relevant.map((p) => (
          <motion.span key={p.id} className={`status-av${p.done ? ' done' : ''}`} animate={p.done ? { y: [0, -14, 0] } : {}} title={p.name}>
            <Avatar name={p.name} color={p.color} size={46} />
            {p.done && <i>✓</i>}
            <small>{p.name}</small>
          </motion.span>
        ))}
      </div>
    </div>
  );
}

function Board({ st, highlight, compact }: { st: HostState; highlight?: number; compact?: boolean }) {
  return (
    <div className={`board${compact ? ' compact' : ''}`}>
      {st.board.map((b, i) => (
        <motion.div
          key={b.n}
          className={`term${highlight === b.n ? ' hit' : ''}`}
          initial={{ opacity: 0, scale: 0.85 }}
          animate={{ opacity: 1, scale: highlight === b.n ? 1.05 : 1 }}
          transition={{ delay: i * 0.05 }}
        >
          <span className="n">{b.n}</span>
          <span>{b.text}</span>
        </motion.div>
      ))}
    </div>
  );
}

function Writing({ st }: { st: HostState }) {
  return (
    <div className="writing">
      <div className="phase-head">
        <h1>Die Begriffstafel</h1>
        <p>Jede:r hat geheim einen dieser Begriffe aufs Handy bekommen – jetzt wird erklärt!</p>
      </div>
      <Board st={st} />
      <Status players={st.players} label="Erklärungen abgeschickt:" />
    </div>
  );
}

function Guessing({ st }: { st: HostState }) {
  return (
    <div className="guessing">
      <div className="phase-head">
        <h1>Welcher Begriff ist gemeint?</h1>
        <p>Ordnet auf dem Handy jeder Erklärung eine Nummer der Tafel zu.</p>
      </div>
      <div className="guess-layout">
        <Board st={st} compact />
        <div className="clue-grid">
          {st.clues.map((c, i) => (
            <motion.div key={c.id} className="card clue" initial={{ opacity: 0, y: 20, rotate: i % 2 ? 1.5 : -1.5 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}>
              <span className="label">{c.id}</span>
              <Words words={c.words} />
            </motion.div>
          ))}
        </div>
      </div>
      <Status players={st.players} label="Fertig geraten:" />
    </div>
  );
}

function Reveal({ st }: { st: HostState }) {
  const card = st.reveals[st.reveals.length - 1];
  const [shown, setShown] = useState(false);
  useEffect(() => {
    setShown(false);
    const t = setTimeout(() => setShown(true), 1600);
    return () => clearTimeout(t);
  }, [card?.id]);
  if (!card) return null;
  return (
    <div className="reveal">
      <div className="reveal-progress">
        {Array.from({ length: st.revealTotal }, (_, i) => (
          <span key={i} className={i < st.reveals.length ? 'on' : ''} />
        ))}
      </div>
      <div className="reveal-layout">
        <AnimatePresence mode="wait">
          <motion.div key={card.id} className="reveal-card card" initial={{ rotateY: 90, opacity: 0 }} animate={{ rotateY: 0, opacity: 1 }} exit={{ x: -200, opacity: 0 }} transition={{ type: 'spring', stiffness: 120, damping: 16 }}>
            <div className="row">
              <span className="label">{card.id}</span>
              <span className="spacer" />
              <Tiles letters={card.letters} small animate={false} />
            </div>
            <div className="reveal-words">
              {card.words.map((w, i) => (
                <motion.span key={i} className="word" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.2 + i * 0.12, type: 'spring' }}>
                  {w}
                </motion.span>
              ))}
            </div>
            <AnimatePresence>{shown && <Answer card={card} />}</AnimatePresence>
          </motion.div>
        </AnimatePresence>
        <Board st={st} highlight={shown ? card.termN : undefined} compact />
      </div>
    </div>
  );
}

function Answer({ card }: { card: RevealCard }) {
  return (
    <motion.div className="answer" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
      <motion.div className="answer-term" initial={{ scale: 0.5 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 12 }}>
        <span className="n">{card.termN}</span> {card.termText}
      </motion.div>
      <div className="answer-author">
        <Avatar name={card.authorName} color={card.authorColor} size={48} />
        <b>{card.authorName}</b>
        {card.team && <span className="pill ink">{card.team}</span>}
        <motion.span className="points" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.4, type: 'spring' }}>
          +{card.authorPoints}
        </motion.span>
        {card.allLettersBonus && <span className="bonus">alle 9 Buchstaben! +1</span>}
      </div>
      <div className="answer-guessers">
        <p>{card.correct.length ? `Richtig geraten (${card.correct.length}):` : 'Niemand hat es erraten 😬'}</p>
        <div className="row">
          {card.correct.map((p, i) => (
            <motion.span key={p.id} className="guesser" initial={{ scale: 0, y: 20 }} animate={{ scale: 1, y: 0 }} transition={{ delay: 0.5 + i * 0.08, type: 'spring' }}>
              <Avatar name={p.name} color={p.color} size={38} />
              {p.name} <b>+1</b>
            </motion.span>
          ))}
        </div>
        {card.wrong.length > 0 && (
          <p className="wrong">
            Daneben: {card.wrong.map((w) => `${w.name} (${w.guessN})`).join(', ')}
          </p>
        )}
      </div>
    </motion.div>
  );
}

function Leaderboard({ st }: { st: HostState }) {
  const delta = new Map(st.deltas.map((d) => [d.id, d.delta]));
  const sorted = [...st.players].sort((a, b) => b.score - a.score);
  return (
    <div className="leaderboard">
      {st.teams.length > 0 && (
        <div className="teams">
          {st.teams.map((t, i) => (
            <motion.div key={t.name} layout className={`team-row${i === 0 ? ' lead' : ''}`}>
              <b>{t.name}</b>
              <span className="muted">{t.members.join(', ')}</span>
              <span className="spacer" />
              <b className="score">{t.score}</b>
            </motion.div>
          ))}
        </div>
      )}
      <div className="ranks">
        {sorted.map((p, i) => (
          <motion.div key={p.id} layout className="rank-row" initial={{ x: -40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: i * 0.04 }}>
            <span className="place">{i + 1}</span>
            <Avatar name={p.name} color={p.color} size={40} off={!p.connected} />
            <b className="name">{p.name}</b>
            {p.team && <span className="muted team">{p.team}</span>}
            <span className="spacer" />
            {(delta.get(p.id) ?? 0) > 0 && <span className="delta">+{delta.get(p.id)}</span>}
            <b className="score">{p.score}</b>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

function Scores({ st }: { st: HostState }) {
  const last = st.round >= st.settings.rounds;
  return (
    <div className="scores">
      <div className="phase-head">
        <h1>{last ? 'Letzte Runde vorbei!' : `Stand nach Runde ${st.round}`}</h1>
        {st.notice && <p>{st.notice}</p>}
      </div>
      <Leaderboard st={st} />
      <div className="center">
        <button className="btn pink" onClick={() => getSocket().emit('host:next')}>
          {last ? 'Zur Siegerehrung 🏆' : 'Nächste Runde'}
        </button>
      </div>
    </div>
  );
}

function Final({ st }: { st: HostState }) {
  const socket = getSocket();
  const ranking = st.teams.length
    ? st.teams.map((t) => ({ id: t.name, name: t.name, score: t.score, color: '#ffd23f' }))
    : [...st.players].sort((a, b) => b.score - a.score);
  const [first, second, third] = ranking;
  const podium = [
    { p: second, cls: 'p2', place: 2 },
    { p: first, cls: 'p1', place: 1 },
    { p: third, cls: 'p3', place: 3 },
  ];
  return (
    <div className="final">
      <Confetti />
      <motion.h1 initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 160 }}>
        {first ? `${first.name} gewinnt!` : 'Spiel vorbei'}
      </motion.h1>
      <div className="podium">
        {podium.map(({ p, cls, place }) =>
          p ? (
            <motion.div key={cls} className={`podest ${cls}`} initial={{ y: 240, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: (4 - place) * 0.35, type: 'spring', stiffness: 120 }}>
              <Avatar name={p.name} color={p.color} size={64} />
              <b>{p.name}</b>
              <span className="score">{p.score} {p.score === 1 ? 'Punkt' : 'Punkte'}</span>
              <span className="place">{place}</span>
            </motion.div>
          ) : (
            <div key={cls} />
          ),
        )}
      </div>
      <div className="row" style={{ justifyContent: 'center' }}>
        <button className="btn pink" onClick={() => request('host:start')}>
          Nochmal mit allen
        </button>
        <button className="btn ghost" onClick={() => socket.emit('host:lobby')}>
          Zur Lobby (Einstellungen)
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Steuerung
function Controls({ st }: { st: HostState }) {
  const socket = getSocket();
  const [confirmEnd, setConfirmEnd] = useState(false);
  const fs = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  if (st.phase === 'final') return null;
  return (
    <nav className="controls">
      {st.phase === 'reveal' && (
        <button className="btn mint" onClick={() => socket.emit('host:next')}>
          {st.reveals.length < st.revealTotal ? 'Nächste Karte →' : 'Zur Rangliste →'}
        </button>
      )}
      {(st.phase === 'writing' || st.phase === 'guessing') && (
        <button className="btn small ghost" onClick={() => socket.emit('host:skip')}>
          Zeit beenden ⏭
        </button>
      )}
      <button className="btn small ghost" onClick={() => socket.emit(st.paused ? 'host:unpause' : 'host:pause')}>
        {st.paused ? 'Weiter ▶' : 'Pause ⏸'}
      </button>
      {confirmEnd ? (
        <button className="btn small pink" onClick={() => socket.emit('host:end')} onBlur={() => setConfirmEnd(false)} autoFocus>
          Wirklich beenden?
        </button>
      ) : (
        <button className="btn small ghost" onClick={() => setConfirmEnd(true)}>
          Spiel beenden
        </button>
      )}
      <button className="btn small ghost" onClick={fs} title="Vollbild">
        ⛶
      </button>
    </nav>
  );
}
