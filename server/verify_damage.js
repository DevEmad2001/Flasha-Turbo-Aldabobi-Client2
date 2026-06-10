/**
 * Manual verification: damage warehouse + daily sales summary
 * Usage: node server/verify_damage.js [API_BASE]
 * Example: node server/verify_damage.js http://localhost:3001
 */
const BASE = process.argv[2] || 'http://localhost:3001';

async function req(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

(async () => {
  console.log('API:', BASE);
  const products = await req('GET', '/products');
  if (!products.length) {
    console.log('SKIP: no products to test damage');
    return;
  }
  const p = products.find((x) => (Number(x.stock) || 0) >= 1) || products[0];
  const beforeStock = Number(p.stock) || 0;
  if (beforeStock < 1) {
    console.log('SKIP: product has no stock', p.id);
    return;
  }

  const damage = await req('POST', '/damage-records', {
    productId: p.id,
    quantity: 1,
    reason: 'verify_damage test',
    createdBy: 'verify_script',
    notes: 'automated',
  });
  console.log('POST /damage-records OK', damage.id);

  const after = await req('GET', `/products/${p.id}`);
  const afterStock = Number(after.stock) || 0;
  if (afterStock !== beforeStock - 1) {
    throw new Error(`Stock expected ${beforeStock - 1}, got ${afterStock}`);
  }
  console.log('Stock deducted OK');

  const list = await req('GET', '/damage-records?productId=' + encodeURIComponent(p.id));
  if (!list.some((r) => String(r.id) === String(damage.id))) {
    throw new Error('Damage record not found in list');
  }
  console.log('GET /damage-records OK');

  const summary = await req('GET', '/sales/daily-summary');
  if (!summary.date || summary.invoiceCount == null) {
    throw new Error('Invalid daily-summary shape');
  }
  console.log('GET /sales/daily-summary OK', summary.date, 'invoices:', summary.invoiceCount);

  console.log('All damage verification checks passed.');
})().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
