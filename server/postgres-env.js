/**
 * Unifies Postgres connection URL from common env names (Render, Neon CLI, etc.).
 * Run before reading DATABASE_URL in database-pg or migrate scripts.
 */
const path = require('path');

(function loadEnvFiles() {
  try {
    require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
    require('dotenv').config({ path: path.join(__dirname, '.env') });
  } catch {
    /* dotenv is optional at runtime if missing */
  }
})();

(function normalizePostgresEnv() {
  const existing = process.env.DATABASE_URL && String(process.env.DATABASE_URL).trim();
  if (existing) return;
  const fromNeon = process.env.NEON_DATABASE_URL && String(process.env.NEON_DATABASE_URL).trim();
  const fromPostgres = process.env.POSTGRES_URL && String(process.env.POSTGRES_URL).trim();
  const pick = fromNeon || fromPostgres;
  if (pick) process.env.DATABASE_URL = pick;
})();
