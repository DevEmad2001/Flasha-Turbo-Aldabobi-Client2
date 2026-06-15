/**
 * Seed module — exports a function to register the POST /seed route.
 */

const SEED_SECRET = String(process.env.SEED_SECRET || 'flashaseed2026');

function runSeed(app, db, isPostgres, isSqlServer) {
  const now = new Date().toISOString();
  const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();
  const opts = { isPostgres, isSqlServer };

  const rewriteSql = (sql) => {
    if (isSqlServer) return sql.replace(/\bINSERT\s+OR\s+IGNORE\s+INTO\b/gi, 'INSERT INTO');
    return sql;
  };

  app.post('/seed', (req, res) => {
    const { secret } = req.body;
    if (secret !== SEED_SECRET) {
      return res.status(403).json({ error: 'Invalid seed secret' });
    }

    const results = {};
    const queue = [];
    const exec = (label, sql, params) => {
      queue.push({ label, sql: rewriteSql(sql), params });
    };
    const runNext = () => {
      const task = queue.shift();
      if (!task) return res.json({ message: 'Seed completed', results });
      db.run(task.sql, task.params, (err) => {
        if (err && !err.message?.includes('UNIQUE') && !err.message?.includes('already exists') && !err.message?.includes('duplicate') && !err.message?.includes('Violation of UNIQUE')) {
          console.error(`Seed error [${task.label}]:`, err.message);
        }
        results[task.label] = (results[task.label] || 0) + (err ? 0 : 1);
        runNext();
      });
    };

    // 1. Categories
    const categories = [
      'شاشات', 'بطاريات', 'شواحن', 'كابلات', 'اكسسوارات', 'قطع غيار',
      'سماعات', 'كاميرات', 'حافظات', 'أجهزة لوحية'
    ];
    categories.forEach((name) => {
      exec('categories', 'INSERT OR IGNORE INTO categories (name) VALUES (?)', [name]);
    });

    // 2. Expense Categories
    const expenseCategories = [
      { ar: 'إيجار', en: 'Rent' },
      { ar: 'كهرباء', en: 'Electricity' },
      { ar: 'رواتب', en: 'Salaries' },
      { ar: 'صيانة', en: 'Maintenance' },
      { ar: 'تسويق', en: 'Marketing' },
      { ar: 'نقل', en: 'Transport' },
      { ar: 'اتصالات', en: 'Telecom' },
      { ar: 'قرطاسية', en: 'Stationery' },
    ];
    expenseCategories.forEach(({ ar, en }) => {
      exec('expenseCategories', 'INSERT INTO expense_categories (nameAr, nameEn) VALUES (?, ?)', [ar, en]);
    });

    // 3. Roles
    exec('roles', 'INSERT OR IGNORE INTO roles (name, permissions) VALUES (?, ?)', ['admin', '["all"]']);
    exec('roles', 'INSERT OR IGNORE INTO roles (name, permissions) VALUES (?, ?)', ['employee', '["view_dashboard","view_products","view_sales","view_pos","create_sales","create_suspended_sales","cancel_suspended_sales","view_returns","create_returns","view_customers","create_customers","view_external_purchase","create_external_purchase","view_lost_items","create_lost_items","view_damage_warehouse","manage_damage_warehouse","view_employee_warehouses","view_customer_requests","create_customer_requests","edit_customer_request_prices"]']);

    // 4. Products (30+ items)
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
      exec('products', `INSERT INTO products (name, category, price, discount, minSellPrice, cost, stock, minStock, barcode, versions, createdAt, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      exec('employees', `INSERT OR IGNORE INTO employees (name, username, password, phone, role, salary, startDate, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [name, username, username, phone, role, salary, daysAgo(90), 'active']);
    });

    // 6. Employee Warehouses (assign first 15 products to each employee incl. admin for exchange tests)
    for (let eid = 1; eid <= 8; eid++) {
      for (let pid = 1; pid <= 15; pid++) {
        const qty = Math.floor(Math.random() * 15) + 3;
        const cost = 5 + Math.random() * 30;
        exec('employeeWarehouses', `INSERT OR IGNORE INTO employee_warehouses (employeeId, productId, quantity, cost, priceVip, priceMid, priceLow)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [String(eid), String(pid), qty, Math.round(cost * 100) / 100,
           Math.round(cost * 2 * 100) / 100,
           Math.round(cost * 1.7 * 100) / 100,
           Math.round(cost * 1.4 * 100) / 100]);
      }
    }

    // 7. Customers
    const customers = [
      { name: 'محمد أحمد', phone: '0791111111' },
      { name: 'فاطمة حسن', phone: '0792222222' },
      { name: 'علي رضا', phone: '0793333333' },
      { name: 'نورة سعيد', phone: '0794444444' },
      { name: 'عمر خالد', phone: '0795555555' },
      { name: 'هدى محمود', phone: '0796666666' },
      { name: 'باسل يوسف', phone: '0797777777' },
      { name: 'رانية إبراهيم', phone: '0798888888' },
      { name: 'سامي عادل', phone: '0799999999' },
      { name: 'دينا وليد', phone: '0781111111' },
      { name: 'كريم شادي', phone: '0782222222' },
      { name: 'سلمى فادي', phone: '0783333333' },
      { name: 'جمال أنور', phone: '0784444444' },
      { name: 'هند جورج', phone: '0785555555' },
      { name: 'رياض نعيم', phone: '0786666666' },
    ];
    customers.forEach(({ name, phone }, i) => {
      exec('customers', `INSERT INTO customers (name, phone, totalPurchases, lastPurchaseDate) VALUES (?, ?, ?, ?)`,
        [name, phone, Math.round(Math.random() * 5000 * 100) / 100, daysAgo(Math.floor(Math.random() * 60))]);
    });

    // 8. Suppliers
    const suppliers = [
      { name: 'شركة التقنية المتطورة', phone: '064444111', notes: 'مورد رئيسي للإلكترونيات' },
      { name: 'مؤسسة الإبداع الرقمي', phone: '064444222', notes: 'متخصص في الشاشات والبطاريات' },
      { name: 'شركة المستقبل للتجارة', phone: '064444333', notes: 'مورد الكابلات والشواحن' },
      { name: 'مستودع الإلكترونيات', phone: '064444444', notes: 'مورد عام لقطع الغيار' },
      { name: 'شركة الأجهزة المحدودة', phone: '064444555', notes: 'مورد الأجهزة اللوحية والملحقات' },
    ];
    suppliers.forEach(({ name, phone, notes }) => {
      exec('suppliers', `INSERT INTO suppliers (name, phone, notes, createdAt) VALUES (?, ?, ?, ?)`,
        [name, phone, notes, now]);
    });

    // 9. Sales (20+ sales)
    const paymentMethods = ['نقدا', 'بطاقة', 'شبكة', 'أقساط'];
    const currencies = ['دينار', 'دولار'];
    const saleStatuses = ['مكتمل', 'مكتمل', 'مكتمل', 'مكتمل', 'معلق'];
    const saleTotals = [120, 250, 430, 175, 310, 560, 90, 680, 340, 215, 780, 145, 495, 370, 620, 280, 510, 165, 390, 720, 440, 195, 550, 130, 460];
    saleTotals.forEach((total, i) => {
      const cid = String(Math.floor(Math.random() * 15) + 1);
      const eid = String(Math.floor(Math.random() * 8) + 1);
      const method = paymentMethods[Math.floor(Math.random() * paymentMethods.length)];
      const paid = method === 'نقدا' ? total : Math.round(total * 0.6 * 100) / 100;
      const status = saleStatuses[Math.floor(Math.random() * saleStatuses.length)];
      const saleDate = daysAgo(Math.floor(Math.random() * 30));
      exec('sales', `INSERT INTO sales (total, discount, paymentMethod, paidAmount, remainingAmount, status, employeeId, employeeName, customerId, customerName, createdAt, dueDate)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [total, 0, method, paid, Math.round((total - paid) * 100) / 100, status, eid,
         employees.find((_, j) => String(j + 1) === eid)?.name || 'موظف',
         cid, customers.find((_, j) => String(j + 1) === cid)?.name || 'عميل',
         saleDate, method === 'أقساط' ? daysAgo(Math.floor(Math.random() * 30) - 30) : null]);
    });

    // 9b. Suspended invoices (فاتورة معلقة — status=suspended)
    const suspendedSales = [
      { total: 180, customerIdx: 0, employeeIdx: 0, productIdx: 0, qty: 1, notes: 'بانتظار اختيار اللون — فاتورة معلقة', days: 1 },
      { total: 220, customerIdx: 1, employeeIdx: 0, productIdx: 1, qty: 1, notes: 'حجز شاشة — بانتظار الدفع', days: 2 },
      { total: 55, customerIdx: 2, employeeIdx: 1, productIdx: 3, qty: 1, notes: 'العميل سيعود غداً للدفع', days: 0 },
      { total: 35, customerIdx: 5, employeeIdx: 1, productIdx: 8, qty: 1, notes: 'حجز شاحن — بانتظار الدفع', days: 1 },
      { total: 45, customerIdx: 4, employeeIdx: 2, productIdx: 6, qty: 1, notes: 'معلق حتى استلام البطارية', days: 0 },
    ];
    const suspendedSaleStartId = saleTotals.length + 1;
    suspendedSales.forEach((s, i) => {
      const cid = String(s.customerIdx + 1);
      const eid = String(s.employeeIdx + 1);
      const emp = employees[s.employeeIdx];
      const cust = customers[s.customerIdx];
      const saleDate = daysAgo(s.days);
      const mainStock = s.employeeIdx === 0 ? 1 : 0;
      exec('suspendedSales', `INSERT INTO sales (total, discount, paymentMethod, paidAmount, remainingAmount, status, employeeId, employeeName, customerId, customerName, createdAt, mainStockSale, final_total, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [s.total, 0, 'suspended', 0, s.total, 'suspended', eid, emp?.name || 'موظف', cid, cust?.name || 'عميل',
          saleDate, mainStock, s.total, s.notes]);
      const p = products[s.productIdx];
      exec('suspendedSaleItems', `INSERT INTO sale_items (saleId, productId, productName, quantity, price, cost)
        VALUES (?, ?, ?, ?, ?, ?)`,
        [suspendedSaleStartId + i, String(s.productIdx + 1), p.name, s.qty, p.price, p.cost]);
    });

    // 10. Sale Items (2-5 items per sale)
    for (let sid = 1; sid <= saleTotals.length; sid++) {
      const itemCount = Math.floor(Math.random() * 4) + 2;
      for (let j = 0; j < itemCount; j++) {
        const prodIdx = Math.floor(Math.random() * products.length);
        const p = products[prodIdx];
        const qty = Math.floor(Math.random() * 3) + 1;
        exec('saleItems', `INSERT INTO sale_items (saleId, productId, productName, quantity, price, cost)
          VALUES (?, ?, ?, ?, ?, ?)`,
          [sid, String(prodIdx + 1), p.name, qty, p.price, p.cost]);
      }
    }

    // 11. Sale Payments
    for (let sid = 1; sid <= saleTotals.length; sid++) {
      const payCount = Math.floor(Math.random() * 2) + 1;
      for (let p = 0; p < payCount; p++) {
        exec('salePayments', `INSERT INTO sale_payments (saleId, amount, date, employeeId, employeeName)
          VALUES (?, ?, ?, ?, ?)`,
          [sid, Math.round(Math.random() * 200 * 100) / 100, daysAgo(Math.floor(Math.random() * 30)),
           String(Math.floor(Math.random() * 8) + 1), 'موظف']);
      }
    }

    // 12. Expenses
    const expenseDescs = [
      'فاتورة كهرباء', 'إيجار المحل', 'صيانة مكيف', 'رواتب الموظفين',
      'حملة إعلانية فيسبوك', 'تعبئة وقود', 'فاتورة اتصالات', 'قرطاسية ومطابع',
      'صيانة كمبيوتر', 'تأمين المحل', 'اشتراك برامج محاسبة', 'نقل بضائع',
      'تنظيف المحل', 'دهان واجهة المحل', 'تجديد رخصة'
    ];
    expenseDescs.forEach((desc, i) => {
      const cat = expenseCategories[i % expenseCategories.length];
      exec('expenses', `INSERT INTO expenses (description, amount, category, date, employeeId, employeeName, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [desc, Math.round((Math.random() * 500 + 20) * 100) / 100, cat.ar, daysAgo(Math.floor(Math.random() * 60)),
         '1', 'أحمد محمد', '']);
    });

    // 13. Cash
    for (let i = 0; i < 15; i++) {
      const type = Math.random() > 0.5 ? 'income' : 'expense';
      exec('cash', `INSERT INTO cash (type, amount, description, category, date, createdAt, employeeId, employeeName)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [type, Math.round((Math.random() * 1000 + 10) * 100) / 100,
         type === 'income' ? 'إيراد مبيعات' : 'مصروف نقدي',
         type === 'income' ? 'مبيعات' : 'مصروفات',
         daysAgo(Math.floor(Math.random() * 30)), now, '1', 'أحمد محمد']);
    }

    // 14. Transfers
    const transferStatuses = ['مكتمل', 'مكتمل', 'مكتمل', 'قيد التنفيذ', 'معلق'];
    for (let i = 1; i <= 5; i++) {
      const fromEid = String(Math.floor(Math.random() * 7) + 2);
      const toEid = String(Math.floor(Math.random() * 7) + 2);
      exec('transfers', `INSERT INTO transfers (fromEmployeeId, fromEmployeeName, toEmployeeId, toEmployeeName, date, status)
        VALUES (?, ?, ?, ?, ?, ?)`,
        [fromEid, employees.find((_, j) => String(j + 1) === fromEid)?.name || '', toEid,
         employees.find((_, j) => String(j + 1) === toEid)?.name || '', daysAgo(Math.floor(Math.random() * 20)),
         transferStatuses[Math.floor(Math.random() * transferStatuses.length)]]);
    }

    // 15. Transfer Items
    for (let tid = 1; tid <= 5; tid++) {
      const itemCount = Math.floor(Math.random() * 3) + 1;
      for (let j = 0; j < itemCount; j++) {
        const prodIdx = Math.floor(Math.random() * products.length);
        exec('transferItems', `INSERT INTO transfer_items (transferId, productId, name, quantity, availableStock)
          VALUES (?, ?, ?, ?, ?)`,
          [tid, String(prodIdx + 1), products[prodIdx].name, Math.floor(Math.random() * 5) + 1, 10]);
      }
    }

    // 16. Withdrawals
    const withdrawalStatuses = ['مكتمل', 'مكتمل', 'مكتمل', 'مكتمل', 'جزئي', 'معلق', 'مكتمل', 'مكتمل'];
    for (let i = 0; i < 8; i++) {
      const eid = String(Math.floor(Math.random() * 7) + 2);
      const emp = employees.find((_, j) => String(j + 1) === eid);
      exec('withdrawals', `INSERT INTO withdrawals (employeeId, employeeName, employeeRole, date, status, totalValue, soldValue)
        VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [eid, emp?.name || '', emp?.role || 'employee', daysAgo(Math.floor(Math.random() * 20)),
         withdrawalStatuses[i], Math.round((Math.random() * 500 + 50) * 100) / 100,
         Math.round(Math.random() * 400 * 100) / 100]);
    }

    // 17. Withdrawal Items
    for (let wid = 1; wid <= 8; wid++) {
      const itemCount = Math.floor(Math.random() * 4) + 2;
      for (let j = 0; j < itemCount; j++) {
        const prodIdx = Math.floor(Math.random() * products.length);
        const p = products[prodIdx];
        exec('withdrawalItems', `INSERT INTO withdrawal_items (withdrawalId, productId, name, quantity, price, minSellPrice)
          VALUES (?, ?, ?, ?, ?, ?)`,
          [wid, String(prodIdx + 1), p.name, Math.floor(Math.random() * 3) + 1, p.price, p.cost]);
      }
    }

    // 18. Returns
    const returnReasons = ['عطل في المنتج', 'غير مطابق للوصف', 'تلف أثناء الشحن', 'خطأ في الطلب', 'استبدال'];
    for (let i = 0; i < 10; i++) {
      const cid = String(Math.floor(Math.random() * 15) + 1);
      const eid = String(Math.floor(Math.random() * 7) + 2);
      const emp = employees.find((_, j) => String(j + 1) === eid);
      exec('returns', `INSERT INTO returns (returnType, reason, damage_reason, employeeId, employeeName, customerId, customerName, date, status, adminAction)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [Math.random() > 0.5 ? 'عميل' : 'مستودعي', returnReasons[Math.floor(Math.random() * returnReasons.length)],
         null, eid, emp?.name || '', cid,
         customers.find((_, j) => String(j + 1) === cid)?.name || '',
         daysAgo(Math.floor(Math.random() * 15)), 'مقبول', 'warehouse']);
    }

    // 19. Return Items
    for (let rid = 1; rid <= 10; rid++) {
      const itemCount = Math.floor(Math.random() * 3) + 1;
      for (let j = 0; j < itemCount; j++) {
        const prodIdx = Math.floor(Math.random() * products.length);
        const p = products[prodIdx];
        exec('returnItems', `INSERT INTO return_items (returnId, productId, productName, quantity)
          VALUES (?, ?, ?, ?)`,
          [rid, String(prodIdx + 1), p.name, Math.floor(Math.random() * 2) + 1]);
      }
    }

    // 20. Lost Items
    const lostReasons = ['فقدان أثناء النقل', 'خطأ في الجرد', 'سرقة', 'تلف ولم يتم تسجيله', 'خطأ في الإدخال'];
    for (let i = 0; i < 8; i++) {
      const prodIdx = Math.floor(Math.random() * products.length);
      const p = products[prodIdx];
      const empIdx = Math.floor(Math.random() * employees.length);
      const emp = employees[empIdx];
      const sellerId = String(empIdx + 1);
      exec('lostItems', `INSERT INTO lost_items (productId, productName, quantity, dateLost, notes, createdBy, createdAt, employeeId, employeeName, costPrice, salePrice, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'missing')`,
        [String(prodIdx + 1), p.name, Math.floor(Math.random() * 3) + 1,
         daysAgo(Math.floor(Math.random() * 30)),
         lostReasons[Math.floor(Math.random() * lostReasons.length)],
         emp.name, now, sellerId, emp.name, p.cost, p.price]);
    }

    // 21. External Purchases
    const extStatuses = ['مكتمل', 'مكتمل', 'قيد التنفيذ', 'معلق', 'مكتمل', 'مكتمل', 'ملغي', 'مكتمل'];
    for (let i = 0; i < 8; i++) {
      const eid = String(Math.floor(Math.random() * 7) + 2);
      const emp = employees.find((_, j) => String(j + 1) === eid);
      exec('externalPurchases', `INSERT INTO external_purchases (productName, quantity, totalCost, supplier, invoiceNumber, date, notes, status, employeeId, employeeName)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [products[Math.floor(Math.random() * products.length)].name, Math.floor(Math.random() * 20) + 5,
         Math.round((Math.random() * 1000 + 100) * 100) / 100,
         suppliers[Math.floor(Math.random() * suppliers.length)].name,
         `INV-${String(1000 + i)}`, daysAgo(Math.floor(Math.random() * 30)), '', extStatuses[i],
         eid, emp?.name || '']);
    }

    // 22. Customer Requests
    const requestStatuses = ['قيد الانتظار', 'تم التواصل', 'تم التوفير', 'ملغي'];
    const requestProducts = ['لاب توب HP', 'آيفون 15', 'سامسونج تاب S9', 'شاشة 32 إنش', 'طابعة', 'ماسح ضوئي', 'سماعة لاسلكية', 'كاميرا تصوير'];
    for (let i = 0; i < 8; i++) {
      exec('customerRequests', `INSERT INTO customer_requests (customerName, customerPhone, productDescription, quantity, notes, date, status, requestedBy)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [customers[Math.floor(Math.random() * customers.length)].name,
         customers[Math.floor(Math.random() * customers.length)].phone,
         requestProducts[i], Math.floor(Math.random() * 3) + 1, '',
         daysAgo(Math.floor(Math.random() * 30)),
         requestStatuses[Math.floor(Math.random() * requestStatuses.length)],
         employees[Math.floor(Math.random() * employees.length)].name]);
    }

    // 23. Notifications
    const notifications = [
      { type: 'low_stock', titleAr: 'تنبيه مخزون منخفض', titleEn: 'Low Stock Alert', messageAr: 'مخزون منتج سامسونج منخفض', messageEn: 'Samsung product stock is low', priority: 'high' },
      { type: 'return', titleAr: 'مرتجع جديد', titleEn: 'New Return', messageAr: 'تم استلام مرتجع من عميل', messageEn: 'Return received from customer', priority: 'medium' },
      { type: 'sale', titleAr: 'بيع كبير', titleEn: 'Big Sale', messageAr: 'تم تسجيل فاتورة بقيمة 500 دينار', messageEn: 'Invoice of 500 JOD recorded', priority: 'low' },
      { type: 'system', titleAr: 'تحديث النظام', titleEn: 'System Update', messageAr: 'تم تحديث قاعدة البيانات', messageEn: 'Database updated successfully', priority: 'low' },
      { type: 'withdrawal', titleAr: 'سحوبات معلقة', titleEn: 'Pending Withdrawals', messageAr: 'هناك سحوبات بانتظار الموافقة', messageEn: 'There are pending withdrawals', priority: 'medium' },
      { type: 'damage', titleAr: 'إتلاف منتج', titleEn: 'Product Damaged', messageAr: 'تم تسجيل منتج تالف في مستودع الإتلاف', messageEn: 'Damaged product recorded', priority: 'high' },
      { type: 'employee', titleAr: 'موظف جديد', titleEn: 'New Employee', messageAr: 'تم إضافة موظف جديد للنظام', messageEn: 'New employee added to system', priority: 'low' },
      { type: 'low_stock', titleAr: 'تنبيه مخزون منخفض', titleEn: 'Low Stock Alert', messageAr: 'مخزون بطاريات HP منخفض', messageEn: 'HP batteries stock is low', priority: 'high' },
      { type: 'transfer', titleAr: 'تحويل مخزون', titleEn: 'Stock Transfer', messageAr: 'تم تحويل منتجات بين الموظفين', messageEn: 'Products transferred between employees', priority: 'medium' },
      { type: 'system', titleAr: 'نسخ احتياطي', titleEn: 'Backup', messageAr: 'تم إنشاء نسخة احتياطية للنظام', messageEn: 'System backup created', priority: 'low' },
    ];
    notifications.forEach(({ type, titleAr, titleEn, messageAr, messageEn, priority }) => {
      exec('notifications', `INSERT INTO notifications (type, titleAr, titleEn, messageAr, messageEn, date, isRead, priority)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [type, titleAr, titleEn, messageAr, messageEn, daysAgo(Math.floor(Math.random() * 14)),
         Math.random() > 0.5 ? 1 : 0, priority]);
    });

    // 24. Damage Records
    const damageSources = ['Return', 'Product', 'Inspection'];
    for (let i = 0; i < 10; i++) {
      const prodIdx = Math.floor(Math.random() * products.length);
      const p = products[prodIdx];
      const qty = Math.floor(Math.random() * 3) + 1;
      exec('damageRecords', `INSERT INTO damage_records (productId, productName, quantity, unitPrice, total, reason, sourceType, sourceId, createdBy, createdAt, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [String(prodIdx + 1), p.name, qty, p.cost, Math.round(p.cost * qty * 100) / 100,
         'تلف أثناء المعالجة', damageSources[Math.floor(Math.random() * damageSources.length)],
         String(100 + i), 'أحمد محمد', daysAgo(Math.floor(Math.random() * 30)),
         `سبب الإتلاف: ${returnReasons[Math.floor(Math.random() * returnReasons.length)]}`]);
    }

    // 25. Stock Movements
    const movementTypes = ['in', 'out', 'in', 'out', 'transfer', 'adjustment'];
    const refTypes = ['purchase', 'sale', 'return', 'withdrawal', 'transfer', 'manual'];
    for (let i = 0; i < 20; i++) {
      const prodIdx = Math.floor(Math.random() * products.length);
      const p = products[prodIdx];
      exec('stockMovements', `INSERT INTO stock_movements (productId, productName, movementType, quantity, referenceType, referenceId, employeeId, employeeName, notes, createdAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [String(prodIdx + 1), p.name, movementTypes[Math.floor(Math.random() * movementTypes.length)],
         Math.floor(Math.random() * 10) + 1, refTypes[Math.floor(Math.random() * refTypes.length)],
         String(100 + i), '1', 'أحمد محمد', '', daysAgo(Math.floor(Math.random() * 30))]);
    }

    // 26. App Settings
    exec('appSettings', 'INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES (?, ?)', ['app_name', 'FLASHA']);
    exec('appSettings', 'INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES (?, ?)', ['company_name', 'FLASHA ERP']);
    exec('appSettings', 'INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES (?, ?)', ['currency', 'دينار أردني']);
    exec('appSettings', 'INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES (?, ?)', ['tax_rate', '0']);
    exec('appSettings', 'INSERT OR IGNORE INTO app_settings (setting_key, setting_value) VALUES (?, ?)', ['session_idle_timeout_minutes', '60']);
    runNext();
  });
}

module.exports = { runSeed };
