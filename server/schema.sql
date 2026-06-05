CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nameAr TEXT NOT NULL,
  nameEn TEXT
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT,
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
);

CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  username TEXT UNIQUE,
  password TEXT,
  phone TEXT,
  role TEXT,
  salary REAL,
  startDate TEXT,
  status TEXT
);

CREATE TABLE IF NOT EXISTS sales (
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
  createdAt TEXT
);

CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  saleId INTEGER,
  productId INTEGER,
  productName TEXT,
  quantity INTEGER,
  price REAL,
  cost REAL,
  FOREIGN KEY(saleId) REFERENCES sales(id)
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  description TEXT,
  amount REAL,
  category TEXT,
  date TEXT,
  employeeId TEXT,
  employeeName TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS cash (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT,
  amount REAL,
  description TEXT,
  category TEXT,
  date TEXT,
  createdAt TEXT
);

CREATE TABLE IF NOT EXISTS transfers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fromEmployeeId TEXT,
  fromEmployeeName TEXT,
  toEmployeeId TEXT,
  toEmployeeName TEXT,
  date TEXT,
  status TEXT
);

CREATE TABLE IF NOT EXISTS transfer_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transferId INTEGER,
  productId TEXT,
  name TEXT,
  quantity INTEGER,
  availableStock INTEGER,
  FOREIGN KEY(transferId) REFERENCES transfers(id)
);

CREATE TABLE IF NOT EXISTS withdrawals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employeeId TEXT,
  employeeName TEXT,
  employeeRole TEXT,
  date TEXT,
  status TEXT,
  totalValue REAL,
  soldValue REAL
);

CREATE TABLE IF NOT EXISTS withdrawal_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  withdrawalId INTEGER,
  productId TEXT,
  name TEXT,
  quantity INTEGER,
  price REAL,
  minSellPrice REAL,
  FOREIGN KEY(withdrawalId) REFERENCES withdrawals(id)
);

CREATE TABLE IF NOT EXISTS returns (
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
);

CREATE TABLE IF NOT EXISTS lost_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  productId TEXT NOT NULL,
  productName TEXT,
  quantity INTEGER NOT NULL DEFAULT 1,
  dateLost TEXT,
  notes TEXT,
  createdBy TEXT,
  createdAt TEXT
);

CREATE TABLE IF NOT EXISTS return_items (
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
);

CREATE TABLE IF NOT EXISTS external_purchases (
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
);

CREATE TABLE IF NOT EXISTS customer_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customerName TEXT,
  customerPhone TEXT,
  productDescription TEXT,
  quantity INTEGER,
  notes TEXT,
  date TEXT,
  status TEXT,
  requestedBy TEXT
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT,
  titleAr TEXT,
  titleEn TEXT,
  messageAr TEXT,
  messageEn TEXT,
  date TEXT,
  isRead INTEGER DEFAULT 0,
  priority TEXT,
  relatedId TEXT
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  address TEXT,
  notes TEXT,
  totalPurchases REAL DEFAULT 0,
  lastPurchaseDate TEXT
);
