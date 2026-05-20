
const API_URL = 'http://localhost:3001';

async function runVerification() {
  console.log('--- Verifying Customers & Suppliers ---');

  try {
    // --- Customers ---
    console.log('\n--- Customers ---');
    
    // 1. Create Customer
    console.log('1. Creating Customer...');
    const customerRes = await fetch(`${API_URL}/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Customer',
        phone: '1234567890',
        email: 'test@customer.com',
        address: '123 Test St',
        notes: 'Test Notes'
      })
    });
    const customer = await customerRes.json();
    if (!customer.id) throw new Error('Failed to create customer');
    console.log('Customer created:', customer.id);

    // 2. Get Customers
    console.log('2. Fetching Customers...');
    const customersRes = await fetch(`${API_URL}/customers`);
    const customers = await customersRes.json();
    const foundCustomer = customers.find(c => c.id === customer.id);
    if (!foundCustomer) throw new Error('Customer not found in list');
    console.log('Customer found in list.');

    // 3. Update Customer
    console.log('3. Updating Customer...');
    const updateRes = await fetch(`${API_URL}/customers/${customer.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Updated Customer',
        phone: '0987654321',
        email: 'updated@customer.com',
        address: '456 Updated St',
        notes: 'Updated Notes'
      })
    });
    const updatedCustomer = await updateRes.json();
    if (updatedCustomer.name !== 'Updated Customer') throw new Error('Failed to update customer');
    console.log('Customer updated.');

    // 4. Delete Customer
    console.log('4. Deleting Customer...');
    const deleteRes = await fetch(`${API_URL}/customers/${customer.id}`, {
      method: 'DELETE'
    });
    const deleteResult = await deleteRes.json();
    if (deleteResult.message !== 'Deleted') throw new Error('Failed to delete customer');
    console.log('Customer deleted.');


    // --- Suppliers ---
    console.log('\n--- Suppliers ---');

    // 1. Create Supplier
    console.log('1. Creating Supplier...');
    const supplierRes = await fetch(`${API_URL}/suppliers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Supplier',
        phone: '1112223333',
        email: 'test@supplier.com',
        address: '789 Supplier Ln',
        notes: 'Supplier Notes'
      })
    });
    const supplier = await supplierRes.json();
    if (!supplier.id) throw new Error('Failed to create supplier');
    console.log('Supplier created:', supplier.id);

    // 2. Get Suppliers
    console.log('2. Fetching Suppliers...');
    const suppliersRes = await fetch(`${API_URL}/suppliers`);
    const suppliers = await suppliersRes.json();
    const foundSupplier = suppliers.find(s => s.id === supplier.id);
    if (!foundSupplier) throw new Error('Supplier not found in list');
    console.log('Supplier found in list.');

    // 3. Update Supplier
    console.log('3. Updating Supplier...');
    const updateSupplierRes = await fetch(`${API_URL}/suppliers/${supplier.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Updated Supplier',
        phone: '4445556666',
        email: 'updated@supplier.com',
        address: '321 Updated Ln',
        notes: 'Updated Supplier Notes'
      })
    });
    const updatedSupplier = await updateSupplierRes.json();
    if (updatedSupplier.name !== 'Updated Supplier') throw new Error('Failed to update supplier');
    console.log('Supplier updated.');

    // 4. Delete Supplier
    console.log('4. Deleting Supplier...');
    const deleteSupplierRes = await fetch(`${API_URL}/suppliers/${supplier.id}`, {
      method: 'DELETE'
    });
    const deleteSupplierResult = await deleteSupplierRes.json();
    if (deleteSupplierResult.message !== 'Deleted') throw new Error('Failed to delete supplier');
    console.log('Supplier deleted.');

    console.log('\nSUCCESS: All Customer & Supplier tests passed!');

  } catch (err) {
    console.error('\nFAILURE:', err.message);
  }
}

runVerification();
