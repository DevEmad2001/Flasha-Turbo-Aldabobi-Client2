/**
 * Verify / apply SQL Server column migrations (same as database-sqlserver.js startup).
 * Usage:
 *   set DB_DIALECT=sqlserver
 *   set DATABASE_URL=Server=...;Database=...;User Id=...;Password=...;Encrypt=True;TrustServerCertificate=True;
 *   node server/scripts/sqlserver-verify-schema.js
 */
require('../postgres-env');

process.env.DB_DIALECT = process.env.DB_DIALECT || 'sqlserver';

const REQUIRED = [
  ['sales', 'customerRequestId'],
  ['sales', 'notes'],
  ['sales', 'mainStockSale'],
  ['sales', 'discount_percentage'],
  ['sales', 'final_total'],
  ['customer_requests', 'linkedSaleId'],
  ['customer_requests', 'preparedProducts'],
  ['customer_requests', 'approvedBy'],
];

(async () => {
  console.log('Applying SQL Server schema migrations…');
  const { ready } = require('../database');
  await ready;
  const sql = require('mssql');
  const pool = await sql.connect(process.env.DATABASE_URL);
  let missing = 0;
  for (const [table, column] of REQUIRED) {
    const r = await pool.request().input('table', table).input('column', column).query(`
      SELECT 1 AS ok FROM sys.columns c
      JOIN sys.tables t ON t.object_id = c.object_id
      WHERE t.name = @table AND c.name = @column
    `);
    if (r.recordset.length) {
      console.log(`  OK  ${table}.${column}`);
    } else {
      missing++;
      console.error(`  MISSING  ${table}.${column}`);
    }
  }
  await pool.close();
  if (missing) {
    console.error(`\n${missing} column(s) still missing after migration.`);
    process.exit(1);
  }
  console.log('\nAll required columns present.');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
