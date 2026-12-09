import { io, type Socket } from 'socket.io-client';
import { useEffect, useState } from 'react';
import type { Ack, ClientToServer, ServerToClient } from '../../../shared/types';

export type GameSocket = Socket<ServerToClient, ClientToServer>;

let socket: GameSocket | null = null;

/** Eine Verbindung pro Browser-Tab; Socket.IO verbindet sich bei Abbrüchen selbst neu. */
export function getSocket(): GameSocket {
  if (!socket) {
    socket = io({
      transports: ['websocket', 'polling'],
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
    });
  }
  return socket;
}

/** Emit mit Antwort als Promise (inkl. Timeout, damit nichts ewig hängt) */
export function request<T = unknown>(event: string, ...args: unknown[]): Promise<Ack<T>> {
  const s = getSocket() as any;
  return new Promise((resolve) => {
    s.timeout(8000).emit(event, ...args, (err: unknown, ack: Ack<T>) =>
      resolve(err ? { ok: false, error: 'Keine Antwort vom Server – Verbindung prüfen.' } : ack),
    );
  });
}

export function useConnected() {
  const s = getSocket();
  const [connected, setConnected] = useState(s.connected);
  useEffect(() => {
    const on = () => setConnected(true);
    const off = () => setConnected(false);
    s.on('connect', on);
    s.on('disconnect', off);
    return () => {
      s.off('connect', on);
      s.off('disconnect', off);
    };
  }, [s]);
  return connected;
}

export const store = {
  get<T>(k: string): T | null {
    try {
      const v = localStorage.getItem(k);
      return v ? (JSON.parse(v) as T) : null;
    } catch {
      return null;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* privater Modus */
    }
  },
  del(k: string) {
    try {
      localStorage.removeItem(k);
    } catch {
      /* egal */
    }
  },
};
