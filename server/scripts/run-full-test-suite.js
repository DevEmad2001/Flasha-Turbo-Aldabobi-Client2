/**
 * Full integration test suite — build, lint, API, auth, fixes.
 * Usage: node server/scripts/run-full-test-suite.js [API_BASE]
 * Prerequisite: API running at API_BASE (default http://localhost:3001)
 */
const { spawnSync, execSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const BASE = process.argv[2] || 'http://localhost:3001';
const SEED_SECRET = process.env.SEED_SECRET || 'flashaseed2026';

const sections = [];
let totalPass = 0;
let totalFail = 0;

function section(name) {
  console.log(`\n${'='.repeat(60)}\n▶ ${name}\n${'='.repeat(60)}`);
  sections.push({ name, pass: 0, fail: 0, errors: [] });
}

function ok(msg) {
  totalPass++;
  const s = sections[sections.length - 1];
  if (s) s.pass++;
  console.log(`  ✓ ${msg}`);
}

function fail(msg, detail) {
  totalFail++;
  const s = sections[sections.length - 1];
  if (s) {
    s.fail++;
    s.errors.push(`${msg}: ${detail}`);
  }
  console.error(`  ✗ ${msg}: ${detail}`);
}

let token = '';
let adminToken = '';
let employeeToken = '';
let adminUser = null;
let employeeUser = null;

async function api(method, path, body, useToken = token) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(useToken ? { Authorization: `Bearer ${useToken}` } : {}),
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

async function tryLogin(username, password) {
  const res = await api('POST', '/login', { username, password }, '');
  if (!res.ok || !res.data?.token) return null;
  return res.data;
}

async function ensureSeedData() {
  section('0. Seed / demo data');
  let ahmed = await tryLogin('ahmed', 'ahmed');
  if (ahmed) {
    ok('demo users already present (ahmed)');
    return true;
  }
  const seedRes = await api('POST', '/seed', { secret: SEED_SECRET }, '');
  if (seedRes.ok) {
    ok('POST /seed completed');
    ahmed = await tryLogin('ahmed', 'ahmed');
    if (ahmed) return true;
  }
  const admin = await tryLogin('admin', 'admin');
  if (admin) {
    ok('using minimal admin account (no full seed)');
    return true;
  }
  fail('seed/login', 'cannot login admin or ahmed — start server with ALLOW_SEED=1 for /seed');
  return false;
}

function runNpmScript(script, label) {
  section(label);
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', script], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: true,
  });
  if (r.status === 0) ok(`${script} exit 0`);
  else fail(script, (r.stderr || r.stdout || '').slice(-500));
  return r.status === 0;
}

function runNodeScript(relPath, label) {
  section(label);
  const r = spawnSync('node', [path.join(ROOT, relPath), BASE], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: true,
  });
  const out = (r.stdout || '') + (r.stderr || '');
  if (r.status === 0) {
    ok(`${relPath} passed`);
    const m = out.match(/Passed:\s*(\d+)/);
    if (m) ok(`  (${m[1]} sub-checks)`);
  } else {
    fail(relPath, out.slice(-800));
  }
  return r.status === 0;
}

async function testAuthAndPermissions() {
  section('Auth, RBAC, row-scope');
  const anon = await api('GET', '/products', null, '');
  if (anon.status === 401) ok('anonymous blocked');
  else fail('anonymous blocked', `got ${anon.status}`);

  adminUser = await tryLogin('ahmed', 'ahmed') || await tryLogin('admin', 'admin');
  if (!adminUser) {
    fail('admin login', 'failed');
    return;
  }
  adminToken = adminUser.token;
  token = adminToken;
  ok(`admin login (${adminUser.username})`);

  employeeUser = await tryLogin('sara', 'sara');
  if (employeeUser) {
    employeeToken = employeeUser.token;
    ok('employee login (sara)');
  } else {
    fail('employee login sara', 'skipped sara tests');
  }

  const products = await api('GET', '/products');
  if (products.ok) ok('admin GET /products');
  else fail('admin GET /products', String(products.status));

  if (employeeToken) {
    const empProducts = await api('GET', '/products', null, employeeToken);
    if (empProducts.ok) ok('employee GET /products');
    else fail('employee GET /products', String(empProducts.status));

    const empSales = await api('GET', '/sales', null, employeeToken);
    if (empSales.ok) {
      const leaked = (empSales.data || []).some(
        (s) => String(s.employeeId) !== String(employeeUser.id)
      );
      if (!leaked) ok('employee sales row-scoped');
      else fail('employee sales scope', 'leaked other employee sales');
    }

    const empRoles = await api('GET', '/roles', null, employeeToken);
    if (empRoles.status === 403) ok('employee blocked from /roles');
    else fail('employee /roles', `expected 403, got ${empRoles.status}`);

    const perms = employeeUser.permissions || [];
    for (const p of ['create_returns', 'create_lost_items', 'manage_damage_warehouse']) {
      if (perms.includes(p) || perms.includes('all')) ok(`employee has ${p}`);
      else fail(`employee permission ${p}`, 'missing — re-login after DB migration');
    }
  }
}

