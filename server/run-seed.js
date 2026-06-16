/**
 * One-shot script: seeds demo data into all tables.
 * Usage: set SQLITECLOUD_CONNECTION_STRING then:
 *   node server/run-seed.js --fresh          (catalog only)
 *   node server/scripts/seed-full.js         (wipe + catalog + API scenarios + tests)
 * --fresh  clears all tables before seeding (default when SEED_FRESH=1)
 */

require('./postgres-env');
const db = require('./database');
const dialect = db.dialect || 'sqlitecloud';
const isSqlServer = dialect === 'sqlserver';
const freshSeed =
  process.argv.includes('--fresh') ||
  (!process.argv.includes('--no-fresh') && /^(1|true|yes)$/i.test(String(process.env.SEED_FRESH || '1')));

function rewriteSql(sql) {
  if (isSqlServer) {
    return sql.replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/gi, 'INSERT INTO');
  }
  return sql;
}

const now = new Date().toISOString();
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();

const results = {};
let pending = 0;
const done = () => {
  if (--pending <= 0) {
    console.log('\n✅ Seed completed. Rows inserted per table:');
    Object.entries(results).sort((a, b) => a[0].localeCompare(b[0])).forEach(([table, count]) => {
      console.log(`  ${table}: ${count}`);
    });
    process.exit(0);
  }
};

const exec = (label, sql, params) => {
  pending++;
  const finalSql = rewriteSql(sql);
  db.run(finalSql, params, (err) => {
    if (err && !err.message?.includes('UNIQUE') && !err.message?.includes('already exists') && !err.message?.includes('duplicate') && !err.message?.includes('Violation of UNIQUE') && !err.message?.includes('no such table')) {
      console.error(`Error [${label}]:`, err.message);
    } else if (err && err.message?.includes('no such table')) {
      console.error(`Table missing [${label}]: ${err.message}`);
    }
    if (!err || err.message?.includes('UNIQUE') || err.message?.includes('already exists') || err.message?.includes('duplicate') || err.message?.includes('Violation of UNIQUE')) {
      results[label] = (results[label] || 0) + 1;
    }
    done();
  });
};

