
// const fetch = require('node-fetch'); // Native fetch in Node 18+

const API_URL = 'http://localhost:3001';

async function verifyReturns() {
  try {
    console.log('--- Starting Returns Verification ---');

    // 1. Get a product to use
    const productsRes = await fetch(`${API_URL}/products`);
    const products = await productsRes.json();
    if (products.length === 0) throw new Error('No products found');
    const product = products[0];
    const initialStock = product.stock;
    console.log(`Product: ${product.name}, Initial Stock: ${initialStock}`);

    // 2. Create a Return request (Customer Return)
    const returnData = {
      returnType: "عميل",
      reason: "change of mind",
      employeeId: "1",
      employeeName: "Test Employee",
      customerId: "100", // dummy
      customerName: "Test Customer",
      date: new Date().toISOString(),
      status: "معلق",
      products: [
        {
          productId: product.id,
          productName: product.name,
          quantity: 1,
          availableStock: product.stock,
          invoiceId: "inv-123",
          saleDate: new Date().toISOString(),
          soldQuantity: 1
        }
      ]
    };

    console.log('Creating return request...');
    const createRes = await fetch(`${API_URL}/returns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(returnData)
    });

    if (!createRes.ok) throw new Error('Failed to create return');
    const createdReturn = await createRes.json();
    console.log(`Return created with ID: ${createdReturn.id}`);

    // 3. Approve Return with "warehouse" action
    console.log('Approving return (Action: warehouse)...');
    const updateRes = await fetch(`${API_URL}/returns/${createdReturn.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: "مقبول", adminAction: "warehouse" })
    });

    if (!updateRes.ok) throw new Error('Failed to update return status');
    console.log('Return status updated.');

    // 4. Check Stock
    const productRes2 = await fetch(`${API_URL}/products/${product.id}`);
    const product2 = await productRes2.json();
    console.log(`Product Stock after return: ${product2.stock}`);

    if (product2.stock === initialStock + 1) {
      console.log('SUCCESS: Stock increased by 1.');
    } else {
      console.log(`FAILURE: Stock did not increase. Expected ${initialStock + 1}, got ${product2.stock}`);
    }

    // 5. Cleanup
    console.log('Cleaning up...');
    await fetch(`${API_URL}/returns/${createdReturn.id}`, { method: 'DELETE' });
    // Revert stock if it was changed (optional, but good for cleanliness)
    if (product2.stock === initialStock + 1) {
         // Manually decrease stock to restore state? 
         // For now, we assume this is a dev env and we can leave it or fix it.
         // Actually, if I run this multiple times, stock will keep increasing.
         // Let's reset it.
         const resetRes = await fetch(`${API_URL}/products/${product.id}`, {
             method: 'PUT',
             headers: { 'Content-Type': 'application/json' },
             body: JSON.stringify({ stock: initialStock })
         });
         console.log('Stock reset to initial value.');
    }

    console.log('--- Verification Finished ---');

  } catch (error) {
    console.error('Error:', error);
  }
}

verifyReturns();