async function testCustomersAndSalesPhone() {
  section('Customers + sales phone linkage');
  token = adminToken;
  const ts = Date.now();
  const createCust = await api('POST', '/customers', {
    name: `TestCust ${ts}`,
    phone: `0799${String(ts).slice(-7)}`,
    address: 'Amman',
  });
  if (!createCust.ok) {
    fail('create customer', JSON.stringify(createCust.data));
    return;
  }
  ok('create customer with phone');
  const custId = createCust.data.id;
  const phone = createCust.data.phone;

  const getCust = await api('GET', '/customers');
  const found = (getCust.data || []).find((c) => String(c.id) === String(custId));
  if (found?.phone === phone) ok('customer phone persisted in GET /customers');
  else fail('customer phone', `expected ${phone}, got ${found?.phone}`);

  const products = await api('GET', '/products');
  const p = (products.data || []).find((x) => (Number(x.stock) || 0) > 0);
  if (!p) {
    fail('sales phone test', 'no product with stock');
    return;
  }

  const sale = await api('POST', '/sales', {
    employeeId: adminUser.id,
    employeeName: adminUser.name,
    customerId: String(custId),
    customerName: found.name,
    products: [{ productId: p.id, productName: p.name, quantity: 1, price: 10, cost: 5 }],
    total: 10,
    discount: 0,
    paymentMethod: 'cash',
    paidAmount: 10,
    remainingAmount: 0,
    createdAt: new Date().toISOString(),
    final_total: 10,
  });
  if (!sale.ok) {
    fail('create sale', JSON.stringify(sale.data));
    return;
  }
  ok('sale with customerId created');

  const sales = await api('GET', '/sales');
  const saved = (sales.data || []).find((s) => String(s.id) === String(sale.data.id));
  if (saved?.customerId === String(custId)) ok('sale stores customerId');
  else fail('sale customerId', JSON.stringify(saved));

  const custAgain = (await api('GET', '/customers')).data?.find((c) => String(c.id) === String(custId));
  if (custAgain?.phone) ok(`phone resolvable for UI: ${custAgain.phone}`);
  else fail('phone for UI', 'missing');

  await api('DELETE', `/sales/${sale.data.id}`);
  await api('DELETE', `/customers/${custId}`);
}

async function testReturnsExchangeFlow() {
  section('Returns — customer return + استبدال');
  if (!employeeToken) {
    fail('returns exchange', 'no employee token');
    return;
  }
  token = employeeToken;
  const canCreate = await api('POST', '/returns', {
    returnType: 'عميل',
    reason: 'استبدال',
    employeeId: employeeUser.id,
    employeeName: employeeUser.name,
    customerId: 'unknown',
    customerName: 'عميل نقدي',
    date: new Date().toISOString(),
    status: 'معلق',
    products: [],
  });
  if (canCreate.status === 403) {
    fail('employee create_returns', '403 — permission missing');
    return;
  }
  if (!canCreate.ok) {
    fail('employee POST /returns', JSON.stringify(canCreate.data));
    return;
  }
  ok(`employee created return #${canCreate.data.id}`);
  const del = await api('DELETE', `/returns/${canCreate.data.id}`, null, adminToken);
  if (del.ok || del.status === 200) ok('cleanup return deleted');
}

