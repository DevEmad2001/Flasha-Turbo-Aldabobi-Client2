const BASE = process.env.API_BASE || 'http://localhost:3001';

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

async function tryExchange(label, token, saleId, item) {
  const payload = {
    reason: 'عيب في المنتج',
    items: [{ productId: item.productId, productName: item.productName, quantity: 1 }],
  };
  const res = await api(`/sales/${saleId}/exchange`, token, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  console.log(`[${label}] sale=${saleId} product=${item.productId} stock=${item.availableStock} =>`, res.status, res.body);
  return res.ok;
}

async function main() {
  await fetch(`${BASE}/seed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: 'flashaseed2026' }),
  });

  const sara = await login('sara', 'sara');
  console.log('sara id', sara.id);

  const salesRes = await api('/sales', sara.token);
  const sales = salesRes.body || [];
  const mine = sales.filter((s) => String(s.employeeId) === String(sara.id));
  console.log('sara sales', mine.length);

  for (const sale of mine) {
    const elig = await api(`/sales/${sale.id}/exchange-eligibility`, sara.token);
    if (!elig.ok) {
      console.log('eligibility fail', sale.id, elig.status, elig.body);
      continue;
    }
    const item = (elig.body.items || []).find(
      (i) => i.remainingExchangeable > 0 && i.availableStock > 0
    );
    if (!item) continue;
    if (await tryExchange('employee', sara.token, sale.id, item)) return;
  }

  const ahmed = await login('ahmed', 'ahmed');
  for (const saleId of ['8', '1', '2', '3']) {
    const elig = await api(`/sales/${saleId}/exchange-eligibility`, ahmed.token);
    if (!elig.ok) {
      console.log('admin elig fail', saleId, elig.status, elig.body);
      continue;
    }
    const item = (elig.body.items || []).find((i) => i.remainingExchangeable > 0);
    if (!item) continue;
    if (await tryExchange('admin', ahmed.token, saleId, item)) return;
  }

  console.log('No exchange succeeded');
  process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
