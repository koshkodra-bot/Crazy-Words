import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { checkClue, MAX_CLUE_LENGTH } from '../../../shared/letters';
import { MODES } from '../../../shared/modes';
import type { PlayerState } from '../../../shared/types';
import { Avatar, Logo, Tiles, useCountdown, Words } from '../components/ui';
import { getSocket, request, store, useConnected } from '../lib/socket';
import './play.css';

interface Saved {
  code: string;
  playerId: string;
  token: string;
  name: string;
}
const SAVE_KEY = 'cw:player';

export default function Play() {
  const socket = getSocket();
  const connected = useConnected();
  const params = useParams();
  const [search] = useSearchParams();
  const urlCode = (params.code ?? search.get('code') ?? '').toUpperCase().slice(0, 4);
  const [st, setSt] = useState<PlayerState | null>(null);
  const [joined, setJoined] = useState<Saved | null>(() => {
    const s = store.get<Saved>(SAVE_KEY);
    return s && (!urlCode || s.code === urlCode) ? s : null;
  });
  const [kicked, setKicked] = useState('');

  // Wieder verbinden: mit gespeicherter Identität zurück in den Raum
  useEffect(() => {
    const onState = (s: PlayerState) => setSt(s);
    const onKicked = () => {
      store.del(SAVE_KEY);
      setJoined(null);
      setSt(null);
      setKicked('Du wurdest aus dem Raum entfernt oder hast dich auf einem anderen Gerät angemeldet.');
    };
    const rejoin = async () => {
      const s = store.get<Saved>(SAVE_KEY);
      if (!s) return;
      const r = await request('player:join', { code: s.code, name: s.name, playerId: s.playerId, token: s.token });
      if (!r.ok) {
        store.del(SAVE_KEY);
        setJoined(null);
        setSt(null);
        setKicked(r.error ?? 'Der Raum existiert nicht mehr.');
      }
    };
    socket.on('player:state', onState);
    socket.on('kicked', onKicked);
    socket.on('connect', rejoin);
    if (socket.connected && joined) rejoin();
    return () => {
      socket.off('player:state', onState);
      socket.off('kicked', onKicked);
      socket.off('connect', rejoin);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket]);

  // Bildschirm während des Spiels wach halten (wo der Browser es erlaubt)
  useEffect(() => {
    if (!joined || !('wakeLock' in navigator)) return;
    let lock: any = null;
    const get = () => (navigator as any).wakeLock.request('screen').then((l: any) => (lock = l)).catch(() => {});
    get();
    const vis = () => document.visibilityState === 'visible' && get();
    document.addEventListener('visibilitychange', vis);
    return () => {
      document.removeEventListener('visibilitychange', vis);
      lock?.release?.();
    };
  }, [joined]);

  const leave = () => {
    socket.emit('player:leave');
    store.del(SAVE_KEY);
    setJoined(null);
    setSt(null);
  };

  if (!joined || !st)
    return (
      <JoinForm
        initialCode={urlCode}
        note={kicked}
        waiting={!!joined && !st}
        onJoined={(s) => {
          store.set(SAVE_KEY, s);
          store.set('cw:name', s.name);
          setKicked('');
          setJoined(s);
        }}
      />
    );

  return (
    <main className="play">
      <header className="play-top">
        <Avatar name={st.you.name} color={st.you.color} size={38} />
        <div className="me">
          <b>{st.you.name}</b>
          <small>
            {st.you.team ? `${st.you.team} · ` : ''}
            {st.you.score} {st.you.score === 1 ? 'Punkt' : 'Punkte'}{st.phase !== 'lobby' ? ` · Platz ${st.you.rank}` : ''}
          </small>
        </div>
        <span className="spacer" />
        {st.phase !== 'lobby' && st.phase !== 'final' && <span className="pill">R {st.round}/{st.rounds}</span>}
        <MiniTimer st={st} />
      </header>
      <AnimatePresence mode="wait">
        <motion.section key={st.phase + st.round + st.needsTeam} className="play-body" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -40 }} transition={{ duration: 0.25 }}>
          {st.needsTeam ? (
            <TeamPicker st={st} />
          ) : st.phase === 'lobby' ? (
            <Lobby st={st} onLeave={leave} />
          ) : st.phase === 'writing' ? (
            <Writing st={st} />
          ) : st.phase === 'guessing' ? (
            <Guessing st={st} />
          ) : st.phase === 'reveal' ? (
            <RevealView st={st} />
          ) : st.phase === 'scores' ? (
            <ScoreView st={st} />
          ) : (
            <FinalView st={st} onLeave={leave} />
          )}
        </motion.section>
      </AnimatePresence>
      {st.paused && (
        <div className="overlay">
          <div className="center">
            <h1 className="display" style={{ fontSize: 64, color: 'var(--yellow)' }}>Pause</h1>
            <p>Gleich geht's weiter …</p>
          </div>
        </div>
      )}
      {!connected && <div className="play-offline">Verbindung weg – verbinde neu …</div>}
    </main>
  );
}

