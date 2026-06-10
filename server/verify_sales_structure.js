
const API_URL = 'http://localhost:3001';

async function verifySalesStructure() {
  try {
    console.log('--- Verifying Sales Structure ---');
    
    // First, ensure we have at least one sale. If not, create one.
    // To create a sale, we need a product and an employee.
    const productsRes = await fetch(`${API_URL}/products`);
    const products = await productsRes.json();
    if (products.length === 0) throw new Error('No products found to create a sale');
    
    const employeesRes = await fetch(`${API_URL}/employees`);
    const employees = await employeesRes.json();
    if (employees.length === 0) throw new Error('No employees found to create a sale');

    const product = products[0];
    const employee = employees[0];

    // Create a dummy sale
    const salePayload = {
      employeeId: employee.id,
      employeeName: employee.name,
      clientName: 'Test Client',
      products: [
        {
          productId: product.id,
          name: product.name,
          quantity: 1,
          price: product.priceMid || 10,
          cost: product.cost || 5 // Ensure cost is passed or handled
        }
      ],
      total: product.priceMid || 10,
      discount: 0,
      paymentMethod: 'cash',
      date: new Date().toISOString()
    };

    const createRes = await fetch(`${API_URL}/sales`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(salePayload)
    });

    if (!createRes.ok) {
        // If it fails, maybe the endpoint expects different structure.
        // But let's proceed to fetch sales and see what we get.
        console.log('Note: Failed to create test sale (might already exist or schema mismatch), proceeding to fetch...');
    } else {
        console.log('Created test sale successfully.');
    }

    // Fetch sales
    const salesRes = await fetch(`${API_URL}/sales`);
    const sales = await salesRes.json();

    if (sales.length === 0) {
        throw new Error('No sales found even after attempt to create one.');
    }

    const sale = sales[sales.length - 1]; // Get the latest one
    console.log('Latest Sale Structure:', JSON.stringify(sale, null, 2));

    // Check for product cost
    if (sale.products && sale.products.length > 0) {
        const item = sale.products[0];
        if (item.cost !== undefined) {
            console.log('SUCCESS: Sale item has "cost" property:', item.cost);
        } else {
            console.error('FAILURE: Sale item MISSING "cost" property!');
            console.log('Item keys:', Object.keys(item));
        }
    } else {
        console.warn('Sale has no products to check.');
    }

    console.log('--- Verification Finished ---');

  } catch (error) {
    console.error('Verification Failed:', error);
  }
}

verifySalesStructure();
