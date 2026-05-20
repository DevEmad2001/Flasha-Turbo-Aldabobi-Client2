
const API_URL = 'http://localhost:3001';

async function runVerification() {
  console.log('--- Verifying Withdrawals ---');

  try {
    // 1. Create Test Product
    console.log('1. Creating Test Product...');
    const productRes = await fetch(`${API_URL}/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Withdrawal Test Product',
        category: 'Test',
        stock: 100,
        price: 10,
        minSellPrice: 8
      })
    });
    const product = await productRes.json();
    if (!product.id) throw new Error('Failed to create product');
    console.log('Product created:', product.id, 'Stock: 100');

    // 2. Create Withdrawal
    console.log('2. Creating Withdrawal (Qty: 20)...');
    const withdrawalRes = await fetch(`${API_URL}/withdrawals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employeeId: 'emp1',
        employeeName: 'Test Employee',
        employeeRole: 'Driver',
        date: new Date().toISOString(),
        status: 'pending',
        products: [
          {
            productId: product.id,
            name: product.name,
            quantity: 20,
            price: 10,
            minSellPrice: 8
          }
        ]
      })
    });
    const withdrawal = await withdrawalRes.json();
    if (!withdrawal.id) throw new Error('Failed to create withdrawal');
    console.log('Withdrawal created:', withdrawal.id);

    // Verify Stock Deducted (100 - 20 = 80)
    const productCheck1 = await (await fetch(`${API_URL}/products`)).json();
    const p1 = productCheck1.find(p => p.id === product.id);
    if (p1.stock !== 80) throw new Error(`Stock mismatch after withdrawal. Expected 80, got ${p1.stock}`);
    console.log('Stock verified: 80');

    // 3. Update Withdrawal (Change Qty to 30)
    console.log('3. Updating Withdrawal (Qty: 20 -> 30)...');
    const updateRes = await fetch(`${API_URL}/withdrawals/${withdrawal.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employeeId: 'emp1',
        employeeName: 'Test Employee',
        employeeRole: 'Driver',
        products: [
          {
            productId: product.id,
            name: product.name,
            quantity: 30, // Increased by 10
            price: 10,
            minSellPrice: 8
          }
        ]
      })
    });
    const updatedWithdrawal = await updateRes.json();
    if (updatedWithdrawal.id !== withdrawal.id) throw new Error('Failed to update withdrawal');
    console.log('Withdrawal updated.');

    // Verify Stock Updated (100 - 30 = 70)
    // Logic: Restore 20 -> Stock 100. Deduct 30 -> Stock 70.
    const productCheck2 = await (await fetch(`${API_URL}/products`)).json();
    const p2 = productCheck2.find(p => p.id === product.id);
    if (p2.stock !== 70) throw new Error(`Stock mismatch after update. Expected 70, got ${p2.stock}`);
    console.log('Stock verified: 70');

    // 4. Delete Withdrawal
    console.log('4. Deleting Withdrawal...');
    const deleteRes = await fetch(`${API_URL}/withdrawals/${withdrawal.id}`, {
      method: 'DELETE'
    });
    const deleteResult = await deleteRes.json();
    if (deleteResult.message !== 'Deleted') throw new Error('Failed to delete withdrawal');
    console.log('Withdrawal deleted.');

    // Verify Stock Restored (70 + 30 = 100)
    const productCheck3 = await (await fetch(`${API_URL}/products`)).json();
    const p3 = productCheck3.find(p => p.id === product.id);
    if (p3.stock !== 100) throw new Error(`Stock mismatch after delete. Expected 100, got ${p3.stock}`);
    console.log('Stock verified: 100');

    console.log('\nSUCCESS: All Withdrawal tests passed!');

  } catch (err) {
    console.error('\nFAILURE:', err.message);
  }
}

runVerification();
