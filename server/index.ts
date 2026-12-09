import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../shared/modes';
import type { ClientToServer, GameSettings, MetaInfo, ServerToClient } from '../shared/types';
import { ClaudeClient } from './ai/claude';
import { config } from './config';
import { createStore } from './db/store';
import { RoomManager } from './game/RoomManager';
import { adminRouter } from './routes/admin';
import { registerSocketHandlers } from './socket';
import { TermService } from './terms';

async function main() {
  const store = await createStore({ databaseUrl: config.databaseUrl, ssl: config.databaseSsl, dataDir: config.dataDir });
  const terms = new TermService(store);
  const claude = new ClaudeClient(config.anthropicKey, config.anthropicModel);

  const saved = (await store.getSettings()).defaults as Partial<GameSettings> | undefined;
  let defaults = sanitizeSettings(saved ?? {}, DEFAULT_SETTINGS);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render sitzt hinter einem Proxy
  app.use(express.json({ limit: '2mb' }));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  const server = http.createServer(app);
  const io = new Server<ClientToServer, ServerToClient>(server, {
    pingInterval: 20_000,
    pingTimeout: 25_000,
    maxHttpBufferSize: 64 * 1024,
    cors: config.isProd ? undefined : { origin: true },
  });

  const rooms = new RoomManager(
    {
      pickTerms: (count, s, exclude) => terms.pick(count, s, exclude),
      saveResult: (r) => store.addResult(r),
      emitHost: (code, s) => io.to('host:' + code).emit('host:state', s),
      emitPlayer: (socketId, s) => io.to(socketId).emit('player:state', s),
      emitKicked: (socketId) => io.to(socketId).emit('kicked'),
      maxPlayers: config.maxPlayersPerRoom,
    },
    () => defaults,
  );
  registerSocketHandlers(io, rooms);

  // ---------- REST ----------
  app.get('/api/health', (_req, res) => res.json({ ok: true, rooms: rooms.size, db: store.kind }));
  app.get('/api/meta', async (_req, res) => {
    const meta: MetaInfo = { categories: await terms.categories(), defaults, aiEnabled: claude.enabled };
    res.json(meta);
  });
  app.use(
    '/api/admin',
    adminRouter({
      store,
      terms,
      ai: { claude, terms },
      adminPassword: config.adminPassword,
      secret: config.sessionSecret,
      getDefaults: () => defaults,
      setDefaults: (s) => (defaults = s),
    }),
  );
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Nicht gefunden.' }));

  // ---------- Frontend (nach `npm run build`) ----------
  const here = path.dirname(fileURLToPath(import.meta.url));
  const clientDir = [path.join(here, 'client'), path.join(here, '../dist/client')].find((p) => fs.existsSync(p));
  if (clientDir) {
    app.use(express.static(clientDir, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/socket\.io).*/, (_req, res) => res.sendFile(path.join(clientDir, 'index.html')));
  } else {
    app.get('/', (_req, res) => res.send('Server läuft. Frontend im Entwicklungsmodus: http://localhost:5173'));
  }

  server.listen(config.port, () => {
    console.log(`[server] Crazy Words läuft auf Port ${config.port}`);
    console.log(`[ai] ${claude.enabled ? `aktiv (${claude.model})` : 'nicht eingerichtet (ANTHROPIC_API_KEY fehlt)'}`);
  });

  const shutdown = () => {
    console.log('[server] fährt herunter …');
    io.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((e) => {
  console.error('[server] Start fehlgeschlagen', e);
  process.exit(1);
});
