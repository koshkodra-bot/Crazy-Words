import type { Server, Socket } from 'socket.io';
import type { Ack, ClientToServer, ServerToClient } from '../shared/types';
import type { RoomManager } from './game/RoomManager';

type IO = Server<ClientToServer, ServerToClient>;
type S = Socket<ClientToServer, ServerToClient>;

interface Ctx {
  code?: string;
  role?: 'host' | 'player';
  playerId?: string;
}

/** Einfache Bremse gegen Event-Fluten einzelner Clients */
function limiter(perSecond = 25) {
  let tokens = perSecond;
  let last = Date.now();
  return () => {
    const now = Date.now();
    tokens = Math.min(perSecond, tokens + ((now - last) / 1000) * perSecond);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

const safeCb = (cb: unknown) => (typeof cb === 'function' ? (cb as (a: Ack<any>) => void) : () => {});

export function registerSocketHandlers(io: IO, rooms: RoomManager) {
  io.on('connection', (socket: S) => {
    const ctx: Ctx = {};
    const allow = limiter();

    const on = <E extends keyof ClientToServer>(event: E, handler: (...args: any[]) => unknown) => {
      socket.on(event, (async (...args: any[]) => {
        if (!allow()) return;
        try {
          await handler(...args);
        } catch (e) {
          console.error(`[socket] Fehler bei ${String(event)}`, e);
          const cb = args.find((a) => typeof a === 'function');
          cb?.({ ok: false, error: 'Interner Fehler – bitte nochmals versuchen.' });
        }
      }) as any);
    };

    const hostRoom = () => (ctx.role === 'host' ? rooms.get(ctx.code) : undefined);
    const playerRoom = () => (ctx.role === 'player' ? rooms.get(ctx.code) : undefined);

    // ---------- Host ----------
    on('host:create', (cb: unknown) => {
      const room = rooms.create();
      ctx.code = room.code;
      ctx.role = 'host';
      room.hostSockets.add(socket.id);
      socket.join('host:' + room.code);
      safeCb(cb)({ ok: true, data: { code: room.code, hostToken: room.hostToken } });
      room.flush();
    });

    on('host:resume', (p: any, cb: unknown) => {
      const room = rooms.get(p?.code);
      if (!room || room.hostToken !== p?.hostToken) return safeCb(cb)({ ok: false, error: 'Raum nicht gefunden.' });
      ctx.code = room.code;
      ctx.role = 'host';
      room.hostSockets.add(socket.id);
      socket.join('host:' + room.code);
      safeCb(cb)({ ok: true });
      room.flush();
    });

    on('host:settings', (p: any, cb: unknown) => {
      const room = hostRoom();
      if (!room) return safeCb(cb)({ ok: false, error: 'Kein Raum.' });
      const err = room.updateSettings(p && typeof p === 'object' ? p : {});
      safeCb(cb)(err ? { ok: false, error: err } : { ok: true });
    });
    on('host:start', async (cb: unknown) => {
      const room = hostRoom();
      if (!room) return safeCb(cb)({ ok: false, error: 'Kein Raum.' });
      const err = await room.start();
      safeCb(cb)(err ? { ok: false, error: err } : { ok: true });
    });
    on('host:pause', () => hostRoom()?.pause());
    on('host:unpause', () => hostRoom()?.unpause());
    on('host:skip', () => hostRoom()?.skip());
    on('host:next', () => hostRoom()?.next());
    on('host:kick', (p: any) => typeof p?.playerId === 'string' && hostRoom()?.kick(p.playerId));
    on('host:end', () => hostRoom()?.end());
    on('host:lobby', () => hostRoom()?.toLobby());

    // ---------- Spieler ----------
    on('player:join', (p: any, cb: unknown) => {
      const done = safeCb(cb);
      const room = rooms.get(p?.code);
      if (!room) return done({ ok: false, error: 'Diesen Raumcode gibt es nicht (mehr).' });
      const r = room.join({ name: p?.name, team: p?.team, playerId: p?.playerId, token: p?.token, socketId: socket.id });
      if (!r.ok) return done({ ok: false, error: r.error });
      ctx.code = room.code;
      ctx.role = 'player';
      ctx.playerId = r.player.id;
      done({ ok: true, data: { playerId: r.player.id, token: r.player.token } });
      room.flush();
    });
    on('player:team', (p: any, cb: unknown) => {
      const room = playerRoom();
      if (!room || !ctx.playerId) return safeCb(cb)({ ok: false, error: 'Nicht verbunden.' });
      const err = room.setTeam(ctx.playerId, p?.team);
      safeCb(cb)(err ? { ok: false, error: err } : { ok: true });
    });
    on('player:clue', (p: any, cb: unknown) => {
      const room = playerRoom();
      if (!room || !ctx.playerId) return safeCb(cb)({ ok: false, error: 'Nicht verbunden.' });
      const err = room.submitClue(ctx.playerId, p?.text);
      safeCb(cb)(err ? { ok: false, error: err } : { ok: true });
    });
    on('player:unsubmit', () => ctx.playerId && playerRoom()?.unsubmit(ctx.playerId));
    on('player:guess', (p: any) => ctx.playerId && playerRoom()?.guess(ctx.playerId, p?.clueId, p?.termN));
    on('player:leave', () => {
      const room = playerRoom();
      if (room && ctx.playerId) room.leave(ctx.playerId);
      ctx.role = undefined;
    });

    socket.on('disconnect', () => {
      const room = rooms.get(ctx.code);
      room?.socketGone(socket.id);
    });
  });
}
