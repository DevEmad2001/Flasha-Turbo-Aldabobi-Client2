require('./postgres-env');
const { Pool } = require('pg');
const { AsyncLocalStorage } = require('node:async_hooks');
const { sqlServerPoolConfig } = require('./config');

const tls = new AsyncLocalStorage();

function normalizeDatabaseUrl(url) {
  if (!url) return url;
  try {
    const u = new URL(url);
    u.searchParams.delete('channel_binding');
    return u.toString();
  } catch {
    return String(url)
      .replace(/[&?]channel_binding=[^&]*/gi, '')
      .replace(/\?&/, '?')
      .replace(/\?$/, '');
  }
}

const pool = new Pool({
  connectionString: normalizeDatabaseUrl(process.env.DATABASE_URL),
  ssl: process.env.DATABASE_URL && /localhost|127\.0\.0\.1/i.test(process.env.DATABASE_URL)
    ? false
    : { rejectUnauthorized: false },
});

function normalizeParams(params) {
  if (params == null) return [];
  const arr = Array.isArray(params) ? params : [params];
  // node-pg rejects undefined binds; SQLite treated them more loosely
  return arr.map((v) => (v === undefined ? null : v));
}

function convertPlaceholders(sql, params) {
  const values = [];
  let i = 0;
  const text = sql.replace(/\?/g, () => {
    i += 1;
    values.push(params[i - 1]);
    return `$${i}`;
  });
  return { text, values };
}

function requestContextMiddleware(req, res, next) {
  tls.run({ client: null, queue: Promise.resolve() }, () => next());
}

function enqueue(fn) {
  const store = tls.getStore();
  if (!store) {
    Promise.resolve()
      .then(fn)
      .catch((e) => console.error('database-pg: operation outside request context', e && e.message));
    return;
  }
  store.queue = store.queue.then(
    () => fn(),
    () => fn()
  );
}

function runExec(sql, rawParams, callback) {
  const store = tls.getStore();
  const params = normalizeParams(rawParams);
  const trimmed = sql.trim().replace(/;+\s*$/g, '');
  const upper = trimmed.toUpperCase();

  if (upper === 'BEGIN TRANSACTION' || upper === 'BEGIN') {
    if (store?.client) {
      return callback(new Error('Nested transaction is not supported'));
    }
    return pool.connect((err, client) => {
      if (err) return callback(err);
      store.client = client;
      client.query('BEGIN', (e) => callback(e));
    });
  }

  if (upper === 'COMMIT') {
    const client = store?.client;
    if (!client) return callback(new Error('COMMIT without active transaction'));
    return client.query('COMMIT', (e) => {
      client.release();
      store.client = null;
      callback(e);
    });
  }

  if (upper === 'ROLLBACK') {
    const client = store?.client;
    if (!client) return callback(null);
    return client.query('ROLLBACK', (e) => {
      client.release();
      store.client = null;
      callback(e);
    });
  }

  const executor = store?.client || pool;
  const { text, values } = convertPlaceholders(sql, params);
  let finalSql = text;
  const t = text.trim();
  const isMultiInsert = /^INSERT\s+/i.test(t) && /\)\s*,\s*\(/i.test(text);
  if (/^INSERT\s+/i.test(t) && !/\bRETURNING\b/i.test(t) && !isMultiInsert) {
    finalSql = `${text.replace(/\s*;?\s*$/g, '')} RETURNING id`;
  }

  return executor.query(finalSql, values, (err, result) => {
    if (err) return callback(err);
    let lastID = 0;
    let changes = result.rowCount != null ? result.rowCount : 0;
    if (result.rows && result.rows.length > 0 && result.rows[0].id != null) {
      const id = result.rows[0].id;
      lastID = typeof id === 'bigint' ? Number(id) : id;
      changes = result.rowCount != null ? result.rowCount : 1;
    }
    callback(null, { lastID, changes });
  });
}

