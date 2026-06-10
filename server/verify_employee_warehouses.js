
const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./mq.db');

// Helper to run SQL
const run = (sql, params = []) => new Promise((resolve, reject) => {
  db.run(sql, params, function(err) {
    if (err) reject(err);
    else resolve(this);
  });
});

const get = (sql, params = []) => new Promise((resolve, reject) => {
  db.get(sql, params, (err, row) => {
    if (err) reject(err);
    else resolve(row);
  });
});

const all = (sql, params = []) => new Promise((resolve, reject) => {
  db.all(sql, params, (err, rows) => {
    if (err) reject(err);
    else resolve(rows);
  });
});

async function verifyEmployeeWarehouses() {
  try {
    console.log('--- Starting Employee Warehouses Verification ---');

    // 1. Setup Data
    const timestamp = Date.now();
    // Create Product (let DB assign ID)
    console.log('Creating product...');
    await run(`INSERT INTO products (name, category, stock, priceMid, cost) VALUES (?, 'Test', 100, 20, 10)`, [`Product ${timestamp}`]);
    const productRow = await get('SELECT id FROM products WHERE name = ?', [`Product ${timestamp}`]);
    const productId = productRow.id;
    console.log('Product created with ID:', productId);

    // Create Employees (let DB assign ID)
    console.log('Creating employees...');
    await run(`INSERT INTO employees (name, username, password, role) VALUES (?, ?, 'pass', 'admin')`, [`Emp1 ${timestamp}`, `emp1_${timestamp}`]);
    const emp1Row = await get('SELECT id FROM employees WHERE username = ?', [`emp1_${timestamp}`]);
    const emp1Id = emp1Row.id;

    await run(`INSERT INTO employees (name, username, password, role) VALUES (?, ?, 'pass', 'admin')`, [`Emp2 ${timestamp}`, `emp2_${timestamp}`]);
    const emp2Row = await get('SELECT id FROM employees WHERE username = ?', [`emp2_${timestamp}`]);
    const emp2Id = emp2Row.id;
    console.log('Employees created with IDs:', emp1Id, emp2Id);

    // Create Customer (let DB assign ID)
    console.log('Creating customer...');
    await run(`INSERT INTO customers (name) VALUES (?)`, [`Cust ${timestamp}`]);
    const custRow = await get('SELECT id FROM customers WHERE name = ?', [`Cust ${timestamp}`]);
    const custId = custRow.id;
    console.log('Customer created with ID:', custId);

    // 2. Withdrawal (Source)
    // Give 10 items to John
    console.log('Creating withdrawal...');
    const wResult = await run(`INSERT INTO withdrawals (employeeId, employeeName, status, date) VALUES (?, 'John', 'مقبول', ?)`, [emp1Id, new Date().toISOString()]);
    const withdrawalId = wResult.lastID;
    await run(`INSERT INTO withdrawal_items (withdrawalId, productId, quantity, price) VALUES (?, ?, 10, 10)`, [withdrawalId, productId]);
    console.log(`3. Withdrawal created (10 items to John, ID: ${withdrawalId})`);

    // 3. Sale (Drain)
    // John sells 3 items
    console.log('Creating sale...');
    const sResult = await run(`INSERT INTO sales (employeeId, total, status, createdAt) VALUES (?, 60, 'مكتمل', ?)`, [emp1Id, new Date().toISOString()]);
    const saleId = sResult.lastID;
    await run(`INSERT INTO sale_items (saleId, productId, quantity, price, cost) VALUES (?, ?, 3, 20, 10)`, [saleId, productId]);
    console.log(`4. Sale created (John sells 3 items, ID: ${saleId})`);

    // 4. Transfer Out (Drain)
    // John transfers 2 items to Jane
    console.log('Creating transfer...');
    const tResult = await run(`INSERT INTO transfers (fromEmployeeId, toEmployeeId, status, date) VALUES (?, ?, 'مكتمل', ?)`, [emp1Id, emp2Id, new Date().toISOString()]);
    const transferId = tResult.lastID;
    await run(`INSERT INTO transfer_items (transferId, productId, quantity) VALUES (?, ?, 2)`, [transferId, productId]);
    console.log(`5. Transfer created (John sends 2 items to Jane, ID: ${transferId})`);

    // 5. Customer Return (Source)
    // Customer returns 1 item to John
    console.log('Creating customer return...');
    const rResult = await run(`INSERT INTO returns (employeeId, returnType, status, date) VALUES (?, 'عميل', 'مقبول', ?)`, [emp1Id, new Date().toISOString()]);
    const returnId = rResult.lastID;
    await run(`INSERT INTO return_items (returnId, productId, quantity) VALUES (?, ?, 1)`, [returnId, productId]);
    console.log(`6. Customer Return created (1 item returned to John, ID: ${returnId})`);

    // 6. Verify John's Stock
    // Expected: 10 (In) - 3 (Out) - 2 (Out) + 1 (In) = 6
    
    // We need to fetch from the endpoint logic. 
    // Since we are running in node, we can replicate the query logic or fetch from the running server if possible.
    // But since we are inside the server folder context effectively, let's just use fetch if the server is running.
    // Or we can replicate the SQL logic here. Replicating is safer as it tests the logic itself.
    
    // Replicating the logic from server.js for John (emp1Id)
    
    // Withdrawals
    const withdrawals = await all(`
      SELECT wi.productId, wi.quantity
      FROM withdrawal_items wi 
      JOIN withdrawals w ON w.id = wi.withdrawalId 
      WHERE w.employeeId = ? AND w.status != 'مرفوض' AND wi.productId = ?
    `, [emp1Id, productId]);
    
    // Transfers In
    const transfersIn = await all(`
      SELECT ti.productId, ti.quantity
      FROM transfer_items ti
      JOIN transfers t ON t.id = ti.transferId
      WHERE t.toEmployeeId = ? AND t.status = 'مكتمل' AND ti.productId = ?
    `, [emp1Id, productId]);

    // Returns In (Customer)
    const returnsIn = await all(`
      SELECT ri.productId, ri.quantity
      FROM return_items ri
      JOIN returns r ON r.id = ri.returnId
      WHERE r.employeeId = ? AND r.returnType = 'عميل' AND r.status = 'مقبول' AND ri.productId = ?
    `, [emp1Id, productId]);

    // Sales
    const sales = await all(`
      SELECT si.productId, si.quantity
      FROM sale_items si 
      JOIN sales s ON s.id = si.saleId 
      WHERE s.employeeId = ? AND s.status != 'مرفوض' AND si.productId = ?
    `, [emp1Id, productId]);

    // Transfers Out
    const transfersOut = await all(`
      SELECT ti.productId, ti.quantity
      FROM transfer_items ti
      JOIN transfers t ON t.id = ti.transferId
      WHERE t.fromEmployeeId = ? AND t.status = 'مكتمل' AND ti.productId = ?
    `, [emp1Id, productId]);

    // Returns Out (Warehouse)
    const returnsOut = await all(`
      SELECT ri.productId, ri.quantity
      FROM return_items ri
      JOIN returns r ON r.id = ri.returnId
      WHERE r.employeeId = ? AND r.returnType = 'مستودعي' AND (r.status = 'مقبول' OR r.status = 'مقبول – تم الإخراج') AND ri.productId = ?
    `, [emp1Id, productId]);

    const totalIn = withdrawals.reduce((sum, i) => sum + i.quantity, 0) +
                    transfersIn.reduce((sum, i) => sum + i.quantity, 0) +
                    returnsIn.reduce((sum, i) => sum + i.quantity, 0);

    const totalOut = sales.reduce((sum, i) => sum + i.quantity, 0) +
                     transfersOut.reduce((sum, i) => sum + i.quantity, 0) +
                     returnsOut.reduce((sum, i) => sum + i.quantity, 0);

    const stock = totalIn - totalOut;
    
    console.log(`John's Stock Calculation:`);
    console.log(`In: ${totalIn} (Withdrawals: ${withdrawals.length}, TransfersIn: ${transfersIn.length}, ReturnsIn: ${returnsIn.length})`);
    console.log(`Out: ${totalOut} (Sales: ${sales.length}, TransfersOut: ${transfersOut.length}, ReturnsOut: ${returnsOut.length})`);
    console.log(`Net Stock: ${stock}`);

    if (stock === 6) {
      console.log('SUCCESS: Stock is correct (6)');
    } else {
      console.error(`FAILURE: Stock is ${stock}, expected 6`);
      process.exit(1);
    }

    // 7. Verify Jane's Stock
    // Expected: 2 (Transfer In)
    const janeTransfersIn = await all(`
      SELECT ti.productId, ti.quantity
      FROM transfer_items ti
      JOIN transfers t ON t.id = ti.transferId
      WHERE t.toEmployeeId = ? AND t.status = 'مكتمل' AND ti.productId = ?
    `, [emp2Id, productId]);

    const janeStock = janeTransfersIn.reduce((sum, i) => sum + i.quantity, 0);
    console.log(`Jane's Stock: ${janeStock}`);

    if (janeStock === 2) {
      console.log('SUCCESS: Jane\'s Stock is correct (2)');
    } else {
      console.error(`FAILURE: Jane's Stock is ${janeStock}, expected 2`);
      process.exit(1);
    }

    console.log('--- Verification Successful ---');

  } catch (err) {
    console.error('Error:', err);
    process.exit(1);
  } finally {
    db.close();
  }
}

verifyEmployeeWarehouses();