function MiniTimer({ st }: { st: PlayerState }) {
  const { seconds, active } = useCountdown(st.timer, st.serverNow);
  if (!active) return null;
  return <span className={`pill timer-pill${seconds <= 10 ? ' hurry' : ''}`}>{seconds}s</span>;
}

// ---------------------------------------------------------------- Beitreten
function JoinForm({ initialCode, note, waiting, onJoined }: { initialCode: string; note: string; waiting: boolean; onJoined: (s: Saved) => void }) {
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState(() => store.get<string>('cw:name') ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const connected = useConnected();
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (initialCode) nameRef.current?.focus();
  }, [initialCode]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(c)) return setError('Der Code hat 4 Buchstaben – er steht gross auf dem TV.');
    if (!name.trim()) return setError('Wie sollen dich die anderen nennen?');
    setBusy(true);
    setError('');
    const r = await request<{ playerId: string; token: string }>('player:join', { code: c, name: name.trim() });
    setBusy(false);
    if (!r.ok || !r.data) return setError(r.error ?? 'Beitritt fehlgeschlagen.');
    onJoined({ code: c, name: name.trim(), playerId: r.data.playerId, token: r.data.token });
  };

  if (waiting)
    return (
      <main className="play join">
        <Logo size={48} />
        <p className="center">Verbinde …</p>
      </main>
    );

  return (
    <main className="play join">
      <Logo size={52} />
      <form className="card join-card" onSubmit={submit}>
        <h1>Mitspielen</h1>
        {note && <p className="error">{note}</p>}
        <label className="field">
          <span>Raumcode vom TV</span>
          <input className="input code-input" value={code} maxLength={4} autoCapitalize="characters" autoComplete="off" inputMode="text" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} placeholder="ABCD" />
        </label>
        <label className="field">
          <span>Dein Name oder Teamname</span>
          <input ref={nameRef} className="input" value={name} maxLength={16} autoComplete="nickname" onChange={(e) => setName(e.target.value)} placeholder="z. B. Gloria" />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="btn pink block" disabled={busy || !connected}>
          {connected ? (busy ? 'Einen Moment …' : 'Beitreten') : 'Verbinde mit Server …'}
        </button>
      </form>
    </main>
  );
}

function TeamPicker({ st }: { st: PlayerState }) {
  const [team, setTeam] = useState('');
  const [error, setError] = useState('');
  const choose = async (t: string) => {
    const r = await request('player:team', { team: t });
    if (!r.ok) setError(r.error ?? 'Ging nicht.');
  };
  return (
    <div className="stack">
      <h1>Welches Team?</h1>
      {st.teams.length > 0 && (
        <div className="team-buttons">
          {st.teams.map((t) => (
            <button key={t} className="btn mint block" onClick={() => choose(t)}>
              {t}
            </button>
          ))}
        </div>
      )}
      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (team.trim()) choose(team.trim());
        }}
      >
        <label className="field">
          <span>{st.teams.length ? 'Oder neues Team gründen' : 'Gründe das erste Team'}</span>
          <input className="input" value={team} maxLength={18} onChange={(e) => setTeam(e.target.value)} placeholder="z. B. Die Wortakrobaten" />
        </label>
        <button className="btn pink block">Team gründen</button>
        {error && <p className="error">{error}</p>}
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- Phasen
function Lobby({ st, onLeave }: { st: PlayerState; onLeave: () => void }) {
  const mode = MODES[st.mode];
  return (
    <div className="stack center">
      <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring' }} style={{ justifySelf: 'center' }}>
        <Avatar name={st.you.name} color={st.you.color} size={96} />
      </motion.div>
      <h1>Du bist drin!</h1>
      <p className="muted">Schau auf den TV – gleich geht's los. ({st.totalPlayers} {st.totalPlayers === 1 ? 'Person' : 'Personen'} im Raum)</p>
      <div className="card rules">
        <h2>{mode.name}</h2>
        <ul>
          {mode.rules.map((r) => (
            <li key={r}>{r}</li>
          ))}
          <li>Punkte: +1 pro richtigem Tipp; für dich +1 pro Person, die deine Erklärung errät, und +1, wenn du alle 9 Buchstaben benutzt.</li>
        </ul>
      </div>
      <button className="btn ghost small" onClick={onLeave}>
        Raum verlassen
      </button>
    </div>
  );
}