function makeDb() {
  const db = {
    serialize(fn) {
      if (fn) fn();
    },

    run(sql, params, callback) {
      if (typeof params === 'function') {
        callback = params;
        params = [];
      }
      if (!callback) callback = () => {};
      const cb = callback;

      enqueue(() =>
        new Promise((resolve) => {
          runExec(sql, params, (err, ctx) => {
            if (err) cb.call({ lastID: 0, changes: 0 }, err);
            else cb.call({ lastID: ctx.lastID, changes: ctx.changes }, null);
            resolve();
          });
        })
      );
    },

    get(sql, params, callback) {
      if (typeof params === 'function') {
        callback = params;
        params = [];
      }
      const p = normalizeParams(params);
      enqueue(() =>
        new Promise((resolve) => {
          const { text, values } = convertPlaceholders(sql, p);
          const executor = tls.getStore()?.client || pool;
          executor.query(text, values, (err, result) => {
            if (callback) callback(err, err ? undefined : result.rows[0]);
            resolve();
          });
        })
      );
    },

    all(sql, params, callback) {
      if (typeof params === 'function') {
        callback = params;
        params = [];
      }
      const p = normalizeParams(params);
      enqueue(() =>
        new Promise((resolve) => {
          const { text, values } = convertPlaceholders(sql, p);
          const executor = tls.getStore()?.client || pool;
          executor.query(text, values, (err, result) => {
            if (callback) callback(err, err ? undefined : result.rows);
            resolve();
          });
        })
      );
    },

    async sql(q) {
      const { text, values } = convertPlaceholders(q, []);
      const result = await pool.query(text, values);
      return result.rows;
    },
  };

  return db;
}

