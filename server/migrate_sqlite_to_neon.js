#!/usr/bin/env node
/**
 * Copy data from a local SQLite file (e.g. mq.db) into PostgreSQL (Neon).
 *
 * Prerequisites:
 *   - DATABASE_URL set (Neon connection string). Do not commit secrets.
 *   - Target DB schema already created (run the app once with DATABASE_URL, or this script runs database-pg init via `ready`).
 *
 * Usage:
 *   DATABASE_URL="postgresql://..." node migrate_sqlite_to_neon.js [--yes] [--dry-run] [path/to/mq.db]
 *
 *   --dry-run   Only print row counts from SQLite; no changes on Postgres.
 *   --yes       Required to TRUNCATE MQ tables on Postgres then copy (destructive on Neon).
 */

const path = require('path');
require('./postgres-env');
const sqlite3 = require('sqlite3').verbose();

const TABLE_ORDER = [
  'categories',
  'expense_categories',
  'roles',
  'products',
  'employees',
  'employee_warehouses',
  'product_stock_additions',
  'sales',
  'sale_items',
  'sale_payments',
  'expenses',
  'cash',
  'transfers',
  'transfer_items',
  'withdrawals',
  'withdrawal_items',
  'returns',
  'return_items',
  'external_purchases',
  'customer_requests',
  'notifications',
  'suppliers',
  'customers',
];

function qi(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function rowVal(row, col) {
  const k = Object.keys(row).find((x) => x.toLowerCase() === col.toLowerCase());
  if (k === undefined) return null;
  return row[k];
}

function openSqlite(filePath) {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(filePath, (err) => (err ? reject(err) : resolve(db)));
  });
}

function sqliteAll(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
  });
}


async function getPgColumns(pool, table) {
  const r = await pool.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position`,
    [table]
  );
  return r.rows.map((x) => x.column_name);
}

async function pgTableExists(pool, table) {
  const r = await pool.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
    [table]
  );
  return r.rows.length > 0;
}

async function resetIdSequence(pool, table) {
  const seqRes = await pool.query(`SELECT pg_get_serial_sequence($1::regclass, 'id') AS s`, [
    `public.${table}`,
  ]);
  const seq = seqRes.rows[0]?.s;
  if (!seq) return;
  const maxRes = await pool.query(`SELECT MAX(id) AS x FROM ${qi(table)}`);
  const mx = maxRes.rows[0].x;
  if (mx == null) {
    await pool.query(`SELECT setval($1::regclass, 1, false)`, [seq]);
  } else {
    await pool.query(`SELECT setval($1::regclass, $2::bigint, true)`, [seq, mx]);
  }
}

async function insertChunk(pool, table, columns, chunk) {
  if (chunk.length === 0) return;
  let p = 1;
  const values = [];
  const tuples = chunk.map((row) => {
    const ph = columns.map(() => `$${p++}`).join(', ');
    columns.forEach((c) => values.push(rowVal(row, c)));
    return `(${ph})`;
  });
  const colSql = columns.map((c) => qi(c)).join(', ');
  await pool.query(`INSERT INTO ${qi(table)} (${colSql}) VALUES ${tuples.join(', ')}`, values);
}

async function main() {
  const argv = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith('--')));
  const dry = flags.has('--dry-run');
  const yes = flags.has('--yes');

  if (!process.env.DATABASE_URL || !String(process.env.DATABASE_URL).trim()) {
    console.error('Missing DATABASE_URL (Neon connection string).');
    process.exit(1);
  }

  const sqlitePath = argv[0]
    ? path.resolve(argv[0])
    : path.resolve(process.env.SQLITE_PATH || path.join(__dirname, 'mq.db'));

  const pgmod = require('./database-pg');
  await pgmod.ready;
  const pool = pgmod.pool;

  const sdb = await openSqlite(sqlitePath);
  const tablesPresent = await sqliteAll(
    sdb,
    `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`
  );
  const sqliteSet = new Set(tablesPresent.map((t) => t.name));

  console.log('SQLite file:', sqlitePath);
  console.log('Target: PostgreSQL (DATABASE_URL)');

  if (dry) {
    for (const table of TABLE_ORDER) {
      if (!sqliteSet.has(table)) {
        console.log(`[dry-run] ${table}: (missing in SQLite)`);
        continue;
      }
      const n = await sqliteAll(sdb, `SELECT COUNT(*) AS c FROM ${qi(table)}`);
      console.log(`[dry-run] ${table}: ${n[0].c} rows`);
    }
    sdb.close();
    await pool.end();
    return;
  }

  if (!yes) {
    console.error('Refusing to TRUNCATE and overwrite Postgres data without --yes');
    console.error('Re-run with: node migrate_sqlite_to_neon.js --yes [mq.db]');
    sdb.close();
    await pool.end();
    process.exit(1);
  }

  const existingPg = [];
  for (const t of TABLE_ORDER) {
    if (await pgTableExists(pool, t)) existingPg.push(t);
  }
  if (existingPg.length) {
    const truncSql = `${existingPg.map((t) => qi(t)).join(', ')} RESTART IDENTITY CASCADE`;
    console.log('TRUNCATE TABLE', truncSql.replace(' RESTART IDENTITY CASCADE', ''), '...');
    await pool.query(`TRUNCATE TABLE ${truncSql}`);
  }

  for (const table of TABLE_ORDER) {
    if (!sqliteSet.has(table)) {
      console.log(`skip ${table}: not in SQLite`);
      continue;
    }
    if (!(await pgTableExists(pool, table))) {
      console.log(`skip ${table}: not in PostgreSQL`);
      continue;
    }

    const pgCols = await getPgColumns(pool, table);
    const info = await sqliteAll(sdb, `PRAGMA table_info(${qi(table)})`);
    const sqliteNames = new Set(info.map((c) => c.name.toLowerCase()));
    const copyCols = pgCols.filter((c) => sqliteNames.has(c.toLowerCase()));
    if (copyCols.length === 0) {
      console.log(`skip ${table}: no matching columns`);
      continue;
    }

    const rows = await sqliteAll(sdb, `SELECT * FROM ${qi(table)}`);
    const CHUNK = 150;
    for (let i = 0; i < rows.length; i += CHUNK) {
      await insertChunk(pool, table, copyCols, rows.slice(i, i + CHUNK));
    }
    await resetIdSequence(pool, table);
    console.log(`ok ${table}: ${rows.length} rows`);
  }

  sdb.close();
  await pool.end();
  console.log('Migration finished.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
