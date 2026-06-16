/**
 * Full fresh seed: wipe DB → foundation data → API scenarios → verify.
 * Usage: node server/scripts/seed-full.js [API_BASE]
 */
const { spawn, spawnSync } = require('child_process');
const path = require('path');

require('../postgres-env');

const ROOT = path.resolve(__dirname, '..', '..');
const SERVER_DIR = path.join(ROOT, 'server');
const BASE = process.argv[2] || 'http://localhost:3001';
const { useSqlServerEnv } = require('../db-mode');
const conn =
  process.env.SQLITECLOUD_CONNECTION_STRING ||
  (useSqlServerEnv() ? process.env.DATABASE_URL : '') ||
  '';

function runNode(script, args = [], env = {}) {
  const seedEnv = {
    ...process.env,
    ...env,
    SEED_FRESH: '1',
  };
  if (process.env.SQLITECLOUD_CONNECTION_STRING) {
    seedEnv.SQLITECLOUD_CONNECTION_STRING = process.env.SQLITECLOUD_CONNECTION_STRING;
  }
  if (useSqlServerEnv() && process.env.DATABASE_URL) {
    seedEnv.DB_DIALECT = process.env.DB_DIALECT || 'sqlserver';
    seedEnv.DATABASE_URL = process.env.DATABASE_URL;
    delete seedEnv.SQLITECLOUD_CONNECTION_STRING;
  }
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd: ROOT,
    env: seedEnv,
    encoding: 'utf8',
    stdio: 'inherit',
  });
  if (r.status !== 0) process.exit(r.status || 1);
}

async function waitForApi(maxMs = 90000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    try {
      const res = await fetch(`${BASE}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'ahmed', password: 'ahmed' }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.token) return true;
      }
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return false;
}

function startServer() {
  const serverEnv = { ...process.env, PORT: '3001' };
  if (useSqlServerEnv() && process.env.DATABASE_URL) {
    serverEnv.DB_DIALECT = process.env.DB_DIALECT || 'sqlserver';
    serverEnv.DATABASE_URL = process.env.DATABASE_URL;
    delete serverEnv.SQLITECLOUD_CONNECTION_STRING;
  } else if (conn) {
    serverEnv.SQLITECLOUD_CONNECTION_STRING = conn;
  }
  return spawn(process.execPath, ['server.js'], {
    cwd: SERVER_DIR,
    env: serverEnv,
    stdio: 'ignore',
    detached: true,
  });
}

(async () => {
  console.log('\n══════════════════════════════════════════════════');
  console.log('  FLASHA — Fresh seed (wipe + foundation + scenarios)');
  console.log('══════════════════════════════════════════════════\n');

  if (!conn) {
    console.error('✗ Set DATABASE_URL (SQL Server) or SQLITECLOUD_CONNECTION_STRING in .env');
    process.exit(1);
  }

  console.log('Step 1/4 — Wipe + foundation catalog (run-seed.js --fresh)\n');
  runNode(path.join(SERVER_DIR, 'run-seed.js'), ['--fresh']);

  console.log('\nStep 2/4 — Start API server\n');
  try {
    const { execSync } = require('child_process');
    if (process.platform === 'win32') {
      execSync(
        'Get-NetTCPConnection -LocalPort 3001 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }',
        { shell: 'powershell.exe', stdio: 'ignore' }
      );
    }
  } catch {
    /* port may be free */
  }
  await new Promise((r) => setTimeout(r, 2000));
  const child = startServer();
  child.unref();

  console.log('Waiting for API...');
  if (!(await waitForApi())) {
    console.error('✗ API did not start on', BASE);
    process.exit(1);
  }
  console.log('✓ API ready\n');

  console.log('Step 3/4 — Integrated scenarios via API\n');
  runNode(path.join(SERVER_DIR, 'scripts', 'seed-scenarios.js'), [BASE]);

  console.log('\nStep 4/4 — Quick verification\n');
  runNode(path.join(SERVER_DIR, 'scripts', 'test-new-features.js'), [BASE]);

  console.log('\n══════════════════════════════════════════════════');
  console.log('  Done. Login: ahmed/ahmed  |  sara/sara');
  console.log('══════════════════════════════════════════════════\n');
})();
