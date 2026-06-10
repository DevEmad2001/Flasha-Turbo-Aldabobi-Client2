#!/usr/bin/env node
/**
 * Copy data from SQLite Cloud into SQL Server while preserving primary keys.
 *
 * Usage:
 *   SQLITECLOUD_CONNECTION_STRING="sqlitecloud://..." SQL_SERVER_CONNECTION_STRING="Server=...;"
 *   node migrate_sqlitecloud_to_sqlserver.js --yes [--dry-run]
 */

const { Database } = require('@sqlitecloud/drivers');
const { isSqliteCloudConnectionString } = require('./db-mode');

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
  return `[${String(name).replace(/]/g, ']]')}]`;
}

function qtable(name) {
  return `[dbo].${qi(name)}`;
}

function rowVal(row, col) {
  const key = Object.keys(row).find((x) => x.toLowerCase() === col.toLowerCase());
  return key === undefined ? null : row[key];
}

function sqliteAll(db, sqlText, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sqlText, params, (err, rows) => (err ? reject(err) : resolve(rows)));
  });
}

async function getSqlServerColumns(pool, table) {
  const request = pool.request();
  request.input('table', table);
  const result = await request.query(`
    SELECT c.name
    FROM sys.columns c
    JOIN sys.tables t ON t.object_id = c.object_id
    WHERE t.name = @table
    ORDER BY c.column_id
  `);
  return result.recordset.map((row) => row.name);
}

async function sqlServerTableExists(pool, table) {
  const request = pool.request();
  request.input('table', table);
  const result = await request.query(`SELECT 1 AS ok FROM sys.tables WHERE name = @table`);
  return result.recordset.length > 0;
}

async function resetIdentity(pool, table) {
  const result = await pool.request().query(`SELECT MAX(id) AS maxId FROM ${qtable(table)}`);
  const maxId = Number(result.recordset[0]?.maxId || 0);
  await pool.request().query(`DBCC CHECKIDENT ('dbo.${table}', RESEED, ${maxId})`);
}

async function insertChunk(pool, table, columns, chunk, withIdentityInsert) {
  if (!chunk.length) return;

  let counter = 0;
  const values = [];
  const tuples = chunk.map((row) => {
    const placeholders = columns.map(() => {
      const name = `@p${counter}`;
      counter += 1;
      return name;
    });
    columns.forEach((column) => values.push(rowVal(row, column)));
    return `(${placeholders.join(', ')})`;
  });

  const request = pool.request();
  values.forEach((value, idx) => request.input(`p${idx}`, value));
  const cols = columns.map((column) => qi(column)).join(', ');
  const sqlText = withIdentityInsert
    ? `SET IDENTITY_INSERT ${qtable(table)} ON; INSERT INTO ${qtable(table)} (${cols}) VALUES ${tuples.join(', ')}; SET IDENTITY_INSERT ${qtable(table)} OFF;`
    : `INSERT INTO ${qtable(table)} (${cols}) VALUES ${tuples.join(', ')}`;
  await request.query(sqlText);
}

function getSourceConnectionString() {
  const dedicated = process.env.SOURCE_SQLITECLOUD_CONNECTION_STRING || process.env.SQLITECLOUD_CONNECTION_STRING;
  if (dedicated && String(dedicated).trim()) return String(dedicated).trim();
  const databaseUrl = process.env.DATABASE_URL && String(process.env.DATABASE_URL).trim();
  return isSqliteCloudConnectionString(databaseUrl) ? databaseUrl : '';
}

async function main() {
  const flags = new Set(process.argv.slice(2).filter((arg) => arg.startsWith('--')));
  const dry = flags.has('--dry-run');
  const yes = flags.has('--yes');

  const sourceConnectionString = getSourceConnectionString();
  if (!sourceConnectionString) {
    throw new Error('Missing SQLite Cloud connection string. Set SOURCE_SQLITECLOUD_CONNECTION_STRING or SQLITECLOUD_CONNECTION_STRING.');
  }
  if (!process.env.SQL_SERVER_CONNECTION_STRING || !String(process.env.SQL_SERVER_CONNECTION_STRING).trim()) {
    throw new Error('Missing SQL_SERVER_CONNECTION_STRING.');
  }

  const sqlServer = require('./database-sqlserver');
  await sqlServer.ready;
  const pool = sqlServer.pool;
  const sdb = new Database(sourceConnectionString);

  const tablesPresent = await sqliteAll(
    sdb,
    `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`
  );
  const sqliteSet = new Set(tablesPresent.map((t) => t.name));

  console.log('Source: SQLite Cloud');
  console.log('Target: SQL Server');

  if (dry) {
    for (const table of TABLE_ORDER) {
      if (!sqliteSet.has(table)) {
        console.log(`[dry-run] ${table}: (missing in source)`);
        continue;
      }
      const count = await sqliteAll(sdb, `SELECT COUNT(*) AS c FROM ${table}`);
      console.log(`[dry-run] ${table}: ${count[0].c} rows`);
    }
    await pool.close();
    return;
  }

  if (!yes) {
    throw new Error('Refusing to overwrite SQL Server data without --yes.');
  }

  for (const table of [...TABLE_ORDER].reverse()) {
    if (await sqlServerTableExists(pool, table)) {
      console.log(`clear ${table}`);
      await pool.request().query(`DELETE FROM ${qtable(table)}`);
      await pool.request().query(`DBCC CHECKIDENT ('dbo.${table}', RESEED, 0)`);
    }
  }

  for (const table of TABLE_ORDER) {
    if (!sqliteSet.has(table)) {
      console.log(`skip ${table}: not in SQLite Cloud`);
      continue;
    }
    if (!(await sqlServerTableExists(pool, table))) {
      console.log(`skip ${table}: not in SQL Server`);
      continue;
    }

    const targetColumns = await getSqlServerColumns(pool, table);
    const sourceInfo = await sqliteAll(sdb, `PRAGMA table_info(${table})`);
    const sourceColumns = new Set(sourceInfo.map((column) => String(column.name).toLowerCase()));
    const copyColumns = targetColumns.filter((column) => sourceColumns.has(String(column).toLowerCase()));
    if (!copyColumns.length) {
      console.log(`skip ${table}: no matching columns`);
      continue;
    }

    const rows = await sqliteAll(sdb, `SELECT * FROM ${table}`);
    const withIdentityInsert = copyColumns.some((column) => String(column).toLowerCase() === 'id');
    const chunkSize = 100;
    for (let i = 0; i < rows.length; i += chunkSize) {
      await insertChunk(pool, table, copyColumns, rows.slice(i, i + chunkSize), withIdentityInsert);
    }

    await resetIdentity(pool, table);
    console.log(`ok ${table}: ${rows.length} rows`);
  }

  await pool.close();
  console.log('Migration finished.');
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
