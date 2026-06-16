const sql = require('mssql');
const { AsyncLocalStorage } = require('node:async_hooks');
const { sqlServerPoolConfig } = require('./config');

if (!sqlServerPoolConfig) {
  console.error(
    'SQL Server connection missing. Set SQL_SERVER_CONNECTION_STRING, or SQL Server DATABASE_URL, or SQL_SERVER_WINDOWS_AUTH=true with SQL_SERVER_DATABASE.'
  );
  process.exit(1);
}

const tls = new AsyncLocalStorage();
const pool = new sql.ConnectionPool(sqlServerPoolConfig);

function isTransientSqlError(err) {
  const code = String(err?.code || err?.originalError?.code || err?.number || '');
  const msg = String(err?.message || err?.originalError?.message || '');
  return (
    code === 'ECONNRESET' ||
    code === 'ESOCKET' ||
    code === 'ETIMEOUT' ||
    code === 'ECONNCLOSED' ||
    /connection.*(lost|broken|reset|closed)|socket hang up|read ECONNRESET/i.test(msg)
  );
}

async function ensurePoolConnected() {
  if (!pool.connected) {
    await pool.connect();
  }
}

async function runWithRetry(label, fn, maxAttempts = 4) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await ensurePoolConnected();
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isTransientSqlError(err) || attempt === maxAttempts) {
        console.error(`[SQL Server init] ${label} failed:`, err.message);
        throw err;
      }
      console.warn(
        `[SQL Server init] ${label} transient error (attempt ${attempt}/${maxAttempts}): ${err.message}`
      );
      try {
        await pool.close();
      } catch {
        /* ignore */
      }
      await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
    }
  }
  throw lastErr;
}

function normalizeParams(params) {
  if (params == null) return [];
  const arr = Array.isArray(params) ? params : [params];
  return arr.map((v) => (v === undefined ? null : v));
}

function requestContextMiddleware(req, res, next) {
  tls.run({ transaction: null, queue: Promise.resolve() }, () => next());
}

function enqueue(fn) {
  const store = tls.getStore();
  if (!store) {
    Promise.resolve()
      .then(fn)
      .catch((e) => console.error('database-sqlserver: operation outside request context', e && e.message));
    return;
  }
  store.queue = store.queue.then(() => fn(), () => fn());
}

function normalizeTableName(raw) {
  return String(raw || '')
    .trim()
    .replace(/^\[|\]$/g, '')
    .replace(/^["'`]|["'`]$/g, '');
}

function rewriteTypeTokens(text) {
  return String(text)
    .replace(/\bDOUBLE\s+PRECISION\b/gi, 'FLOAT')
    .replace(/\bAUTOINCREMENT\b/gi, 'IDENTITY(1,1)')
    .replace(/\bBOOLEAN\b/gi, 'BIT')
    .replace(/\bTEXT\b/gi, 'NVARCHAR(MAX)')
    .replace(/\bINTEGER\b/gi, 'INT')
    .replace(/\bREAL\b/gi, 'FLOAT');
}

function prefixUnicodeStringLiterals(text) {
  const input = String(text || '');
  let out = '';

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch !== "'") {
      out += ch;
      continue;
    }

    let j = i + 1;
    let literal = "'";
    while (j < input.length) {
      literal += input[j];
      if (input[j] === "'") {
        if (input[j + 1] === "'") {
          literal += input[j + 1];
          j += 2;
          continue;
        }
        break;
      }
      j += 1;
    }

    const inner = literal.slice(1, -1);
    const prev = input[i - 1] || '';
    const prev2 = input[i - 2] || '';
    const alreadyUnicode = /[Nn]/.test(prev) && !/[A-Za-z0-9_]/.test(prev2);
    const hasUnicode = /[^\x00-\x7F]/.test(inner);

    if (hasUnicode && !alreadyUnicode) {
      out += `N${literal}`;
    } else {
      out += literal;
    }

    i = j;
  }

  return out;
}

