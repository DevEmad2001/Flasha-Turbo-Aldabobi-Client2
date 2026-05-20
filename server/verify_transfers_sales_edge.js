
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const dbPath = path.resolve(__dirname, 'mq.db');

// Helper to run DB queries
function run(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
}

function get(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

function all(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

const API_URL = 'http://localhost:3001';

const getStock = (employeeId, productId, db) => {
  return new Promise((resolve, reject) => {
    const queries = [
      `SELECT SUM(quantity) as total FROM withdrawal_items wi JOIN withdrawals w ON w.id = wi.withdrawalId WHERE w.employeeId = ? AND wi.productId = ? AND w.status != 'مرفوض'`,
      `SELECT SUM(quantity) as total FROM transfer_items ti JOIN transfers t ON t.id = ti.transferId WHERE t.toEmployeeId = ? AND ti.productId = ? AND t.status = 'مكتمل'`,
      `SELECT SUM(quantity) as total FROM return_items ri JOIN returns r ON r.id = ri.returnId WHERE r.employeeId = ? AND ri.productId = ? AND r.returnType = 'عميل' AND r.status = 'مقبول'`,
      `SELECT SUM(quantity) as total FROM sale_items si JOIN sales s ON s.id = si.saleId WHERE s.employeeId = ? AND si.productId = ? AND s.status != 'مرفوض'`,
      `SELECT SUM(quantity) as total FROM transfer_items ti JOIN transfers t ON t.id = ti.transferId WHERE t.fromEmployeeId = ? AND ti.productId = ? AND t.status = 'مكتمل'`,
      `SELECT SUM(quantity) as total FROM return_items ri JOIN returns r ON r.id = ri.returnId WHERE r.employeeId = ? AND ri.productId = ? AND r.returnType = 'مستودعي' AND (r.status = 'مقبول' OR r.status = 'مقبول – تم الإخراج')`
    ];
    Promise.all(queries.map(q => new Promise((res, rej) => {
      db.get(q, [employeeId, productId], (err, row) => {
        if (err) rej(err); else res(row ? row.total || 0 : 0);
      });
    }))).then(results => {
      const [withdrawals, transfersIn, returnsIn, sales, transfersOut, returnsOut] = results;
      resolve((withdrawals + transfersIn + returnsIn) - (sales + transfersOut + returnsOut));
    }).catch(reject);
  });
};

async function test() {
  const db = new sqlite3.Database(dbPath);
  const timestamp = Date.now();
  
  try {
    console.log('--- Starting Transfers & Sales Edge Case Verification ---');

    // 1. Setup Data
    console.log('1. Setting up test data...');
    
    // Create Employees
    const emp1Username = `sender_${timestamp}`;
    const emp2Username = `receiver_${timestamp}`;
    await run(db, `INSERT INTO employees (name, username, password, role) VALUES (?, ?, 'pass', 'admin')`, [`Sender ${timestamp}`, emp1Username]);
    const emp1 = await get(db, `SELECT id, name FROM employees WHERE username = ?`, [emp1Username]);
    await run(db, `INSERT INTO employees (name, username, password, role) VALUES (?, ?, 'pass', 'admin')`, [`Receiver ${timestamp}`, emp2Username]);
    const emp2 = await get(db, `SELECT id, name FROM employees WHERE username = ?`, [emp2Username]);
    
    console.log(`Created employees: ${emp1.name} (ID: ${emp1.id}), ${emp2.name} (ID: ${emp2.id})`);

    // Create Product
    const prodName = `TestProd_${timestamp}`;
    await run(db, `INSERT INTO products (name, category, stock, priceMid, cost) VALUES (?, 'Test', 100, 20, 10)`, [prodName]);
    const product = await get(db, `SELECT id, name FROM products WHERE name = ?`, [prodName]);
    console.log(`Created product: ${product.name} (ID: ${product.id})`);

    // Assign stock to Emp1 (Sender) via Withdrawal (since stock is calculated dynamically)
  console.log('   -> Creating initial withdrawal for Emp1 to have stock...');
  const withdrawalDate = new Date().toISOString();
  await run(db, `INSERT INTO withdrawals (employeeId, employeeName, status, date) VALUES (?, ?, ?, ?)`, [emp1.id, emp1.name, 'مقبول', withdrawalDate]);
  const withdrawalId = (await get(db, `SELECT last_insert_rowid() as id`)).id;
  await run(db, `INSERT INTO withdrawal_items (withdrawalId, productId, name, quantity) VALUES (?, ?, ?, ?)`, [withdrawalId, product.id, product.name, 50]);
  console.log(`Assigned 50 units to ${emp1.name}`);

    // 2. Test Transfer Insufficient Stock
    console.log('\n2. Testing Transfer with Insufficient Stock...');
    const invalidTransferPayload = {
      fromEmployeeId: emp1.id,
      fromEmployeeName: emp1.name,
      toEmployeeId: emp2.id,
      toEmployeeName: emp2.name,
      products: [
        { productId: product.id, name: product.name, quantity: 51, availableStock: 50 } // Requesting 51, have 50
      ],
      status: 'مكتمل' // Immediate completion to trigger stock check
    };

    const resInvalid = await fetch(`${API_URL}/transfers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(invalidTransferPayload)
    });

    if (resInvalid.status === 400) {
      const error = await resInvalid.json();
      console.log('✅ Correctly rejected invalid transfer:', error.error);
    } else {
      console.error('❌ Failed: Should have rejected invalid transfer. Status:', resInvalid.status);
      const text = await resInvalid.text();
      console.error('Response:', text);
    }

    // 3. Test Valid Transfer
    console.log('\n3. Testing Valid Transfer...');
    const validTransferPayload = {
      fromEmployeeId: emp1.id,
      fromEmployeeName: emp1.name,
      toEmployeeId: emp2.id,
      toEmployeeName: emp2.name,
      products: [
        { productId: product.id, name: product.name, quantity: 10, availableStock: 50 }
      ],
      status: 'مكتمل'
    };

    const resValid = await fetch(`${API_URL}/transfers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validTransferPayload)
    });

    if (resValid.ok) {
      console.log('✅ Valid transfer created successfully');
      
      // Verify Stock Updates
    const emp1Stock = await getStock(emp1.id, product.id, db);
    const emp2Stock = await getStock(emp2.id, product.id, db);
    
    console.log(`Stock after transfer - Sender: ${emp1Stock} (Expected: 40), Receiver: ${emp2Stock} (Expected: 10)`);
    
    if (emp1Stock === 40 && emp2Stock === 10) {
      console.log('✅ Stock updated correctly');
    } else {
      console.error('❌ Stock update failed');
    }
    } else {
      console.error('❌ Failed to create valid transfer');
      console.error(await resValid.text());
    }

    // 4. Test Sales Logic
    console.log('\n4. Testing Sales Logic...');
    
    // Create Customer
    await run(db, `INSERT INTO customers (name) VALUES (?)`, [`Cust_${timestamp}`]);
    const cust = await get(db, `SELECT id, name FROM customers WHERE name = ?`, [`Cust_${timestamp}`]);

    const salePayload = {
      products: [
        { productId: product.id, productName: product.name, quantity: 5, price: 25, cost: 10 }
      ],
      total: 125,
      discount: 0,
      paymentMethod: 'cash',
      paidAmount: 125,
      remainingAmount: 0,
      employeeId: emp1.id,
      employeeName: emp1.name,
      customerId: cust.id,
      customerName: cust.name
    };

    const resSale = await fetch(`${API_URL}/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(salePayload)
    });

    if (resSale.ok) {
      const saleData = await resSale.json();
      console.log('✅ Sale created successfully, ID:', saleData.id);

      // Verify Stock Reduction (Sales usually reduce from Main Stock or Employee Stock depending on logic)
      // In this system, Sales reduce Employee Stock (calculated dynamically).
      // Main Stock (products table) decreases ONLY on Withdrawal.
      
      const mainStock = await get(db, `SELECT stock FROM products WHERE id = ?`, [product.id]);
      console.log(`Main Stock after sale: ${mainStock.stock} (Should be 100 as item was already withdrawn)`);
      
      const emp1StockAfterSale = await getStock(emp1.id, product.id, db);
      console.log(`Employee Stock after sale: ${emp1StockAfterSale} (Expected: 35)`);
      
      if (emp1StockAfterSale === 35) {
        console.log('✅ Employee stock reduced correctly after sale');
      } else {
        console.error('❌ Employee stock verification failed');
      }

      // Verify Sale Items
      const saleItems = await all(db, `SELECT * FROM sale_items WHERE saleId = ?`, [saleData.id]);
      if (saleItems.length === 1 && saleItems[0].cost === 10) {
        console.log('✅ Sale items verified (cost included)');
      } else {
        console.error('❌ Sale items verification failed', saleItems);
      }
    } else {
      console.error('❌ Failed to create sale');
      console.error(await resSale.text());
    }

  } catch (err) {
    console.error('❌ Unexpected Error:', err);
  } finally {
    db.close();
  }
}

test();
