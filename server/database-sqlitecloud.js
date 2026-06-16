const { Database } = require('@sqlitecloud/drivers');
const { sqlServerPoolConfig } = require('./config');
const { isSqliteCloudConnectionString } = require('./db-mode');

let db;

const fromDedicated =
  process.env.SQLITECLOUD_CONNECTION_STRING && String(process.env.SQLITECLOUD_CONNECTION_STRING).trim();
const fromDatabaseUrl =
  process.env.DATABASE_URL && String(process.env.DATABASE_URL).trim();
const sqliteCloudConnectionString =
  fromDedicated || (fromDatabaseUrl && isSqliteCloudConnectionString(fromDatabaseUrl) ? fromDatabaseUrl : '');

if (!sqliteCloudConnectionString) {
  console.error(
    'SQLite Cloud connection missing. Set SQLITECLOUD_CONNECTION_STRING or DATABASE_URL (sqlitecloud:// or host *.sqlite.cloud).'
  );
  process.exit(1);
}

console.log('=== SQLiteCloud Database Initialization ===');

db = new Database(sqliteCloudConnectionString);

console.log('=== Connected to SQLiteCloud ===');

// Serialize DB ops — native driver has no sqlite3-style queue; required for transactions.
(function installSerializedDbOps(driver) {
  let queue = Promise.resolve();

  const wrap = (method) => {
    const native = driver[method].bind(driver);
    driver[method] = function wrapped(sql, params, callback) {
      if (typeof params === 'function') {
        callback = params;
        params = [];
      }
      if (!callback) callback = () => {};
      queue = queue.then(
        () =>
          new Promise((resolve) => {
            native(sql, params, function onDone(err, extra) {
              // SQLite Cloud: (null, row|rowset|context); sqlite3: (err) with this.changes on run
              const ctx =
                method === 'run' && extra && typeof extra === 'object'
                  ? extra
                  : this && typeof this === 'object'
                    ? this
                    : {};
              if (method === 'get' || method === 'all') {
                callback.call(ctx, err, extra);
              } else {
                callback.call(ctx, err);
              }
              resolve();
            });
          })
      );
    };
  };

  wrap('run');
  wrap('get');
  wrap('all');

  driver.serialize = (callback) => {
    if (!callback) return;
    queue = queue.then(
      () =>
        new Promise((resolve) => {
          callback();
          resolve();
        })
    );
  };
})(db);

