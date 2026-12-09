import { motion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isVowel } from '../../../shared/letters';
import type { Timer as TimerState } from '../../../shared/types';

export function StageBackground() {
  // feste, zufällig verteilte Konfetti-Formen
  const bits = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => ({
        left: `${(i * 37) % 100}%`,
        top: `${(i * 53 + 11) % 100}%`,
        size: 10 + ((i * 7) % 22),
        color: ['#ff3d7f', '#ffd23f', '#2de1c2', '#ff8a3d', '#4cc9f0'][i % 5],
        delay: `${(i % 7) * -2}s`,
        round: i % 3 === 0,
      })),
    [],
  );
  return (
    <div className="stage-bg" aria-hidden>
      {bits.map((b, i) => (
        <i
          key={i}
          style={{
            left: b.left,
            top: b.top,
            width: b.size,
            height: b.round ? b.size : b.size * 0.45,
            background: b.color,
            borderRadius: b.round ? '50%' : 4,
            animationDelay: b.delay,
            transform: `rotate(${i * 29}deg)`,
          }}
        />
      ))}
    </div>
  );
}

export function Logo({ size = 40 }: { size?: number }) {
  return (
    <span className="display" style={{ fontSize: size, display: 'inline-flex', gap: '0.08em', alignItems: 'baseline' }}>
      <span style={{ color: 'var(--yellow)', transform: 'rotate(-4deg)', display: 'inline-block' }}>Crazy</span>
      <span style={{ color: 'var(--pink)', transform: 'rotate(3deg)', display: 'inline-block' }}>Words</span>
    </span>
  );
}

export function Tiles({
  letters,
  used = {},
  size,
  small,
  onTap,
  animate = true,
}: {
  letters: string;
  used?: Record<string, number>;
  size?: number;
  small?: boolean;
  onTap?: (c: string) => void;
  animate?: boolean;
}) {
  return (
    <div className={`tiles${small ? ' sm' : ''}`} style={size ? ({ '--size': `${size}px` } as React.CSSProperties) : undefined}>
      {[...letters].map((c, i) => {
        const cls = `tile${isVowel(c) ? ' vowel' : ''}${used[c] ? ' used' : ''}`;
        // äussere Hülle: Einflug-Animation; innerer Stein: Zustand per CSS (benutzt = gedrückt)
        return (
          <motion.span
            key={i + c}
            style={{ display: 'inline-block' }}
            initial={animate ? { y: -40, opacity: 0, rotate: -12 } : false}
            animate={{ y: 0, opacity: 1, rotate: 0 }}
            transition={{ delay: animate ? i * 0.05 : 0, type: 'spring', stiffness: 400, damping: 18 }}
          >
            {onTap ? (
              <button type="button" className={cls} onClick={() => onTap(c)} aria-label={`Wort mit ${c} beginnen`}>
                {c}
              </button>
            ) : (
              <span className={cls}>{c}</span>
            )}
          </motion.span>
        );
      })}
    </div>
  );
}

export function Avatar({ name, color, size = 44, off }: { name: string; color: string; size?: number; off?: boolean }) {
  return (
    <span className={`avatar${off ? ' off' : ''}`} style={{ '--col': color, '--a': `${size}px` } as React.CSSProperties}>
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

/** Restzeit aus Server-Zeitstempeln – unabhängig von falsch gehenden Uhren der Geräte */
export function useCountdown(timer: TimerState | undefined, serverNow: number | undefined) {
  const offset = useRef(0);
  useEffect(() => {
    if (serverNow) offset.current = serverNow - Date.now();
  }, [serverNow]);
  const calc = () => {
    if (!timer) return 0;
    if (timer.remaining !== null) return timer.remaining;
    if (timer.endsAt === null) return 0;
    return Math.max(0, timer.endsAt - (Date.now() + offset.current));
  };
  const [ms, setMs] = useState(calc);
  useEffect(() => {
    setMs(calc());
    const id = setInterval(() => setMs(calc()), 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timer?.endsAt, timer?.remaining, serverNow]);
  return { ms, seconds: Math.ceil(ms / 1000), fraction: timer?.total ? ms / timer.total : 0, active: !!timer?.total };
}

export function TimerRing({ timer, serverNow, size = 96 }: { timer: TimerState; serverNow: number; size?: number }) {
  const { seconds, fraction, active } = useCountdown(timer, serverNow);
  if (!active) return null;
  const r = 44;
  const c = 2 * Math.PI * r;
  const color = fraction < 0.2 ? 'var(--pink)' : fraction < 0.5 ? 'var(--orange)' : 'var(--mint)';
  return (
    <div className={`timer${seconds <= 10 && timer.remaining === null ? ' hurry' : ''}`} style={{ '--t': `${size}px` } as React.CSSProperties} role="timer" aria-label={`${seconds} Sekunden`}>
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={r} fill="rgba(0,0,0,.35)" stroke="rgba(255,255,255,.15)" strokeWidth="9" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - fraction)} style={{ transition: 'stroke-dashoffset .25s linear' }} />
      </svg>
      <b>{seconds}</b>
    </div>
  );
}

export function Words({ words, bad }: { words: string[]; bad?: boolean[] }) {
  return (
    <div className="words">
      {words.map((w, i) => (
        <span key={i} className={`word${bad?.[i] ? ' bad' : ''}`}>
          {w}
        </span>
      ))}
    </div>
  );
}

export function Confetti({ count = 80 }: { count?: number }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        x: Math.random() * 100,
        delay: Math.random() * 1.2,
        dur: 2.4 + Math.random() * 2,
        color: ['#ff3d7f', '#ffd23f', '#2de1c2', '#ff8a3d', '#4cc9f0', '#fff'][i % 6],
        rot: Math.random() * 720,
        w: 8 + Math.random() * 8,
      })),
    [count],
  );
  return (
    <div aria-hidden style={{ position: 'fixed', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 40 }}>
      {pieces.map((p, i) => (
        <motion.i
          key={i}
          style={{ position: 'absolute', left: `${p.x}%`, top: -20, width: p.w, height: p.w * 0.45, background: p.color, borderRadius: 2 }}
          animate={{ y: '110vh', rotate: p.rot }}
          transition={{ duration: p.dur, delay: p.delay, ease: 'easeIn', repeat: Infinity, repeatDelay: 0.4 }}
        />
      ))}
    </div>
  );
}
