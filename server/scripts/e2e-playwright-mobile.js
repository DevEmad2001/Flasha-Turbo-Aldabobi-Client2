/**
 * PWA / mobile viewport E2E — layout smoke on phone-sized screens.
 * Run: node server/scripts/e2e-playwright-mobile.js
 * Requires: API on 3001, frontend on FE_URL (default http://localhost:4173)
 */
const path = require('path');
const fs = require('fs');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  ({ chromium } = require(path.join(
    process.env.USERPROFILE || '',
    '.claude',
    'skills',
    'playwright',
    'node_modules',
    'playwright'
  )));
}

const FE = process.env.FE_URL || 'http://localhost:4173';
const OUT_DIR = path.join(__dirname, '..', 'data');

let pass = 0;
let fail = 0;

function ok(m) { pass++; console.log(`  ✓ ${m}`); }
function bad(m, d) { fail++; console.error(`  ✗ ${m}: ${d}`); }

async function loginViaUI(page, username, password) {
  await page.goto(`${FE}/login`, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.locator('input[type="text"], input:not([type])').first().fill(username);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button').filter({ hasText: /دخول|Login|تسجيل/i }).first().click();
  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 25000 });
}

async function assertNoVerticalTextCollapse(page, label) {
  const broken = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('p, span, div'));
    for (const el of els) {
      const t = (el.textContent || '').trim();
      if (!t || t.length > 8) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 && r.height > 20 && /[\u0600-\u06FFa-zA-Z0-9]/.test(t)) {
        return t;
      }
    }
    return null;
  });
  if (!broken) ok(`${label}: no collapsed vertical text`);
  else bad(`${label}: collapsed text`, `"${broken}"`);
}

async function assertPageLoads(page, route, pattern, label) {
  await page.goto(`${FE}${route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(1200);
  const text = await page.locator('body').innerText();
  if (pattern.test(text)) ok(label);
  else bad(label, `pattern ${pattern} not found`);
  await assertNoVerticalTextCollapse(page, label);
}

(async () => {
  console.log('\n▶ PWA Mobile E2E (390×844)');
  console.log('  Frontend:', FE);

  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });
  const page = await context.newPage();

  try {
    await page.goto(FE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    ok('PWA shell loads on mobile viewport');

    await loginViaUI(page, 'ahmed', 'ahmed');
    ok('admin mobile login');

    const mobileRoutes = [
      ['/sales', /مبيعات|Sales/i, 'Sales (mobile)'],
      ['/damage-warehouse', /إتلاف|Damage|تالف/i, 'Damage (mobile cards)'],
      ['/lost-items', /مفقود|Lost/i, 'Lost items (mobile cards)'],
      ['/customer-requests', /طلبات|Customer/i, 'Customer requests (mobile)'],
      ['/transfers', /تحويل|Transfer/i, 'Transfers (mobile)'],
    ];

    for (const [route, pattern, label] of mobileRoutes) {
      await assertPageLoads(page, route, pattern, label);
    }

    await page.goto(`${FE}/sales`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(1500);
    const shot = path.join(OUT_DIR, 'e2e-mobile-sales.png');
    await page.screenshot({ path: shot, fullPage: false });
    ok(`mobile sales screenshot → ${shot}`);

    await loginViaUI(page, 'sara', 'sara');
    ok('employee mobile login (sara)');
    await assertPageLoads(page, '/employee-warehouses', /مستودع|Warehouse/i, 'Employee warehouse (mobile)');
  } catch (e) {
    bad('mobile E2E fatal', e.message);
  } finally {
    await browser.close();
  }

  console.log(`\nMobile E2E: ${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
})().catch((e) => {
  console.error('Mobile E2E setup failed:', e.message);
  process.exit(1);
});
