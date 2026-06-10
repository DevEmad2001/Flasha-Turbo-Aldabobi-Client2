/**
 * Distinguish PostgreSQL (Neon, Render Postgres, etc.) from SQLite Cloud.
 * Render often sets DATABASE_URL; if it points at *.sqlite.cloud, `pg` will fail with ECONNRESET.
 */
require('./postgres-env');

function isSqliteCloudConnectionString(s) {
  if (!s || !String(s).trim()) return false;
  const u = String(s).trim();
  const lower = u.toLowerCase();
  if (lower.startsWith('sqlitecloud://') || lower.startsWith('libsql://')) return true;
  try {
    const host = new URL(u).hostname.toLowerCase();
    return host.endsWith('.sqlite.cloud') || host.includes('.sqlite.cloud');
  } catch {
    return false;
  }
}

function usePostgresEnv() {
  const url = process.env.DATABASE_URL && String(process.env.DATABASE_URL).trim();
  if (!url) return false;
  if (isSqliteCloudConnectionString(url)) return false;
  const l = url.toLowerCase();
  return l.startsWith('postgres://') || l.startsWith('postgresql://');
}

function useLocalSqliteEnv() {
  const explicit = String(process.env.DB_DIALECT || '').trim().toLowerCase();
  if (explicit === 'sqlite' || explicit === 'local-sqlite') return true;
  const url = String(process.env.DATABASE_URL || '').trim().toLowerCase();
  return url.startsWith('sqlite:') && !url.startsWith('sqlitecloud:');
}

function isSqlServerConnectionString(s) {
  if (!s || !String(s).trim()) return false;
  const u = String(s).trim().replace(/^['"]|['"]$/g, '');
  const lower = u.toLowerCase();
  if (lower.startsWith('server=') || lower.startsWith('data source=')) return true;
  if (lower.startsWith('jdbc:sqlserver://')) return true;
  return false;
}

function useWindowsSqlAuthEnv() {
  const w = process.env.SQL_SERVER_WINDOWS_AUTH && String(process.env.SQL_SERVER_WINDOWS_AUTH).trim();
  if (!w || !/^(1|true|yes|on)$/i.test(w)) return false;
  const db = (process.env.SQL_SERVER_DATABASE || process.env.SQL_SERVER_DB || '').trim();
  return !!db;
}

function useNamedPipeSqlEnv() {
  const p = process.env.SQL_SERVER_USE_NAMED_PIPE && String(process.env.SQL_SERVER_USE_NAMED_PIPE).trim();
  if (!p || !/^(1|true|yes|on)$/i.test(p)) return false;
  const db = (process.env.SQL_SERVER_DATABASE || process.env.SQL_SERVER_DB || '').trim();
  if (db) return true;
  const url = process.env.DATABASE_URL && String(process.env.DATABASE_URL).trim();
  return !!(url && isSqlServerConnectionString(url) && /\bDatabase\s*=/i.test(url));
}

function useSqlServerEnv() {
  const explicit = process.env.SQL_SERVER_CONNECTION_STRING && String(process.env.SQL_SERVER_CONNECTION_STRING).trim();
  if (explicit) return true;
  if (useWindowsSqlAuthEnv()) return true;
  if (useNamedPipeSqlEnv()) return true;
  const url = process.env.DATABASE_URL && String(process.env.DATABASE_URL).trim();
  return isSqlServerConnectionString(url);
}

function useSqliteCloudEnv() {
  const dedicated =
    process.env.SQLITECLOUD_CONNECTION_STRING && String(process.env.SQLITECLOUD_CONNECTION_STRING).trim();
  if (dedicated) return true;
  const url = process.env.DATABASE_URL && String(process.env.DATABASE_URL).trim();
  return isSqliteCloudConnectionString(url);
}

function detectDatabaseDialect() {
  const explicit = String(process.env.DB_DIALECT || '').trim().toLowerCase();
  if (explicit === 'sqlite' || explicit === 'local-sqlite') return 'sqlite';
  if (explicit === 'sqlserver' || explicit === 'mssql') return 'sqlserver';
  if (explicit === 'postgres' || explicit === 'postgresql') return 'postgres';
  if (explicit === 'sqlitecloud') return 'sqlitecloud';

  if (useLocalSqliteEnv()) return 'sqlite';
  if (useSqlServerEnv()) return 'sqlserver';
  if (usePostgresEnv()) return 'postgres';
  if (useSqliteCloudEnv()) return 'sqlitecloud';
  return 'sqlitecloud';
}

module.exports = {
  isSqliteCloudConnectionString,
  useLocalSqliteEnv,
  useSqliteCloudEnv,
  isSqlServerConnectionString,
  usePostgresEnv,
  useWindowsSqlAuthEnv,
  useNamedPipeSqlEnv,
  useSqlServerEnv,
  detectDatabaseDialect,
};
