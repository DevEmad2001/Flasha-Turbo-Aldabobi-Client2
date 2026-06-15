/**
 * Seed suspended invoices (فواتير معلقة) via API — safe to run on existing DB.
 * Usage: node server/scripts/seed-suspended-invoices.js [API_BASE]
 */
const BASE = (process.argv[2] || 'http://localhost:3001').replace(/\/$/, '');

async function api(method, path, body, token) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function login(username, password) {
  const r = await api('POST', '/login', { username, password });
  if (!r.ok) throw new Error(`login ${username}: ${JSON.stringify(r.data)}`);
  return { token: r.data.token, id: String(r.data.employee?.id || r.data.id), name: r.data.employee?.name || r.data.name || username };
}

const SAMPLES = [
  { user: 'ahmed', customerName: 'محمد أحمد', notes: 'بانتظار اختيار اللون — seed', qty: 1 },
  { user: 'ahmed', customerName: 'فاطمة حسن', notes: 'حجز شاشة — بانتظار الدفع', qty: 1 },
  { user: 'sara', customerName: 'علي رضا', notes: 'العميل سيعود غداً للدفع', qty: 1 },
  { user: 'sara', customerName: 'نورة سعيد', notes: 'حجز شاحن — بانتظار الدفع', qty: 1 },
  { user: 'khaled', customerName: 'عمر خالد', notes: 'معلق حتى استلام البطارية', qty: 1 },
];

async function main() {
  console.log(`\n▶ Seed suspended invoices → ${BASE}\n`);
  const sessions = {};
  for (const u of ['ahmed', 'sara', 'khaled']) {
    sessions[u] = await login(u, u);
  }

  const admin = sessions.ahmed;
  const products = await api('GET', '/products', null, admin.token);
  if (!products.ok) throw new Error('GET /products failed');
  const withStock = (products.data || []).filter((p) => (Number(p.stock) || 0) > 0);
  if (!withStock.length) throw new Error('no products with main stock');

  let created = 0;
  for (let i = 0; i < SAMPLES.length; i++) {
    const sample = SAMPLES[i];
    const actor = sessions[sample.user];
    let line;
    if (sample.user === 'ahmed') {
      const p = withStock[i % withStock.length];
      line = { productId: p.id, productName: p.name, price: Number(p.price) || 10, cost: Number(p.cost) || 5 };
    } else {
      const avail = await api('GET', `/employees/${actor.id}/available-products`, null, actor.token);
      const rows = avail.data || [];
      line = rows.find((r) => (Number(r.quantity) || 0) >= sample.qty) || rows[0];
      if (!line) {
        console.log(`  ✗ skipped ${sample.customerName}: no employee stock for ${sample.user}`);
        continue;
      }
      line = {
        productId: line.id || line.productId,
        productName: line.name || line.productName || 'منتج',
        price: Number(line.priceMid || line.priceVip || line.price || 10),
        cost: Number(line.cost || 5),
      };
    }
    const price = line.price;
    const total = Math.round(price * sample.qty * 100) / 100;

    const sale = await api('POST', '/sales', {
      employeeId: actor.id,
      employeeName: actor.name,
      customerName: sample.customerName,
      products: [{ productId: line.productId, productName: line.productName, quantity: sample.qty, price, cost: line.cost }],
      total,
      discount: 0,
      final_total: total,
      paymentMethod: 'suspended',
      status: 'suspended',
      paidAmount: 0,
      remainingAmount: total,
      notes: sample.notes,
      createdAt: new Date(Date.now() - i * 86400000).toISOString(),
    }, actor.token);

    if (sale.ok && sale.data?.id) {
      created++;
      console.log(`  ✓ #${sale.data.id} — ${sample.customerName} (${sample.user}) ${total} د.أ`);
    } else {
      console.log(`  ✗ failed: ${sample.customerName} — ${JSON.stringify(sale.data)}`);
    }
  }

  const list = await api('GET', '/sales', null, admin.token);
  const suspended = (list.data || []).filter((s) => s.status === 'suspended');
  console.log(`\nDone: ${created} created, ${suspended.length} suspended total in DB.\n`);
  process.exit(created === SAMPLES.length ? 0 : 1);
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
