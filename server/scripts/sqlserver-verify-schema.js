/**
 * Verify SQL Server schema: all dbo tables + critical columns (same as database-sqlserver.js startup).
 * Usage:
 *   set DB_DIALECT=sqlserver
 *   set DATABASE_URL=Server=...;Database=...;User Id=...;Password=...;Encrypt=True;TrustServerCertificate=True;
 *   node server/scripts/sqlserver-verify-schema.js
 */
require('../postgres-env');

process.env.DB_DIALECT = process.env.DB_DIALECT || 'sqlserver';

const EXPECTED_TABLES = [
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
  'lost_items',
  'return_items',
  'external_purchases',
  'customer_requests',
  'notifications',
  'suppliers',
  'customers',
  'app_settings',
  'damage_records',
  'stock_movements',
];

const REQUIRED_COLUMNS = [
  ['products', 'price'],
  ['products', 'discount'],
  ['returns', 'damage_reason'],
  ['external_purchases', 'employeeId'],
  ['external_purchases', 'employeeName'],
  ['external_purchases', 'priceMin'],
  ['external_purchases', 'priceVip'],
  ['external_purchases', 'priceMid'],
  ['external_purchases', 'priceLow'],
  ['external_purchases', 'invoiceImage'],
  ['customer_requests', 'images'],
  ['customer_requests', 'employeeId'],
  ['customer_requests', 'employeeName'],
  ['customer_requests', 'linkedSaleId'],
  ['customer_requests', 'preparedAt'],
  ['customer_requests', 'approvedAt'],
  ['customer_requests', 'approvedBy'],
  ['customer_requests', 'rejectionReason'],
  ['customer_requests', 'preparedProducts'],
  ['customer_requests', 'requestType'],
  ['withdrawals', 'createdAt'],
  ['cash', 'employeeId'],
  ['cash', 'employeeName'],
  ['notifications', 'employeeId'],
  ['sales', 'createdAt'],
  ['sales', 'dueDate'],
  ['sales', 'lastPaymentDate'],
  ['sales', 'reissuedFromInvoiceId'],
  ['sales', 'reissueSourceReturnId'],
  ['sales', 'mainStockSale'],
  ['sales', 'discount_percentage'],
  ['sales', 'discount_amount'],
  ['sales', 'final_total'],
  ['sales', 'notes'],
  ['sales', 'customerRequestId'],
  ['sale_payments', 'dueAfterPayment'],
  ['sale_payments', 'payMethod'],
  ['customers', 'totalPurchases'],
  ['customers', 'lastPurchaseDate'],
  ['customers', 'shopName'],
  ['customers', 'employeeId'],
  ['customers', 'employeeName'],
  ['lost_items', 'status'],
  ['lost_items', 'employeeId'],
  ['lost_items', 'employeeName'],
  ['lost_items', 'costPrice'],
  ['lost_items', 'salePrice'],
];

(async () => {
  console.log('Applying SQL Server schema migrations (db.ready)…');
  const { ready } = require('../database');
  await ready;

  const sql = require('mssql');
  const { sqlServerPoolConfig } = require('../config');
  const pool = await sql.connect(sqlServerPoolConfig);

  const tablesRes = await pool.request().query(`
    SELECT t.name AS table_name
    FROM sys.tables t
    WHERE t.is_ms_shipped = 0 AND t.schema_id = SCHEMA_ID('dbo')
  `);
  const existingTables = new Set(tablesRes.recordset.map((r) => r.table_name));

  let missingTables = 0;
  console.log('\n--- Tables ---');
  for (const table of EXPECTED_TABLES) {
    if (existingTables.has(table)) {
      console.log(`  OK  ${table}`);
    } else {
      missingTables++;
      console.error(`  MISSING TABLE  ${table}`);
    }
  }

  let missingColumns = 0;
  console.log('\n--- Columns ---');
  for (const [table, column] of REQUIRED_COLUMNS) {
    const r = await pool.request().input('table', table).input('column', column).query(`
      SELECT 1 AS ok FROM sys.columns c
      JOIN sys.tables t ON t.object_id = c.object_id
      WHERE t.name = @table AND c.name = @column AND t.schema_id = SCHEMA_ID('dbo')
    `);
    if (r.recordset.length) {
      console.log(`  OK  ${table}.${column}`);
    } else {
      missingColumns++;
      console.error(`  MISSING  ${table}.${column}`);
    }
  }

  const adminRole = await pool.request().query(`
    SELECT TOP 1 permissions FROM roles WHERE name = N'admin'
  `);
  const adminUser = await pool.request().query(`
    SELECT TOP 1 username, status FROM employees WHERE username = N'admin'
  `);

  console.log('\n--- Seed ---');
  if (adminRole.recordset.length) {
    console.log(`  OK  roles.admin permissions=${adminRole.recordset[0].permissions}`);
  } else {
    console.error('  MISSING  roles.admin');
    missingTables++;
  }
  if (adminUser.recordset.length) {
    console.log(`  OK  employees.admin status=${adminUser.recordset[0].status}`);
  } else {
    console.error('  MISSING  employees.admin');
    missingTables++;
  }

  await pool.close();

  const totalIssues = missingTables + missingColumns;
  if (totalIssues) {
    console.error(`\n${totalIssues} issue(s): ${missingTables} table/seed, ${missingColumns} column(s).`);
    process.exit(1);
  }
  console.log(`\nAll ${EXPECTED_TABLES.length} tables, ${REQUIRED_COLUMNS.length} columns, and admin seed verified.`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
