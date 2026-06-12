require('./postgres-env');
const { detectDatabaseDialect } = require('./db-mode');

const dialect = detectDatabaseDialect();

let requestContextMiddleware;
let ready;

if (dialect === 'sqlite') {
  console.log('[database] Using isolated local SQLite.');
  const m = require('./database-sqlite');
  module.exports = m.db;
  requestContextMiddleware = m.requestContextMiddleware;
  ready = m.ready;
} else if (dialect === 'sqlserver') {
  console.log('[database] Using SQL Server (connection string, DATABASE_URL, SQL_SERVER_USE_NAMED_PIPE, or SQL_SERVER_WINDOWS_AUTH + SQL_SERVER_DATABASE).');
  const m = require('./database-sqlserver');
  module.exports = m.db;
  requestContextMiddleware = m.requestContextMiddleware;
  ready = m.ready;
} else if (dialect === 'postgres') {
  console.log('[database] Using PostgreSQL (Neon/Postgres). DATABASE_URL is a postgres:// connection string.');
  const m = require('./database-pg');
  module.exports = m.db;
  requestContextMiddleware = m.requestContextMiddleware;
  ready = m.ready;
} else {
  console.log('[database] Using SQLite Cloud driver (SQLITECLOUD_CONNECTION_STRING or sqlitecloud / *.sqlite.cloud DATABASE_URL).');
  const cloudDb = require('./database-sqlitecloud');
  module.exports = cloudDb;
  requestContextMiddleware = (req, res, next) => next();
  ready = cloudDb.ready || Promise.resolve();
}

module.exports.requestContextMiddleware = requestContextMiddleware;
module.exports.ready = ready;
module.exports.dialect = dialect;