function rewriteSql(rawSql) {
  let text = String(rawSql || '').trim();
  if (!text) return text;

  const pragmaMatch = text.match(/^PRAGMA\s+table_info\((.+)\)$/i);
  if (pragmaMatch) {
    const table = normalizeTableName(pragmaMatch[1]);
    return `
      SELECT c.name AS name
      FROM sys.columns c
      JOIN sys.tables t ON t.object_id = c.object_id
      WHERE t.name = '${table.replace(/'/g, "''")}'
      ORDER BY c.column_id
    `.trim();
  }

  if (/sqlite_master/i.test(text)) {
    return `
      SELECT t.name
      FROM sys.tables t
      WHERE t.is_ms_shipped = 0
      ORDER BY t.name
    `.trim();
  }

  text = text.replace(/\bADD\s+COLUMN\b/gi, 'ADD');
  text = text.replace(/\bSUBSTR\s*\(/gi, 'SUBSTRING(');
  text = text.replace(/\s\|\|\s/g, ' + ');
  text = text.replace(/CAST\(([\s\S]*?)\s+AS\s+TEXT\)/gi, 'CAST($1 AS NVARCHAR(MAX))');
  text = text.replace(/CAST\(([\s\S]*?)\s+AS\s+INTEGER\)/gi, 'CAST($1 AS INT)');
  text = text.replace(/CAST\(([\s\S]*?)\s+AS\s+REAL\)/gi, 'CAST($1 AS FLOAT)');
  text = text.replace(/\bSERIAL\b/gi, 'INT IDENTITY(1,1)');
  text = text.replace(/\bTRUE\b/gi, '1');
  text = text.replace(/\bFALSE\b/gi, '0');
  text = rewriteTypeTokens(text);
  text = prefixUnicodeStringLiterals(text);
  text = text.replace(/INTEGER\s+PRIMARY\s+KEY\s+IDENTITY\(1,1\)/gi, 'INT IDENTITY(1,1) PRIMARY KEY');
  return text;
}

function convertPlaceholders(sqlText, params) {
  const values = [];
  let i = 0;
  const text = sqlText.replace(/\?/g, () => {
    const name = `@p${i}`;
    values.push(params[i]);
    i += 1;
    return name;
  });
  return { text, values };
}

function withIdentitySelect(text) {
  const trimmed = text.trim();
  if (!/^INSERT\s+/i.test(trimmed)) return trimmed;
  if (/SCOPE_IDENTITY\s*\(/i.test(trimmed) || /\bOUTPUT\b/i.test(trimmed)) return trimmed;
  return `${trimmed.replace(/\s*;+\s*$/g, '')}; SELECT CAST(SCOPE_IDENTITY() AS INT) AS id;`;
}

function createRequest() {
  const store = tls.getStore();
  return store?.transaction ? new sql.Request(store.transaction) : pool.request();
}

function rowsChanged(result) {
  const arr = Array.isArray(result?.rowsAffected) ? result.rowsAffected.filter((n) => typeof n === 'number') : [];
  if (!arr.length) return 0;
  return Math.max(...arr);
}

function lastInsertedId(result) {
  const recordsets = Array.isArray(result?.recordsets) ? result.recordsets : [];
  for (const rs of recordsets) {
    if (Array.isArray(rs) && rs.length && rs[0] && rs[0].id != null) {
      return Number(rs[0].id);
    }
  }
  if (result?.recordset?.[0]?.id != null) return Number(result.recordset[0].id);
  return 0;
}

async function execQuery(rawSql, rawParams, { identitySelect = false } = {}) {
  const params = normalizeParams(rawParams);
  const rewritten = rewriteSql(rawSql);
  const { text, values } = convertPlaceholders(rewritten, params);
  const finalSql = identitySelect ? withIdentitySelect(text) : text;
  const request = createRequest();
  values.forEach((value, idx) => {
    request.input(`p${idx}`, value);
  });
  return request.query(finalSql);
}

async function runExec(sqlText, rawParams) {
  const store = tls.getStore();
  const trimmed = String(sqlText || '').trim().replace(/;+\s*$/g, '');
  const upper = trimmed.toUpperCase();

  if (upper === 'BEGIN TRANSACTION' || upper === 'BEGIN') {
    if (store?.transaction) throw new Error('Nested transaction is not supported');
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    if (store) store.transaction = transaction;
    return { lastID: 0, changes: 0 };
  }

  if (upper === 'COMMIT') {
    if (!store?.transaction) throw new Error('COMMIT without active transaction');
    await store.transaction.commit();
    store.transaction = null;
    return { lastID: 0, changes: 0 };
  }

  if (upper === 'ROLLBACK') {
    if (!store?.transaction) return { lastID: 0, changes: 0 };
    await store.transaction.rollback();
    store.transaction = null;
    return { lastID: 0, changes: 0 };
  }

  const result = await execQuery(sqlText, rawParams, { identitySelect: /^INSERT\s+/i.test(trimmed) });
  return {
    lastID: lastInsertedId(result),
    changes: rowsChanged(result),
  };
}

function makeDb() {
  const db = {
    dialect: 'sqlserver',

    serialize(fn) {
      if (fn) fn();
    },

    run(sqlText, params, callback) {
      if (typeof params === 'function') {
        callback = params;
        params = [];
      }
      if (!callback) callback = () => {};
      const cb = callback;

      enqueue(() =>
        new Promise((resolve) => {
          runExec(sqlText, params)
            .then((ctx) => {
              cb.call({ lastID: ctx.lastID, changes: ctx.changes }, null);
              resolve();
            })
            .catch((err) => {
              cb.call({ lastID: 0, changes: 0 }, err);
              resolve();
            });
        })
      );
    },

    get(sqlText, params, callback) {
      if (typeof params === 'function') {
        callback = params;
        params = [];
      }
      enqueue(() =>
        new Promise((resolve) => {
          execQuery(sqlText, params)
            .then((result) => {
              const row = Array.isArray(result?.recordset) ? result.recordset[0] : undefined;
              if (callback) callback(null, row);
              resolve();
            })
            .catch((err) => {
              if (callback) callback(err);
              resolve();
            });
        })
      );
    },

    all(sqlText, params, callback) {
      if (typeof params === 'function') {
        callback = params;
        params = [];
      }
      enqueue(() =>
        new Promise((resolve) => {
          execQuery(sqlText, params)
            .then((result) => {
              if (callback) callback(null, result.recordset || []);
              resolve();
            })
            .catch((err) => {
              if (callback) callback(err);
              resolve();
            });
        })
      );
    },

    async sql(q) {
      const result = await execQuery(q, []);
      return result.recordset || [];
    },

    prepare(sqlText) {
      let queue = Promise.resolve();
      let failed = null;
      return {
        run(params, callback) {
          queue = queue.then(
            () =>
              new Promise((resolve) => {
                db.run(sqlText, params, function (err) {
                  if (err && !failed) failed = err;
                  if (typeof callback === 'function') callback.call(this, err);
                  resolve();
                });
              })
          );
          return this;
        },
        finalize(callback) {
          queue.then(() => callback && callback(failed)).catch((err) => callback && callback(err));
        },
      };
    },

    close(callback) {
      pool.close().then(() => callback && callback(null)).catch((err) => callback && callback(err));
    },
  };

  return db;
}

const db = makeDb();

const TABLE_DEFINITIONS = [
  `IF OBJECT_ID('dbo.categories', 'U') IS NULL
   CREATE TABLE categories (
     id INT IDENTITY(1,1) PRIMARY KEY,
     name NVARCHAR(255) NOT NULL UNIQUE
   );`,
  `IF OBJECT_ID('dbo.expense_categories', 'U') IS NULL
   CREATE TABLE expense_categories (
     id INT IDENTITY(1,1) PRIMARY KEY,
     nameAr NVARCHAR(255) NOT NULL,
     nameEn NVARCHAR(255)
   );`,
  `IF OBJECT_ID('dbo.roles', 'U') IS NULL
   CREATE TABLE roles (
     id INT IDENTITY(1,1) PRIMARY KEY,
     name NVARCHAR(255) NOT NULL UNIQUE,
     permissions NVARCHAR(MAX)
   );`,
  `IF OBJECT_ID('dbo.products', 'U') IS NULL
   CREATE TABLE products (
      id INT IDENTITY(1,1) PRIMARY KEY,
      name NVARCHAR(255) NOT NULL,
      category NVARCHAR(255),
      price FLOAT,
      discount FLOAT DEFAULT 0,
      priceVip FLOAT,
      priceMid FLOAT,
      priceLow FLOAT,
      minSellPrice FLOAT,
      cost FLOAT,
      stock INT,
      minStock INT,
      image NVARCHAR(MAX),
      barcode NVARCHAR(255),
      versions NVARCHAR(MAX),
      createdAt NVARCHAR(50),
      updatedAt NVARCHAR(50)
    );`,
  `IF OBJECT_ID('dbo.employees', 'U') IS NULL
   CREATE TABLE employees (
     id INT IDENTITY(1,1) PRIMARY KEY,
     name NVARCHAR(255) NOT NULL,
     username NVARCHAR(255) UNIQUE,
     password NVARCHAR(255),
     phone NVARCHAR(50),
     role NVARCHAR(255),
     salary FLOAT,
     startDate NVARCHAR(50),
     status NVARCHAR(50)
   );`,
  `IF OBJECT_ID('dbo.employee_warehouses', 'U') IS NULL
   CREATE TABLE employee_warehouses (
     id INT IDENTITY(1,1) PRIMARY KEY,
     employeeId NVARCHAR(255) NOT NULL,
     productId NVARCHAR(255) NOT NULL,
     quantity INT NOT NULL DEFAULT 0,
     cost FLOAT,
     priceVip FLOAT,
     priceMid FLOAT,
     priceLow FLOAT
   );`,
  `IF OBJECT_ID('dbo.product_stock_additions', 'U') IS NULL
   CREATE TABLE product_stock_additions (
     id INT IDENTITY(1,1) PRIMARY KEY,
     productId NVARCHAR(255) NOT NULL,
     quantityAdded INT NOT NULL,
     unitCost FLOAT NOT NULL,
     totalCost FLOAT NOT NULL,
     date NVARCHAR(50) NOT NULL,
     employeeId NVARCHAR(255),
     employeeName NVARCHAR(255),
     notes NVARCHAR(MAX)
   );`,
  `IF OBJECT_ID('dbo.sales', 'U') IS NULL
   CREATE TABLE sales (
     id INT IDENTITY(1,1) PRIMARY KEY,
     total FLOAT,
     discount FLOAT,
     paymentMethod NVARCHAR(50),
     paidAmount FLOAT DEFAULT 0,
     remainingAmount FLOAT DEFAULT 0,
     status NVARCHAR(50),
     employeeId NVARCHAR(255),
     employeeName NVARCHAR(255),
     customerId NVARCHAR(255),
     customerName NVARCHAR(255),
     createdAt NVARCHAR(50),
     dueDate NVARCHAR(50),
     lastPaymentDate NVARCHAR(50)
   );`,
  `IF OBJECT_ID('dbo.sale_items', 'U') IS NULL
   CREATE TABLE sale_items (
     id INT IDENTITY(1,1) PRIMARY KEY,
     saleId INT,
     productId NVARCHAR(255),
     productName NVARCHAR(255),
     quantity INT,
     price FLOAT,
     cost FLOAT
   );`,
  `IF OBJECT_ID('dbo.sale_payments', 'U') IS NULL
   CREATE TABLE sale_payments (
     id INT IDENTITY(1,1) PRIMARY KEY,
     saleId INT NOT NULL,
     amount FLOAT NOT NULL,
     date NVARCHAR(50) NOT NULL,
     employeeId NVARCHAR(255),
     employeeName NVARCHAR(255),
     dueAfterPayment NVARCHAR(50)
   );`,
  `IF OBJECT_ID('dbo.expenses', 'U') IS NULL
   CREATE TABLE expenses (
     id INT IDENTITY(1,1) PRIMARY KEY,
     description NVARCHAR(255),
     amount FLOAT,
     category NVARCHAR(255),
     date NVARCHAR(50),
     employeeId NVARCHAR(255),
     employeeName NVARCHAR(255),
     notes NVARCHAR(MAX)
   );`,
  `IF OBJECT_ID('dbo.cash', 'U') IS NULL
   CREATE TABLE cash (
     id INT IDENTITY(1,1) PRIMARY KEY,
     type NVARCHAR(50),
     amount FLOAT,
     description NVARCHAR(255),
     category NVARCHAR(255),
     date NVARCHAR(50),
     createdAt NVARCHAR(50),
     employeeId NVARCHAR(255),
     employeeName NVARCHAR(255)
   );`,
  `IF OBJECT_ID('dbo.transfers', 'U') IS NULL
   CREATE TABLE transfers (
     id INT IDENTITY(1,1) PRIMARY KEY,
     fromEmployeeId NVARCHAR(255),
     fromEmployeeName NVARCHAR(255),
     toEmployeeId NVARCHAR(255),
     toEmployeeName NVARCHAR(255),
     date NVARCHAR(50),
     status NVARCHAR(50)
   );`,
  `IF OBJECT_ID('dbo.transfer_items', 'U') IS NULL
   CREATE TABLE transfer_items (
     id INT IDENTITY(1,1) PRIMARY KEY,
     transferId INT,
     productId NVARCHAR(255),
     name NVARCHAR(255),
     quantity INT,
     availableStock INT
   );`,
  `IF OBJECT_ID('dbo.withdrawals', 'U') IS NULL
   CREATE TABLE withdrawals (
     id INT IDENTITY(1,1) PRIMARY KEY,
     employeeId NVARCHAR(255),
     employeeName NVARCHAR(255),
     employeeRole NVARCHAR(255),
     date NVARCHAR(50),
     status NVARCHAR(50),
     totalValue FLOAT,
     soldValue FLOAT,
     createdAt NVARCHAR(50)
   );`,
  `IF OBJECT_ID('dbo.withdrawal_items', 'U') IS NULL
   CREATE TABLE withdrawal_items (
     id INT IDENTITY(1,1) PRIMARY KEY,
     withdrawalId INT,
     productId NVARCHAR(255),
     name NVARCHAR(255),
     quantity INT,
     price FLOAT,
     minSellPrice FLOAT
   );`,
  `IF OBJECT_ID('dbo.returns', 'U') IS NULL
   CREATE TABLE returns (
      id INT IDENTITY(1,1) PRIMARY KEY,
      returnType NVARCHAR(50),
      reason NVARCHAR(255),
      damage_reason NVARCHAR(MAX),
      employeeId NVARCHAR(255),
      employeeName NVARCHAR(255),
      customerId NVARCHAR(255),
      customerName NVARCHAR(255),
      date NVARCHAR(50),
      status NVARCHAR(50),
      adminAction NVARCHAR(255)
    );
    IF OBJECT_ID('dbo.lost_items', 'U') IS NULL
    CREATE TABLE lost_items (
      id INT IDENTITY(1,1) PRIMARY KEY,
      productId NVARCHAR(255) NOT NULL,
      productName NVARCHAR(255),
      quantity INT NOT NULL DEFAULT 1,
      dateLost NVARCHAR(50),
      notes NVARCHAR(MAX),
      createdBy NVARCHAR(255),
      createdAt NVARCHAR(50)
    );`,
  `IF OBJECT_ID('dbo.return_items', 'U') IS NULL
   CREATE TABLE return_items (
     id INT IDENTITY(1,1) PRIMARY KEY,
     returnId INT,
     productId NVARCHAR(255),
     productName NVARCHAR(255),
     quantity INT,
     availableStock INT,
     invoiceId NVARCHAR(255),
     saleDate NVARCHAR(50),
     soldQuantity INT
   );`,
  `IF OBJECT_ID('dbo.external_purchases', 'U') IS NULL
   CREATE TABLE external_purchases (
     id INT IDENTITY(1,1) PRIMARY KEY,
     productName NVARCHAR(255),
     quantity INT,
     totalCost FLOAT,
     supplier NVARCHAR(255),
     invoiceNumber NVARCHAR(255),
     date NVARCHAR(50),
     notes NVARCHAR(MAX),
     status NVARCHAR(50),
     employeeId NVARCHAR(255),
     employeeName NVARCHAR(255),
     priceMin FLOAT,
     priceVip FLOAT,
     priceMid FLOAT,
     priceLow FLOAT,
     invoiceImage NVARCHAR(MAX)
   );`,
  `IF OBJECT_ID('dbo.customer_requests', 'U') IS NULL
   CREATE TABLE customer_requests (
     id INT IDENTITY(1,1) PRIMARY KEY,
     customerName NVARCHAR(255),
     customerPhone NVARCHAR(50),
     productDescription NVARCHAR(MAX),
     quantity INT,
     notes NVARCHAR(MAX),
     date NVARCHAR(50),
     status NVARCHAR(50),
     requestedBy NVARCHAR(255),
     images NVARCHAR(MAX)
   );`,
  `IF OBJECT_ID('dbo.notifications', 'U') IS NULL
   CREATE TABLE notifications (
     id INT IDENTITY(1,1) PRIMARY KEY,
     type NVARCHAR(50),
     titleAr NVARCHAR(255),
     titleEn NVARCHAR(255),
     messageAr NVARCHAR(MAX),
     messageEn NVARCHAR(MAX),
     date NVARCHAR(50),
     isRead INT DEFAULT 0,
     priority NVARCHAR(50),
     relatedId NVARCHAR(255),
     employeeId NVARCHAR(255)
   );`,
  `IF OBJECT_ID('dbo.suppliers', 'U') IS NULL
   CREATE TABLE suppliers (
     id INT IDENTITY(1,1) PRIMARY KEY,
     name NVARCHAR(255) NOT NULL,
     phone NVARCHAR(50),
     email NVARCHAR(255),
     address NVARCHAR(255),
     notes NVARCHAR(MAX),
     createdAt NVARCHAR(50)
   );`,
  `IF OBJECT_ID('dbo.customers', 'U') IS NULL
   CREATE TABLE customers (
     id INT IDENTITY(1,1) PRIMARY KEY,
     name NVARCHAR(255) NOT NULL,
     phone NVARCHAR(50),
     email NVARCHAR(255),
     address NVARCHAR(255),
     notes NVARCHAR(MAX),
     totalPurchases FLOAT DEFAULT 0,
     lastPurchaseDate NVARCHAR(50)
   );`,
  `IF OBJECT_ID('dbo.app_settings', 'U') IS NULL
   CREATE TABLE app_settings (
     setting_key NVARCHAR(128) NOT NULL PRIMARY KEY,
     setting_value NVARCHAR(MAX) NOT NULL
   );`,
  `IF OBJECT_ID('dbo.damage_records', 'U') IS NULL
   CREATE TABLE damage_records (
     id INT IDENTITY(1,1) PRIMARY KEY,
     productId NVARCHAR(255) NOT NULL,
     productName NVARCHAR(255),
     quantity INT NOT NULL,
     unitPrice FLOAT NOT NULL DEFAULT 0,
     total FLOAT NOT NULL DEFAULT 0,
     reason NVARCHAR(255),
     sourceType NVARCHAR(50) NOT NULL,
     sourceId NVARCHAR(255),
     createdBy NVARCHAR(255),
     createdAt NVARCHAR(50) NOT NULL,
     notes NVARCHAR(MAX)
   );`,
  `IF OBJECT_ID('dbo.stock_movements', 'U') IS NULL
   CREATE TABLE stock_movements (
     id INT IDENTITY(1,1) PRIMARY KEY,
     productId NVARCHAR(255) NOT NULL,
     productName NVARCHAR(255),
     movementType NVARCHAR(50) NOT NULL,
     quantity INT NOT NULL,
     referenceType NVARCHAR(50),
     referenceId NVARCHAR(255),
     employeeId NVARCHAR(255),
     employeeName NVARCHAR(255),
     notes NVARCHAR(MAX),
     createdAt NVARCHAR(50) NOT NULL
   );`,
];

async function ensureColumn(table, columnName, definition) {
  await runWithRetry(`ensureColumn ${table}.${columnName}`, async () => {
    // Guard: if the table doesn't exist yet (e.g. concurrent rebuild / partial init),
    // skip instead of crashing the whole boot. A healthy run will create it first.
    const tReq = pool.request();
    tReq.input('table', table);
    const tableExists = await tReq.query(
      `SELECT 1 AS ok FROM sys.tables WHERE name = @table AND schema_id = SCHEMA_ID('dbo')`
    );
    if (!tableExists.recordset.length) {
      console.warn(`[SQL Server] ensureColumn skip: table dbo.${table} not found yet (${columnName})`);
      return;
    }
    const request = pool.request();
    request.input('table', table);
    request.input('column', columnName);
    const exists = await request.query(`
      SELECT 1 AS ok
      FROM sys.columns c
      JOIN sys.tables t ON t.object_id = c.object_id
      WHERE t.name = @table AND c.name = @column
    `);
    if (exists.recordset.length) return;
    await pool.request().query(`ALTER TABLE dbo.${table} ADD ${definition}`);
  });
}

async function ensureUniqueIndex(name, table, columns) {
  await runWithRetry(`ensureUniqueIndex ${name}`, async () => {
    const request = pool.request();
    request.input('indexName', name);
    const exists = await request.query(`SELECT 1 AS ok FROM sys.indexes WHERE name = @indexName`);
    if (exists.recordset.length) return;

    const dupCheck = await pool.request().query(`
      SELECT TOP 1 1 AS hasDup
      FROM ${table}
      GROUP BY ${columns}
      HAVING COUNT(*) > 1
    `);
    if (dupCheck.recordset.length) {
      console.warn(`[SQL Server] Skip unique index ${name}: duplicate rows in ${table}`);
      return;
    }
    await pool.request().query(`CREATE UNIQUE INDEX ${name} ON ${table} (${columns})`);
  });
}

async function ensureIndex(name, table, columns) {
  await runWithRetry(`ensureIndex ${name}`, async () => {
    const request = pool.request();
    request.input('indexName', name);
    const exists = await request.query(`SELECT 1 AS ok FROM sys.indexes WHERE name = @indexName`);
    if (exists.recordset.length) return;
    await pool.request().query(`CREATE INDEX ${name} ON ${table} (${columns})`);
  });
}

const ready = (async () => {
  await runWithRetry('pool.connect', async () => {
    await pool.connect();
  });
  console.log('Connected to SQL Server.');

  for (const statement of TABLE_DEFINITIONS) {
    await runWithRetry('table definition', async () => {
      await pool.request().query(statement);
    });
  }

  await ensureColumn('products', 'price', 'price FLOAT');
  await ensureColumn('products', 'discount', 'discount FLOAT DEFAULT 0');
  await ensureColumn('returns', 'damage_reason', 'damage_reason NVARCHAR(MAX)');
  await ensureColumn('external_purchases', 'employeeId', 'employeeId NVARCHAR(255)');
  await ensureColumn('external_purchases', 'employeeName', 'employeeName NVARCHAR(255)');
  await ensureColumn('external_purchases', 'priceMin', 'priceMin FLOAT');
  await ensureColumn('external_purchases', 'priceVip', 'priceVip FLOAT');
  await ensureColumn('external_purchases', 'priceMid', 'priceMid FLOAT');
  await ensureColumn('external_purchases', 'priceLow', 'priceLow FLOAT');
  await ensureColumn('external_purchases', 'invoiceImage', 'invoiceImage NVARCHAR(MAX)');
  await ensureColumn('customer_requests', 'images', 'images NVARCHAR(MAX)');
  await ensureColumn('customer_requests', 'employeeId', 'employeeId NVARCHAR(255)');
  await ensureColumn('customer_requests', 'employeeName', 'employeeName NVARCHAR(255)');
  await ensureColumn('withdrawals', 'createdAt', 'createdAt NVARCHAR(50)');
  await ensureColumn('cash', 'employeeId', 'employeeId NVARCHAR(255)');
  await ensureColumn('cash', 'employeeName', 'employeeName NVARCHAR(255)');
  await ensureColumn('notifications', 'employeeId', 'employeeId NVARCHAR(255)');
  await ensureColumn('sales', 'createdAt', 'createdAt NVARCHAR(50)');
  await ensureColumn('sales', 'dueDate', 'dueDate NVARCHAR(50)');
  await ensureColumn('sales', 'lastPaymentDate', 'lastPaymentDate NVARCHAR(50)');
  await ensureColumn('sales', 'reissuedFromInvoiceId', 'reissuedFromInvoiceId NVARCHAR(255)');
  await ensureColumn('sales', 'reissueSourceReturnId', 'reissueSourceReturnId NVARCHAR(255)');
  await ensureColumn('sale_payments', 'dueAfterPayment', 'dueAfterPayment NVARCHAR(50)');
  await ensureColumn('sale_payments', 'payMethod', 'payMethod NVARCHAR(50)');
  await ensureColumn('sales', 'mainStockSale', 'mainStockSale INT');
  await ensureColumn('sales', 'discount_percentage', 'discount_percentage FLOAT DEFAULT 0');
  await ensureColumn('sales', 'discount_amount', 'discount_amount FLOAT DEFAULT 0');
  await ensureColumn('sales', 'final_total', 'final_total FLOAT DEFAULT 0');
  await ensureColumn('sales', 'notes', 'notes NVARCHAR(MAX)');
  await ensureColumn('sales', 'customerRequestId', 'customerRequestId NVARCHAR(255)');
  await ensureColumn('customer_requests', 'linkedSaleId', 'linkedSaleId NVARCHAR(255)');
  await ensureColumn('customer_requests', 'preparedAt', 'preparedAt NVARCHAR(50)');
  await ensureColumn('customer_requests', 'approvedAt', 'approvedAt NVARCHAR(50)');
  await ensureColumn('customer_requests', 'approvedBy', 'approvedBy NVARCHAR(255)');
  await ensureColumn('customer_requests', 'rejectionReason', 'rejectionReason NVARCHAR(MAX)');
  await ensureColumn('customer_requests', 'preparedProducts', 'preparedProducts NVARCHAR(MAX)');
  await ensureColumn('customer_requests', 'requestType', 'requestType NVARCHAR(50)');
  await ensureColumn('customers', 'totalPurchases', 'totalPurchases FLOAT DEFAULT 0');
  await ensureColumn('customers', 'lastPurchaseDate', 'lastPurchaseDate NVARCHAR(50)');
  await ensureColumn('customers', 'shopName', 'shopName NVARCHAR(255)');
  await ensureColumn('customers', 'employeeId', 'employeeId NVARCHAR(255)');
  await ensureColumn('customers', 'employeeName', 'employeeName NVARCHAR(255)');

  await ensureColumn('lost_items', 'status', 'status NVARCHAR(50) DEFAULT \'missing\'');
  await ensureColumn('lost_items', 'employeeId', 'employeeId NVARCHAR(255)');
  await ensureColumn('lost_items', 'employeeName', 'employeeName NVARCHAR(255)');
  await ensureColumn('lost_items', 'costPrice', 'costPrice FLOAT DEFAULT 0');
  await ensureColumn('lost_items', 'salePrice', 'salePrice FLOAT DEFAULT 0');
  await runWithRetry('lost_items status backfill', async () => {
    await pool.request().query(
      "IF OBJECT_ID('dbo.lost_items', 'U') IS NOT NULL UPDATE dbo.lost_items SET status = 'missing' WHERE status IS NULL"
    );
  });

  await ensureUniqueIndex('ux_employee_warehouses_employee_product', 'employee_warehouses', 'employeeId, productId');
  await ensureIndex('idx_sale_items_sale', 'sale_items', 'saleId');
  await ensureIndex('idx_sale_items_sale_product', 'sale_items', 'saleId, productId');
  await ensureIndex('idx_sale_payments_sale_date', 'sale_payments', 'saleId, date, id');
  await ensureIndex('idx_sales_employee_created', 'sales', 'employeeId, createdAt');
  await ensureIndex('idx_sales_created', 'sales', 'createdAt');
  await ensureIndex('idx_employee_warehouses_employee', 'employee_warehouses', 'employeeId');
  await ensureIndex('idx_withdrawal_items_withdrawal', 'withdrawal_items', 'withdrawalId');
  await ensureIndex('idx_transfer_items_transfer', 'transfer_items', 'transferId');
  await ensureIndex('idx_return_items_return', 'return_items', 'returnId');
  await ensureIndex('idx_damage_records_created', 'damage_records', 'createdAt');
  await ensureIndex('idx_damage_records_product', 'damage_records', 'productId');
  await ensureIndex('idx_stock_movements_product_created', 'stock_movements', 'productId, createdAt');
  await ensureIndex('idx_expenses_date_id', 'expenses', 'date, id');
  await ensureIndex('idx_notifications_employee_date', 'notifications', 'employeeId, date');
  await ensureIndex('idx_notifications_type_related_employee', 'notifications', 'type, relatedId, employeeId');

  await runWithRetry('seed roles/employees', async () => {
    const roleRes = await pool.request().query("SELECT TOP 1 id FROM roles WHERE name = 'admin'");
    if (roleRes.recordset.length === 0) {
      await pool.request().query("INSERT INTO roles (name, permissions) VALUES ('admin', '[\"all\"]')");
      console.log('Admin role seeded');
    } else {
      const adminPermsRes = await pool.request().query("SELECT permissions FROM roles WHERE name = 'admin'");
      let adminPerms = [];
      try {
        adminPerms = JSON.parse(adminPermsRes.recordset[0]?.permissions || '[]');
      } catch {
        adminPerms = [];
      }
      if (!Array.isArray(adminPerms) || (!adminPerms.includes('all') && adminPerms.length === 0)) {
        await pool.request().query("UPDATE roles SET permissions = '[\"all\"]' WHERE name = 'admin'");
      }
    }

    const employeeRoleRes = await pool.request().query("SELECT permissions FROM roles WHERE name = 'employee'");
    if (employeeRoleRes.recordset.length > 0) {
      let perms = [];
      try {
        perms = JSON.parse(employeeRoleRes.recordset[0].permissions || '[]');
      } catch {
        perms = [];
      }
      if (!Array.isArray(perms)) perms = [];
      const required = [
        'view_dashboard',
        'view_customers',
        'create_customers',
        'view_external_purchase',
        'create_external_purchase',
        'create_returns',
        'view_lost_items',
        'create_lost_items',
        'view_damage_warehouse',
        'manage_damage_warehouse',
        'view_employee_warehouses',
      ];
      let changed = false;
      required.forEach((p) => {
        if (!perms.includes(p)) {
          perms.push(p);
          changed = true;
        }
      });
      if (changed) {
        const req = pool.request();
        req.input('perms', JSON.stringify(perms));
        await req.query("UPDATE roles SET permissions = @perms WHERE name = 'employee'");
      }
    }

    const employeeRes = await pool.request().query("SELECT TOP 1 id FROM employees WHERE username = 'admin'");
    if (employeeRes.recordset.length === 0) {
      const req = pool.request();
      req.input('name', 'مدير النظام');
      req.input('username', 'admin');
      req.input('password', 'admin');
      req.input('phone', '');
      req.input('role', 'admin');
      await req.query(
        "INSERT INTO employees (name, username, password, phone, role, salary, startDate, status) VALUES (@name, @username, @password, @phone, @role, 0, '', 'active')"
      );
      console.log('Admin employee seeded');
    }

    try {
      await pool.request().query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.app_settings WHERE setting_key = N'session_idle_timeout_minutes')
          INSERT INTO dbo.app_settings (setting_key, setting_value) VALUES (N'session_idle_timeout_minutes', N'3');
      `);
    } catch (e) {
      console.warn('[SQL Server] app_settings seed:', e.message);
    }
  });

  console.log('=== SQL Server schema ready ===');
})();

module.exports = {
  db,
  pool,
  requestContextMiddleware,
  ready,
};
