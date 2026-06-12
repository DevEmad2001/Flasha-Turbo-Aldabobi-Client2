/**
 * Verification for recent fixes (OCR, SQL config, employee damage, lost items, permissions).
 * Usage: node server/scripts/verify-fixes.js [API_BASE]
 * Requires running API at API_BASE (default http://localhost:3001).
 */
const BASE = process.argv[2] || 'http://localhost:3001';

let passed = 0;
let failed = 0;

function ok(name) {
  passed++;
  console.log(`  ✓ ${name}`);
}

function fail(name, detail) {
  failed++;
  console.error(`  ✗ ${name}: ${detail}`);
}

let authToken = '';

async function req(method, path, body, headers = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...headers,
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
  const res = await req('POST', '/login', { username, password });
  if (!res.ok || !res.data?.token) {
    fail('login', `${username} → ${res.status} ${JSON.stringify(res.data)}`);
    return false;
  }
  authToken = res.data.token;
  ok(`login as ${username}`);
  return true;
}

// --- Unit: OCR name extraction (mirrors src/lib/ocrProductName.ts) ---
function extractProductNameFromOcr(raw) {
  const lines = String(raw || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const letterScore = (text) => {
    const letters = (text.match(/[\u0600-\u06FFa-zA-Z]/g) || []).length;
    const digits = (text.match(/\d/g) || []).length;
    return letters * 2 - digits;
  };

  const stripTrailingCodes = (text) =>
    text
      .replace(/\s*[-–—|]\s*[\d\s./:]+$/, '')
      .replace(/\s+\d{4,}[\d\s./-]*$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

  const pickFromLine = (line) => {
    const dashSplit = line.split(/\s*[-–—|]\s+/);
    if (dashSplit.length > 1) {
      const first = dashSplit[0].trim();
      const second = dashSplit[1]?.trim() || '';
      if (letterScore(first) >= letterScore(second) && /[\u0600-\u06FFa-zA-Z]/.test(first)) {
        return stripTrailingCodes(first);
      }
    }
    return stripTrailingCodes(line);
  };

  let best = '';
  let bestScore = -Infinity;
  for (const line of lines) {
    const candidate = pickFromLine(line);
    if (!candidate || !/[\u0600-\u06FFa-zA-Z]/.test(candidate)) continue;
    const score = letterScore(candidate);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  if (!best && lines.length) best = pickFromLine(lines.join(' '));
  return best.replace(/\s{2,}/g, ' ').trim();
}

function testOcr() {
  console.log('\n[1] OCR product name extraction');
  const cases = [
    { in: 'سامسونج A54 - 1234567890', out: 'سامسونج A54' },
    { in: 'iPhone 15\n9988776655', out: 'iPhone 15' },
    { in: 'منتج تجريبي | 445566', out: 'منتج تجريبي' },
    { in: 'OnlyName', out: 'OnlyName' },
  ];
  for (const c of cases) {
    const got = extractProductNameFromOcr(c.in);
    if (got === c.out) ok(`"${c.in}" → "${got}"`);
    else fail(`OCR case`, `expected "${c.out}", got "${got}"`);
  }
}

// --- Unit: ADO.NET → mssql config ---
function testSqlConfig() {
  console.log('\n[2] SQL Server ADO.NET config parsing');
  delete require.cache[require.resolve('../config')];
  process.env.DATABASE_URL =
    'Server=db41619.public.databaseasp.net;Database=TestDb;User Id=testuser;Password=secret;Encrypt=True;TrustServerCertificate=True';
  const cfg = require('../config');
  if (!cfg.sqlServerPoolConfig?.server) {
    fail('config.server', 'missing');
    return;
  }
  if (cfg.sqlServerPoolConfig.server !== 'db41619.public.databaseasp.net') {
    fail('config.server', cfg.sqlServerPoolConfig.server);
    return;
  }
  if (cfg.sqlServerPoolConfig.database !== 'TestDb') {
    fail('config.database', cfg.sqlServerPoolConfig.database);
    return;
  }
  if (cfg.sqlServerPoolConfig.user !== 'testuser') {
    fail('config.user', cfg.sqlServerPoolConfig.user);
    return;
  }
  ok('ADO.NET string parsed to mssql config with server/database/user');
  delete process.env.DATABASE_URL;
}

async function testApiHealth() {
  console.log('\n[3] API connectivity + auth');
  const anon = await req('GET', '/products');
  if (anon.status !== 401) {
    fail('anonymous /products blocked', `expected 401, got ${anon.status}`);
  } else {
    ok('anonymous /products returns 401');
  }
  const loggedIn = await login('admin', 'admin');
  if (!loggedIn) return false;
  const { ok: isOk, status } = await req('GET', '/products');
  if (!isOk) {
    fail('GET /products', `status ${status} — is server running at ${BASE}?`);
    return false;
  }
  ok(`GET /products (${status})`);
  return true;
}

async function ensureEmployeeWarehouseFixture() {
  const sqlite3 = require('sqlite3').verbose();
  const path = require('path');
  const dbPath = path.join(__dirname, '..', 'data', 'flasha-local.sqlite');
  const ts = Date.now();
  await new Promise((resolve, reject) => {
    const db = new sqlite3.Database(dbPath);
    db.serialize(() => {
      db.run(
        `INSERT INTO products (name, category, stock, priceMid, cost) VALUES (?, 'Test', 50, 20, 10)`,
        [`VerifyFix ${ts}`],
        function (err) {
          if (err) return reject(err);
          const productId = String(this.lastID);
          db.run(
            `INSERT OR IGNORE INTO employees (name, username, password, role, status) VALUES (?, ?, 'x', 'employee', 'active')`,
            [`Verify Emp ${ts}`, `verify_emp_${ts}`],
            function (err2) {
              if (err2) return reject(err2);
              const employeeId = String(this.lastID || 1);
              db.get('SELECT id FROM employees WHERE username = ?', [`verify_emp_${ts}`], (err3, row) => {
                if (err3) return reject(err3);
                const empId = String(row?.id || employeeId);
                db.run(
                  `INSERT INTO employee_warehouses (employeeId, productId, quantity, cost, priceMid)
                   VALUES (?, ?, 5, 10, 20)
                   ON CONFLICT(employeeId, productId) DO UPDATE SET quantity = quantity + 5`,
                  [empId, productId],
                  (err4) => {
                    db.close();
                    if (err4) reject(err4);
                    else resolve({ empId, productId, beforeQty: 5 });
                  }
                );
              });
            }
          );
        }
      );
    });
  });
}

async function testEmployeeDamage() {
  console.log('\n[4] Employee warehouse damage deduction');
  let fixture = null;
  const whRes = await req('GET', '/employee-warehouses');
  let emp = null;
  let product = null;
  if (whRes.ok && Array.isArray(whRes.data)) {
    emp = whRes.data.find((w) =>
      (w.products || []).some(
        (p) => (p.status === 'withdrawn' || p.status === 'external') && (Number(p.quantity) || 0) >= 1
      )
    );
    if (emp) {
      product = (emp.products || []).find(
        (p) => (p.status === 'withdrawn' || p.status === 'external') && (Number(p.quantity) || 0) >= 1
      );
    }
  }

  let productId;
  let empId;
  let beforeQty;

  if (!emp || !product) {
    try {
      fixture = await ensureEmployeeWarehouseFixture();
      empId = fixture.empId;
      productId = fixture.productId;
      beforeQty = fixture.beforeQty;
      ok(`created test fixture employee=${empId} product=${productId} qty=${beforeQty}`);
    } catch (e) {
      fail('employee damage setup', e.message);
      return;
    }
  } else {
    productId = String(product.productId || product.id);
    empId = String(emp.id || emp.employeeId);
    beforeQty = Number(product.quantity) || 0;
  }

  const damageRes = await req('POST', '/damage-records/employee', {
    employeeId: empId,
    employeeName: emp.employeeName || emp.nameAr || 'test',
    productId,
    quantity: 1,
    reason: 'verify-fixes test',
    createdBy: 'verify_script',
  });
  if (!damageRes.ok) {
    fail('POST /damage-records/employee', JSON.stringify(damageRes.data));
    return;
  }
  ok(`POST /damage-records/employee (id ${damageRes.data.id})`);

  let afterQty = 0;
  const whAfter = await req('GET', '/employee-warehouses');
  const empAfter = (whAfter.data || []).find((w) => String(w.id || w.employeeId) === empId);
  const prodAfter = (empAfter?.products || []).find((p) => String(p.productId || p.id) === productId);
  afterQty = Number(prodAfter?.quantity) || 0;
  if (!afterQty && fixture) {
    const sqlite3 = require('sqlite3').verbose();
    const path = require('path');
    const dbPath = path.join(__dirname, '..', 'data', 'flasha-local.sqlite');
    afterQty = await new Promise((resolve, reject) => {
      const db = new sqlite3.Database(dbPath);
      db.get(
        'SELECT quantity FROM employee_warehouses WHERE employeeId = ? AND productId = ?',
        [empId, productId],
        (err, row) => {
          db.close();
          if (err) reject(err);
          else resolve(Number(row?.quantity) || 0);
        }
      );
    });
  }
  if (afterQty === beforeQty - 1) {
    ok(`Stock deducted: ${beforeQty} → ${afterQty}`);
  } else {
    fail('employee stock after damage', `expected ${beforeQty - 1}, got ${afterQty}`);
  }
  return { empId, productId, beforeQty: afterQty };
}

async function testLostItemSellerStock(empId, productId, beforeQty) {
  console.log('\n[5] Lost item deducts from seller warehouse');
  let sellerId = empId;
  let prod = null;
  let before = beforeQty;

  if (!sellerId || !productId) {
    const availRes = await req('GET', '/employees/1/available-products');
    if (!availRes.ok || !Array.isArray(availRes.data) || availRes.data.length === 0) {
      fail('available-products', 'no seller stock');
      return;
    }
    prod = availRes.data[0];
    sellerId = '1';
    before = Number(prod.availableStock) || 0;
  } else {
    const availRes = await req('GET', `/employees/${sellerId}/available-products`);
    prod = (availRes.data || []).find((p) => String(p.id) === String(productId));
    if (!prod) {
      fail('available-products', `product ${productId} not found for employee ${sellerId}`);
      return;
    }
    before = Number(prod.availableStock) || before;
  }
  if (before < 1) {
    fail('lost item', 'no stock');
    return;
  }

  const createRes = await req('POST', '/lost-items', {
    productId: String(prod.id),
    productName: prod.name || 'test',
    quantity: 1,
    dateLost: new Date().toISOString().slice(0, 10),
    notes: 'verify-fixes',
    createdBy: 'verify_script',
    employeeId: String(sellerId),
    employeeName: 'test',
  });
  if (!createRes.ok) {
    fail('POST /lost-items', JSON.stringify(createRes.data));
    return;
  }
  ok(`POST /lost-items (id ${createRes.data.id})`);

  const availAfter = await req('GET', `/employees/${sellerId}/available-products`);
  const prodAfter = (availAfter.data || []).find((p) => String(p.id) === String(prod.id));
  const after = Number(prodAfter?.availableStock) || 0;
  if (after === before - 1) {
    ok(`Seller stock deducted: ${before} → ${after}`);
  } else {
    fail('seller stock after lost item', `expected ${before - 1}, got ${after}`);
  }
}

async function testMainStockDamage() {
  console.log('\n[6] Admin main-stock damage (DamageWarehouse page API)');
  const productsRes = await req('GET', '/products');
  const products = Array.isArray(productsRes.data) ? productsRes.data : [];
  const p = products.find((x) => (Number(x.stock) || 0) >= 1);
  if (!p) {
    fail('main stock damage', 'no product with stock');
    return;
  }
  const before = Number(p.stock) || 0;
  const damageRes = await req('POST', '/damage-records', {
    productId: p.id,
    quantity: 1,
    reason: 'verify-fixes main',
    createdBy: 'verify_script',
  });
  if (!damageRes.ok) {
    fail('POST /damage-records', JSON.stringify(damageRes.data));
    return;
  }
  ok(`POST /damage-records (id ${damageRes.data.id})`);
  const afterRes = await req('GET', `/products/${p.id}`);
  const after = Number(afterRes.data?.stock) || 0;
  if (after === before - 1) ok(`Main stock deducted: ${before} → ${after}`);
  else fail('main stock after damage', `expected ${before - 1}, got ${after}`);
}

async function testEmployeeRolePermissions() {
  console.log('\n[7] Employee role permissions (DB)');
  const sqlite3 = require('sqlite3').verbose();
  const path = require('path');
  const dbPath = path.join(__dirname, '..', 'data', 'flasha-local.sqlite');
  const fs = require('fs');
  if (!fs.existsSync(dbPath)) {
    fail('employee permissions', `DB not found at ${dbPath}`);
    return;
  }
  await new Promise((resolve) => {
    const db = new sqlite3.Database(dbPath);
    db.get("SELECT permissions FROM roles WHERE name = 'employee'", (err, row) => {
      db.close();
      if (err || !row) {
        fail('employee role', err?.message || 'not found');
        return resolve();
      }
      let perms = [];
      try {
        perms = JSON.parse(row.permissions || '[]');
      } catch {
        perms = [];
      }
      const required = ['create_returns', 'create_lost_items', 'manage_damage_warehouse'];
      const missing = required.filter((p) => !perms.includes(p));
      if (missing.length) fail('employee permissions', `missing: ${missing.join(', ')}`);
      else ok(`employee role has: ${required.join(', ')}`);
      resolve();
    });
  });
}

(async () => {
  console.log('=== ProductFlasha fix verification ===');
  console.log('API base:', BASE);

  testOcr();
  testSqlConfig();

  const apiUp = await testApiHealth();
  let damageFixture = null;
  if (apiUp) {
    damageFixture = await testEmployeeDamage();
    await testLostItemSellerStock(damageFixture?.empId, damageFixture?.productId, damageFixture?.beforeQty);
    await testMainStockDamage();
  } else {
    console.log('\n  ⚠ Skipping API integration tests (start server with DB_DIALECT=sqlite)');
  }

  await testEmployeeRolePermissions();

  console.log('\n=== Summary ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  if (failed > 0) process.exit(1);
  console.log('All verification checks passed.');
})().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});
