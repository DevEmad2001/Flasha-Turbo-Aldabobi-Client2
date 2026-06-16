#!/usr/bin/env node
/**
 * Clear all application data in SQL Server, reseed IDENTITY columns, seed admin role + user.
 *
 * Usage (from MQ/server):
 *   node sql_reset_init_admin.js --yes
 *
 * Requires SQL Server pool config (see server/config.js + postgres-env / .env).
 */
require('./postgres-env');
const sql = require('mssql');
const { sqlServerPoolConfig } = require('./config');

const DELETE_ORDER = [
  'stock_movements',
  'damage_records',
  'lost_items',
  'customers',
  'suppliers',
  'notifications',
  'customer_requests',
  'external_purchases',
  'return_items',
  'returns',
  'withdrawal_items',
  'withdrawals',
  'transfer_items',
  'transfers',
  'cash',
  'expenses',
  'sale_payments',
  'sale_items',
  'sales',
  'product_stock_additions',
  'employee_warehouses',
  'employees',
  'products',
  'roles',
  'expense_categories',
  'categories',
  'app_settings',
];

function qident(name) {
  return `[${String(name).replace(/]/g, ']]')}]`;
}

function qtable(name) {
  return `[dbo].${qident(name)}`;
}

async function tableExists(pool, table) {
  const r = await pool.request().input('t', table).query(`SELECT 1 AS ok FROM sys.tables WHERE name = @t AND schema_id = SCHEMA_ID('dbo')`);
  return r.recordset.length > 0;
}

/** نفس منطق database-sqlserver.js — يضمن أعمدة الفاتورة بعد المرتجع الجزئي */
async function ensureColumn(pool, table, columnName, definition) {
  const r = await pool.request().input('table', table).input('column', columnName).query(`
    SELECT 1 AS ok
    FROM sys.columns c
    JOIN sys.tables t ON t.object_id = c.object_id
    WHERE t.name = @table AND c.name = @column
  `);
  if (r.recordset.length) return;
  await pool.request().query(`ALTER TABLE ${qtable(table)} ADD ${definition}`);
  console.log(`added column: ${table}.${columnName}`);
}

async function ensureSalesReissueColumns(pool) {
  if (!(await tableExists(pool, 'sales'))) {
    console.warn('skip reissue columns: sales table missing');
    return;
  }
  await ensureColumn(pool, 'sales', 'reissuedFromInvoiceId', 'reissuedFromInvoiceId NVARCHAR(255)');
  await ensureColumn(pool, 'sales', 'reissueSourceReturnId', 'reissueSourceReturnId NVARCHAR(255)');
  await ensureColumn(pool, 'sales', 'notes', 'notes NVARCHAR(MAX)');
  await ensureColumn(pool, 'sales', 'customerRequestId', 'customerRequestId NVARCHAR(255)');
  await ensureColumn(pool, 'customer_requests', 'linkedSaleId', 'linkedSaleId NVARCHAR(255)');
  await ensureColumn(pool, 'customer_requests', 'preparedAt', 'preparedAt NVARCHAR(50)');
  await ensureColumn(pool, 'customer_requests', 'approvedAt', 'approvedAt NVARCHAR(50)');
  await ensureColumn(pool, 'customer_requests', 'approvedBy', 'approvedBy NVARCHAR(255)');
  await ensureColumn(pool, 'customer_requests', 'rejectionReason', 'rejectionReason NVARCHAR(MAX)');
  await ensureColumn(pool, 'customer_requests', 'preparedProducts', 'preparedProducts NVARCHAR(MAX)');
  await ensureColumn(pool, 'customer_requests', 'requestType', 'requestType NVARCHAR(50)');
  await ensureColumn(pool, 'customer_requests', 'employeeId', 'employeeId NVARCHAR(255)');
  await ensureColumn(pool, 'customer_requests', 'employeeName', 'employeeName NVARCHAR(255)');
  await ensureColumn(pool, 'sales', 'mainStockSale', 'mainStockSale INT');
  await ensureColumn(pool, 'sales', 'discount_percentage', 'discount_percentage FLOAT DEFAULT 0');
  await ensureColumn(pool, 'sales', 'discount_amount', 'discount_amount FLOAT DEFAULT 0');
  await ensureColumn(pool, 'sales', 'final_total', 'final_total FLOAT DEFAULT 0');
  await ensureColumn(pool, 'lost_items', 'status', "status NVARCHAR(50) DEFAULT 'missing'");
  await ensureColumn(pool, 'lost_items', 'employeeId', 'employeeId NVARCHAR(255)');
  await ensureColumn(pool, 'lost_items', 'employeeName', 'employeeName NVARCHAR(255)');
  await ensureColumn(pool, 'lost_items', 'costPrice', 'costPrice FLOAT DEFAULT 0');
  await ensureColumn(pool, 'lost_items', 'salePrice', 'salePrice FLOAT DEFAULT 0');
}

