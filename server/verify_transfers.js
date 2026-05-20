
// const fetch = require('node-fetch'); // Use native fetch
const API_URL = 'http://localhost:3001';

async function verifyTransfers() {
  console.log('--- Verifying Transfers ---');

  // 1. Setup: Create a product and an employee
  console.log('1. Creating Test Product...');
  const productRes = await fetch(`${API_URL}/products`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Transfer Test Product',
      category: 'Test',
      priceVip: 100,
      priceMid: 110,
      priceLow: 120,
      minSellPrice: 90,
      cost: 50,
      stock: 100,
      minStock: 10
    })
  });
  const product = await productRes.json();
  console.log('Product created:', product.id);

  console.log('2. Creating Test Employees (Sender & Receiver)...');
  const empRes1 = await fetch(`${API_URL}/employees`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Sender Employee', role: 'Sales' })
  });
  const sender = await empRes1.json();

  const empRes2 = await fetch(`${API_URL}/employees`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Receiver Employee', role: 'Sales' })
  });
  const receiver = await empRes2.json();
  console.log(`Sender: ${sender.id}, Receiver: ${receiver.id}`);

  // 2. Give Sender some stock via Withdrawal
  console.log('3. Withdrawing stock to Sender (Quantity: 10)...');
  const withdrawalRes = await fetch(`${API_URL}/withdrawals`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      employeeId: sender.id,
      employeeName: sender.name,
      employeeRole: sender.role,
      date: new Date().toISOString(),
      status: 'مقبول',
      products: [{
        productId: product.id,
        name: product.name,
        quantity: 10,
        price: 120,
        minSellPrice: 90
      }]
    })
  });
  const withdrawal = await withdrawalRes.json();
  if (withdrawal.error) console.error('Withdrawal failed:', withdrawal.error);
  else console.log('Withdrawal successful:', withdrawal.id);

  // 3. Attempt Invalid Transfer (More than available stock)
  console.log('4. Attempting Invalid Transfer (Quantity: 15, Available: 10)...');
  const invalidTransferRes = await fetch(`${API_URL}/transfers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fromEmployeeId: sender.id,
      fromEmployeeName: sender.name,
      toEmployeeId: receiver.id,
      toEmployeeName: receiver.name,
      date: new Date().toISOString(),
      status: 'طلب',
      products: [{
        productId: product.id,
        name: product.name,
        quantity: 15,
        availableStock: 10 // This is just frontend data, backend should verify real stock
      }]
    })
  });
  
  const invalidTransfer = await invalidTransferRes.json();
  if (invalidTransfer.id) {
    console.log('FAILURE: Invalid transfer was ALLOWED (Backend validation missing). ID:', invalidTransfer.id);
  } else {
    console.log('SUCCESS: Invalid transfer was REJECTED.');
  }

  // 4. Attempt Valid Transfer
  console.log('5. Attempting Valid Transfer (Quantity: 5)...');
  const validTransferRes = await fetch(`${API_URL}/transfers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fromEmployeeId: sender.id,
      fromEmployeeName: sender.name,
      toEmployeeId: receiver.id,
      toEmployeeName: receiver.name,
      date: new Date().toISOString(),
      status: 'طلب',
      products: [{
        productId: product.id,
        name: product.name,
        quantity: 5,
        availableStock: 10
      }]
    })
  });
  const validTransfer = await validTransferRes.json();
  console.log('Valid Transfer Result:', validTransfer.id ? 'Created' : validTransfer.error);

  // Clean up (optional, but good for repetitive runs)
}

verifyTransfers().catch(console.error);
