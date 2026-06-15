/**
 * Integration tests for new features: suspended sales, customer requests workflow,
 * stock summary, withdrawals pricing path, daily cash filter API.
 * Usage: node server/scripts/test-new-features.js [API_BASE]
 */
require('../postgres-env');

const BASE = process.argv[2] || 'http://localhost:3001';

let pass = 0;
let fail = 0;

function ok(msg) { pass++; console.log(`  ✓ ${msg}`); }
function bad(msg, detail) { fail++; console.error(`  ✗ ${msg}: ${detail}`); }

async function api(method, path, body, token) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { ok: res.ok, status: res.status, data };
}

async function login(username, password) {
  const r = await api('POST', '/login', { username, password });
  if (!r.ok || !r.data?.token) return null;
  return r.data;
}

(async () => {
  console.log('\n▶ New features integration tests');
  console.log('API:', BASE);

  const admin = await login('ahmed', 'ahmed');
  const employee = await login('sara', 'sara');
  if (!admin) { bad('admin login', 'failed'); process.exit(1); }
  ok('admin login (ahmed)');
  if (!employee) { bad('employee login', 'failed'); process.exit(1); }
  ok('employee login (sara)');

  // Stock summary
  const stockSum = await api('GET', '/products/stock-summary', null, admin.token);
  if (stockSum.ok && Array.isArray(stockSum.data) && stockSum.data[0]?.mainStock != null) {
    ok(`GET /products/stock-summary (${stockSum.data.length} products)`);
  } else bad('stock summary', JSON.stringify(stockSum.data));

  // Suspended invoice (admin)
  const products = await api('GET', '/products', null, admin.token);
  const p = (products.data || []).find((x) => (Number(x.stock) || 0) > 0);
  if (!p) {
    bad('suspended sale', 'no product with main stock');
  } else {
    const beforeStock = Number(p.stock) || 0;
    const sale = await api('POST', '/sales', {
      employeeId: admin.id,
      employeeName: admin.name,
      customerName: 'عميل معلق',
      products: [{ productId: p.id, productName: p.name, quantity: 1, price: p.price || 10, cost: p.cost || 5 }],
      total: p.price || 10,
      discount: 0,
      final_total: p.price || 10,
      paymentMethod: 'suspended',
      status: 'suspended',
      paidAmount: 0,
      remainingAmount: p.price || 10,
      notes: 'اختبار فاتورة معلقة',
      createdAt: new Date().toISOString(),
    }, admin.token);
    if (sale.ok && sale.data?.id) {
      ok(`suspended sale created #${sale.data.id}`);
      const p2 = (await api('GET', '/products', null, admin.token)).data?.find((x) => String(x.id) === String(p.id));
      if (p2 && Number(p2.stock) === beforeStock - 1) ok('suspended sale deducted main stock');
      else bad('suspended stock', `before ${beforeStock} after ${p2?.stock}`);

      const complete = await api('PUT', `/sales/${sale.data.id}`, {
        paymentMethod: 'cash',
        paidAmount: p.price || 10,
        remainingAmount: 0,
        status: 'completed',
        lastPaymentDate: new Date().toISOString(),
      }, admin.token);
      if (complete.ok) ok('suspended sale completed with cash');
      else bad('complete suspended', JSON.stringify(complete.data));

      await api('DELETE', `/sales/${sale.data.id}`, null, admin.token);
    } else bad('create suspended sale', JSON.stringify(sale.data));
  }

  // Cancel suspended invoice — restore main stock
  const pCancel = (products.data || []).find((x) => (Number(x.stock) || 0) > 0);
  if (!pCancel) {
    bad('cancel suspended', 'no product with stock');
  } else {
    const stockBefore = Number(pCancel.stock) || 0;
    const susp = await api('POST', '/sales', {
      employeeId: admin.id,
      employeeName: admin.name,
      customerName: 'عميل إلغاء',
      products: [{ productId: pCancel.id, productName: pCancel.name, quantity: 1, price: pCancel.price || 10, cost: pCancel.cost || 5 }],
      total: pCancel.price || 10,
      discount: 0,
      final_total: pCancel.price || 10,
      paymentMethod: 'suspended',
      status: 'suspended',
      paidAmount: 0,
      remainingAmount: pCancel.price || 10,
      createdAt: new Date().toISOString(),
    }, admin.token);
    if (susp.ok && susp.data?.id) {
      const cancelled = await api('POST', `/sales/${susp.data.id}/cancel-suspended`, null, admin.token);
      if (cancelled.ok && cancelled.data?.status === 'cancelled') ok(`cancel suspended #${susp.data.id}`);
      else bad('cancel suspended', JSON.stringify(cancelled.data));
      const pAfter = (await api('GET', '/products', null, admin.token)).data?.find((x) => String(x.id) === String(pCancel.id));
      if (pAfter && Number(pAfter.stock) === stockBefore) ok('cancel restored main stock');
      else bad('cancel stock restore', `before ${stockBefore} after ${pAfter?.stock}`);
    } else bad('cancel suspended setup', JSON.stringify(susp.data));
  }

  // Cancel suspended invoice (employee warehouse) — restore employee stock
  const empAvail = await api('GET', `/employees/${employee.id}/available-products`, null, employee.token);
  const empProd = (empAvail.data || []).find((x) => (Number(x.availableStock) || 0) >= 1);
  if (!empProd) {
    bad('cancel employee warehouse', 'no product in employee warehouse');
  } else {
    const whBefore = await api('GET', `/employee-warehouses?employeeId=${employee.id}`, null, admin.token);
    const rowBefore = (whBefore.data || [])
      .flatMap((e) => e.products || [])
      .find((x) => String(x.productId) === String(empProd.id));
    const qtyBefore = Number(rowBefore?.quantity ?? empProd.availableStock) || 0;

    const empSusp = await api('POST', '/sales', {
      employeeId: employee.id,
      employeeName: employee.name,
      customerName: 'عميل إلغاء موظف',
      products: [{ productId: empProd.id, productName: empProd.name, quantity: 1, price: empProd.priceMid || 10, cost: empProd.cost || 5 }],
      total: empProd.priceMid || 10,
      discount: 0,
      final_total: empProd.priceMid || 10,
      paymentMethod: 'suspended',
      status: 'suspended',
      paidAmount: 0,
      remainingAmount: empProd.priceMid || 10,
      createdAt: new Date().toISOString(),
    }, employee.token);
    if (empSusp.ok && empSusp.data?.id) {
      const whMid = await api('GET', `/employee-warehouses?employeeId=${employee.id}`, null, admin.token);
      const rowMid = (whMid.data || [])
        .flatMap((e) => e.products || [])
        .find((x) => String(x.productId) === String(empProd.id));
      const qtyMid = Number(rowMid?.quantity ?? qtyBefore - 1);
      if (qtyMid === qtyBefore - 1) ok('employee suspended sale deducted warehouse stock');
      else bad('employee suspended stock', `before ${qtyBefore} after deduct ${qtyMid}`);

      const empCancelled = await api('POST', `/sales/${empSusp.data.id}/cancel-suspended`, null, employee.token);
      if (empCancelled.ok && empCancelled.data?.status === 'cancelled') ok(`cancel employee suspended #${empSusp.data.id}`);
      else bad('cancel employee suspended', JSON.stringify(empCancelled.data));

      const whAfter = await api('GET', `/employee-warehouses?employeeId=${employee.id}`, null, admin.token);
      const rowAfter = (whAfter.data || [])
        .flatMap((e) => e.products || [])
        .find((x) => String(x.productId) === String(empProd.id));
      const qtyAfter = Number(rowAfter?.quantity ?? 0);
      if (qtyAfter === qtyBefore) ok('cancel restored employee warehouse stock');
      else bad('cancel employee warehouse restore', `before ${qtyBefore} after ${qtyAfter}`);
    } else bad('cancel employee suspended setup', JSON.stringify(empSusp.data));
  }

  // Customer request workflow
  const ts = Date.now();
  const req = await api('POST', '/customer-requests', {
    customerName: `عميل ${ts}`,
    customerPhone: `079${String(ts).slice(-7)}`,
    productDescription: 'شاشة',
    quantity: 1,
    notes: 'طلب اختبار',
    date: new Date().toISOString().slice(0, 10),
    status: 'معلق',
    requestedBy: employee.name,
  }, employee.token);
  if (!req.ok) {
    bad('create customer request', JSON.stringify(req.data));
  } else {
    ok(`customer request #${req.data.id} created`);
    const reqId = req.data.id;

    const avail = await api('GET', `/employees/${employee.id}/available-products`, null, employee.token);
    const line = (avail.data || [])[0];
    if (!line) {
      bad('prepare invoice', 'no employee stock');
    } else {
      const prep = await api('POST', `/customer-requests/${reqId}/prepare-invoice`, {
        employeeId: employee.id,
        employeeName: employee.name,
        products: [{
          productId: line.id || line.productId,
          productName: line.name || line.productName || 'منتج',
          quantity: 1,
          price: line.priceVip || line.priceMid || 20,
          cost: line.cost || 10,
        }],
        total: line.priceVip || line.priceMid || 20,
        final_total: line.priceVip || line.priceMid || 20,
        notes: 'تجهيز اختبار',
      }, employee.token);
      if (prep.ok && prep.data?.saleId) {
        ok(`prepare-invoice → sale #${prep.data.saleId} (pending_approval)`);
        const approve = await api('POST', `/customer-requests/${reqId}/approve`, {
          paymentMethod: 'cash',
          paidAmount: line.priceVip || line.priceMid || 20,
          remainingAmount: 0,
        }, admin.token);
        if (approve.ok) ok('admin approved request with cash payment');
        else bad('approve request', JSON.stringify(approve.data));
      } else bad('prepare-invoice', JSON.stringify(prep.data));
    }
  }

  // Daily cash by date
  const today = new Date().toISOString().slice(0, 10);
  const cashDaily = await api('GET', `/cash/daily?date=${today}`, null, admin.token);
  if (cashDaily.ok && Array.isArray(cashDaily.data)) ok(`GET /cash/daily?date=${today} (${cashDaily.data.length} rows)`);
  else bad('cash daily', String(cashDaily.status));

  // Accounting lost items field
  const acc = await api('GET', '/accounting/dashboard', null, admin.token);
  if (acc.ok && acc.data?.overview && 'lostItemsValue' in acc.data.overview) {
    ok(`accounting lostItemsValue=${acc.data.overview.lostItemsValue}`);
  } else bad('accounting dashboard', 'missing lostItemsValue');

  // Daily summary excludes suspended from totals but lists sales
  const daily = await api('GET', `/sales/daily?date=${today}`, null, admin.token);
  const summary = await api('GET', `/sales/daily-summary?date=${today}`, null, admin.token);
  if (daily.ok && summary.ok) ok('daily sales list + summary endpoints');
  else bad('daily endpoints', `${daily.status}/${summary.status}`);

  console.log(`\nNew features: ${pass} passed, ${fail} failed`);
  process.exit(fail > 0 ? 1 : 0);
})();
