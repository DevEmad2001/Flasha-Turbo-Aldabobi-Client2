/**
 * Verify admin exchange deducts main warehouse stock (SQLite Cloud / API).
 * Usage: DB_DIALECT=sqlitecloud node scripts/test-admin-exchange-stock.mjs [API_BASE]
 */
const BASE = process.argv[2] || process.env.API_BASE || 'http://localhost:3001';

async function login(username, password) {
  const res = await fetch(`${BASE}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
}

async function api(path, token, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }
  return { ok: res.ok, status: res.status, body };
}

async function main() {
  const ahmed = await login('ahmed', 'ahmed');
  console.log('admin id', ahmed.id, 'role', ahmed.role);

  const productsRes = await api('/products', ahmed.token);
  const camera = (productsRes.body || []).find((p) =>
    String(p.name || '').includes('كاميرا مراقبة داخلية')
  );
  if (!camera) throw new Error('camera product not found');
  const pid = String(camera.id);
  const stockBefore = Number(camera.stock) || 0;
  console.log(`product ${pid} stock before: ${stockBefore}`);

  const salesRes = await api('/sales', ahmed.token);
  const sales = salesRes.body || [];
  let targetSale = null;
  let targetLine = null;

  for (const sale of sales) {
    const elig = await api(`/sales/${sale.id}/exchange-eligibility`, ahmed.token);
    if (!elig.ok) continue;
    const line = (elig.body.items || []).find(
      (i) => String(i.productId) === pid && i.remainingExchangeable > 0
    );
    if (line) {
      targetSale = sale;
      targetLine = line;
      break;
    }
  }

  if (!targetSale) throw new Error('no sale with camera line found');

  const ex = await api(`/sales/${targetSale.id}/exchange`, ahmed.token, {
    method: 'POST',
    body: JSON.stringify({
      reason: 'اختبار خصم المخزون',
      items: [{ productId: pid, productName: camera.name, quantity: 1 }],
    }),
  });
  console.log('exchange', ex.status, ex.body);
  if (!ex.ok) process.exit(1);

  const productsAfter = await api('/products', ahmed.token);
  const cameraAfter = (productsAfter.body || []).find((p) => String(p.id) === pid);
  const stockAfter = Number(cameraAfter?.stock) || 0;
  console.log(`product ${pid} stock after: ${stockAfter}`);

  if (stockAfter !== stockBefore - 1) {
    console.error(`FAIL: expected ${stockBefore - 1}, got ${stockAfter}`);
    process.exit(1);
  }
  console.log('OK: main stock deducted by 1');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