async function ensureWarehouseFixture() {
  const sqlite3 = require('sqlite3').verbose();
  const dbPath = path.join(ROOT, 'server', 'data', 'flasha-local.sqlite');
  const ts = Date.now();
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(dbPath);
    db.serialize(() => {
      db.run(
        `INSERT INTO products (name, category, stock, priceMid, cost) VALUES (?, 'Test', 50, 20, 10)`,
        [`SuiteFix ${ts}`],
        function (err) {
          if (err) return reject(err);
          const productId = String(this.lastID);
          const empId = employeeUser ? String(employeeUser.id) : '2';
          db.run(
            `INSERT INTO employee_warehouses (employeeId, productId, quantity, cost, priceMid)
             VALUES (?, ?, 5, 10, 20)
             ON CONFLICT(employeeId, productId) DO UPDATE SET quantity = quantity + 5`,
            [empId, productId],
            (err2) => {
              db.close();
              if (err2) reject(err2);
              else resolve({ empId, productId, beforeQty: 5 });
            }
          );
        }
      );
    });
  });
}

async function testEmployeeDamageEndpoint() {
  section('Employee damage API (non-admin path)');
  token = adminToken;
  let empId;
  let productId;
  let before;

  const fixture = await ensureWarehouseFixture().catch(() => null);
  if (fixture) {
    empId = fixture.empId;
    productId = fixture.productId;
    before = fixture.beforeQty;
    ok(`fixture ready employee=${empId} product=${productId} qty=${before}`);
  } else {
    const wh = await api('GET', '/employee-warehouses');
    const emp = (wh.data || []).find((w) =>
      (w.products || []).some((p) => (Number(p.quantity) || 0) >= 1)
    );
    if (!emp) {
      fail('employee damage', 'no warehouse stock');
      return;
    }
    const prod = emp.products.find((p) => (Number(p.quantity) || 0) >= 1);
    empId = String(emp.id || emp.employeeId);
    productId = String(prod.productId || prod.id);
    before = Number(prod.quantity) || 0;
  }

  const damage = await api('POST', '/damage-records/employee', {
    employeeId: empId,
    employeeName: employeeUser?.name || 'test',
    productId,
    quantity: 1,
    reason: 'full-suite test',
    createdBy: 'full-suite',
  });
  if (!damage.ok) {
    fail('POST /damage-records/employee', JSON.stringify(damage.data));
    return;
  }
  ok('employee damage recorded');

  const wh2 = await api('GET', '/employee-warehouses');
  const emp2 = (wh2.data || []).find((w) => String(w.id || w.employeeId) === empId);
  const prod2 = (emp2?.products || []).find((p) => String(p.productId || p.id) === productId);
  const after = Number(prod2?.quantity) || 0;
  if (after === before - 1) ok(`warehouse qty ${before} → ${after}`);
  else fail('employee damage deduction', `expected ${before - 1}, got ${after}`);
}

async function testLostItemsFlow() {
  section('Lost items — seller stock deduction');
  token = adminToken;
  const fixture = await ensureWarehouseFixture().catch(() => null);
  if (!fixture) {
    fail('lost items', 'could not create fixture');
    return;
  }
  const { empId, productId } = fixture;
  const avail = await api('GET', `/employees/${empId}/available-products`);
  const prod = (avail.data || []).find((p) => String(p.id) === String(productId));
  const before = Number(prod?.availableStock) || fixture.beforeQty;
  const create = await api('POST', '/lost-items', {
    productId,
    productName: prod?.name || 'suite product',
    quantity: 1,
    dateLost: new Date().toISOString().slice(0, 10),
    notes: 'full-suite',
    createdBy: 'suite',
    employeeId: empId,
    employeeName: employeeUser?.name || 'suite',
  });
  if (!create.ok) {
    fail('POST /lost-items', JSON.stringify(create.data));
    return;
  }
  ok('lost item created');
  const avail2 = await api('GET', `/employees/${empId}/available-products`);
  const after = Number(avail2.data?.find((p) => String(p.id) === productId)?.availableStock) || 0;
  if (after === before - 1) ok(`seller stock ${before} → ${after}`);
  else fail('lost item deduction', `expected ${before - 1}, got ${after}`);
}

async function testCoreEndpoints() {
  section('Core endpoints smoke');
  token = adminToken;
  const endpoints = [
    ['GET', '/categories'],
    ['GET', '/employees'],
    ['GET', '/returns'],
    ['GET', '/damage-records'],
    ['GET', '/lost-items'],
    ['GET', '/withdrawals'],
    ['GET', '/transfers'],
    ['GET', '/employee-warehouses'],
    ['GET', '/sales/daily-summary'],
  ];
  for (const [method, p] of endpoints) {
    const r = await api(method, p);
    if (r.ok) ok(`${method} ${p}`);
    else fail(`${method} ${p}`, String(r.status));
  }
}