function Writing({ st }: { st: PlayerState }) {
  const [text, setText] = useState(st.myClue ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const check = useMemo(() => checkClue(text, st.myLetters, { once: st.letterOnce, minWords: st.minWords }), [text, st.myLetters, st.letterOnce, st.minWords]);
  const term = st.board.find((b) => b.n === st.myTermN);

  if (!st.active)
    return (
      <div className="stack center">
        <h1>Gleich bist du dabei</h1>
        <p className="muted">Du bist mitten in der Runde gekommen – ab der nächsten Runde spielst du mit. Raten darfst du schon in dieser Runde.</p>
      </div>
    );

  const tap = (c: string) => {
    if (st.myClue) return;
    const base = text.replace(/\s+$/, '');
    const next = (base ? base + ' ' : '') + c;
    setText(next);
    requestAnimationFrame(() => {
      ta.current?.focus();
      ta.current?.setSelectionRange(next.length, next.length);
    });
  };
  const send = async () => {
    setBusy(true);
    const r = await request('player:clue', { text });
    setBusy(false);
    setError(r.ok ? '' : r.error ?? 'Ging nicht.');
  };

  return (
    <div className="stack">
      <motion.div className="secret card" initial={{ rotate: -2, scale: 0.9 }} animate={{ rotate: 0, scale: 1 }}>
        <span className="secret-label">Dein geheimer Begriff · nicht verraten!</span>
        <div className="secret-term">
          <span className="n">{st.myTermN}</span>
          <b>{term?.text}</b>
        </div>
      </motion.div>
      <Tiles letters={st.myLetters} used={check.used} onTap={st.myClue ? undefined : tap} size={52} />
      {st.myClue ? (
        <div className="card stack">
          <p className="ok-line">Abgeschickt ✓</p>
          <Words words={check.words.map((w) => w.word)} />
          <p className="muted-ink">Warte auf die anderen – du kannst noch ändern.</p>
          <button className="btn ghost-ink small" onClick={() => getSocket().emit('player:unsubmit')}>
            Bearbeiten
          </button>
        </div>
      ) : (
        <div className="card stack">
          <textarea
            ref={ta}
            className="input"
            rows={3}
            value={text}
            maxLength={MAX_CLUE_LENGTH}
            onChange={(e) => setText(e.target.value)}
            placeholder="Tippe auf einen Buchstaben oder schreib los …"
            autoCapitalize="sentences"
            enterKeyHint="send"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (check.ok) send();
              }
            }}
          />
          {check.words.length > 0 && <Words words={check.words.map((w) => w.word)} bad={check.words.map((w) => !w.ok)} />}
          <p className={check.ok ? 'hint ok' : 'hint'}>
            {check.ok
              ? check.allLetters
                ? 'Perfekt – alle 9 Buchstaben benutzt (+1)!'
                : 'Passt! Abschicken oder weiter verfeinern.'
              : text.trim()
                ? check.error
                : `Jedes Wort beginnt mit einem deiner Buchstaben${st.letterOnce ? ' (jeder nur einmal)' : ''}. Mindestens ${st.minWords} ${st.minWords === 1 ? 'Wort' : 'Wörter'}.`}
          </p>
          <button className="btn pink block" disabled={!check.ok || busy} onClick={send}>
            Abschicken
          </button>
          {error && <p className="error">{error}</p>}
        </div>
      )}
    </div>
  );
}