console.log('⏳ Waiting for database connection and schema migrations...');
(db.ready || Promise.resolve()).then(() => {
  const runSeedData = () => {
  console.log('🚀 Seeding data...\n');

  // 1. Categories
  const categories = ['شاشات', 'بطاريات', 'شواحن', 'كابلات', 'اكسسوارات', 'قطع غيار', 'سماعات', 'كاميرات', 'حافظات', 'أجهزة لوحية'];
  categories.forEach((name) => exec('categories', 'INSERT OR IGNORE INTO categories (name) VALUES (?)', [name]));

  // 2. Expense Categories
  const expenseCategories = [
    { ar: 'إيجار', en: 'Rent' }, { ar: 'كهرباء', en: 'Electricity' }, { ar: 'رواتب', en: 'Salaries' },
    { ar: 'صيانة', en: 'Maintenance' }, { ar: 'تسويق', en: 'Marketing' }, { ar: 'نقل', en: 'Transport' },
    { ar: 'اتصالات', en: 'Telecom' }, { ar: 'قرطاسية', en: 'Stationery' },
  ];
  expenseCategories.forEach(({ ar, en }) => exec('expenseCategories', 'INSERT INTO expense_categories (nameAr, nameEn) VALUES (?, ?)', [ar, en]));

  // 3. Roles
  exec('roles', 'INSERT OR IGNORE INTO roles (name, permissions) VALUES (?, ?)', ['admin', '["all"]']);
  exec('roles', 'INSERT OR IGNORE INTO roles (name, permissions) VALUES (?, ?)', ['employee', '["view_dashboard","view_products","view_sales","view_pos","create_sales","create_suspended_sales","cancel_suspended_sales","view_returns","create_returns","view_customers","create_customers","view_external_purchase","create_external_purchase","view_lost_items","create_lost_items","view_damage_warehouse","manage_damage_warehouse","view_employee_warehouses","view_customer_requests","create_customer_requests","edit_customer_request_prices"]']);

  // 4. Products
  const products = [
    { name: 'شاشة سامسونج 24 إنش', category: 'شاشات', price: 180, cost: 140, stock: 25, minStock: 5 },
    { name: 'شاشة إل جي 27 إنش', category: 'شاشات', price: 220, cost: 170, stock: 15, minStock: 3 },
    { name: 'شاشة ديل 22 إنش', category: 'شاشات', price: 150, cost: 115, stock: 20, minStock: 4 },
    { name: 'بطارية لاب توب HP', category: 'بطاريات', price: 55, cost: 35, stock: 30, minStock: 10 },
    { name: 'بطارية لاب توب Lenovo', category: 'بطاريات', price: 50, cost: 32, stock: 25, minStock: 8 },
    { name: 'بطارية لاب توب Dell', category: 'بطاريات', price: 60, cost: 38, stock: 20, minStock: 5 },
    { name: 'بطارية جوال iPhone 13', category: 'بطاريات', price: 45, cost: 28, stock: 40, minStock: 10 },
    { name: 'بطارية جوال Samsung S22', category: 'بطاريات', price: 40, cost: 25, stock: 35, minStock: 10 },
    { name: 'شاحن لاب توب HP 65W', category: 'شواحن', price: 35, cost: 20, stock: 50, minStock: 10 },
    { name: 'شاحن لاب توب Lenovo 65W', category: 'شواحن', price: 35, cost: 20, stock: 40, minStock: 8 },
    { name: 'شاحن جوال سريع 20W', category: 'شواحن', price: 15, cost: 8, stock: 100, minStock: 20 },
    { name: 'شاحن سيارة USB', category: 'شواحن', price: 12, cost: 6, stock: 60, minStock: 15 },
    { name: 'كابل USB-C', category: 'كابلات', price: 8, cost: 4, stock: 200, minStock: 30 },
    { name: 'كابل HDMI 2 متر', category: 'كابلات', price: 10, cost: 5, stock: 80, minStock: 20 },
    { name: 'كابل Lightning', category: 'كابلات', price: 9, cost: 4.5, stock: 150, minStock: 25 },
    { name: 'كابل شبكة Cat6 3م', category: 'كابلات', price: 7, cost: 3.5, stock: 100, minStock: 20 },
    { name: 'ماوس لاسلكي Logitech', category: 'اكسسوارات', price: 25, cost: 15, stock: 45, minStock: 10 },
    { name: 'لوحة مفاتيح ميكانيكية', category: 'اكسسوارات', price: 40, cost: 25, stock: 30, minStock: 8 },
    { name: 'تابعة كهرباء 6 منافذ', category: 'اكسسوارات', price: 18, cost: 10, stock: 55, minStock: 15 },
    { name: 'حامل لاب توب', category: 'اكسسوارات', price: 30, cost: 18, stock: 35, minStock: 10 },
    { name: 'قرص صلب خارجي 1TB', category: 'قطع غيار', price: 65, cost: 42, stock: 20, minStock: 5 },
    { name: 'رام لاب توب 8GB DDR4', category: 'قطع غيار', price: 30, cost: 18, stock: 40, minStock: 10 },
    { name: 'معالج Intel i5', category: 'قطع غيار', price: 200, cost: 150, stock: 10, minStock: 3 },
    { name: 'مروحة لاب توب', category: 'قطع غيار', price: 15, cost: 8, stock: 25, minStock: 5 },
    { name: 'سماعة بلوتوث', category: 'سماعات', price: 22, cost: 12, stock: 60, minStock: 15 },
    { name: 'سماعة سلكية', category: 'سماعات', price: 10, cost: 5, stock: 80, minStock: 20 },
    { name: 'كاميرا مراقبة داخلية', category: 'كاميرات', price: 50, cost: 30, stock: 25, minStock: 5 },
    { name: 'كاميرا ويب HD', category: 'كاميرات', price: 35, cost: 20, stock: 30, minStock: 8 },
    { name: 'حافظة جوال iPhone 14', category: 'حافظات', price: 12, cost: 6, stock: 70, minStock: 15 },
    { name: 'حافظة جوال Samsung S23', category: 'حافظات', price: 12, cost: 6, stock: 60, minStock: 15 },
    { name: 'حافظة لاب توب 15.6', category: 'حافظات', price: 25, cost: 14, stock: 30, minStock: 8 },
    { name: 'تابلت Samsung A8', category: 'أجهزة لوحية', price: 250, cost: 180, stock: 12, minStock: 3 },
    { name: 'تابلت Lenovo M10', category: 'أجهزة لوحية', price: 200, cost: 145, stock: 15, minStock: 3 },
  ];
  products.forEach(({ name, category, price, cost, stock, minStock }) => {
    exec('products', `INSERT INTO products (name, category, price, discount, minSellPrice, cost, stock, minStock, barcode, versions, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, category, price, 0, Math.round(cost * 1.1 * 100) / 100, cost, stock, minStock,
       String(Math.floor(100000 + Math.random() * 900000)), '[]', now, now]);
  });

  // 5. Employees
  const employees = [
    { name: 'أحمد محمد', username: 'ahmed', role: 'admin', salary: 1500, phone: '0791234567' },
    { name: 'سارة علي', username: 'sara', role: 'employee', salary: 800, phone: '0792345678' },
    { name: 'خالد عمر', username: 'khaled', role: 'employee', salary: 750, phone: '0793456789' },
    { name: 'نور حسن', username: 'noor', role: 'employee', salary: 700, phone: '0794567890' },
    { name: 'محمود عبدالله', username: 'mahmoud', role: 'employee', salary: 850, phone: '0795678901' },
    { name: 'ليلى إبراهيم', username: 'laila', role: 'employee', salary: 650, phone: '0796789012' },
    { name: 'يوسف أحمد', username: 'yousef', role: 'employee', salary: 900, phone: '0797890123' },
    { name: 'مريم سامي', username: 'maryam', role: 'employee', salary: 600, phone: '0798901234' },
  ];
  employees.forEach(({ name, username, role, salary, phone }) => {
    exec('employees', `INSERT OR IGNORE INTO employees (name, username, password, phone, role, salary, startDate, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, username, username, phone, role, salary, daysAgo(90), 'active']);
  });

  // employee_warehouses filled via withdrawals in seed-scenarios.js

  // 7. Customers
  const customers = [
    { name: 'محمد أحمد', phone: '0791111111' }, { name: 'فاطمة حسن', phone: '0792222222' },
    { name: 'علي رضا', phone: '0793333333' }, { name: 'نورة سعيد', phone: '0794444444' },
    { name: 'عمر خالد', phone: '0795555555' }, { name: 'هدى محمود', phone: '0796666666' },
    { name: 'باسل يوسف', phone: '0797777777' }, { name: 'رانية إبراهيم', phone: '0798888888' },
    { name: 'سامي عادل', phone: '0799999999' }, { name: 'دينا وليد', phone: '0781111111' },
    { name: 'كريم شادي', phone: '0782222222' }, { name: 'سلمى فادي', phone: '0783333333' },
    { name: 'جمال أنور', phone: '0784444444' }, { name: 'هند جورج', phone: '0785555555' },
    { name: 'رياض نعيم', phone: '0786666666' },
  ];
  customers.forEach(({ name, phone }) => exec('customers', `INSERT INTO customers (name, phone, totalPurchases, lastPurchaseDate) VALUES (?, ?, ?, ?)`,
    [name, phone, 0, null]));

  // 8. Suppliers
  const suppliers = [
    { name: 'شركة التقنية المتطورة', phone: '064444111', notes: 'مورد رئيسي للإلكترونيات' },
    { name: 'مؤسسة الإبداع الرقمي', phone: '064444222', notes: 'متخصص في الشاشات والبطاريات' },
    { name: 'شركة المستقبل للتجارة', phone: '064444333', notes: 'مورد الكابلات والشواحن' },
    { name: 'مستودع الإلكترونيات', phone: '064444444', notes: 'مورد عام لقطع الغيار' },
    { name: 'شركة الأجهزة المحدودة', phone: '064444555', notes: 'مورد الأجهزة اللوحية والملحقات' },
  ];
  suppliers.forEach(({ name, phone, notes }) => exec('suppliers', `INSERT INTO suppliers (name, phone, notes, createdAt) VALUES (?, ?, ?, ?)`, [name, phone, notes, now]));

  // Transactions (sales, withdrawals, warehouses, external purchases, returns, …)
  // → server/scripts/seed-scenarios.js via API (correct stock flows)

  // App Settings
  exec('appSettings', 'INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES (?, ?)', ['app_name', 'FLASHA']);
  exec('appSettings', 'INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES (?, ?)', ['company_name', 'FLASHA ERP']);
  exec('appSettings', 'INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES (?, ?)', ['currency', 'دينار أردني']);
  exec('appSettings', 'INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES (?, ?)', ['tax_rate', '0']);
  exec('appSettings', 'INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES (?, ?)', ['session_idle_timeout_minutes', '60']);

  };

  const clearTables = [
    'stock_movements', 'damage_records', 'sale_items', 'sale_payments',
    'transfer_items', 'withdrawal_items', 'return_items',
    'lost_items', 'external_purchases', 'customer_requests', 'notifications',
    'sales', 'transfers', 'withdrawals', 'returns',
    'employee_warehouses', 'expenses', 'cash', 'product_stock_additions',
    'products', 'customers', 'suppliers', 'categories', 'expense_categories',
    'employees', 'roles', 'app_settings',
  ];

  const clearAllTables = (cb) => {
    let i = 0;
    const next = () => {
      if (i >= clearTables.length) {
        if (isSqlServer) return cb();
        db.run('DELETE FROM sqlite_sequence', () => {
          db.run('PRAGMA foreign_keys = ON', () => cb());
        });
        return;
      }
      const table = clearTables[i++];
      db.run(`DELETE FROM ${table}`, () => next());
    };
    if (isSqlServer) {
      next();
      return;
    }
    db.run('PRAGMA foreign_keys = OFF', () => {
      next();
    });
  };

  if (freshSeed) {
    console.log('🧹 Clearing existing data before seed...');
    clearAllTables(runSeedData);
  } else {
    runSeedData();
  }
});