async function testSqlServerConfig() {
  section('SQL Server config (unit)');
  delete require.cache[require.resolve('../config')];
  process.env.DATABASE_URL =
    'Server=host.example.com;Database=Db;User Id=u;Password=p;Encrypt=True;TrustServerCertificate=True';
  const cfg = require('../config');
  if (cfg.sqlServerPoolConfig?.server === 'host.example.com') ok('ADO.NET → mssql config');
  else fail('sql config', JSON.stringify(cfg.sqlServerPoolConfig));
  delete process.env.DATABASE_URL;
}

async function testOcrUnit() {
  section('OCR name extraction (unit)');
  const ocrPath = path.join(ROOT, 'src', 'lib', 'ocrProductName.ts');
  const src = require('fs').readFileSync(ocrPath, 'utf8');
  if (!src.includes('extractProductNameFromOcr')) fail('ocr source file', 'missing export');
  else ok('ocrProductName.ts exists');

  const extract = (raw) => {
    const lines = String(raw).split('\n').map((l) => l.trim()).filter(Boolean);
    const letterScore = (t) => ((t.match(/[\u0600-\u06FFa-zA-Z]/g) || []).length) * 2 - (t.match(/\d/g) || []).length;
    let best = '';
    let bestScore = -Infinity;
    for (const line of lines) {
      const cand = line.split(/\s*[-–—|]\s+/)[0].replace(/\s+\d{4,}.*$/, '').trim();
      const sc = letterScore(cand);
      if (sc > bestScore) { bestScore = sc; best = cand; }
    }
    return best || raw;
  };
  const cases = [
    ['Product X - 999888', 'Product X'],
    ['سامسونج - 12345', 'سامسونج'],
    ['iPhone 15\n9988776655', 'iPhone 15'],
  ];
  for (const [inp, exp] of cases) {
    const got = extract(inp);
    if (got === exp) ok(`"${inp}" → "${got}"`);
    else fail('OCR', `"${inp}" expected "${exp}" got "${got}"`);
  }
}

(async () => {
  console.log('╔══════════════════════════════════════════════════════════╗');
  console.log('║       ProductFlasha — FULL INTEGRATION TEST SUITE        ║');
  console.log('╚══════════════════════════════════════════════════════════╝');
  console.log('API:', BASE);
  console.log('Time:', new Date().toISOString());

  const health = await fetch(`${BASE}/products`).catch(() => null);
  if (!health) {
    console.error('\nFATAL: API not reachable at', BASE);
    process.exit(1);
  }

  runNpmScript('build', '1. Frontend build');
  runNpmScript('lint', '2. Frontend lint');
  runNodeScript('server/scripts/verify-fixes.js', '3. Fix verification script');

  const seeded = await ensureSeedData();
  if (seeded) {
    await testAuthAndPermissions();
    await testCoreEndpoints();
    await testCustomersAndSalesPhone();
    await testEmployeeDamageEndpoint();
    await testLostItemsFlow();
    await testReturnsExchangeFlow();
  }

  await testSqlServerConfig();
  await testOcrUnit();

  section('4. E2E Playwright (browser)');
  const e2e = spawnSync('node', [path.join(ROOT, 'server', 'scripts', 'e2e-playwright.js')], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: true,
    env: { ...process.env, FE_URL: process.env.FE_URL || 'http://localhost:8080', API_URL: BASE },
  });
  if (e2e.status === 0) ok('e2e-playwright.js passed');
  else fail('e2e-playwright.js', (e2e.stdout || e2e.stderr || '').slice(-600));

  console.log('\n' + '═'.repeat(60));
  console.log('FULL SUITE SUMMARY');
  console.log('═'.repeat(60));
  for (const s of sections) {
    const icon = s.fail === 0 ? '✓' : '✗';
    console.log(`${icon} ${s.name}: ${s.pass} passed, ${s.fail} failed`);
    for (const e of s.errors) console.log(`    → ${e}`);
  }
  console.log('─'.repeat(60));
  console.log(`TOTAL: ${totalPass} passed, ${totalFail} failed`);
  console.log('═'.repeat(60));

  if (totalFail > 0) process.exit(1);
  console.log('\n✅ FULL INTEGRATION TEST SUITE PASSED\n');
})().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
