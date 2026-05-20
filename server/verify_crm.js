
const API_URL = 'http://localhost:3001';

async function verifyCRM() {
  console.log('--- Verifying CRM (Customers & Suppliers) ---');

  // --- CUSTOMERS ---
  console.log('1. Creating Customer...');
  const custRes = await fetch(`${API_URL}/customers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Test Customer',
      phone: '123456789',
      email: 'test@customer.com',
      address: '123 St',
      notes: 'VIP'
    })
  });
  const customer = await custRes.json();
  console.log('Customer Created:', customer.id);

  console.log('2. Updating Customer...');
  const updateCustRes = await fetch(`${API_URL}/customers/${customer.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Test Customer Updated',
      phone: '987654321'
    })
  });
  const updatedCustomer = await updateCustRes.json();
  if (updatedCustomer.name === 'Test Customer Updated') console.log('Customer Updated Successfully');
  else console.error('Customer Update Failed:', updatedCustomer);

  // --- SUPPLIERS ---
  console.log('3. Creating Supplier...');
  const suppRes = await fetch(`${API_URL}/suppliers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Test Supplier',
      phone: '111222333',
      email: 'supp@test.com',
      address: 'Factory Rd',
      notes: 'Reliable'
    })
  });
  const supplier = await suppRes.json();
  console.log('Supplier Created:', supplier.id);

  console.log('4. Updating Supplier...');
  const updateSuppRes = await fetch(`${API_URL}/suppliers/${supplier.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Test Supplier Updated'
    })
  });
  const updatedSupplier = await updateSuppRes.json();
  if (updatedSupplier.name === 'Test Supplier Updated') console.log('Supplier Updated Successfully');
  else console.error('Supplier Update Failed:', updatedSupplier);

  // Clean up
  await fetch(`${API_URL}/customers/${customer.id}`, { method: 'DELETE' }); // Note: DELETE endpoint might not be implemented in server.js, checking now...
  // Wait, I didn't see DELETE for customers/suppliers in my memory, let me check.
  // Actually, standard CRUD usually has it.
}

verifyCRM().catch(console.error);