const db = makeDb();

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
  )`,
  `CREATE TABLE IF NOT EXISTS expense_categories (
    id SERIAL PRIMARY KEY,
    nameAr TEXT NOT NULL,
    nameEn TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS roles (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    permissions TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT,
    price DOUBLE PRECISION,
    discount DOUBLE PRECISION DEFAULT 0,
    priceVip DOUBLE PRECISION,
    priceMid DOUBLE PRECISION,
    priceLow DOUBLE PRECISION,
    minSellPrice DOUBLE PRECISION,
    cost DOUBLE PRECISION,
    stock INTEGER,
    minStock INTEGER,
    image TEXT,
    barcode TEXT,
    versions TEXT,
    createdAt TEXT,
    updatedAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS employees (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    username TEXT UNIQUE,
    password TEXT,
    phone TEXT,
    role TEXT,
    salary DOUBLE PRECISION,
    startDate TEXT,
    status TEXT
  )`,
  // NOTE: productId is TEXT (and there is no FK to products) because external
  // purchase lots are tracked here as `ext:<external_purchase_id>` rows that
  // have no corresponding row in `products`. Joins use CAST(...) on both sides.
  `CREATE TABLE IF NOT EXISTS employee_warehouses (
    id SERIAL PRIMARY KEY,
    employeeId INTEGER NOT NULL,
    productId TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0,
    cost DOUBLE PRECISION,
    priceVip DOUBLE PRECISION,
    priceMid DOUBLE PRECISION,
    priceLow DOUBLE PRECISION,
    UNIQUE (employeeId, productId),
    FOREIGN KEY (employeeId) REFERENCES employees(id)
  )`,
  `CREATE TABLE IF NOT EXISTS product_stock_additions (
    id SERIAL PRIMARY KEY,
    productId INTEGER NOT NULL,
    quantityAdded INTEGER NOT NULL,
    unitCost DOUBLE PRECISION NOT NULL,
    totalCost DOUBLE PRECISION NOT NULL,
    date TEXT NOT NULL,
    employeeId TEXT,
    employeeName TEXT,
    notes TEXT,
    FOREIGN KEY (productId) REFERENCES products(id)
  )`,
  `CREATE TABLE IF NOT EXISTS sales (
    id SERIAL PRIMARY KEY,
    total DOUBLE PRECISION,
    discount DOUBLE PRECISION,
    paymentMethod TEXT,
    paidAmount DOUBLE PRECISION DEFAULT 0,
    remainingAmount DOUBLE PRECISION DEFAULT 0,
    status TEXT,
    employeeId TEXT,
    employeeName TEXT,
    customerId TEXT,
    customerName TEXT,
    createdAt TEXT,
    dueDate TEXT,
    lastPaymentDate TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS sale_items (
    id SERIAL PRIMARY KEY,
    saleId INTEGER,
    productId TEXT,
    productName TEXT,
    quantity INTEGER,
    price DOUBLE PRECISION,
    cost DOUBLE PRECISION,
    FOREIGN KEY(saleId) REFERENCES sales(id)
  )`,
  `CREATE TABLE IF NOT EXISTS sale_payments (
    id SERIAL PRIMARY KEY,
    saleId INTEGER NOT NULL,
    amount DOUBLE PRECISION NOT NULL,
    date TEXT NOT NULL,
    employeeId TEXT,
    employeeName TEXT,
    FOREIGN KEY(saleId) REFERENCES sales(id)
  )`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id SERIAL PRIMARY KEY,
    description TEXT,
    amount DOUBLE PRECISION,
    category TEXT,
    date TEXT,
    employeeId TEXT,
    employeeName TEXT,
    notes TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS cash (
    id SERIAL PRIMARY KEY,
    type TEXT,
    amount DOUBLE PRECISION,
    description TEXT,
    category TEXT,
    date TEXT,
    createdAt TEXT,
    employeeId TEXT,
    employeeName TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS transfers (
    id SERIAL PRIMARY KEY,
    fromEmployeeId TEXT,
    fromEmployeeName TEXT,
    toEmployeeId TEXT,
    toEmployeeName TEXT,
    date TEXT,
    status TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS transfer_items (
    id SERIAL PRIMARY KEY,
    transferId INTEGER,
    productId TEXT,
    name TEXT,
    quantity INTEGER,
    availableStock INTEGER,
    FOREIGN KEY(transferId) REFERENCES transfers(id)
  )`,
  `CREATE TABLE IF NOT EXISTS withdrawals (
    id SERIAL PRIMARY KEY,
    employeeId TEXT,
    employeeName TEXT,
    employeeRole TEXT,
    date TEXT,
    status TEXT,
    totalValue DOUBLE PRECISION,
    soldValue DOUBLE PRECISION,
    createdAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS withdrawal_items (
    id SERIAL PRIMARY KEY,
    withdrawalId INTEGER,
    productId TEXT,
    name TEXT,
    quantity INTEGER,
    price DOUBLE PRECISION,
    minSellPrice DOUBLE PRECISION,
    FOREIGN KEY(withdrawalId) REFERENCES withdrawals(id)
  )`,
  `CREATE TABLE IF NOT EXISTS returns (
    id SERIAL PRIMARY KEY,
    returnType TEXT,
    reason TEXT,
    damage_reason TEXT,
    employeeId TEXT,
    employeeName TEXT,
    customerId TEXT,
    customerName TEXT,
    date TEXT,
    status TEXT,
    adminAction TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS lost_items (
    id SERIAL PRIMARY KEY,
    productId TEXT NOT NULL,
    productName TEXT,
    quantity INTEGER NOT NULL DEFAULT 1,
    dateLost TEXT,
    notes TEXT,
    createdBy TEXT,
    createdAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS return_items (
    id SERIAL PRIMARY KEY,
    returnId INTEGER,
    productId TEXT,
    productName TEXT,
    quantity INTEGER,
    availableStock INTEGER,
    invoiceId TEXT,
    saleDate TEXT,
    soldQuantity INTEGER,
    FOREIGN KEY(returnId) REFERENCES returns(id)
  )`,
  `CREATE TABLE IF NOT EXISTS external_purchases (
    id SERIAL PRIMARY KEY,
    productName TEXT,
    quantity INTEGER,
    totalCost DOUBLE PRECISION,
    supplier TEXT,
    invoiceNumber TEXT,
    date TEXT,
    notes TEXT,
    status TEXT,
    employeeId TEXT,
    employeeName TEXT,
    priceMin DOUBLE PRECISION,
    priceVip DOUBLE PRECISION,
    priceMid DOUBLE PRECISION,
    priceLow DOUBLE PRECISION,
    invoiceImage TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS customer_requests (
    id SERIAL PRIMARY KEY,
    customerName TEXT,
    customerPhone TEXT,
    productDescription TEXT,
    quantity INTEGER,
    notes TEXT,
    date TEXT,
    status TEXT,
    requestedBy TEXT,
    images TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id SERIAL PRIMARY KEY,
    type TEXT,
    titleAr TEXT,
    titleEn TEXT,
    messageAr TEXT,
    messageEn TEXT,
    date TEXT,
    isRead INTEGER DEFAULT 0,
    priority TEXT,
    relatedId TEXT,
    employeeId TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS suppliers (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    address TEXT,
    notes TEXT,
    createdAt TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS customers (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    address TEXT,
    notes TEXT,
    totalPurchases DOUBLE PRECISION DEFAULT 0,
    lastPurchaseDate TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS app_settings (
    setting_key TEXT PRIMARY KEY NOT NULL,
    setting_value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS damage_records (
    id SERIAL PRIMARY KEY,
    productId TEXT NOT NULL,
    productName TEXT,
    quantity INTEGER NOT NULL,
    unitPrice DOUBLE PRECISION NOT NULL DEFAULT 0,
    total DOUBLE PRECISION NOT NULL DEFAULT 0,
    reason TEXT,
    sourceType TEXT NOT NULL,
    sourceId TEXT,
    createdBy TEXT,
    createdAt TEXT NOT NULL,
    notes TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS stock_movements (
    id SERIAL PRIMARY KEY,
    productId TEXT NOT NULL,
    productName TEXT,
    movementType TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    referenceType TEXT,
    referenceId TEXT,
    employeeId TEXT,
    employeeName TEXT,
    notes TEXT,
    createdAt TEXT NOT NULL
  )`,
];

const INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(saleId)`,
  `CREATE INDEX IF NOT EXISTS idx_sale_items_sale_product ON sale_items(saleId, productId)`,
  `CREATE INDEX IF NOT EXISTS idx_sale_payments_sale_date ON sale_payments(saleId, date, id)`,
  `CREATE INDEX IF NOT EXISTS idx_sales_employee_created ON sales(employeeId, createdAt)`,
  `CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(createdAt)`,
  `CREATE INDEX IF NOT EXISTS idx_employee_warehouses_employee ON employee_warehouses(employeeId)`,
  `CREATE INDEX IF NOT EXISTS idx_withdrawal_items_withdrawal ON withdrawal_items(withdrawalId)`,
  `CREATE INDEX IF NOT EXISTS idx_transfer_items_transfer ON transfer_items(transferId)`,
  `CREATE INDEX IF NOT EXISTS idx_return_items_return ON return_items(returnId)`,
  `CREATE INDEX IF NOT EXISTS idx_damage_records_created ON damage_records(createdAt)`,
  `CREATE INDEX IF NOT EXISTS idx_damage_records_product ON damage_records(productId)`,
  `CREATE INDEX IF NOT EXISTS idx_stock_movements_product_created ON stock_movements(productId, createdAt)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_date_id ON expenses(date, id)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_employee_date ON notifications(employeeId, date)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_type_related_employee ON notifications(type, relatedId, employeeId)`,
];

const ready = (async () => {
  console.log('=== PostgreSQL (Neon) initialization ===');
  try {
    const u = new URL(normalizeDatabaseUrl(process.env.DATABASE_URL));
    console.log('=== PostgreSQL target host:', u.hostname);
  } catch {
    console.log('=== PostgreSQL: could not parse DATABASE_URL for logging');
  }
  for (const stmt of SCHEMA_STATEMENTS) {
    await pool.query(stmt);
  }
  for (const stmt of INDEX_STATEMENTS) {
    await pool.query(stmt);
  }

  try {
    await pool.query(`
      INSERT INTO app_settings (setting_key, setting_value)
      VALUES ('session_idle_timeout_minutes', '3')
      ON CONFLICT (setting_key) DO NOTHING
    `);
  } catch (e) {
    console.warn('[PG] app_settings seed:', e.message);
  }

  // --- One-shot migration: employee_warehouses.productId must be TEXT (no FK to products)
  // so that `ext:<external_purchase_id>` rows can live alongside numeric product rows.
  // Without this, completing an external purchase or selling its lot fails with
  // "FOREIGN KEY constraint failed" / "invalid input syntax for type integer".
  try {
    const fkRes = await pool.query(`
      SELECT tc.constraint_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.constraint_column_usage ccu
        ON tc.constraint_name = ccu.constraint_name
       AND tc.table_schema = ccu.table_schema
      WHERE tc.table_schema = 'public'
        AND tc.table_name = 'employee_warehouses'
        AND tc.constraint_type = 'FOREIGN KEY'
        AND ccu.table_name = 'products'
    `);
    for (const row of fkRes.rows) {
      try {
        await pool.query(`ALTER TABLE employee_warehouses DROP CONSTRAINT "${row.constraint_name}"`);
        console.log(`[PG migration] Dropped FK ${row.constraint_name} on employee_warehouses`);
      } catch (e) {
        console.log(`[PG migration] Could not drop FK ${row.constraint_name}: ${e.message}`);
      }
    }
  } catch (e) {
    console.log('[PG migration] FK lookup failed:', e.message);
  }

  try {
    const colRes = await pool.query(`
      SELECT data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'employee_warehouses'
        AND column_name = 'productid'
      LIMIT 1
    `);
    const dt = colRes.rows[0]?.data_type;
    if (dt && dt.toLowerCase() !== 'text') {
      await pool.query(
        `ALTER TABLE employee_warehouses ALTER COLUMN productId TYPE TEXT USING productId::TEXT`
      );
      console.log('[PG migration] employee_warehouses.productId -> TEXT');
    }
  } catch (e) {
    console.log('[PG migration] ALTER productId failed:', e.message);
  }

  const roleRes = await pool.query("SELECT id FROM roles WHERE name = 'admin' LIMIT 1");
  if (roleRes.rows.length === 0) {
    await pool.query(`INSERT INTO roles (name, permissions) VALUES ('admin', '[]')`);
    console.log('Admin role seeded');
  }

  const empRes = await pool.query("SELECT id FROM employees WHERE username = 'admin' LIMIT 1");
  if (empRes.rows.length === 0) {
    await pool.query(
      `INSERT INTO employees (name, username, password, phone, role, salary, startDate, status)
       VALUES ('مدير النظام', 'admin', 'admin', '', 'admin', 0, '', 'active')`
    );
    console.log('Admin employee seeded');
  }

  console.log('=== PostgreSQL schema ready ===');
})();

let sqlServerPool = null;
if (sqlServerPoolConfig) {
  try {
    const sql = require('mssql');
    sqlServerPool = new sql.ConnectionPool(sqlServerPoolConfig);
    sqlServerPool
      .connect()
      .then(() => {
        console.log('Connected to SQL Server.');
        const schema = `
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'categories')
BEGIN
  CREATE TABLE categories (
    id INT IDENTITY(1,1) PRIMARY KEY,
    name NVARCHAR(255) NOT NULL UNIQUE
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'expense_categories')
BEGIN
  CREATE TABLE expense_categories (
    id INT IDENTITY(1,1) PRIMARY KEY,
    nameAr NVARCHAR(255) NOT NULL,
    nameEn NVARCHAR(255)
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'roles')
BEGIN
  CREATE TABLE roles (
    id INT IDENTITY(1,1) PRIMARY KEY,
    name NVARCHAR(255) NOT NULL UNIQUE,
    permissions NVARCHAR(MAX)
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'products')
BEGIN
  CREATE TABLE products (
    id INT IDENTITY(1,1) PRIMARY KEY,
    name NVARCHAR(255) NOT NULL,
    category NVARCHAR(255),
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
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'employees')
BEGIN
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
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'sales')
BEGIN
  CREATE TABLE sales (
    id INT IDENTITY(1,1) PRIMARY KEY,
    total FLOAT,
    discount FLOAT,
    paymentMethod NVARCHAR(50),
    paidAmount FLOAT DEFAULT 0,
    remainingAmount FLOAT DEFAULT 0,
    status NVARCHAR(50),
    employeeId NVARCHAR(50),
    employeeName NVARCHAR(255),
    customerId NVARCHAR(50),
    customerName NVARCHAR(255),
    createdAt NVARCHAR(50),
    dueDate NVARCHAR(50)
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'sale_items')
BEGIN
  CREATE TABLE sale_items (
    id INT IDENTITY(1,1) PRIMARY KEY,
    saleId INT,
    productId INT,
    productName NVARCHAR(255),
    quantity INT,
    price FLOAT,
    cost FLOAT
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'expenses')
BEGIN
  CREATE TABLE expenses (
    id INT IDENTITY(1,1) PRIMARY KEY,
    description NVARCHAR(255),
    amount FLOAT,
    category NVARCHAR(255),
    date NVARCHAR(50),
    employeeId NVARCHAR(50),
    employeeName NVARCHAR(255),
    notes NVARCHAR(MAX)
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'cash')
BEGIN
  CREATE TABLE cash (
    id INT IDENTITY(1,1) PRIMARY KEY,
    type NVARCHAR(50),
    amount FLOAT,
    description NVARCHAR(255),
    category NVARCHAR(255),
    date NVARCHAR(50),
    createdAt NVARCHAR(50)
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'transfers')
BEGIN
  CREATE TABLE transfers (
    id INT IDENTITY(1,1) PRIMARY KEY,
    fromEmployeeId NVARCHAR(50),
    fromEmployeeName NVARCHAR(255),
    toEmployeeId NVARCHAR(50),
    toEmployeeName NVARCHAR(255),
    date NVARCHAR(50),
    status NVARCHAR(50)
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'transfer_items')
BEGIN
  CREATE TABLE transfer_items (
    id INT IDENTITY(1,1) PRIMARY KEY,
    transferId INT,
    productId NVARCHAR(50),
    name NVARCHAR(255),
    quantity INT,
    availableStock INT
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'withdrawals')
BEGIN
  CREATE TABLE withdrawals (
    id INT IDENTITY(1,1) PRIMARY KEY,
    employeeId NVARCHAR(50),
    employeeName NVARCHAR(255),
    employeeRole NVARCHAR(255),
    date NVARCHAR(50),
    status NVARCHAR(50),
    totalValue FLOAT,
    soldValue FLOAT
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'withdrawal_items')
BEGIN
  CREATE TABLE withdrawal_items (
    id INT IDENTITY(1,1) PRIMARY KEY,
    withdrawalId INT,
    productId NVARCHAR(50),
    name NVARCHAR(255),
    quantity INT,
    price FLOAT,
    minSellPrice FLOAT
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'returns')
BEGIN
  CREATE TABLE returns (
    id INT IDENTITY(1,1) PRIMARY KEY,
    returnType NVARCHAR(50),
    reason NVARCHAR(255),
    employeeId NVARCHAR(50),
    employeeName NVARCHAR(255),
    customerId NVARCHAR(50),
    customerName NVARCHAR(255),
    date NVARCHAR(50),
    status NVARCHAR(50),
    adminAction NVARCHAR(255)
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'return_items')
BEGIN
  CREATE TABLE return_items (
    id INT IDENTITY(1,1) PRIMARY KEY,
    returnId INT,
    productId NVARCHAR(50),
    productName NVARCHAR(255),
    quantity INT,
    availableStock INT,
    invoiceId NVARCHAR(50),
    saleDate NVARCHAR(50),
    soldQuantity INT
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'external_purchases')
BEGIN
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
    employeeId NVARCHAR(50),
    employeeName NVARCHAR(255),
    priceMin FLOAT,
    priceVip FLOAT,
    priceMid FLOAT,
    priceLow FLOAT,
    invoiceImage NVARCHAR(MAX)
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'customer_requests')
BEGIN
  CREATE TABLE customer_requests (
    id INT IDENTITY(1,1) PRIMARY KEY,
    customerName NVARCHAR(255),
    customerPhone NVARCHAR(50),
    productDescription NVARCHAR(MAX),
    quantity INT,
    notes NVARCHAR(MAX),
    date NVARCHAR(50),
    status NVARCHAR(50),
    requestedBy NVARCHAR(255)
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'notifications')
BEGIN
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
    relatedId NVARCHAR(50)
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'suppliers')
BEGIN
  CREATE TABLE suppliers (
    id INT IDENTITY(1,1) PRIMARY KEY,
    name NVARCHAR(255) NOT NULL,
    phone NVARCHAR(50),
    email NVARCHAR(255),
    address NVARCHAR(255),
    notes NVARCHAR(MAX),
    createdAt NVARCHAR(50)
  );
END;
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'customers')
BEGIN
  CREATE TABLE customers (
    id INT IDENTITY(1,1) PRIMARY KEY,
    name NVARCHAR(255) NOT NULL,
    phone NVARCHAR(50),
    email NVARCHAR(255),
    address NVARCHAR(255),
    notes NVARCHAR(MAX),
    totalPurchases FLOAT DEFAULT 0,
    lastPurchaseDate NVARCHAR(50)
  );
END;
`;
        sqlServerPool.request().batch(schema, (schemaErr) => {
          if (schemaErr) {
            console.error('Error ensuring SQL Server schema:', schemaErr);
          } else {
            console.log('SQL Server schema ensured.');
          }
        });
      })
      .catch((connErr) => {
        console.error('Error connecting to SQL Server:', connErr);
        sqlServerPool = null;
      });
  } catch (e) {
    console.error('Failed to initialize SQL Server client:', e);
    sqlServerPool = null;
  }
}

module.exports = {
  db,
  pool,
  requestContextMiddleware,
  ready,
};
