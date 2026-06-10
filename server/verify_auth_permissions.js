const API_URL = process.env.API_URL || 'http://localhost:3011';

async function request(path, { token, method = 'GET', body } = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => null);
  return { status: response.status, payload };
}

function expectStatus(label, result, expected) {
  if (result.status !== expected) {
    throw new Error(`${label}: expected ${expected}, got ${result.status}: ${JSON.stringify(result.payload)}`);
  }
  console.log(`PASS ${label} (${expected})`);
}

async function login(username, password) {
  const result = await request('/login', { method: 'POST', body: { username, password } });
  expectStatus(`login ${username}`, result, 200);
  return result.payload;
}

async function main() {
  const admin = await login('ahmed', 'ahmed');
  const employee = await login('sara', 'sara');

  expectStatus('anonymous products blocked', await request('/products'), 401);
  expectStatus('tampered token blocked', await request('/products', { token: `${employee.token}x` }), 401);

  expectStatus('employee can view products', await request('/products', { token: employee.token }), 200);
  const employeeSales = await request('/sales', { token: employee.token });
  expectStatus('employee can view own sales', employeeSales, 200);
  if (employeeSales.payload.some((sale) => String(sale.employeeId) !== String(employee.id))) {
    throw new Error('employee sales response leaked another employee records');
  }
  console.log('PASS employee sales are row-scoped');

  expectStatus('employee cannot view roles', await request('/roles', { token: employee.token }), 403);
  expectStatus('employee cannot view employees', await request('/employees', { token: employee.token }), 403);
  expectStatus('employee cannot create products', await request('/products', {
    token: employee.token,
    method: 'POST',
    body: { name: 'Forbidden', category: 'Test', price: 1, cost: 1, stock: 1, minStock: 0 },
  }), 403);
  expectStatus('employee cannot view accounting', await request('/accounting/financial', { token: employee.token }), 403);
  expectStatus('employee cannot update settings', await request('/app-settings', {
    token: employee.token,
    method: 'PUT',
    body: { sessionIdleTimeoutMinutes: 10 },
  }), 403);
  expectStatus('employee cannot impersonate admin in sale', await request('/sales', {
    token: employee.token,
    method: 'POST',
    body: { employeeId: admin.id, employeeName: admin.name, products: [], total: 0 },
  }), 403);

  const warehouses = await request(`/employee-warehouses?employeeId=${employee.id}`, { token: admin.token });
  expectStatus('admin can inspect employee warehouse', warehouses, 200);
  const warehouseProduct = warehouses.payload[0]?.products?.find(
    (item) => item.status === 'withdrawn' && Number(item.quantity) > 0
  );
  if (!warehouseProduct) throw new Error('seed produced no sellable employee inventory');

  const saleResult = await request('/sales', {
    token: employee.token,
    method: 'POST',
    body: {
      employeeId: employee.id,
      employeeName: employee.name,
      products: [{
        productId: warehouseProduct.productId,
        productName: warehouseProduct.nameAr,
        quantity: 1,
        price: Number(warehouseProduct.priceMid || 10),
        cost: Number(warehouseProduct.costPrice || 0),
      }],
      total: Number(warehouseProduct.priceMid || 10),
      discount: 0,
      paymentMethod: 'cash',
      paidAmount: Number(warehouseProduct.priceMid || 10),
      remainingAmount: 0,
      createdAt: new Date().toISOString(),
      final_total: Number(warehouseProduct.priceMid || 10),
    },
  });
  expectStatus('employee POS sale allowed', saleResult, 200);
  expectStatus('admin can delete test sale', await request(`/sales/${saleResult.payload.id}`, {
    token: admin.token,
    method: 'DELETE',
  }), 200);

  const employees = await request('/employees', { token: admin.token });
  expectStatus('admin can view employees', employees, 200);
  if (employees.payload.some((row) => Object.prototype.hasOwnProperty.call(row, 'password'))) {
    throw new Error('employee endpoint exposed password hashes');
  }
  console.log('PASS employee responses do not expose passwords');

  const createdProduct = await request('/products', {
    token: admin.token,
    method: 'POST',
    body: {
      name: 'E2E Auth Product',
      category: 'E2E',
      price: 25,
      cost: 10,
      stock: 4,
      minStock: 1,
      barcode: `E2E-${Date.now()}`,
    },
  });
  expectStatus('admin can create product', createdProduct, 200);
  expectStatus('admin can delete product', await request(`/products/${createdProduct.payload.id}`, {
    token: admin.token,
    method: 'DELETE',
  }), 200);

  const inactiveUsername = `inactive_${Date.now()}`;
  const inactive = await request('/employees', {
    token: admin.token,
    method: 'POST',
    body: {
      name: 'Inactive E2E',
      username: inactiveUsername,
      password: 'temporary-password',
      role: 'employee',
      status: 'inactive',
      salary: 0,
      startDate: new Date().toISOString(),
    },
  });
  expectStatus('admin can create inactive employee', inactive, 200);
  expectStatus('inactive account cannot login', await request('/login', {
    method: 'POST',
    body: { username: inactiveUsername, password: 'temporary-password' },
  }), 403);
  expectStatus('admin can delete inactive employee', await request(`/employees/${inactive.payload.id}`, {
    token: admin.token,
    method: 'DELETE',
  }), 200);

  expectStatus('admin can update settings', await request('/app-settings', {
    token: admin.token,
    method: 'PUT',
    body: { sessionIdleTimeoutMinutes: 3 },
  }), 200);

  console.log('\nAll authentication, authorization, row-scope, and password-safety checks passed.');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
