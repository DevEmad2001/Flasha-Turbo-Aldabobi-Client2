require('./postgres-env');
const { isSqlServerConnectionString } = require('./db-mode');

function truthyEnv(v, defaultVal = false) {
  if (v === undefined || v === null || String(v).trim() === '') return defaultVal;
  return /^(1|true|yes|on)$/i.test(String(v).trim());
}

/** إزالة علامات اقتباس حول سلسلة الاتصال وتنظيف مسافات بعد الفاصلة المنقوطة */
function normalizeSqlServerConnectionString(raw) {
  let s = String(raw).trim().replace(/^['"]|['"]$/g, '').trim();
  s = s.replace(/;\s+/g, ';');
  if (/trusted[_\s]?connection\s*=\s*true/i.test(s) || /integrated\s+security\s*=\s*true/i.test(s)) {
    if (!/\bencrypt\s*=/i.test(s)) {
      s += ';Encrypt=false';
    }
  }
  return s;
}

function extractServerHostFromConnStr(connStr) {
  const m = String(connStr).match(/\bServer\s*=\s*([^;]+)/i);
  if (!m) return '';
  let part = m[1].trim();
  if (part.includes('\\')) part = part.split('\\')[0].trim();
  if (part.includes(',')) part = part.split(',')[0].trim();
  return part;
}

function extractDatabaseFromConnStr(connStr) {
  const m = String(connStr || '').match(/\bDatabase\s*=\s*([^;]+)/i);
  return m ? m[1].trim() : '';
}

/**
 * اتصال محلي عبر Named Pipe (لا يعتمد على TCP 1433). المثيل الافتراضي: MSSQLSERVER؛ Express: SQLEXPRESS.
 */
function buildNamedPipeSqlConnectionString() {
  const inst = (process.env.SQL_SERVER_PIPE_INSTANCE || 'MSSQLSERVER').trim();
  const database =
    (process.env.SQL_SERVER_DATABASE || process.env.SQL_SERVER_DB || '').trim() ||
    extractDatabaseFromConnStr(process.env.DATABASE_URL || '');
  if (!database) {
    console.warn('[config] SQL_SERVER_USE_NAMED_PIPE is set but Database is missing (SQL_SERVER_DATABASE or DATABASE_URL with Database=).');
    return null;
  }
  const trustServerCertificate = !/^false|0|no$/i.test(String(process.env.SQL_SERVER_TRUST_SERVER_CERTIFICATE ?? 'true').trim());
  const encrypt = truthyEnv(process.env.SQL_SERVER_ENCRYPT, false);
  const server = `np:\\.\\pipe\\MSSQL$${inst}\\sql\\query`;
  return normalizeSqlServerConnectionString(
    `Server=${server};Database=${database};Trusted_Connection=True;TrustServerCertificate=${trustServerCertificate};Encrypt=${encrypt};`
  );
}

/**
 * استبدال Server= بـ host,port — يعمل بدون SQL Server Browser (مفيد لـ SQLEXPRESS).
 */
function replaceServerWithHostPort(connStr, host, port) {
  const h = String(host || '127.0.0.1').trim();
  const p = String(port).trim();
  if (!p) return connStr;
  return String(connStr).replace(/\bServer\s*=\s*[^;]+/i, `Server=${h},${p}`);
}

/**
 * يضيف مثيلاً مسماً إلى Server= إن لم يكن هناك منفذ صريح.
 */
function appendSqlServerInstance(connStr, instanceName) {
  const inst = String(instanceName || '').trim();
  if (!inst) return connStr;
  return String(connStr).replace(/\bServer\s*=\s*([^;]+)/i, (_, serverVal) => {
    const part = String(serverVal).trim();
    if (part.includes('\\') || /,\s*\d+\s*$/.test(part)) return `Server=${part}`;
    return `Server=${part}\\${inst}`;
  });
}

/**
 * بعد قراءة DATABASE_URL أو سلسلة صريحة: تطبيق SQL_SERVER_PORT (أولاً) أو SQL_SERVER_INSTANCE.
 */
function finalizeSqlServerConnectionString(s) {
  if (!s) return s;
  let out = normalizeSqlServerConnectionString(s);
  if (/\bServer\s*=\s*np:/i.test(out)) return out;
  const port = (process.env.SQL_SERVER_PORT || '').trim();
  const hostEnv = (process.env.SQL_SERVER_HOST || process.env.SQL_SERVER_SERVER || '').trim();
  const instanceFromEnv = (process.env.SQL_SERVER_INSTANCE || '').trim();

  if (port) {
    const host = hostEnv || extractServerHostFromConnStr(out) || '127.0.0.1';
    out = replaceServerWithHostPort(out, host, port);
  } else if (instanceFromEnv) {
    out = appendSqlServerInstance(out, instanceFromEnv);
  }
  return out;
}

/**
 * سلسلة اتصال SQL Server أو null.
 */
function pickSqlServerPoolConfig() {
  const explicit = process.env.SQL_SERVER_CONNECTION_STRING && String(process.env.SQL_SERVER_CONNECTION_STRING).trim();
  if (explicit) return finalizeSqlServerConnectionString(explicit);

  if (truthyEnv(process.env.SQL_SERVER_USE_NAMED_PIPE, false)) {
    const np = buildNamedPipeSqlConnectionString();
    if (np) return np;
  }

  const fromDbUrl = process.env.DATABASE_URL && String(process.env.DATABASE_URL).trim();
  if (fromDbUrl && isSqlServerConnectionString(fromDbUrl)) {
    return finalizeSqlServerConnectionString(fromDbUrl);
  }

  if (truthyEnv(process.env.SQL_SERVER_WINDOWS_AUTH, false)) {
    const database = (process.env.SQL_SERVER_DATABASE || process.env.SQL_SERVER_DB || '').trim();
    if (!database) {
      console.warn('[config] SQL_SERVER_WINDOWS_AUTH is set but SQL_SERVER_DATABASE is missing.');
      return null;
    }
    let host = (process.env.SQL_SERVER_HOST || process.env.SQL_SERVER_SERVER || '127.0.0.1').trim();
    const instanceFromEnv = (process.env.SQL_SERVER_INSTANCE || '').trim();
    const port = (process.env.SQL_SERVER_PORT || '').trim();
    let serverPart = host.split('\\')[0].split(',')[0].trim();

    if (port) {
      serverPart = `${serverPart},${port}`;
    } else if (instanceFromEnv && !host.includes('\\')) {
      serverPart = `${host}\\${instanceFromEnv}`;
    } else {
      serverPart = host;
    }

    const trustServerCertificate = !/^false|0|no$/i.test(String(process.env.SQL_SERVER_TRUST_SERVER_CERTIFICATE ?? 'true').trim());
    const encrypt = truthyEnv(process.env.SQL_SERVER_ENCRYPT, false);
    return normalizeSqlServerConnectionString(
      `Server=${serverPart};` +
        `Database=${database};` +
        `Trusted_Connection=True;` +
        `TrustServerCertificate=${trustServerCertificate};` +
        `Encrypt=${encrypt};`
    );
  }

  return null;
}

const sqlServerConnectionString = pickSqlServerPoolConfig();

function normalizeAdoNetKey(key) {
  return String(key || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]/g, '');
}

function parseAdoNetConnectionString(connStr) {
  const map = {};
  for (const part of String(connStr).split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    map[normalizeAdoNetKey(trimmed.slice(0, eq))] = trimmed.slice(eq + 1).trim();
  }
  return map;
}

function parseServerPart(serverVal) {
  const raw = String(serverVal || '').trim();
  if (!raw) return { server: '', port: undefined, options: {} };
  if (/^np:/i.test(raw)) return { server: raw, port: undefined, options: {} };
  const comma = raw.match(/^([^,]+),(\d+)$/);
  if (comma) return { server: comma[1].trim(), port: parseInt(comma[2], 10), options: {} };
  if (raw.includes('\\')) {
    const [host, instance] = raw.split('\\');
    return { server: host.trim(), port: undefined, options: { instanceName: instance.trim() } };
  }
  return { server: raw, port: undefined, options: {} };
}

/** يحوّل سلسلة ADO.NET إلى كائن mssql/tedious (يتطلب config.server) */
function buildSqlServerMssqlConfig() {
  if (!sqlServerConnectionString) return null;

  const map = parseAdoNetConnectionString(sqlServerConnectionString);
  const serverVal = map.server || map.datasource || map.address || map.addr || map.networkaddress;
  const database = map.database || map.initialcatalog;
  const user = map.userid || map.uid || map.user;
  const password = map.password || map.pwd;
  const trusted = truthyEnv(map.trustedconnection || map.integratedsecurity, false);
  const serverInfo = parseServerPart(serverVal);

  const encrypt =
    map.encrypt === undefined ? !trusted : truthyEnv(map.encrypt, false);
  const trustServerCertificate =
    map.trustservercertificate === undefined
      ? true
      : truthyEnv(map.trustservercertificate, false);

  const config = {
    server: serverInfo.server,
    database,
    connectionTimeout: parseInt(process.env.SQL_SERVER_CONNECTION_TIMEOUT_MS || '60000', 10),
    requestTimeout: parseInt(process.env.SQL_SERVER_REQUEST_TIMEOUT_MS || '180000', 10),
    pool: {
      max: parseInt(process.env.SQL_SERVER_POOL_MAX || '10', 10),
      min: parseInt(process.env.SQL_SERVER_POOL_MIN || '1', 10),
      idleTimeoutMillis: parseInt(process.env.SQL_SERVER_POOL_IDLE_MS || '60000', 10),
    },
    options: {
      encrypt,
      trustServerCertificate,
      enableArithAbort: true,
      ...serverInfo.options,
    },
  };

  if (serverInfo.port) config.port = serverInfo.port;
  if (trusted) {
    config.options.trustedConnection = true;
  } else {
    config.user = user;
    config.password = password;
  }

  if (!config.server) {
    throw new Error('SQL Server connection string is missing Server= (or Data Source=).');
  }
  if (!config.database) {
    throw new Error('SQL Server connection string is missing Database= (or Initial Catalog=).');
  }
  if (!trusted && (!config.user || config.password === undefined)) {
    throw new Error('SQL Server connection string is missing User Id= and Password=.');
  }

  return config;
}

const sqlServerPoolConfig = buildSqlServerMssqlConfig();

const _portLog = (process.env.SQL_SERVER_PORT || '').trim();
const _instLog = (process.env.SQL_SERVER_INSTANCE || '').trim();
if (sqlServerConnectionString && typeof sqlServerConnectionString === 'string') {
  if (truthyEnv(process.env.SQL_SERVER_USE_NAMED_PIPE, false) && /\bServer\s*=\s*np:/i.test(sqlServerConnectionString)) {
    console.log('[config] SQL Server via named pipe (SQL_SERVER_PIPE_INSTANCE):', process.env.SQL_SERVER_PIPE_INSTANCE || 'MSSQLSERVER');
  } else if (_portLog) {
    console.log('[config] SQL Server using explicit TCP port (SQL_SERVER_PORT):', _portLog);
  } else if (_instLog) {
    console.log('[config] SQL Server named instance (SQL_SERVER_INSTANCE):', _instLog, '(requires SQL Browser service)');
  }
  const host = extractServerHostFromConnStr(sqlServerConnectionString);
  if (host) console.log('[config] SQL Server host:', host);
}

module.exports = {
  sqlServerPoolConfig,
  sqlServerConnectionString: typeof sqlServerConnectionString === 'string' ? sqlServerConnectionString : '',
};