function Guessing({ st }: { st: PlayerState }) {
  const socket = getSocket();
  const [local, setLocal] = useState<Record<string, number>>({});
  const guesses = { ...st.myGuesses, ...local };
  const done = st.toGuess.filter((c) => guesses[c.id]).length;
  const pick = (clueId: string, termN: number) => {
    setLocal((l) => ({ ...l, [clueId]: termN }));
    socket.emit('player:guess', { clueId, termN });
  };
  if (!st.toGuess.length)
    return (
      <div className="stack center">
        <h1>Nichts zu raten</h1>
        <p className="muted">Schau auf den TV, gleich kommt die Auflösung.</p>
      </div>
    );
  return (
    <div className="stack">
      <div className="guess-head">
        <h1>Was ist gemeint?</h1>
        <span className={`pill${done === st.toGuess.length ? ' done-pill' : ''}`}>
          {done}/{st.toGuess.length}
        </span>
      </div>
      <details className="board-mini" open>
        <summary>Begriffstafel</summary>
        <ol>
          {st.board.map((b) => (
            <li key={b.n}>
              <b>{b.n}</b> {b.text}
            </li>
          ))}
        </ol>
      </details>
      {st.toGuess.map((c) => (
        <div key={c.id} className={`card guess-card${guesses[c.id] ? ' answered' : ''}`}>
          <div className="row">
            <span className="clue-label">{c.id}</span>
            <Words words={c.words} />
          </div>
          <div className="numbers" role="group" aria-label={`Tipp für Erklärung ${c.id}`}>
            {st.board.map((b) => (
              <button key={b.n} className={guesses[c.id] === b.n ? 'on' : ''} onClick={() => pick(c.id, b.n)} aria-pressed={guesses[c.id] === b.n} title={b.text}>
                {b.n}
              </button>
            ))}
          </div>
        </div>
      ))}
      {done === st.toGuess.length && <p className="ok-line center">Alles getippt ✓ – ändern geht bis zur Auflösung.</p>}
    </div>
  );
}

function RevealView({ st }: { st: PlayerState }) {
  const r = st.reveal;
  if (!r) return null;
  const mine = r.authorId === st.you.id;
  const right = r.correct.some((c) => c.id === st.you.id);
  const wrong = r.wrong.find((w) => w.id === st.you.id);
  return (
    <div className="stack center">
      <p className="muted">Erklärung {r.id} wird aufgelöst</p>
      <div className="reveal-mini">
        <Words words={r.words} />
      </div>
      {mine ? (
        <>
          <h1>Deine Erklärung!</h1>
          <p className="big-points">+{r.authorPoints}</p>
          <p>{r.correct.length ? `${r.correct.length} ${r.correct.length === 1 ? 'Person hat' : 'Personen haben'} es erraten.` : 'Leider hat es niemand erraten.'}</p>
        </>
      ) : right ? (
        <>
          <h1 className="yay">Richtig! 🎉</h1>
          <p className="big-points">+1</p>
        </>
      ) : wrong ? (
        <>
          <h1>Knapp daneben</h1>
          <p>
            Du hattest {wrong.guessN}, richtig war {r.termN}: <b>{r.termText}</b>
          </p>
        </>
      ) : (
        <h1>Schau auf den TV 📺</h1>
      )}
    </div>
  );
}

function ScoreView({ st }: { st: PlayerState }) {
  return (
    <div className="stack center">
      <p className="muted">Nach Runde {st.round}</p>
      <h1 className="rank-big">Platz {st.you.rank}</h1>
      <p className="big-points">{st.you.score} {st.you.score === 1 ? 'Punkt' : 'Punkte'}</p>
      {st.lastDelta > 0 && <p className="ok-line">+{st.lastDelta} in dieser Runde</p>}
      <p className="muted">Der TV zeigt die ganze Rangliste.</p>
    </div>
  );
}

function FinalView({ st, onLeave }: { st: PlayerState; onLeave: () => void }) {
  const first = st.you.rank === 1;
  return (
    <div className="stack center">
      <h1 className="rank-big">{first ? 'Du hast gewonnen! 🏆' : `Platz ${st.you.rank}`}</h1>
      <p className="big-points">{st.you.score} {st.you.score === 1 ? 'Punkt' : 'Punkte'}</p>
      <Tiles letters={first ? 'SUPER' : 'MERCI'} size={52} />
      <p className="muted">Bleib im Raum für die nächste Partie.</p>
      <button className="btn ghost small" onClick={onLeave}>
        Raum verlassen
      </button>
    </div>
  );
}
