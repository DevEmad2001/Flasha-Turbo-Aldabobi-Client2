#!/usr/bin/env node
/**
 * التحقق من وجود أعمدة reissuedFromInvoiceId و reissueSourceReturnId على dbo.sales (SQL Server).
 *
 *   node sql_check_sales_reissue_columns.js
 *
 * يخرج 0 إذا وُجد العمودان، و1 إذا نقص أحدهما أو جدول sales غير موجود.
 */
require('./postgres-env');
const sql = require('mssql');
const { sqlServerPoolConfig } = require('./config');

async function main() {
  if (!sqlServerPoolConfig) {
    console.error('Missing SQL Server pool config.');
    process.exit(1);
  }
  const pool = new sql.ConnectionPool(sqlServerPoolConfig);
  await pool.connect();

  const r = await pool.request().query(`
    SELECT c.name
    FROM sys.columns c
    INNER JOIN sys.tables t ON t.object_id = c.object_id AND t.schema_id = SCHEMA_ID('dbo')
    WHERE t.name = N'sales' AND c.name IN (N'reissuedFromInvoiceId', N'reissueSourceReturnId')
    ORDER BY c.name
  `);
  await pool.close();

  const names = r.recordset.map((row) => row.name);
  console.log('Found on dbo.sales:', names.length ? names.join(', ') : '(no reissue columns)');
  if (names.length !== 2) {
    console.error('FAIL: expected reissuedFromInvoiceId and reissueSourceReturnId');
    process.exit(1);
  }
  console.log('OK');
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
