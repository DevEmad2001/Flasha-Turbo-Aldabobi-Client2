/**
 * E2E browser tests — real login + page navigation.
 * Run: node server/scripts/e2e-playwright.js
 */
const path = require('path');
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

const FE = process.env.FE_URL || 'http://localhost:8080';

let pass = 0;
let fail = 0;

function ok(m) { pass++; console.log(`  ✓ ${m}`); }
function bad(m, d) { fail++; console.error(`  ✗ ${m}: ${d}`); }

async function loginViaUI(page, username, password) {
  await page.goto(`${FE}/login`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.locator('input[type="text"], input:not([type])').first().fill(username);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button').filter({ hasText: /دخول|Login|تسجيل/i }).first().click();
  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 20000 });
}

async function assertPageHas(page, pattern, label) {
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const text = await page.locator('body').innerText();
  if (pattern.test(text)) ok(label);
  else bad(label, `pattern ${pattern} not found in page`);
}

(async () => {
  console.log('\n▶ E2E Playwright tests');
  console.log('  Frontend:', FE);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  try {
    await page.goto(FE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const title = await page.title();
    if (title) ok(`app shell loads (${title.slice(0, 50)})`);

    await loginViaUI(page, 'ahmed', 'ahmed');
    ok('admin login via UI');

    await page.goto(`${FE}/sales`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await assertPageHas(page, /مبيعات|Sales|عملية بيع/i, 'Sales page');

    await page.goto(`${FE}/damage-warehouse`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await assertPageHas(page, /إتلاف|Damage|تالف/i, 'Damage warehouse page');

    await page.goto(`${FE}/lost-items`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await assertPageHas(page, /مفقود|Lost/i, 'Lost items page');

    await page.goto(`${FE}/products`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await assertPageHas(page, /منتج|Product/i, 'Products page');

    await page.goto(`${FE}/returns`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await assertPageHas(page, /إرجاع|Return/i, 'Returns page');

    // Employee account
    await loginViaUI(page, 'sara', 'sara');
    ok('employee login via UI (sara)');

    await page.goto(`${FE}/employee-warehouses`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await assertPageHas(page, /مستودع|Warehouse/i, 'Employee warehouses (sara)');

    await page.goto(`${FE}/sales`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await assertPageHas(page, /مبيعات|Sales/i, 'Sales page (employee)');

    const shot = path.join(__dirname, '..', 'data', 'e2e-screenshot.png');
    await page.screenshot({ path: shot });
    ok(`screenshot → ${shot}`);
  } catch (e) {
    bad('E2E fatal', e.message);
  } finally {
    await browser.close();
  }

  console.log(`\nE2E: ${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
})().catch((e) => {
  console.error('E2E setup failed:', e.message);
  process.exit(1);
});
