const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3');

const configuredPath = String(process.env.SQLITE_DB_PATH || '').trim();
const databasePath = path.resolve(configuredPath || path.join(__dirname, 'data', 'flasha-local.sqlite'));
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const db = new sqlite3.Database(databasePath);
db.configure('busyTimeout', 5000);

const schema = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS expense_categories (id INTEGER PRIMARY KEY AUTOINCREMENT, nameAr TEXT NOT NULL, nameEn TEXT);
CREATE TABLE IF NOT EXISTS roles (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, permissions TEXT);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT, price REAL,
  discount REAL DEFAULT 0, priceVip REAL, priceMid REAL, priceLow REAL, minSellPrice REAL,
  cost REAL, stock INTEGER, minStock INTEGER, image TEXT, barcode TEXT, versions TEXT,
  createdAt TEXT, updatedAt TEXT
);
CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, username TEXT UNIQUE, password TEXT,
  phone TEXT, role TEXT, salary REAL, startDate TEXT, status TEXT
);
CREATE TABLE IF NOT EXISTS employee_warehouses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, employeeId INTEGER NOT NULL, productId TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0, cost REAL, priceVip REAL, priceMid REAL, priceLow REAL,
  UNIQUE(employeeId, productId), FOREIGN KEY(employeeId) REFERENCES employees(id)
);
CREATE TABLE IF NOT EXISTS product_stock_additions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, productId INTEGER NOT NULL, quantityAdded INTEGER NOT NULL,
  unitCost REAL NOT NULL, totalCost REAL NOT NULL, date TEXT NOT NULL, employeeId TEXT,
  employeeName TEXT, notes TEXT
);
CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT, total REAL, discount REAL, paymentMethod TEXT,
  paidAmount REAL DEFAULT 0, remainingAmount REAL DEFAULT 0, status TEXT, employeeId TEXT,
  employeeName TEXT, customerId TEXT, customerName TEXT, createdAt TEXT, dueDate TEXT,
  lastPaymentDate TEXT, reissuedFromInvoiceId TEXT, reissueSourceReturnId TEXT,
  mainStockSale INTEGER, discount_percentage REAL DEFAULT 0, discount_amount REAL DEFAULT 0,
  final_total REAL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, saleId INTEGER, productId TEXT, productName TEXT,
  quantity INTEGER, price REAL, cost REAL, FOREIGN KEY(saleId) REFERENCES sales(id)
);
CREATE TABLE IF NOT EXISTS sale_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, saleId INTEGER NOT NULL, amount REAL NOT NULL,
  date TEXT NOT NULL, employeeId TEXT, employeeName TEXT, dueAfterPayment TEXT, payMethod TEXT,
  FOREIGN KEY(saleId) REFERENCES sales(id)
);
CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, description TEXT, amount REAL, category TEXT, date TEXT,
  employeeId TEXT, employeeName TEXT, notes TEXT
);
CREATE TABLE IF NOT EXISTS cash (
  id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT, amount REAL, description TEXT, category TEXT,
  date TEXT, createdAt TEXT, employeeId TEXT, employeeName TEXT
);
CREATE TABLE IF NOT EXISTS transfers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, fromEmployeeId TEXT, fromEmployeeName TEXT,
  toEmployeeId TEXT, toEmployeeName TEXT, date TEXT, status TEXT
);
CREATE TABLE IF NOT EXISTS transfer_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, transferId INTEGER, productId TEXT, name TEXT,
  quantity INTEGER, availableStock INTEGER, FOREIGN KEY(transferId) REFERENCES transfers(id)
);
CREATE TABLE IF NOT EXISTS withdrawals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, employeeId TEXT, employeeName TEXT, employeeRole TEXT,
  date TEXT, status TEXT, totalValue REAL, soldValue REAL, createdAt TEXT
);
CREATE TABLE IF NOT EXISTS withdrawal_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, withdrawalId INTEGER, productId TEXT, name TEXT,
  quantity INTEGER, price REAL, minSellPrice REAL, FOREIGN KEY(withdrawalId) REFERENCES withdrawals(id)
);
CREATE TABLE IF NOT EXISTS returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT, returnType TEXT, reason TEXT, damage_reason TEXT,
  employeeId TEXT, employeeName TEXT, customerId TEXT, customerName TEXT, date TEXT,
  status TEXT, adminAction TEXT
);
CREATE TABLE IF NOT EXISTS return_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, returnId INTEGER, productId TEXT, productName TEXT,
  quantity INTEGER, availableStock INTEGER, invoiceId TEXT, saleDate TEXT, soldQuantity INTEGER,
  FOREIGN KEY(returnId) REFERENCES returns(id)
);
CREATE TABLE IF NOT EXISTS lost_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, productId TEXT NOT NULL, productName TEXT,
  quantity INTEGER NOT NULL DEFAULT 1, dateLost TEXT, notes TEXT, createdBy TEXT,
  createdAt TEXT, status TEXT DEFAULT 'missing'
);
CREATE TABLE IF NOT EXISTS external_purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT, productName TEXT, quantity INTEGER, totalCost REAL,
  supplier TEXT, invoiceNumber TEXT, date TEXT, notes TEXT, status TEXT, employeeId TEXT,
  employeeName TEXT, priceMin REAL, priceVip REAL, priceMid REAL, priceLow REAL, invoiceImage TEXT
);
CREATE TABLE IF NOT EXISTS customer_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, customerName TEXT, customerPhone TEXT,
  productDescription TEXT, quantity INTEGER, notes TEXT, date TEXT, status TEXT,
  requestedBy TEXT, images TEXT
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT, titleAr TEXT, titleEn TEXT, messageAr TEXT,
  messageEn TEXT, date TEXT, isRead INTEGER DEFAULT 0, priority TEXT, relatedId TEXT, employeeId TEXT
);
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT, email TEXT,
  address TEXT, notes TEXT, createdAt TEXT
);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT, email TEXT, address TEXT,
  notes TEXT, totalPurchases REAL DEFAULT 0, lastPurchaseDate TEXT, shopName TEXT
);
CREATE TABLE IF NOT EXISTS damage_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT, productId TEXT NOT NULL, productName TEXT,
  quantity INTEGER NOT NULL, unitPrice REAL NOT NULL DEFAULT 0, total REAL NOT NULL DEFAULT 0,
  reason TEXT, sourceType TEXT NOT NULL, sourceId TEXT, createdBy TEXT, createdAt TEXT NOT NULL,
  notes TEXT
);
CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, productId TEXT NOT NULL, productName TEXT,
  movementType TEXT NOT NULL, quantity INTEGER NOT NULL, referenceType TEXT, referenceId TEXT,
  employeeId TEXT, employeeName TEXT, notes TEXT, createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_settings (setting_key TEXT PRIMARY KEY NOT NULL, setting_value TEXT NOT NULL);
INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES ('session_idle_timeout_minutes', '3');
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(saleId);
CREATE INDEX IF NOT EXISTS idx_sale_payments_sale_date ON sale_payments(saleId, date, id);
CREATE INDEX IF NOT EXISTS idx_sales_employee_created ON sales(employeeId, createdAt);
CREATE INDEX IF NOT EXISTS idx_employee_warehouses_employee ON employee_warehouses(employeeId);
`;

const EMPLOYEE_REQUIRED_PERMS = [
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

function patchEmployeeRolePermissions() {
  return new Promise((resolve) => {
    db.get("SELECT permissions FROM roles WHERE name = 'employee'", (err, row) => {
      if (err || !row) return resolve();
      let perms = [];
      try {
        perms = JSON.parse(row.permissions || '[]');
      } catch {
        perms = [];
      }
      if (!Array.isArray(perms)) perms = [];
      let changed = false;
      for (const p of EMPLOYEE_REQUIRED_PERMS) {
        if (!perms.includes(p)) {
          perms.push(p);
          changed = true;
        }
      }
      if (!changed) return resolve();
      db.run(
        "UPDATE roles SET permissions = ? WHERE name = 'employee'",
        [JSON.stringify(perms)],
        () => resolve()
      );
    });
  });
}

const ready = new Promise((resolve, reject) => {
  db.exec(schema, (err) => {
    if (err) return reject(err);
    db.run(
      "INSERT OR IGNORE INTO roles (name, permissions) VALUES ('employee', ?)",
      [JSON.stringify(EMPLOYEE_REQUIRED_PERMS)],
      () => {
        patchEmployeeRolePermissions()
          .then(() => {
            console.log(`[database] Local SQLite ready: ${databasePath}`);
            resolve();
          })
          .catch(reject);
      }
    );
  });
});

db.sql = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });

module.exports = {
  db,
  ready,
  requestContextMiddleware: (req, res, next) => next(),
};