async function verifyReissueColumns(pool) {
  const r = await pool.request().query(`
    SELECT c.name
    FROM sys.columns c
    INNER JOIN sys.tables t ON t.object_id = c.object_id AND t.schema_id = SCHEMA_ID('dbo')
    WHERE t.name = N'sales' AND c.name IN (N'reissuedFromInvoiceId', N'reissueSourceReturnId')
    ORDER BY c.name
  `);
  const names = r.recordset.map((row) => row.name);
  console.log('sales reissue columns present:', names.join(', ') || '(none)');
  if (names.length !== 2) {
    throw new Error('Expected reissuedFromInvoiceId + reissueSourceReturnId on dbo.sales');
  }
}

async function main() {
  if (!process.argv.includes('--yes')) {
    console.error('Refusing to run without --yes (this deletes all data).');
    process.exit(1);
  }
  if (!sqlServerPoolConfig) {
    console.error('Missing SQL Server connection string (SQL_SERVER_CONNECTION_STRING or DATABASE_URL).');
    process.exit(1);
  }

  console.log('Ensuring full schema via database.js ready…');
  const { ready } = require('./database');
  await ready;

  const pool = new sql.ConnectionPool(sqlServerPoolConfig);
  await pool.connect();
  console.log('Connected.');

  if (await tableExists(pool, 'sales')) {
    await ensureSalesReissueColumns(pool);
    await verifyReissueColumns(pool);
  } else {
    console.warn('dbo.sales غير موجود — شغّل الـ API مرة لإنشاء الجداول ثم أعد تشغيل هذا السكربت.');
  }

  console.log('Clearing tables...');

  for (const table of DELETE_ORDER) {
    if (!(await tableExists(pool, table))) {
      console.log(`skip (missing): ${table}`);
      continue;
    }
    await pool.request().query(`DELETE FROM ${qtable(table)}`);
    console.log(`cleared: ${table}`);
  }

  const idTables = await pool.request().query(`
    SELECT t.name AS tableName
    FROM sys.tables t
    INNER JOIN sys.identity_columns ic ON t.object_id = ic.object_id
    WHERE t.schema_id = SCHEMA_ID('dbo') AND t.is_ms_shipped = 0
    ORDER BY t.name
  `);

  for (const row of idTables.recordset) {
    const tn = row.tableName;
    const safe = String(tn).replace(/'/g, "''");
    try {
      await pool.request().query(`DBCC CHECKIDENT ('dbo.${safe}', RESEED, 0)`);
      console.log(`reseed identity: ${tn}`);
    } catch (e) {
      console.warn(`reseed skip ${tn}:`, e.message);
    }
  }

  await pool
    .request()
    .query(`INSERT INTO ${qtable('roles')} (name, permissions) VALUES (N'admin', N'["all"]')`);
  console.log('Inserted role: admin (id=1) with permissions ["all"]');

  await pool.request().query(
    `INSERT INTO ${qtable('employees')} (name, username, password, phone, role, salary, startDate, status)
     VALUES (N'مدير النظام', N'admin', N'admin', N'', N'admin', 0, N'', N'active')`
  );
  console.log('Inserted employee: username=admin password=admin status=active');

  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM ${qtable('app_settings')} WHERE setting_key = N'session_idle_timeout_minutes')
      INSERT INTO ${qtable('app_settings')} (setting_key, setting_value) VALUES (N'session_idle_timeout_minutes', N'3');
  `);
  console.log('Seeded app_settings.session_idle_timeout_minutes');

  if (await tableExists(pool, 'sales')) {
    await ensureSalesReissueColumns(pool);
    await verifyReissueColumns(pool);
  }

  const counts = await pool.request().query(`
    SELECT (SELECT COUNT(*) FROM ${qtable('employees')}) AS employees,
           (SELECT COUNT(*) FROM ${qtable('roles')}) AS roles,
           (SELECT COUNT(*) FROM ${qtable('products')}) AS products
  `);
  console.log('Counts:', counts.recordset[0]);

  await pool.close();
  console.log('Done.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
