/**
 * Builds integrated demo scenarios via API (correct stock flows).
 * Prerequisite: node server/run-seed.js --fresh && API running on BASE.
 * Usage: node server/scripts/seed-scenarios.js [API_BASE]
 */
require('../postgres-env');

const BASE = process.argv[2] || 'http://localhost:3001';

const log = (msg) => console.log(`  • ${msg}`);
const fail = (msg, detail) => {
  console.error(`\n✗ SEED SCENARIO FAILED: ${msg}`);
  if (detail) console.error(`  ${detail}`);
  process.exit(1);
};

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
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { ok: res.ok, status: res.status, data };
}

async function login(username, password) {
  const r = await api('POST', '/login', { username, password });
  if (!r.ok || !r.data?.token) return null;
  return r.data;
}

function productByName(products, fragment) {
  return (products || []).find((p) => String(p.name || '').includes(fragment));
}

function whQty(whPayload, employeeId, productId) {
  const emp = (whPayload || []).find((e) => String(e.id) === String(employeeId));
  if (!emp) return 0;
  const row = (emp.products || []).find((p) => String(p.productId) === String(productId) && p.status === 'withdrawn');
  return Number(row?.quantity) || 0;
}

function whExternalQty(whPayload, employeeId, purchaseId) {
  const pid = `ext:${purchaseId}`;
  const emp = (whPayload || []).find((e) => String(e.id || e.employeeId) === String(employeeId));
  const row = (emp?.products || []).find((p) => String(p.productId) === pid && p.status === 'external');
  return Number(row?.quantity) || 0;
}

