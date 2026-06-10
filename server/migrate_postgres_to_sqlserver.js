#!/usr/bin/env node
/**
 * Copy live PostgreSQL data into SQL Server while preserving primary keys.
 *
 * Usage:
 *   POSTGRES_SOURCE_URL="postgres://..." SQL_SERVER_CONNECTION_STRING="Server=...;"
 *   node migrate_postgres_to_sqlserver.js --yes [--dry-run]
 */

const { Pool } = require('pg');
const sql = require('mssql');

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

async function getPgColumns(pool, table) {
  const result = await pool.query(
    `SELECT column_name
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position`,
    [table]
  );
  return result.rows.map((row) => row.column_name);
}

async function pgTableExists(pool, table) {
  const result = await pool.query(
    `SELECT 1
     FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = $1`,
    [table]
  );
  return result.rows.length > 0;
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

async function main() {
  const flags = new Set(process.argv.slice(2).filter((arg) => arg.startsWith('--')));
  const dry = flags.has('--dry-run');
  const yes = flags.has('--yes');

  const sourceUrl = process.env.POSTGRES_SOURCE_URL || process.env.DATABASE_URL;
  if (!sourceUrl || !String(sourceUrl).trim()) {
    throw new Error('Missing POSTGRES_SOURCE_URL or DATABASE_URL for PostgreSQL source.');
  }
  if (!process.env.SQL_SERVER_CONNECTION_STRING || !String(process.env.SQL_SERVER_CONNECTION_STRING).trim()) {
    throw new Error('Missing SQL_SERVER_CONNECTION_STRING.');
  }

  const pgPool = new Pool({
    connectionString: String(sourceUrl).trim(),
    ssl: /localhost|127\.0\.0\.1|@db:5432/i.test(String(sourceUrl).trim()) ? false : { rejectUnauthorized: false },
  });

  const sqlServer = require('./database-sqlserver');
  await sqlServer.ready;
  const targetPool = sqlServer.pool;

  console.log('Source: PostgreSQL');
  console.log('Target: SQL Server');

  if (dry) {
    for (const table of TABLE_ORDER) {
      if (!(await pgTableExists(pgPool, table))) {
        console.log(`[dry-run] ${table}: (missing in source)`);
        continue;
      }
      const count = await pgPool.query(`SELECT COUNT(*)::int AS c FROM "${table}"`);
      console.log(`[dry-run] ${table}: ${count.rows[0].c} rows`);
    }
    await pgPool.end();
    await targetPool.close();
    return;
  }

  if (!yes) {
    throw new Error('Refusing to overwrite SQL Server data without --yes.');
  }

  for (const table of [...TABLE_ORDER].reverse()) {
    if (await sqlServerTableExists(targetPool, table)) {
      console.log(`clear ${table}`);
      await targetPool.request().query(`DELETE FROM ${qtable(table)}`);
      await targetPool.request().query(`DBCC CHECKIDENT ('dbo.${table}', RESEED, 0)`);
    }
  }

  for (const table of TABLE_ORDER) {
    if (!(await pgTableExists(pgPool, table))) {
      console.log(`skip ${table}: not in PostgreSQL`);
      continue;
    }
    if (!(await sqlServerTableExists(targetPool, table))) {
      console.log(`skip ${table}: not in SQL Server`);
      continue;
    }

    const sourceColumns = await getPgColumns(pgPool, table);
    const targetColumns = await getSqlServerColumns(targetPool, table);
    const sourceSet = new Set(sourceColumns.map((column) => String(column).toLowerCase()));
    const copyColumns = targetColumns.filter((column) => sourceSet.has(String(column).toLowerCase()));
    if (!copyColumns.length) {
      console.log(`skip ${table}: no matching columns`);
      continue;
    }

    const rowsResult = await pgPool.query(`SELECT * FROM "${table}"`);
    const rows = rowsResult.rows;

    const withIdentityInsert = copyColumns.some((column) => String(column).toLowerCase() === 'id');
    const chunkSize = 100;
    for (let i = 0; i < rows.length; i += chunkSize) {
      await insertChunk(targetPool, table, copyColumns, rows.slice(i, i + chunkSize), withIdentityInsert);
    }

    await resetIdentity(targetPool, table);
    console.log(`ok ${table}: ${rows.length} rows`);
  }

  await pgPool.end();
  await targetPool.close();
  console.log('Migration finished.');
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
