/**
 * Lasttest: mehrere komplette Spiele gleichzeitig (Standard 4 Räume × 20 Handys = 80 Verbindungen).
 * Aufruf: ROOMS=4 PLAYERS=20 URL=http://localhost:3001 npm run test:load
 */
import { spawn } from 'node:child_process';

const ROOMS = Number(process.env.ROOMS) || 4;
const t0 = Date.now();
const runs = Array.from({ length: ROOMS }, (_, i) =>
  new Promise<boolean>((resolve) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/game-test.ts'], {
      env: { ...process.env, PLAYERS: process.env.PLAYERS || '20', MODE: i % 2 ? 'teams' : 'classic' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => {
      console.log(`Raum ${i + 1}: ${code === 0 ? '✅' : '❌'} ${out.trim().split('\n').pop()}`);
      resolve(code === 0);
    });
  }),
);
const ok = (await Promise.all(runs)).every(Boolean);
console.log(`\n${ok ? 'Alle Räume grün ✅' : 'Fehler ❌'} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
process.exit(ok ? 0 : 1);
