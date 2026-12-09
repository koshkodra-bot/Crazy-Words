import crypto from 'node:crypto';

// Lokale Entwicklung: Werte aus .env laden (auf Render kommen sie aus «Environment»)
try {
  process.loadEnvFile?.('.env');
} catch {
  /* keine .env – ok */
}

const isProd = process.env.NODE_ENV === 'production';

function adminPassword(): string | null {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  if (!isProd) {
    console.warn('[config] ADMIN_PASSWORD ist nicht gesetzt – lokal gilt das Passwort "admin".');
    return 'admin';
  }
  console.warn('[config] ADMIN_PASSWORD ist nicht gesetzt – der Adminbereich ist gesperrt.');
  return null;
}

export const config = {
  isProd,
  port: Number(process.env.PORT) || 3001,
  databaseUrl: process.env.DATABASE_URL || '',
  databaseSsl: process.env.DATABASE_SSL === 'true',
  dataDir: process.env.DATA_DIR || './data',
  adminPassword: adminPassword(),
  // Ohne SESSION_SECRET wird bei jedem Start ein neuer erzeugt (Admins müssen sich dann neu anmelden).
  sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  anthropicKey: process.env.ANTHROPIC_API_KEY || '',
  anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
  maxPlayersPerRoom: Number(process.env.MAX_PLAYERS) || 24,
};