db.run(`CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
)`);
db.run(`CREATE TABLE IF NOT EXISTS expense_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nameAr TEXT NOT NULL,
  nameEn TEXT
)`);
db.run(`CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  permissions TEXT
)`);

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT,
    price REAL,
    discount REAL DEFAULT 0,
    priceVip REAL,
    priceMid REAL,
    priceLow REAL,
    minSellPrice REAL,
    cost REAL,
    stock INTEGER,
    minStock INTEGER,
    image TEXT,
    barcode TEXT,
    versions TEXT,
    createdAt TEXT,
    updatedAt TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    username TEXT UNIQUE,
    password TEXT,
    phone TEXT,
    role TEXT,
    salary REAL,
    startDate TEXT,
    status TEXT
  )`);

  // NOTE: productId is TEXT (and there is no FK to products) because external
  // purchase lots are tracked here as `ext:<external_purchase_id>` rows that
  // have no corresponding row in `products`. Joins use CAST(...) on both sides.
  db.run(`CREATE TABLE IF NOT EXISTS employee_warehouses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employeeId INTEGER NOT NULL,
    productId TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 0,
    cost REAL,
    priceVip REAL,
    priceMid REAL,
    priceLow REAL,
    UNIQUE (employeeId, productId),
    FOREIGN KEY (employeeId) REFERENCES employees(id)
  )`);

  // سجل تراكمي لتكاليف الإضافات على المنتجات (يزيد فقط ولا ينقص بالبيع)
  db.run(`CREATE TABLE IF NOT EXISTS product_stock_additions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    productId INTEGER NOT NULL,
    quantityAdded INTEGER NOT NULL,
    unitCost REAL NOT NULL,
    totalCost REAL NOT NULL,
    date TEXT NOT NULL,
    employeeId TEXT,
    employeeName TEXT,
    notes TEXT,
    FOREIGN KEY (productId) REFERENCES products(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    total REAL,
    discount REAL,
    paymentMethod TEXT,
    paidAmount REAL DEFAULT 0,
    remainingAmount REAL DEFAULT 0,
    status TEXT,
    employeeId TEXT,
    employeeName TEXT,
    customerId TEXT,
    customerName TEXT,
    createdAt TEXT,
    dueDate TEXT,
    lastPaymentDate TEXT,
    notes TEXT,
    customerRequestId TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      saleId INTEGER,
      productId TEXT,
      productName TEXT,
      quantity INTEGER,
      price REAL,
      cost REAL,
      FOREIGN KEY(saleId) REFERENCES sales(id)
    )`);

  db.run(`CREATE TABLE IF NOT EXISTS sale_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    saleId INTEGER NOT NULL,
    amount REAL NOT NULL,
    date TEXT NOT NULL,
    employeeId TEXT,
    employeeName TEXT,
    dueAfterPayment TEXT,
    FOREIGN KEY(saleId) REFERENCES sales(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    description TEXT,
    amount REAL,
    category TEXT,
    date TEXT,
    employeeId TEXT,
    employeeName TEXT,
    notes TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS cash (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT,
    amount REAL,
    description TEXT,
    category TEXT,
    date TEXT,
    createdAt TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fromEmployeeId TEXT,
    fromEmployeeName TEXT,
    toEmployeeId TEXT,
    toEmployeeName TEXT,
    date TEXT,
    status TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS transfer_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transferId INTEGER,
    productId TEXT,
    name TEXT,
    quantity INTEGER,
    availableStock INTEGER,
    FOREIGN KEY(transferId) REFERENCES transfers(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS withdrawals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employeeId TEXT,
    employeeName TEXT,
    employeeRole TEXT,
    date TEXT,
    status TEXT,
    totalValue REAL,
    soldValue REAL
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS withdrawal_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    withdrawalId INTEGER,
    productId TEXT,
    name TEXT,
    quantity INTEGER,
    price REAL,
    minSellPrice REAL,
    FOREIGN KEY(withdrawalId) REFERENCES withdrawals(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS returns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS lost_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    productId TEXT NOT NULL,
    productName TEXT,
    quantity INTEGER NOT NULL DEFAULT 1,
    dateLost TEXT,
    notes TEXT,
    createdBy TEXT,
    createdAt TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS return_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    returnId INTEGER,
    productId TEXT,
    productName TEXT,
    quantity INTEGER,
    availableStock INTEGER,
    invoiceId TEXT,
    saleDate TEXT,
    soldQuantity INTEGER,
    FOREIGN KEY(returnId) REFERENCES returns(id)
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS external_purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    productName TEXT,
    quantity INTEGER,
    totalCost REAL,
    supplier TEXT,
    invoiceNumber TEXT,
    date TEXT,
    notes TEXT,
    status TEXT,
    employeeId TEXT,
    employeeName TEXT,
    priceMin REAL,
    priceVip REAL,
    priceMid REAL,
    priceLow REAL,
    invoiceImage TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS customer_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customerName TEXT,
    customerPhone TEXT,
    productDescription TEXT,
    quantity INTEGER,
    notes TEXT,
    date TEXT,
    status TEXT,
    requestedBy TEXT,
    employeeId TEXT,
    employeeName TEXT,
    images TEXT,
    linkedSaleId TEXT,
    preparedAt TEXT,
    approvedAt TEXT,
    approvedBy TEXT,
    rejectionReason TEXT,
    preparedProducts TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    address TEXT,
    notes TEXT,
    createdAt TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT,
    email TEXT,
    address TEXT,
    notes TEXT,
    shopName TEXT,
    employeeId TEXT,
    employeeName TEXT,
    totalPurchases REAL DEFAULT 0,
    lastPurchaseDate TEXT
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS damage_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    productId TEXT NOT NULL,
    productName TEXT,
    quantity INTEGER NOT NULL,
    unitPrice REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    reason TEXT,
    sourceType TEXT NOT NULL,
    sourceId TEXT,
    createdBy TEXT,
    createdAt TEXT NOT NULL,
    notes TEXT
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS stock_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS app_settings (
    setting_key TEXT PRIMARY KEY NOT NULL,
    setting_value TEXT NOT NULL
  )`);
  db.run(
    `INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES ('session_idle_timeout_minutes', '3')`
  );
});

// Column migrations for databases created before these fields were in CREATE TABLE.
// Run sequentially to avoid PRAGMA/ALTER races on SQLite Cloud.
const sqliteColumnMigrations = [
  ['customer_requests', 'images TEXT'],
  ['customer_requests', 'employeeId TEXT'],
  ['customer_requests', 'employeeName TEXT'],
  ['withdrawals', 'createdAt TEXT'],
  ['cash', 'employeeId TEXT'],
  ['cash', 'employeeName TEXT'],
  ['notifications', 'employeeId TEXT'],
  ['customers', 'shopName TEXT'],
  ['customers', 'employeeId TEXT'],
  ['customers', 'employeeName TEXT'],
  ['sales', 'reissuedFromInvoiceId TEXT'],
  ['sales', 'reissueSourceReturnId TEXT'],
  ['sales', 'mainStockSale INTEGER'],
  ['sales', 'discount_percentage REAL DEFAULT 0'],
  ['sales', 'discount_amount REAL DEFAULT 0'],
  ['sales', 'final_total REAL DEFAULT 0'],
  ['sales', 'notes TEXT'],
  ['sales', 'customerRequestId TEXT'],
  ['customer_requests', 'linkedSaleId TEXT'],
  ['customer_requests', 'preparedAt TEXT'],
  ['customer_requests', 'approvedAt TEXT'],
  ['customer_requests', 'approvedBy TEXT'],
  ['customer_requests', 'rejectionReason TEXT'],
  ['customer_requests', 'preparedProducts TEXT'],
  ['customer_requests', 'requestType TEXT'],
  ['sale_payments', 'payMethod TEXT'],
  ['lost_items', 'status TEXT DEFAULT \'missing\''],
  ['lost_items', 'employeeId TEXT'],
  ['lost_items', 'employeeName TEXT'],
  ['lost_items', 'costPrice REAL'],
  ['lost_items', 'salePrice REAL'],
];

let resolveSchemaReady;
db.ready = new Promise((resolve) => {
  resolveSchemaReady = resolve;
});

function runSqliteColumnMigrations(migrations, index = 0) {
  if (index >= migrations.length) {
    runSchemaIndexes();
    if (resolveSchemaReady) resolveSchemaReady();
    return;
  }
  const [table, col] = migrations[index];
  const columnName = String(col || '').trim().split(/\s+/)[0];
  db.all(`PRAGMA table_info(${table})`, [], (checkErr, rows) => {
    const exists = !checkErr && Array.isArray(rows)
      && rows.some((r) => {
        const n = String(r?.name ?? r?.column_name ?? '').toLowerCase();
        return n === columnName.toLowerCase();
      });
    if (exists) return runSqliteColumnMigrations(migrations, index + 1);
    db.run(`ALTER TABLE ${table} ADD COLUMN ${col}`, [], (err) => {
      const msg = String(err?.message || '');
      if (err && !/duplicate column|already exists/i.test(msg)) {
        console.log(`[SQLiteCloud schema] ALTER ${table} ADD ${col}:`, msg);
      }
      runSqliteColumnMigrations(migrations, index + 1);
    });
  });
}

db.serialize(() => {
  runSqliteColumnMigrations(sqliteColumnMigrations);
});

function runSchemaIndexes() {
  db.serialize(() => {
    [
      'CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(saleId)',
      'CREATE INDEX IF NOT EXISTS idx_sale_items_sale_product ON sale_items(saleId, productId)',
      'CREATE INDEX IF NOT EXISTS idx_sale_payments_sale_date ON sale_payments(saleId, date, id)',
      'CREATE INDEX IF NOT EXISTS idx_sales_employee_created ON sales(employeeId, createdAt)',
      'CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(createdAt)',
      'CREATE INDEX IF NOT EXISTS idx_employee_warehouses_employee ON employee_warehouses(employeeId)',
      'CREATE INDEX IF NOT EXISTS idx_withdrawal_items_withdrawal ON withdrawal_items(withdrawalId)',
      'CREATE INDEX IF NOT EXISTS idx_transfer_items_transfer ON transfer_items(transferId)',
      'CREATE INDEX IF NOT EXISTS idx_return_items_return ON return_items(returnId)',
      'CREATE INDEX IF NOT EXISTS idx_expenses_date_id ON expenses(date, id)',
      'CREATE INDEX IF NOT EXISTS idx_notifications_employee_date ON notifications(employeeId, date)',
      'CREATE INDEX IF NOT EXISTS idx_notifications_type_related_employee ON notifications(type, relatedId, employeeId)',
    ].forEach((sql) => {
      db.run(sql, [], (err) => {
        if (err && !/already exists/i.test(String(err.message))) {
          console.log(`[SQLiteCloud schema] ${sql}:`, err.message);
        }
      });
    });
  });
}

// ترقية صلاحيات دور الموظف الافتراضي عند النقص
db.get("SELECT permissions FROM roles WHERE name = 'employee'", [], (err, row) => {
  if (err || !row) return;
  let perms = [];
  try {
    perms = JSON.parse(row.permissions || '[]');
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
    'create_sales',
    'create_suspended_sales',
    'cancel_suspended_sales',
    'view_customer_requests',
    'create_customer_requests',
    'edit_customer_request_prices',
  ];
  let changed = false;
  required.forEach((p) => {
    if (!perms.includes(p)) {
      perms.push(p);
      changed = true;
    }
  });
  if (changed) {
    db.run('UPDATE roles SET permissions = ? WHERE name = ?', [JSON.stringify(perms), 'employee']);
  }
});

// --- One-shot migration: employee_warehouses.productId must be TEXT (no FK to products)
// so that `ext:<external_purchase_id>` rows can live alongside numeric product rows.
// Without this, completing an external purchase or selling its lot fails with
// "FOREIGN KEY constraint failed" because products has no row with id 'ext:N'.
(function migrateEmployeeWarehousesProductIdToText() {
  const runP = (sql, params = []) => new Promise((resolve, reject) => {
    db.run(sql, params, (err) => (err ? reject(err) : resolve()));
  });
  const getP = (sql, params = []) => new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
  });

  (async () => {
    try {
      const row = await getP(
        `SELECT sql FROM sqlite_master WHERE type='table' AND name='employee_warehouses'`
      );
      if (!row || !row.sql) return;
      const ddl = String(row.sql);
      const hasIntProductId = /productId\s+INTEGER/i.test(ddl);
      const hasProductsFk = /REFERENCES\s+products\s*\(\s*id\s*\)/i.test(ddl);
      if (!hasIntProductId && !hasProductsFk) return;

      console.log(
        '[SQLiteCloud migration] Rebuilding employee_warehouses: productId -> TEXT, dropping FK to products ...'
      );
      await runP('PRAGMA foreign_keys = OFF').catch(() => {});
      try {
        // Drop any leftover temp from a previous failed attempt.
        await runP('DROP TABLE IF EXISTS employee_warehouses_new').catch(() => {});
        await runP(`CREATE TABLE employee_warehouses_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          employeeId INTEGER NOT NULL,
          productId TEXT NOT NULL,
          quantity INTEGER NOT NULL DEFAULT 0,
          cost REAL,
          priceVip REAL,
          priceMid REAL,
          priceLow REAL,
          UNIQUE (employeeId, productId),
          FOREIGN KEY (employeeId) REFERENCES employees(id)
        )`);
        await runP(
          `INSERT INTO employee_warehouses_new
             (id, employeeId, productId, quantity, cost, priceVip, priceMid, priceLow)
           SELECT id, employeeId, CAST(productId AS TEXT), quantity, cost, priceVip, priceMid, priceLow
           FROM employee_warehouses`
        );
        await runP('DROP TABLE employee_warehouses');
        await runP('ALTER TABLE employee_warehouses_new RENAME TO employee_warehouses');
        console.log('[SQLiteCloud migration] employee_warehouses rebuilt successfully');
      } catch (e) {
        console.error('[SQLiteCloud migration] Failed:', e.message);
      } finally {
        await runP('PRAGMA foreign_keys = ON').catch(() => {});
      }
    } catch (e) {
      console.error('[SQLiteCloud migration] Pre-check failed:', e.message);
    }
  })();
})();

db.serialize(() => {
  db.run(
    "INSERT OR IGNORE INTO roles (name, permissions) VALUES ('admin', '[\"all\"]')",
    [],
    function (err) {
      if (!err && this.changes > 0) console.log('Admin role seeded');
    }
  );
  db.run(
    "INSERT OR IGNORE INTO employees (name, username, password, phone, role, salary, startDate, status) VALUES ('مدير النظام', 'admin', 'admin', '', 'admin', 0, '', 'active')",
    [],
    function (err) {
      if (!err && this.changes > 0) console.log('Admin employee seeded');
    }
  );
});

let sqlServerPool = null;

if (sqlServerPoolConfig) {
  try {
    const sql = require('mssql');
    sqlServerPool = new sql.ConnectionPool(sqlServerPoolConfig);
    sqlServerPool.connect().then(() => {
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
    }).catch((connErr) => {
      console.error('Error connecting to SQL Server:', connErr);
      sqlServerPool = null;
    });
  } catch (e) {
    console.error('Failed to initialize SQL Server client:', e);
    sqlServerPool = null;
  }
}

function mirrorToSqlServer(sqlText, params) {
  if (!sqlServerPool) return;
  const trimmed = sqlText.trim().toUpperCase();
  if (!trimmed.startsWith('INSERT') && !trimmed.startsWith('UPDATE') && !trimmed.startsWith('DELETE')) {
    return;
  }
  const values = Array.isArray(params) ? params : [];
  let index = 0;
  const replaced = sqlText.replace(/\?/g, () => {
    const name = `@p${index}`;
    index += 1;
    return name;
  });
  try {
    const request = sqlServerPool.request();
    values.forEach((value, i) => {
      request.input(`p${i}`, value);
    });
    request.query(replaced).catch((err) => {
      console.error('Error mirroring query to SQL Server:', err.message || err);
    });
  } catch (err) {
    console.error('Error preparing mirror query for SQL Server:', err.message || err);
  }
}

module.exports = db;
