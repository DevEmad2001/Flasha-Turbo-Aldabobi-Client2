
const http = require('http');

const API_URL = 'http://localhost:3001';

function request(method, path, data = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: 'localhost',
      port: 3001,
      path: path,
      method: method,
      headers: {
        'Content-Type': 'application/json',
      },
    };

    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        try {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(JSON.parse(body));
          } else {
            reject({ status: res.statusCode, body: body });
          }
        } catch (e) {
          console.log('Error parsing JSON:', body);
          resolve(body);
        }
      });
    });

    req.on('error', (e) => reject(e));

    if (data) {
      req.write(JSON.stringify(data));
    }
    req.end();
  });
}

async function verifyWithdrawals() {
  console.log('--- Verifying Withdrawals Transactional PUT ---');
  try {
    // 1. Create Withdrawal
    const withdrawalData = {
      employeeId: '1',
      employeeName: 'Test Employee',
      employeeRole: 'Manager',
      date: new Date().toISOString(),
      status: 'pending',
      totalValue: 100,
      soldValue: 150,
      products: [
        { productId: 'prod_1', productName: 'Test Product 1', quantity: 2, cost: 50, price: 75 }
      ]
    };
    
    // Create a dummy product first to avoid foreign key constraints if any (though schema might be loose)
    // Actually schema usually requires product exists.
    // Let's assume prod_1 exists or we can use existing product IDs if we knew them.
    // Since I don't know existing IDs, I'll fetch products first.
    let products = await request('GET', '/products');
    if (products.length === 0) {
      console.log('No products found, creating a dummy product...');
      const dummyProduct = {
        name: 'Dummy Product',
        category: 'Test',
        priceVip: 100,
        priceMid: 120,
        priceLow: 140,
        cost: 80,
        stock: 100,
        minSellPrice: 90
      };
      const newProduct = await request('POST', '/products', dummyProduct);
      products = [newProduct];
    }
    const product = products[0];
    withdrawalData.products[0].productId = product.id;
    withdrawalData.products[0].productName = product.name;
    withdrawalData.products[0].cost = product.cost || 10;
    withdrawalData.products[0].price = product.priceMid || 15;

    console.log('Creating withdrawal...');
    const created = await request('POST', '/withdrawals', withdrawalData);
    console.log('Created ID:', created.id);

    // 2. Update Withdrawal
    const updateData = {
      status: 'completed',
      products: [
        { productId: product.id, productName: product.name, quantity: 5, cost: product.cost, price: product.priceMid }
      ]
    };
    console.log('Updating withdrawal...');
    const updated = await request('PUT', `/withdrawals/${created.id}`, updateData);
    console.log('Update response:', updated);

    // 3. Verify Update
    // Fetch again to see if products are updated (old ones deleted, new ones added)
    // The GET endpoint usually returns products.
    // However, the standard GET might need to be checked if it returns items.
    // Assuming GET /withdrawals returns list, we can filter.
    // Or GET /withdrawals/:id if it exists.
    // Let's assume GET /withdrawals returns all.
    const allWithdrawals = await request('GET', '/withdrawals');
    const fetched = allWithdrawals.find(w => w.id === created.id);
    console.log('Fetched updated withdrawal:', JSON.stringify(fetched, null, 2));

    if (fetched.products && fetched.products.length === 1 && fetched.products[0].quantity === 5) {
      console.log('SUCCESS: Withdrawal updated correctly with transaction.');
    } else {
      console.log('FAILURE: Withdrawal update mismatch.');
    }

  } catch (error) {
    console.error('Withdrawal Test Failed:', error);
  }
}

async function verifyReturns() {
  console.log('\n--- Verifying Returns Transactional PUT ---');
  try {
    // Fetch product
    let products = await request('GET', '/products');
    if (products.length === 0) {
         // Should have been created in verifyWithdrawals but in case order changes
         console.log('No products found, skipping return test');
         return;
    }
    const product = products[0];

    // 1. Create Return
    const returnData = {
      employeeId: '1',
      employeeName: 'Test Employee',
      customerId: 'cust_1',
      customerName: 'Test Customer',
      returnType: 'مستودعي',
      date: new Date().toISOString(),
      status: 'معلق',
      reason: 'Test Reason',
      products: [
        { productId: product.id, productName: product.name, quantity: 1, availableStock: 10 }
      ]
    };

    console.log('Creating return...');
    const created = await request('POST', '/returns', returnData);
    console.log('Created ID:', created.id);

    // 2. Update Return
    const updateData = {
      status: 'مقبول',
      products: [
        { productId: product.id, productName: product.name, quantity: 3, availableStock: 10 }
      ]
    };
    console.log('Updating return...');
    const updated = await request('PUT', `/returns/${created.id}`, updateData);
    console.log('Update response:', updated);

    // 3. Verify Update
    const allReturns = await request('GET', '/returns');
    const fetched = allReturns.find(r => r.id === created.id);
    console.log('Fetched updated return:', JSON.stringify(fetched, null, 2));

    if (fetched.products && fetched.products.length === 1 && fetched.products[0].quantity === 3) {
      console.log('SUCCESS: Return updated correctly with transaction.');
    } else {
      console.log('FAILURE: Return update mismatch.');
    }

  } catch (error) {
    console.error('Return Test Failed:', error);
  }
}

async function main() {
  await verifyWithdrawals();
  await verifyReturns();
}

main();
