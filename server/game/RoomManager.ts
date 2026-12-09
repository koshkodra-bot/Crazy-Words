import crypto from 'node:crypto';
import type { GameSettings } from '../../shared/types';
import { Room, type RoomDeps } from './Room';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // ohne I und O (Verwechslungsgefahr)

export class RoomManager {
  private rooms = new Map<string, Room>();
  constructor(
    private deps: RoomDeps,
    private defaults: () => GameSettings,
  ) {
    // Aufräumen: verlassene Räume nach einiger Zeit schliessen
    setInterval(() => this.cleanup(), 5 * 60 * 1000).unref();
  }

  create() {
    let code = '';
    do code = Array.from({ length: 4 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
    while (this.rooms.has(code));
    const room = new Room(code, { ...this.defaults() }, this.deps);
    this.rooms.set(code, room);
    return room;
  }

  get(code: unknown) {
    return typeof code === 'string' ? this.rooms.get(code.trim().toUpperCase()) : undefined;
  }

  get size() {
    return this.rooms.size;
  }

  private cleanup() {
    const now = Date.now();
    for (const [code, r] of this.rooms) {
      const idle = now - r.lastActivity;
      const nobody = r.hostSockets.size === 0 && ![...r.players.values()].some((p) => p.connected);
      if ((nobody && idle > 30 * 60 * 1000) || idle > 4 * 60 * 60 * 1000) {
        r.dispose();
        this.rooms.delete(code);
      }
    }
  }
}
