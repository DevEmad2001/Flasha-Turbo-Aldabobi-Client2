/** List dbo tables and row counts. Usage: node server/scripts/sqlserver-table-counts.js */
require('../postgres-env');
process.env.DB_DIALECT = process.env.DB_DIALECT || 'sqlserver';
const sql = require('mssql');
const { sqlServerPoolConfig } = require('../config');

(async () => {
  const pool = await sql.connect(sqlServerPoolConfig);
  const tables = await pool.request().query(`
    SELECT t.name AS table_name
    FROM sys.tables t
    WHERE t.is_ms_shipped = 0 AND t.schema_id = SCHEMA_ID('dbo')
    ORDER BY t.name
  `);
  console.log(`\nSQL Server tables: ${tables.recordset.length}\n`);
  let withData = 0;
  for (const row of tables.recordset) {
    const name = row.table_name;
    const safe = `[${String(name).replace(/]/g, ']]')}]`;
    const c = await pool.request().query(`SELECT COUNT(*) AS cnt FROM ${safe}`);
    const cnt = Number(c.recordset[0].cnt) || 0;
    if (cnt > 0) {
      withData++;
      console.log(`  ${name}: ${cnt}`);
    }
  }
  console.log(`\n${withData} tables with data.\n`);
  await pool.close();
})().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