async function waitForApi(maxMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    try {
      const r = await api('POST', '/login', { username: 'ahmed', password: 'ahmed' });
      if (r.ok && r.data?.token) return true;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

(async () => {
  console.log('\n▶ Seed scenarios (API-integrated demo data)');
  console.log('API:', BASE);

  if (!(await waitForApi())) fail('API not reachable', 'Start server: node server.js');

  const admin = await login('ahmed', 'ahmed');
  const sara = await login('sara', 'sara');
  const khaled = await login('khaled', 'khaled');
  if (!admin || !sara || !khaled) fail('login failed', 'ahmed/sara/khaled must exist after run-seed --fresh');

  const SARA_ID = String(sara.id);
  const KHALED_ID = String(khaled.id);

  const prodRes = await api('GET', '/products', null, admin.token);
  if (!prodRes.ok) fail('GET /products', JSON.stringify(prodRes.data));
  const products = prodRes.data || [];

  const pScreen = productByName(products, 'سامسونج 24');
  const pBattery = productByName(products, 'iPhone 13');
  const pCharger = productByName(products, 'شاحن لاب توب HP');
  const pTablet = productByName(products, 'Samsung A8');
  const pCable = productByName(products, 'USB-C');
  if (!pScreen || !pBattery || !pTablet || !pCharger || !pCable) {
    fail('missing catalog products', 'run run-seed.js --fresh first');
  }

  const mkLine = (p, qty) => ({
    productId: String(p.id),
    name: p.name,
    quantity: qty,
    price: Number(p.price) || 10,
    minSellPrice: Number(p.cost) || 5,
  });

  // ── 1. Withdrawals → employee warehouse stock ─────────────────────────
  log('سحوبات للموظفين (سارة + خالد)');
  for (const [emp, lines] of [
    [sara, [mkLine(pTablet, 5), mkLine(pBattery, 8), mkLine(pCable, 20)]],
    [khaled, [mkLine(pScreen, 4), mkLine(pCharger, 6)]],
  ]) {
    const w = await api(
      'POST',
      '/withdrawals',
      {
        employeeId: String(emp.id),
        employeeName: emp.name,
        employeeRole: emp.role || 'employee',
        date: new Date().toISOString(),
        status: 'مسحوب',
        totalValue: lines.reduce((s, l) => s + l.price * l.quantity, 0),
        soldValue: 0,
        products: lines,
      },
      admin.token
    );
    if (!w.ok) fail(`withdrawal for ${emp.username}`, JSON.stringify(w.data));
  }

  const wh0 = await api('GET', `/employee-warehouses?employeeId=${SARA_ID}`, null, admin.token);
  const tabQty = whQty(wh0.data, SARA_ID, pTablet.id);
  if (tabQty !== 5) fail('sara tablet stock after withdrawal', `expected 5 got ${tabQty}`);

  // ── 2. Employee cash sale (from warehouse) ─────────────────────────────
  log('بيع كاش — موظفة سارة من مستودعها');
  const saleEmp = await api(
    'POST',
    '/sales',
    {
      employeeId: String(sara.id),
      employeeName: sara.name,
      customerName: 'محمد أحمد',
      products: [{
        productId: String(pBattery.id),
        productName: pBattery.name,
        quantity: 2,
        price: pBattery.price,
        cost: pBattery.cost,
      }],
      total: pBattery.price * 2,
      discount: 0,
      final_total: pBattery.price * 2,
      paymentMethod: 'cash',
      paidAmount: pBattery.price * 2,
      remainingAmount: 0,
      createdAt: new Date().toISOString(),
    },
    sara.token
  );
  if (!saleEmp.ok) fail('employee cash sale', JSON.stringify(saleEmp.data));

  // ── 3. Admin sale from main stock ──────────────────────────────────────
  log('بيع كاش — مدير من المخزون الرئيسي');
  const pScreenFresh = (await api('GET', '/products', null, admin.token)).data?.find(
    (x) => String(x.id) === String(pScreen.id)
  );
  const mainBefore = Number(pScreenFresh?.stock) || 0;
  const saleAdmin = await api(
    'POST',
    '/sales',
    {
      employeeId: String(admin.id),
      employeeName: admin.name,
      customerName: 'فاطمة حسن',
      products: [{
        productId: String(pScreen.id),
        productName: pScreen.name,
        quantity: 1,
        price: pScreen.price,
        cost: pScreen.cost,
      }],
      total: pScreen.price,
      discount: 0,
      final_total: pScreen.price,
      paymentMethod: 'cash',
      paidAmount: pScreen.price,
      remainingAmount: 0,
      createdAt: new Date().toISOString(),
    },
    admin.token
  );
  if (!saleAdmin.ok) fail('admin main stock sale', JSON.stringify(saleAdmin.data));
  const pScreenAfter = (await api('GET', '/products', null, admin.token)).data?.find(
    (x) => String(x.id) === String(pScreen.id)
  );
  if (Number(pScreenAfter?.stock) !== mainBefore - 1) {
    fail('main stock after admin sale', `before ${mainBefore} after ${pScreenAfter?.stock}`);
  }

  // ── 4. Suspended — admin (main) pending ────────────────────────────────
  log('فاتورة معلقة — مدير (مخزون رئيسي) — باقية للاختبار');
  const suspAdmin = await api(
    'POST',
    '/sales',
    {
      employeeId: String(admin.id),
      employeeName: admin.name,
      customerName: 'عميل معلق مدير',
      products: [{
        productId: String(pCharger.id),
        productName: pCharger.name,
        quantity: 1,
        price: pCharger.price,
        cost: pCharger.cost,
      }],
      total: pCharger.price,
      discount: 0,
      final_total: pCharger.price,
      paymentMethod: 'suspended',
      status: 'suspended',
      paidAmount: 0,
      remainingAmount: pCharger.price,
      notes: 'معلق — خصم من المخزون الرئيسي',
      createdAt: new Date().toISOString(),
    },
    admin.token
  );
  if (!suspAdmin.ok) fail('admin suspended sale', JSON.stringify(suspAdmin.data));

  // ── 5. Suspended — employee pending ────────────────────────────────────
  log('فاتورة معلقة — سارة (مستودع موظف) — باقية للاختبار');
  const whBeforeSusp = whQty((await api('GET', `/employee-warehouses?employeeId=${SARA_ID}`, null, admin.token)).data, SARA_ID, pTablet.id);
  const suspEmp = await api(
    'POST',
    '/sales',
    {
      employeeId: String(sara.id),
      employeeName: sara.name,
      customerName: 'عميل معلق موظف',
      products: [{
        productId: String(pTablet.id),
        productName: pTablet.name,
        quantity: 1,
        price: pTablet.price,
        cost: pTablet.cost,
      }],
      total: pTablet.price,
      discount: 0,
      final_total: pTablet.price,
      paymentMethod: 'suspended',
      status: 'suspended',
      paidAmount: 0,
      remainingAmount: pTablet.price,
      notes: 'معلق — خصم من مستودع سارة',
      createdAt: new Date().toISOString(),
    },
    sara.token
  );
  if (!suspEmp.ok) fail('employee suspended sale', JSON.stringify(suspEmp.data));
  const whMid = whQty((await api('GET', `/employee-warehouses?employeeId=${SARA_ID}`, null, admin.token)).data, SARA_ID, pTablet.id);
  if (whMid !== whBeforeSusp - 1) fail('employee warehouse after suspended', `before ${whBeforeSusp} after ${whMid}`);

  // ── 6. Suspended → cancelled (employee) — demo for «فواتير ملغاة» ─────
  log('فاتورة معلقة → ملغاة — استرجاع لمستودع سارة');
  const suspCancel = await api(
    'POST',
    '/sales',
    {
      employeeId: String(sara.id),
      employeeName: sara.name,
      customerName: 'عميل إلغاء',
      products: [{
        productId: String(pCable.id),
        productName: pCable.name,
        quantity: 3,
        price: pCable.price,
        cost: pCable.cost,
      }],
      total: pCable.price * 3,
      discount: 0,
      final_total: pCable.price * 3,
      paymentMethod: 'suspended',
      status: 'suspended',
      paidAmount: 0,
      remainingAmount: pCable.price * 3,
      notes: 'سيتم إلغاؤها فوراً — اختبار الاسترجاع',
      createdAt: new Date().toISOString(),
    },
    sara.token
  );
  if (!suspCancel.ok) fail('suspended for cancel', JSON.stringify(suspCancel.data));
  const cableBefore = whQty((await api('GET', `/employee-warehouses?employeeId=${SARA_ID}`, null, admin.token)).data, SARA_ID, pCable.id);
  const cancelled = await api('POST', `/sales/${suspCancel.data.id}/cancel-suspended`, null, sara.token);
  if (!cancelled.ok || cancelled.data?.status !== 'cancelled') {
    fail('cancel suspended', JSON.stringify(cancelled.data));
  }
  const cableAfter = whQty((await api('GET', `/employee-warehouses?employeeId=${SARA_ID}`, null, admin.token)).data, SARA_ID, pCable.id);
  if (cableAfter !== cableBefore + 3) {
    fail('restore after cancel', `before ${cableBefore} after ${cableAfter} (expected +3)`);
  }

  // ── 7. Suspended → completed ───────────────────────────────────────────
  log('فاتورة معلقة → مكتملة — خالد');
  const suspComplete = await api(
    'POST',
    '/sales',
    {
      employeeId: String(khaled.id),
      employeeName: khaled.name,
      customerName: 'عميل إتمام',
      products: [{
        productId: String(pCharger.id),
        productName: pCharger.name,
        quantity: 1,
        price: pCharger.price,
        cost: pCharger.cost,
      }],
      total: pCharger.price,
      discount: 0,
      final_total: pCharger.price,
      paymentMethod: 'suspended',
      status: 'suspended',
      paidAmount: 0,
      remainingAmount: pCharger.price,
      notes: 'معلق ثم إتمام',
      createdAt: new Date().toISOString(),
    },
    khaled.token
  );
  if (!suspComplete.ok) fail('khaled suspended', JSON.stringify(suspComplete.data));
  const done = await api(
    'PUT',
    `/sales/${suspComplete.data.id}`,
    {
      paymentMethod: 'cash',
      paidAmount: pCharger.price,
      remainingAmount: 0,
      status: 'completed',
      lastPaymentDate: new Date().toISOString(),
    },
    admin.token
  );
  if (!done.ok) fail('complete suspended', JSON.stringify(done.data));

  // ── 8. Credit sale (installment) ───────────────────────────────────────
  log('بيع تقسيط ذمة — سارة');
  const creditSale = await api(
    'POST',
    '/sales',
    {
      employeeId: String(sara.id),
      employeeName: sara.name,
      customerName: 'علي رضا',
      products: [{
        productId: String(pCable.id),
        productName: pCable.name,
        quantity: 5,
        price: pCable.price,
        cost: pCable.cost,
      }],
      total: pCable.price * 5,
      discount: 0,
      final_total: pCable.price * 5,
      paymentMethod: 'credit',
      paidAmount: Math.round(pCable.price * 5 * 0.4 * 100) / 100,
      remainingAmount: Math.round(pCable.price * 5 * 0.6 * 100) / 100,
      dueDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
      createdAt: new Date().toISOString(),
    },
    sara.token
  );
  if (!creditSale.ok) fail('credit sale', JSON.stringify(creditSale.data));

  // ── 9. Transfer sara → khaled ──────────────────────────────────────────
  log('تحويل مخزون — سارة → خالد');
  const transfer = await api(
    'POST',
    '/transfers',
    {
      fromEmployeeId: String(sara.id),
      fromEmployeeName: sara.name,
      toEmployeeId: String(khaled.id),
      toEmployeeName: khaled.name,
      date: new Date().toISOString(),
      status: 'طلب',
      products: [{
        productId: String(pBattery.id),
        name: pBattery.name,
        quantity: 2,
        availableStock: 10,
      }],
    },
    admin.token
  );
  if (!transfer.ok) fail('create transfer', JSON.stringify(transfer.data));
  const accept = await api(
    'PATCH',
    `/transfers/${transfer.data.id}/status`,
    { status: 'مكتمل', employeeId: String(khaled.id) },
    admin.token
  );
  if (!accept.ok) fail('complete transfer', JSON.stringify(accept.data));

  // ── 10. Customer request workflow ──────────────────────────────────────
  log('طلب عميل → تجهيز → موافقة مدير');
  const ts = Date.now();
  const custReq = await api(
    'POST',
    '/customer-requests',
    {
      customerName: `عميل طلب ${ts}`,
      customerPhone: `079${String(ts).slice(-7)}`,
      productDescription: pScreen.name,
      quantity: 1,
      notes: 'طلب demo seed',
      date: new Date().toISOString().slice(0, 10),
      status: 'معلق',
      requestedBy: sara.name,
    },
    sara.token
  );
  if (!custReq.ok) fail('customer request', JSON.stringify(custReq.data));
  const avail = await api('GET', `/employees/${sara.id}/available-products`, null, sara.token);
  const line = (avail.data || []).find((x) => String(x.id) === String(pBattery.id)) || (avail.data || [])[0];
  if (!line) fail('employee stock for request', 'no products');
  const prep = await api(
    'POST',
    `/customer-requests/${custReq.data.id}/prepare-invoice`,
    {
      employeeId: String(sara.id),
      employeeName: sara.name,
      products: [{
        productId: String(line.id || line.productId),
        productName: line.name || line.productName || pBattery.name,
        quantity: 1,
        price: line.priceMid || pBattery.price,
        cost: line.cost || pBattery.cost,
      }],
      total: line.priceMid || pBattery.price,
      final_total: line.priceMid || pBattery.price,
      notes: 'تجهيز seed',
    },
    sara.token
  );
  if (!prep.ok) fail('prepare invoice', JSON.stringify(prep.data));
  const approve = await api(
    'POST',
    `/customer-requests/${custReq.data.id}/approve`,
    {
      paymentMethod: 'cash',
      paidAmount: line.priceMid || pBattery.price,
      remainingAmount: 0,
    },
    admin.token
  );
  if (!approve.ok) fail('approve request', JSON.stringify(approve.data));

  // ── 11. Expenses + cash (light) ────────────────────────────────────────
  log('مصروفات وحركة كاش');
  await api(
    'POST',
    '/expenses',
    {
      description: 'فاتورة كهرباء — seed',
      amount: 85,
      category: 'كهرباء',
      date: new Date().toISOString().slice(0, 10),
      employeeId: String(admin.id),
      employeeName: admin.name,
      notes: 'demo',
    },
    admin.token
  );
  await api(
    'POST',
    '/cash',
    {
      type: 'income',
      amount: 250,
      description: 'إيداع صندوق — seed',
      category: 'مبيعات',
      date: new Date().toISOString().slice(0, 10),
      createdAt: new Date().toISOString(),
    },
    admin.token
  );

  // ── 12. External purchases (all statuses) ──────────────────────────────
  log('مشتريات خارجية — معلق + قيد التنفيذ + مكتمل + ملغي');
  const extPending = await api(
    'POST',
    '/external-purchases',
    {
      productName: 'شاشة LCD خارجية',
      quantity: 3,
      totalCost: 360,
      supplier: 'شركة التقنية المتطورة',
      invoiceNumber: 'EXT-PEND-001',
      date: new Date().toISOString().slice(0, 10),
      notes: 'معلق — بانتظار الموافقة',
      status: 'معلق',
      priceMin: 100,
      priceVip: 150,
      priceMid: 120,
      priceLow: 110,
    },
    sara.token
  );
  if (!extPending.ok) fail('external purchase pending', JSON.stringify(extPending.data));

  const extProgress = await api(
    'POST',
    '/external-purchases',
    {
      productName: 'بطارية Samsung مستوردة',
      quantity: 5,
      totalCost: 175,
      supplier: 'مؤسسة الإبداع الرقمي',
      invoiceNumber: 'EXT-PROG-001',
      date: new Date().toISOString().slice(0, 10),
      notes: 'قيد التنفيذ',
      status: 'قيد التنفيذ',
      priceMin: 28,
      priceVip: 45,
      priceMid: 38,
      priceLow: 32,
    },
    khaled.token
  );
  if (!extProgress.ok) fail('external purchase in progress', JSON.stringify(extProgress.data));

  const extComplete = await api(
    'POST',
    '/external-purchases',
    {
      productName: 'سماعة بلوتوث مستوردة',
      quantity: 4,
      totalCost: 200,
      supplier: 'شركة المستقبل للتجارة',
      invoiceNumber: 'EXT-DONE-001',
      date: new Date().toISOString().slice(0, 10),
      notes: 'مكتمل — في مستودع سارة',
      status: 'معلق',
      priceMin: 40,
      priceVip: 60,
      priceMid: 50,
      priceLow: 45,
    },
    sara.token
  );
  if (!extComplete.ok) fail('external purchase completed', JSON.stringify(extComplete.data));

  const extApproved = await api(
    'PUT',
    `/external-purchases/${extComplete.data.id}`,
    { status: 'مكتمل' },
    admin.token
  );
  if (!extApproved.ok) fail('approve external purchase', JSON.stringify(extApproved.data));

  const extInWh = whExternalQty(
    (await api('GET', `/employee-warehouses?employeeId=${SARA_ID}`, null, admin.token)).data,
    SARA_ID,
    extComplete.data.id
  );
  if (extInWh !== 4) fail('external stock in sara warehouse', `expected 4 got ${extInWh}`);

  const extCancelled = await api(
    'POST',
    '/external-purchases',
    {
      productName: 'كابل Type-C مستورد',
      quantity: 10,
      totalCost: 80,
      supplier: 'مستودع الإلكترونيات',
      invoiceNumber: 'EXT-CANC-001',
      date: new Date().toISOString().slice(0, 10),
      notes: 'ملغي — للعرض فقط',
      status: 'ملغي',
      priceMin: 6,
      priceVip: 10,
      priceMid: 8,
      priceLow: 7,
    },
    admin.token
  );
  if (!extCancelled.ok) fail('external purchase cancelled', JSON.stringify(extCancelled.data));

  // ── 13. External product sale ───────────────────────────────────────────
  log('بيع منتج خارجي من مستودع سارة');
  const extPid = `ext:${extComplete.data.id}`;
  const extSale = await api(
    'POST',
    '/sales',
    {
      employeeId: String(sara.id),
      employeeName: sara.name,
      customerName: 'عميل خارجي',
      products: [{
        productId: extPid,
        productName: 'سماعة بلوتوoth مستوردة',
        quantity: 1,
        price: 50,
        cost: 40,
      }],
      total: 50,
      discount: 0,
      final_total: 50,
      paymentMethod: 'cash',
      paidAmount: 50,
      remainingAmount: 0,
      createdAt: new Date().toISOString(),
    },
    sara.token
  );
  if (!extSale.ok) fail('external product sale', JSON.stringify(extSale.data));
  const extAfterSale = whExternalQty(
    (await api('GET', `/employee-warehouses?employeeId=${SARA_ID}`, null, admin.token)).data,
    SARA_ID,
    extComplete.data.id
  );
  if (extAfterSale !== 3) fail('external qty after sale', `expected 3 got ${extAfterSale}`);

  // ── 14. Returns (pending + accepted paths) ─────────────────────────────
  log('مرتجعات — معلق + مقبول للمستودع الرئيسي + إتلاف');
  const retPending = await api(
    'POST',
    '/returns',
    {
      returnType: 'عميل',
      reason: 'عيب مصنع — seed',
      customerId: '1',
      customerName: 'محمد أحمد',
      date: new Date().toISOString(),
      status: 'معلق',
      products: [{
        productId: String(pBattery.id),
        productName: pBattery.name,
        quantity: 1,
        availableStock: 5,
        invoiceId: String(saleEmp.data.id),
        saleDate: new Date().toISOString().slice(0, 10),
        soldQuantity: 2,
      }],
    },
    sara.token
  );
  if (!retPending.ok) fail('pending customer return', JSON.stringify(retPending.data));

  const retWarehouse = await api(
    'POST',
    '/returns',
    {
      returnType: 'مستودعي',
      reason: 'فائض مخزون — seed',
      customerId: 'unknown',
      customerName: '—',
      date: new Date().toISOString(),
      status: 'معلق',
      products: [{
        productId: String(pCharger.id),
        productName: pCharger.name,
        quantity: 1,
        availableStock: 5,
      }],
    },
    khaled.token
  );
  if (!retWarehouse.ok) fail('warehouse return', JSON.stringify(retWarehouse.data));
  const acceptRet = await api(
    'PATCH',
    `/returns/${retWarehouse.data.id}/status`,
    { status: 'مقبول', adminAction: 'warehouse' },
    admin.token
  );
  if (!acceptRet.ok) fail('accept warehouse return', JSON.stringify(acceptRet.data));

  const retDamage = await api(
    'POST',
    '/returns',
    {
      returnType: 'عميل',
      reason: 'تالف — seed',
      customerId: '2',
      customerName: 'فاطمة حسن',
      date: new Date().toISOString(),
      status: 'معلق',
      products: [{
        productId: String(pCable.id),
        productName: pCable.name,
        quantity: 1,
        availableStock: 10,
        invoiceId: String(creditSale.data.id),
        saleDate: new Date().toISOString().slice(0, 10),
        soldQuantity: 5,
      }],
    },
    sara.token
  );
  if (!retDamage.ok) fail('return for damage', JSON.stringify(retDamage.data));
  const toDamage = await api(
    'PATCH',
    `/returns/${retDamage.data.id}/status`,
    { status: 'مقبول – تم الإخراج', adminAction: 'damage_warehouse' },
    admin.token
  );
  if (!toDamage.ok) fail('return to damage warehouse', JSON.stringify(toDamage.data));

  // ── 15. Lost items ─────────────────────────────────────────────────────
  log('مفقودات — خالد');
  const lost = await api(
    'POST',
    '/lost-items',
    {
      productId: String(pScreen.id),
      productName: pScreen.name,
      quantity: 1,
      dateLost: new Date().toISOString().slice(0, 10),
      notes: 'seed demo',
      createdBy: khaled.name,
      employeeId: String(khaled.id),
      employeeName: khaled.name,
    },
    admin.token
  );
  if (!lost.ok) fail('lost item', JSON.stringify(lost.data));

  // ── 16. Damage records (main + employee) ───────────────────────────────
  log('إتلاف — مخزون رئيسي + مستودع موظف');
  const mainDamage = await api(
    'POST',
    '/damage-records',
    {
      productId: String(pCable.id),
      quantity: 2,
      reason: 'تالف seed — مخزون رئيسي',
      notes: 'demo',
      createdBy: admin.name,
    },
    admin.token
  );
  if (!mainDamage.ok) fail('main damage', JSON.stringify(mainDamage.data));

  const empDamage = await api(
    'POST',
    '/damage-records/employee',
    {
      employeeId: String(khaled.id),
      employeeName: khaled.name,
      productId: String(pCharger.id),
      quantity: 1,
      reason: 'تالف seed — مستودع موظف',
      notes: 'demo',
      createdBy: admin.name,
    },
    admin.token
  );
  if (!empDamage.ok) fail('employee damage', JSON.stringify(empDamage.data));

  // ── 17. Restock → product_stock_additions ──────────────────────────────
  log('إضافة مخزون رئيسي (product_stock_additions)');
  const cableFresh = (await api('GET', '/products', null, admin.token)).data?.find(
    (x) => String(x.id) === String(pCable.id)
  );
  const cableStock = Number(cableFresh?.stock) || 0;
  const restock = await api(
    'PUT',
    `/products/${pCable.id}`,
    { stock: cableStock + 15, employeeId: String(admin.id), employeeName: admin.name },
    admin.token
  );
  if (!restock.ok) fail('restock product', JSON.stringify(restock.data));

  // ── 18. Notifications (demo) ─────────────────────────────────────────
  log('إشعارات تجريبية');
  const notifSamples = [
    {
      type: 'low_stock',
      titleAr: 'تنبيه مخزون',
      titleEn: 'Stock Alert',
      messageAr: 'مخزون منخفض — seed',
      messageEn: 'Low stock seed',
      priority: 'high',
    },
    {
      type: 'external_purchase',
      titleAr: 'شراء خارجي',
      titleEn: 'External Purchase',
      messageAr: 'تم تسجيل شراء خارجي جديد',
      messageEn: 'New external purchase',
      priority: 'medium',
      employeeId: String(sara.id),
    },
  ];
  for (const n of notifSamples) {
    const nr = await api('POST', '/notifications', { ...n, date: new Date().toISOString(), isRead: 0 }, admin.token);
    if (!nr.ok) fail('notification', JSON.stringify(nr.data));
  }

  // ── 19. Extra customer requests (other statuses) ───────────────────────
  log('طلبات عملاء إضافية — حالات مختلفة');
  await api(
    'POST',
    '/customer-requests',
    {
      customerName: 'عميل انتظار seed',
      customerPhone: '0790000001',
      productDescription: 'لاب توب Dell',
      quantity: 1,
      notes: 'قيد الانتظار',
      date: new Date().toISOString().slice(0, 10),
      status: 'قيد الانتظار',
      requestedBy: khaled.name,
    },
    khaled.token
  );
  await api(
    'POST',
    '/customer-requests',
    {
      customerName: 'عميل ملغي seed',
      customerPhone: '0790000002',
      productDescription: pTablet.name,
      quantity: 1,
      notes: 'ملغي',
      date: new Date().toISOString().slice(0, 10),
      status: 'ملغي',
      requestedBy: sara.name,
    },
    sara.token
  );

  // ── Verify summary ─────────────────────────────────────────────────────
  const sales = await api('GET', '/sales', null, admin.token);
  const suspended = (sales.data || []).filter((s) => s.status === 'suspended').length;
  const cancelledCount = (sales.data || []).filter((s) => s.status === 'cancelled').length;
  const completed = (sales.data || []).filter((s) => !s.status || s.status === 'completed' || s.status === 'مكتمل').length;

  const extAll = await api('GET', '/external-purchases', null, admin.token);
  const returnsAll = await api('GET', '/returns', null, admin.token);
  const lostAll = await api('GET', '/lost-items', null, admin.token);
  const damageAll = await api('GET', '/damage-records', null, admin.token);
  const notifAll = await api('GET', '/notifications', null, admin.token);
  const reqAll = await api('GET', '/customer-requests', null, admin.token);
  const cashAll = await api('GET', '/cash/daily?date=' + new Date().toISOString().slice(0, 10), null, admin.token);

  console.log('\n✅ Seed scenarios completed successfully');
  console.log('─────────────────────────────────────────');
  console.log(`  فواتير مكتملة:     ${completed}`);
  console.log(`  فواتير معلقة:      ${suspended} (مدير + سارة — للاختبار)`);
  console.log(`  فواتير ملغاة:      ${cancelledCount}`);
  console.log(`  سارة — تابلت A8:   مسحوب ≈ ${whQty((await api('GET', `/employee-warehouses?employeeId=${SARA_ID}`, null, admin.token)).data, SARA_ID, pTablet.id)} (بعد معلقة واحدة)`);
  console.log('─────────────────────────────────────────');
  console.log('  جداول إضافية:');
  console.log(`  مشتريات خارجية:    ${(extAll.data || []).length} (معلق/قيد/مكتمل/ملغي)`);
  console.log(`  مرتجعات:           ${(returnsAll.data || []).length}`);
  console.log(`  مفقودات:           ${(lostAll.data || []).length}`);
  console.log(`  إتلاف:             ${(damageAll.data || []).length}`);
  console.log(`  إشعارات:           ${(notifAll.data || []).length}`);
  console.log(`  طلبات عملاء:       ${(reqAll.data || []).length}`);
  console.log(`  صندوق اليوم:       ${Array.isArray(cashAll.data) ? cashAll.data.length : 0} قيد`);
  console.log('─────────────────────────────────────────');
  console.log('  حسابات: ahmed/ahmed  sara/sara  khaled/khaled');
  console.log('');
})();
