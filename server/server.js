const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const db = require('./database');
const {
  createAccessControlMiddleware,
  enforceActorIdentity,
  hashPassword,
  issueToken,
  parsePermissions,
  verifyPassword,
} = require('./auth-security');

const dbDialect = db.dialect || 'sqlitecloud';
const isPostgres = dbDialect === 'postgres';
const isSqlServer = dbDialect === 'sqlserver';
const sqlUpsertExcluded = () => (isPostgres ? 'EXCLUDED' : 'excluded');
const SQL_CAST_TEXT = isSqlServer ? 'NVARCHAR(MAX)' : 'TEXT';
const SQL_CAST_INT = isSqlServer ? 'INT' : 'INTEGER';
const SQL_SELECT_TOP_ONE = isSqlServer ? 'TOP 1 ' : '';
const SQL_LIMIT_ONE = isSqlServer ? '' : 'LIMIT 1';
const SQL_FIRST_ROW_ORDER = isSqlServer ? 'si0.id' : 'si0.rowid';

/** مقارنة معرّفات نصية متوافقة مع SQLite و SQL Server */
const sqlTextEq = (column, param = '?') =>
  `TRIM(CAST(${column} AS ${SQL_CAST_TEXT})) = TRIM(CAST(${param} AS ${SQL_CAST_TEXT}))`;

const app = express();
app.use(db.requestContextMiddleware);
const PORT = process.env.PORT || 3001;

const corsAllowlist = new Set([
  'http://localhost:8080',
  'http://localhost:8081',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://127.0.0.1:8080',
  'http://127.0.0.1:8081',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4173',
  'http://194.163.157.119',
  'http://194.163.157.119:8080',
  'http://194.163.157.119:8081',
  'http://flasha.mq-erp.com',
  'http://flasha.mq-erp.com:8081',
  'https://flasha.mq-erp.com',
  'http://tr.turbo-erp.com',
  'https://tr.turbo-erp.com',
  'https://mq-erp.com',
  'https://www.mq-erp.com',
  'https://mqfrontend.onrender.com',
  'https://mq-frontendv1.onrender.com',
  'https://mq-5gfz.onrender.com',
  'https://mq-1-axcu.onrender.com',
  'https://productflasha.onrender.com',
]);

// Render Dashboard: CORS_ALLOWED_ORIGINS=https://my-app.onrender.com,https://other.com
const corsExtraFromEnv = String(process.env.CORS_ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);
corsExtraFromEnv.forEach((o) => corsAllowlist.add(o));

const normalizeOrigin = (origin) => String(origin || '').trim().replace(/\/+$/, '');

const isAllowedOrigin = (origin) => {
  if (!origin) return true; // same-origin / server-to-server / curl
  const normalizedOrigin = normalizeOrigin(origin);
  if (corsAllowlist.has(normalizedOrigin)) return true;
  // Allow ngrok domains (dynamic subdomains)
  if (/^https:\/\/[a-z0-9-]+\.ngrok-free\.(app|dev)$/i.test(normalizedOrigin)) return true;
  return false;
};

const corsOptions = {
  origin: (origin, cb) => {
    if (isAllowedOrigin(origin)) return cb(null, true);
    return cb(new Error(`CORS blocked for origin: ${origin}`));
  },
  credentials: true
};

app.use(cors(corsOptions));
// Explicit preflight handler (some environments need this)
app.options('*', cors(corsOptions));
app.use((req, res, next) => {
  if (req.url === '/api') req.url = '/';
  else if (req.url.startsWith('/api/')) req.url = req.url.slice(4);
  next();
});
app.use(bodyParser.json({ limit: '25mb' }));
app.use(bodyParser.urlencoded({ limit: '25mb', extended: true }));
app.use(createAccessControlMiddleware(db));
app.use(enforceActorIdentity);

app.get('/', (req, res) => {
  res.json({
    ok: true,
    service: 'flasha-backend',
    dialect: dbDialect,
  });
});

// Seed route for demo/test data
const { runSeed } = require('./seed');
runSeed(app, db, isPostgres, isSqlServer);

app.get('/', (req, res) => {
  res.json({ status: 'ok' });
});

app.post('/employee-warehouses/recompute', async (req, res) => {
  try {
    await recomputeEmployeeWarehouses();
    res.json({ status: 'ok' });
  } catch (err) {
    res.status(500).json({ error: err.message || String(err) });
  }
});

app.get('/sqlitecloud-test', async (req, res) => {
  try {
    if (typeof db.sql !== 'function') {
      return res.status(500).json({ error: 'db.sql not available' });
    }
    const q = isPostgres
      ? `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`
      : isSqlServer
        ? `SELECT name FROM sys.tables WHERE is_ms_shipped = 0 ORDER BY name`
        : `SELECT name FROM sqlite_master WHERE type = 'table'`;
    const tables = await db.sql(q);
    res.json({ tables });
  } catch (err) {
    res.status(500).json({ error: err.message || String(err) });
  }
});

// --- Schema Ensurance for new features ---
function ensureColumn(table, columnDef) {
  const columnName = String(columnDef || '').trim().split(/\s+/)[0];
  if (!columnName) return;

  // Avoid issuing ALTER when column already exists.
  // This prevents noisy SQLiteCloud "duplicate column name" errors.
  const checkSql = isPostgres
    ? `SELECT 1 as ok
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ? AND column_name = ?
       ${SQL_LIMIT_ONE}`
    : isSqlServer
      ? `SELECT TOP 1 1 as ok
         FROM sys.columns c
         JOIN sys.tables t ON t.object_id = c.object_id
         WHERE t.name = ? AND c.name = ?`
    : `PRAGMA table_info(${table})`;

  const checkParams = isPostgres || isSqlServer ? [table, columnName] : [];

  db.all(checkSql, checkParams, (checkErr, rows) => {
    // If we can't check (table missing, etc.), fall back to best-effort ALTER.
    if (checkErr) {
      return db.run(`ALTER TABLE ${table} ADD COLUMN ${columnDef}`, [], (err) => {
        if (err && !/duplicate column|already exists|no such table/i.test(err.message)) {
          console.log(`ALTER TABLE ${table} ADD COLUMN ${columnDef} -> ${err.message}`);
        }
      });
    }

    const exists = isPostgres || isSqlServer
      ? Array.isArray(rows) && rows.length > 0
      : Array.isArray(rows) && rows.some((r) => String(r?.name || '').toLowerCase() === columnName.toLowerCase());

    if (exists) return;

    db.run(`ALTER TABLE ${table} ADD COLUMN ${columnDef}`, [], (err) => {
      if (err && !/duplicate column|already exists|no such table/i.test(err.message)) {
        console.log(`ALTER TABLE ${table} ADD COLUMN ${columnDef} -> ${err.message}`);
      }
    });
  });
}
if (!isSqlServer && dbDialect !== 'sqlitecloud') {
  // SQLite Cloud: schema + column migrations live in database-sqlitecloud.js
  // External purchases: employee link, pricing levels, invoice image
  ensureColumn('external_purchases', 'employeeId TEXT');
  ensureColumn('external_purchases', 'employeeName TEXT');
  ensureColumn('external_purchases', 'priceMin REAL');
  ensureColumn('external_purchases', 'priceVip REAL');
  ensureColumn('external_purchases', 'priceMid REAL');
  ensureColumn('external_purchases', 'priceLow REAL');
  ensureColumn('external_purchases', 'invoiceImage TEXT');
  // Customer requests: images (JSON array of URLs)
  ensureColumn('products', 'price REAL');
  ensureColumn('products', 'discount REAL DEFAULT 0');
  ensureColumn('returns', 'damage_reason TEXT');
  ensureColumn('customer_requests', 'images TEXT');
  ensureColumn('withdrawals', 'createdAt TEXT');
  ensureColumn('cash', 'employeeId TEXT');
  ensureColumn('cash', 'employeeName TEXT');
  ensureColumn('notifications', 'employeeId TEXT');
  ensureColumn('sales', 'createdAt TEXT');
  ensureColumn('sales', 'dueDate TEXT');
  ensureColumn('sales', 'lastPaymentDate TEXT');
  ensureColumn('sales', 'reissuedFromInvoiceId TEXT');
  ensureColumn('sales', 'reissueSourceReturnId TEXT');
  ensureColumn('sale_payments', 'dueAfterPayment TEXT');
  ensureColumn('sale_payments', 'payMethod TEXT');
  ensureColumn('sales', 'mainStockSale INTEGER');
  ensureColumn('sales', 'discount_percentage REAL DEFAULT 0');
  ensureColumn('sales', 'discount_amount REAL DEFAULT 0');
  ensureColumn('sales', 'final_total REAL DEFAULT 0');
  ensureColumn('lost_items', 'status TEXT DEFAULT \'missing\'');
  ensureColumn('lost_items', 'employeeId TEXT');
  ensureColumn('lost_items', 'employeeName TEXT');
  ensureColumn('lost_items', 'costPrice REAL DEFAULT 0');
  ensureColumn('lost_items', 'salePrice REAL DEFAULT 0');
  ensureColumn('customers', 'shopName TEXT');
  ensureColumn('customers', 'employeeId TEXT');
  ensureColumn('customers', 'employeeName TEXT');
  ensureColumn('customer_requests', 'employeeId TEXT');
  ensureColumn('customer_requests', 'employeeName TEXT');
  ensureColumn('sales', 'notes TEXT');
  ensureColumn('sales', 'status TEXT');
  ensureColumn('sales', 'customerRequestId TEXT');
  ensureColumn('customer_requests', 'linkedSaleId TEXT');
  ensureColumn('customer_requests', 'preparedAt TEXT');
  ensureColumn('customer_requests', 'approvedAt TEXT');
  ensureColumn('customer_requests', 'approvedBy TEXT');
  ensureColumn('customer_requests', 'rejectionReason TEXT');
  ensureColumn('customer_requests', 'preparedProducts TEXT');
  ensureColumn('customer_requests', 'requestType TEXT');
}
// SQL Server: عمود mainStockSale يُضاف داخل database-sqlserver.js بعد pool.connect() — لا تستدعِ ensureColumn هنا.

/** قراءة عمود من صف DB بغض النظر عن حالة الأحرف (mssql / SQL Server) */
function pickSaleColumnCI(row, nameLower) {
  if (!row || typeof row !== 'object') return undefined;
  const keys = Object.keys(row);
  const hit = keys.find((k) => String(k).toLowerCase() === nameLower);
  return hit != null ? row[hit] : undefined;
}

/** 1 = خُصم من المخزون العام (products.stock)، 0 = من مخزون الموظف */
function saleUsedMainStock(row) {
  const v = pickSaleColumnCI(row, 'mainstocksale') ?? row?.mainStockSale;
  if (v != null && String(v).trim() !== '') {
    return Number(v) === 1;
  }
  return false;
}

/** حقول الفاتورة الناتجة عن مرتجع جزئي — توحيد إلى camelCase */
function normalizeSaleReissueFields(sale) {
  if (!sale || typeof sale !== 'object') return sale;
  const out = { ...sale };
  const rfi =
    pickSaleColumnCI(out, 'reissuedfrominvoiceid') ??
    out.reissuedFromInvoiceId ??
    out.ReissuedFromInvoiceId;
  const rsr =
    pickSaleColumnCI(out, 'reissuesourcereturnid') ??
    out.reissueSourceReturnId ??
    out.ReissueSourceReturnId;
  const clean = (v) => (v != null && String(v).trim() !== '' ? String(v).trim() : null);
  out.reissuedFromInvoiceId = clean(rfi);
  out.reissueSourceReturnId = clean(rsr);
  for (const k of Object.keys(out)) {
    if (/^reissuedfrominvoiceid$/i.test(k) && k !== 'reissuedFromInvoiceId') delete out[k];
    if (/^reissuesourcereturnid$/i.test(k) && k !== 'reissueSourceReturnId') delete out[k];
  }
  return out;
}

const IN_QUERY_BATCH_SIZE = 500;

function makePlaceholders(count) {
  return Array.from({ length: count }, () => '?').join(', ');
}

function selectRowsByIds(selectPrefix, ids, orderBy, callback) {
  const uniqueIds = [...new Set((ids || []).filter((id) => id != null && String(id).trim() !== ''))];
  if (uniqueIds.length === 0) return callback(null, []);

  const batches = [];
  for (let i = 0; i < uniqueIds.length; i += IN_QUERY_BATCH_SIZE) {
    batches.push(uniqueIds.slice(i, i + IN_QUERY_BATCH_SIZE));
  }

  Promise.all(
    batches.map(
      (batch) =>
        new Promise((resolve, reject) => {
          const sql = `${selectPrefix} (${makePlaceholders(batch.length)})${orderBy || ''}`;
          db.all(sql, batch, (err, rows) => (err ? reject(err) : resolve(rows || [])));
        })
    )
  )
    .then((parts) => callback(null, parts.flat()))
    .catch(callback);
}

function groupRowsByColumn(rows, columnNameLower) {
  const map = new Map();
  for (const row of rows || []) {
    const key = String(pickSaleColumnCI(row, columnNameLower) ?? '');
    if (!key) continue;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return map;
}

function normalizePaymentRow(payment) {
  const out = { ...payment, id: String(payment.id) };
  for (const key of Object.keys(out)) {
    if (/^saleid$/i.test(key)) delete out[key];
  }
  return out;
}

function hydrateSalesRows(sales, callback) {
  const rows = sales || [];
  const saleIds = rows.map((sale) => sale.id);
  selectRowsByIds('SELECT * FROM sale_items WHERE saleId IN', saleIds, '', (itemsErr, items) => {
    if (itemsErr) return callback(itemsErr);
    selectRowsByIds(
      'SELECT id, saleId, amount, date, employeeId, employeeName, dueAfterPayment, payMethod FROM sale_payments WHERE saleId IN',
      saleIds,
      ' ORDER BY saleId ASC, date ASC, id ASC',
      (paymentsErr, payments) => {
        if (paymentsErr) return callback(paymentsErr);
        const itemsBySale = groupRowsByColumn(items, 'saleid');
        const paymentsBySale = groupRowsByColumn(payments, 'saleid');
        callback(
          null,
          rows.map((sale) => {
            const s = normalizeSaleReissueFields(sale);
            const key = String(s.id);
            return {
              ...s,
              id: key,
              products: itemsBySale.get(key) || [],
              payments: (paymentsBySale.get(key) || []).map(normalizePaymentRow),
            };
          })
        );
      }
    );
  });
}

/** سعر/تكلفة سطر المرتجع: من sale_items حسب الفاتورة+المنتج (سعر البيع الفعلي)، ثم آخر بيع للموظف؛ بدون JOIN لـ si على return_items لتفادي تضاعف الصفوف في SUM */
const SQL_RETURN_LINE_PRICE = `COALESCE(
  (SELECT ${SQL_SELECT_TOP_ONE}si0.price FROM sale_items si0
   WHERE ri.invoiceId IS NOT NULL AND TRIM(CAST(ri.invoiceId AS ${SQL_CAST_TEXT})) != ''
     AND CAST(si0.saleId AS ${SQL_CAST_TEXT}) = TRIM(CAST(ri.invoiceId AS ${SQL_CAST_TEXT}))
     AND TRIM(CAST(si0.productId AS ${SQL_CAST_TEXT})) = TRIM(CAST(ri.productId AS ${SQL_CAST_TEXT}))
   ORDER BY ${SQL_FIRST_ROW_ORDER}
   ${SQL_LIMIT_ONE}),
  (SELECT ${SQL_SELECT_TOP_ONE}si2.price FROM sale_items si2
  JOIN sales s2 ON CAST(s2.id AS ${SQL_CAST_TEXT}) = CAST(si2.saleId AS ${SQL_CAST_TEXT})
  WHERE TRIM(CAST(si2.productId AS ${SQL_CAST_TEXT})) = TRIM(CAST(ri.productId AS ${SQL_CAST_TEXT}))
    AND CAST(COALESCE(s2.employeeId, '') AS ${SQL_CAST_TEXT}) = CAST(COALESCE(r.employeeId, '') AS ${SQL_CAST_TEXT})
    AND COALESCE(s2.status, '') NOT IN ('cancelled', 'ملغي')
  ORDER BY COALESCE(s2.createdAt, '') DESC, CAST(s2.id AS ${SQL_CAST_INT}) DESC
  ${SQL_LIMIT_ONE}
), ep.priceMid, p.priceMid, 0)`;

const SQL_RETURN_LINE_COST = `COALESCE(
  (SELECT ${SQL_SELECT_TOP_ONE}si0.cost FROM sale_items si0
   WHERE ri.invoiceId IS NOT NULL AND TRIM(CAST(ri.invoiceId AS ${SQL_CAST_TEXT})) != ''
     AND CAST(si0.saleId AS ${SQL_CAST_TEXT}) = TRIM(CAST(ri.invoiceId AS ${SQL_CAST_TEXT}))
     AND TRIM(CAST(si0.productId AS ${SQL_CAST_TEXT})) = TRIM(CAST(ri.productId AS ${SQL_CAST_TEXT}))
   ORDER BY ${SQL_FIRST_ROW_ORDER}
   ${SQL_LIMIT_ONE}),
  (SELECT ${SQL_SELECT_TOP_ONE}si2.cost FROM sale_items si2
  JOIN sales s2 ON CAST(s2.id AS ${SQL_CAST_TEXT}) = CAST(si2.saleId AS ${SQL_CAST_TEXT})
  WHERE TRIM(CAST(si2.productId AS ${SQL_CAST_TEXT})) = TRIM(CAST(ri.productId AS ${SQL_CAST_TEXT}))
    AND CAST(COALESCE(s2.employeeId, '') AS ${SQL_CAST_TEXT}) = CAST(COALESCE(r.employeeId, '') AS ${SQL_CAST_TEXT})
    AND COALESCE(s2.status, '') NOT IN ('cancelled', 'ملغي')
  ORDER BY COALESCE(s2.createdAt, '') DESC, CAST(s2.id AS ${SQL_CAST_INT}) DESC
  ${SQL_LIMIT_ONE}
), p.cost, CASE WHEN ep.quantity IS NOT NULL AND ep.quantity > 0 THEN ep.totalCost * 1.0 / ep.quantity ELSE 0 END, 0)`;

/** مرتجع يُخصم من صافي الإيراد: عميل فقط، ولا نخصم سطراً مربوطاً بفاتورة ملغاة (البيع خارج الإجمالي أصلاً). */
const SQL_RETURN_COUNTS_IN_REVENUE_NET = `(
  r.returnType = 'عميل' AND (
    TRIM(COALESCE(CAST(ri.invoiceId AS ${SQL_CAST_TEXT}), '')) = ''
    OR NOT EXISTS (
      SELECT 1 FROM sales s_rt
      WHERE CAST(s_rt.id AS ${SQL_CAST_TEXT}) = TRIM(CAST(ri.invoiceId AS ${SQL_CAST_TEXT}))
        AND COALESCE(s_rt.status, '') IN ('cancelled', 'ملغي')
    )
  )
)`;

// --- App settings (session idle, etc.) ---
const SESSION_IDLE_KEY = 'session_idle_timeout_minutes';
const DEFAULT_SESSION_IDLE_MINUTES = 3;
const MAX_SESSION_IDLE_MINUTES = 24 * 60;

// Configurable invoice/receipt logo (requirement #15). Stored in app_settings so it can be
// changed from settings without a code deploy. Frontend falls back to this default if unset.
const INVOICE_LOGO_KEY = 'invoice_logo_url';
const DEFAULT_INVOICE_LOGO_URL = '/logorepictnew.png';

function fetchInvoiceLogoUrl(callback) {
  db.get(
    'SELECT setting_value FROM app_settings WHERE setting_key = ?',
    [INVOICE_LOGO_KEY],
    (err, row) => {
      if (err) {
        console.warn('[app-settings] read invoice logo:', err.message);
        return callback(null, DEFAULT_INVOICE_LOGO_URL);
      }
      const val = pickAppSettingValue(row);
      callback(null, val && String(val).trim() ? String(val).trim() : DEFAULT_INVOICE_LOGO_URL);
    }
  );
}

function setInvoiceLogoUrlValue(url, callback) {
  const val = String(url || '').trim() || DEFAULT_INVOICE_LOGO_URL;
  db.get('SELECT setting_key FROM app_settings WHERE setting_key = ?', [INVOICE_LOGO_KEY], (err, row) => {
    if (err) return callback(err);
    if (row) {
      db.run('UPDATE app_settings SET setting_value = ? WHERE setting_key = ?', [val, INVOICE_LOGO_KEY], (e) => callback(e, val));
    } else {
      db.run('INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?)', [INVOICE_LOGO_KEY, val], (e) => callback(e, val));
    }
  });
}

function pickAppSettingValue(row) {
  if (!row || typeof row !== 'object') return undefined;
  return row.setting_value ?? row.SETTING_VALUE ?? row['setting_value'];
}

function parseSessionIdleMinutes(raw) {
  const n = parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n) || n < 1 || n > MAX_SESSION_IDLE_MINUTES) return DEFAULT_SESSION_IDLE_MINUTES;
  return n;
}

function fetchSessionIdleMinutes(callback) {
  db.get(
    'SELECT setting_value FROM app_settings WHERE setting_key = ?',
    [SESSION_IDLE_KEY],
    (err, row) => {
      if (err) {
        console.warn('[app-settings] read session idle:', err.message);
        return callback(null, DEFAULT_SESSION_IDLE_MINUTES);
      }
      callback(null, parseSessionIdleMinutes(pickAppSettingValue(row)));
    }
  );
}

function setSessionIdleMinutesValue(minutes, callback) {
  const val = String(minutes);
  const key = SESSION_IDLE_KEY;
  db.get('SELECT setting_key FROM app_settings WHERE setting_key = ?', [key], (err, row) => {
    if (err) return callback(err);
    if (row) {
      db.run('UPDATE app_settings SET setting_value = ? WHERE setting_key = ?', [val, key], callback);
    } else {
      db.run('INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?)', [key, val], callback);
    }
  });
}

function isAdminEmployeeRole(role) {
  const r = String(role || '').trim();
  return /^admin$/i.test(r) || r === 'مدير النظام';
}

/** استبدال من المخزون الرئيسي: أدمن أو صلاحية all */
function isExchangeMainStockActor(actor) {
  if (isAdminEmployeeRole(actor?.role)) return true;
  const perms = Array.isArray(actor?.permissions) ? actor.permissions : [];
  return perms.includes('all');
}

/** يتحقق من نجاح UPDATE/DELETE عند غياب this.changes (SQLite Cloud) */
const dbRunExpectRowChanges = (sql, params, failMessage, cb) => {
  db.run(sql, params, function runCb(err) {
    if (err) return cb(err);
    const reported = this?.changes;
    if (typeof reported === 'number') {
      if (reported > 0) return cb(null);
      return cb(new Error(failMessage));
    }
    db.get('SELECT changes() AS c', [], (e2, row) => {
      if (e2) return cb(e2);
      if (Number(row?.c) > 0) return cb(null);
      cb(new Error(failMessage));
    });
  });
};

function authPermissions(req) {
  return Array.isArray(req.auth?.permissions) ? req.auth.permissions : [];
}

/** أدمن أو صلاحية manage_* أو all — يرى كل السجلات */
function canManageScope(req, managePermission) {
  if (isAdminEmployeeRole(req.auth?.role)) return true;
  if (authPermissions(req).includes('all')) return true;
  if (managePermission && authPermissions(req).includes(managePermission)) return true;
  return false;
}

/**
 * عزل صارم: مدير النظام فقط (أو صلاحية all) يرى بيانات كل الموظفين.
 * أي موظف آخر — حتى لو يملك صلاحية إدارة القسم — يرى سجلاته فقط.
 * يُستخدم لمستودع الإتلاف والعناصر المفقودة (بيانات حساسة لكل موظف).
 */
function canViewAllEmployeeData(req) {
  if (isAdminEmployeeRole(req.auth?.role)) return true;
  if (authPermissions(req).includes('all')) return true;
  return false;
}

/** null = كل السجلات (مدير)، وإلا معرّف الموظف الحالي فقط */
function resolveEmployeeListScope(req, managePermission) {
  if (canManageScope(req, managePermission)) {
    const q = req.query.employeeId;
    if (q != null && String(q).trim() !== '') return String(q).trim();
    return null;
  }
  return String(req.auth?.id || '').trim();
}

function sqlEmployeeMatch(columnName, scopedEmployeeId, { leading = 'WHERE' } = {}) {
  if (!scopedEmployeeId) return { sql: '', params: [] };
  const cmp = isSqlServer
    ? `TRIM(CAST(${columnName} AS NVARCHAR(MAX))) = ?`
    : `TRIM(CAST(${columnName} AS TEXT)) = ?`;
  if (leading === 'AND') return { sql: ` AND ${cmp}`, params: [scopedEmployeeId] };
  return { sql: ` WHERE ${cmp}`, params: [scopedEmployeeId] };
}

function enforceEmployeeOwner(req, res, rowEmployeeId, managePermission) {
  if (canManageScope(req, managePermission)) return true;
  const mine = String(req.auth?.id || '').trim();
  const theirs = String(rowEmployeeId || '').trim();
  if (!mine || mine !== theirs) {
    res.status(403).json({ error: 'لا يمكنك تنفيذ هذه العملية على فاتورة موظف آخر' });
    return false;
  }
  return true;
}

function actorEmployeeFields(req, managePermission) {
  const canAll = canManageScope(req, managePermission);
  return {
    employeeId:
      canAll && req.body?.employeeId != null && String(req.body.employeeId).trim() !== ''
        ? String(req.body.employeeId).trim()
        : String(req.auth?.id || '').trim(),
    employeeName:
      canAll && req.body?.employeeName
        ? String(req.body.employeeName)
        : String(req.auth?.name || req.auth?.username || ''),
    canManageAll: canAll,
  };
}

app.get('/app-settings', (req, res) => {
  fetchSessionIdleMinutes((err, minutes) => {
    if (err) return res.status(500).json({ error: err.message });
    fetchInvoiceLogoUrl((logoErr, invoiceLogoUrl) => {
      if (logoErr) return res.status(500).json({ error: logoErr.message });
      res.json({ sessionIdleTimeoutMinutes: minutes, invoiceLogoUrl });
    });
  });
});

app.put('/app-settings', (req, res) => {
  const { sessionIdleTimeoutMinutes, invoiceLogoUrl } = req.body || {};

  const finish = (savedLogo) => {
    fetchInvoiceLogoUrl((logoErr, currentLogo) => {
      fetchSessionIdleMinutes((idleErr, minutes) => {
        res.json({
          sessionIdleTimeoutMinutes: minutes,
          invoiceLogoUrl: savedLogo ?? currentLogo,
        });
      });
    });
  };

  const maybeSaveLogo = (next) => {
    if (invoiceLogoUrl === undefined) return next(null);
    if (typeof invoiceLogoUrl !== 'string' || invoiceLogoUrl.length > 2048) {
      return res.status(400).json({ error: 'invoiceLogoUrl must be a string (max 2048 chars)' });
    }
    setInvoiceLogoUrlValue(invoiceLogoUrl, (err, saved) => {
      if (err) return res.status(500).json({ error: err.message });
      next(saved);
    });
  };

  if (sessionIdleTimeoutMinutes === undefined) {
    return maybeSaveLogo((savedLogo) => finish(savedLogo));
  }

  const n = parseInt(String(sessionIdleTimeoutMinutes), 10);
  if (!Number.isFinite(n) || n < 1 || n > MAX_SESSION_IDLE_MINUTES) {
    return res.status(400).json({ error: `sessionIdleTimeoutMinutes must be 1-${MAX_SESSION_IDLE_MINUTES}` });
  }
  setSessionIdleMinutesValue(n, (err) => {
    if (err) return res.status(500).json({ error: err.message });
    maybeSaveLogo((savedLogo) => finish(savedLogo));
  });
});

// --- Auth ---

app.post('/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
  db.get(`SELECT * FROM employees WHERE LOWER(TRIM(username)) = LOWER(TRIM(?))`, [username], (err, row) => {
    if (err) return res.status(500).json({ error: err.message });
    const passwordResult = row ? verifyPassword(password, row.password) : { valid: false };
    if (!row || !passwordResult.valid) return res.status(401).json({ error: 'Invalid credentials' });
    if (String(row.status || 'active').toLowerCase() !== 'active') {
      return res.status(403).json({ error: 'Account is inactive' });
    }
    if (passwordResult.needsUpgrade) {
      db.run('UPDATE employees SET password = ? WHERE id = ?', [hashPassword(password), row.id], () => {});
    }
    
    // Fetch role permissions
    db.get('SELECT permissions FROM roles WHERE name = ?', [row.role], (err, roleRow) => {
      if (err) return res.status(500).json({ error: err.message });
      const permissions = parsePermissions(roleRow?.permissions);

      fetchSessionIdleMinutes((e2, sessionIdleTimeoutMinutes) => {
        if (e2) console.warn('[login] session idle default:', e2.message);
        fetchInvoiceLogoUrl((e3, invoiceLogoUrl) => {
          if (e3) console.warn('[login] invoice logo default:', e3.message);
          res.json({
            id: String(row.id),
            name: row.name,
            username: row.username,
            role: row.role,
            permissions: permissions,
            token: issueToken(row.id),
            sessionIdleTimeoutMinutes: sessionIdleTimeoutMinutes ?? DEFAULT_SESSION_IDLE_MINUTES,
            invoiceLogoUrl: invoiceLogoUrl ?? DEFAULT_INVOICE_LOGO_URL,
          });
        });
      });
    });
  });
});

app.get('/me', (req, res) => {
  fetchInvoiceLogoUrl((logoErr, invoiceLogoUrl) => {
    res.json({
      id: req.auth.id,
      name: req.auth.name,
      username: req.auth.username,
      role: req.auth.role,
      permissions: req.auth.permissions || [],
      invoiceLogoUrl: invoiceLogoUrl ?? DEFAULT_INVOICE_LOGO_URL,
    });
  });
});

// --- Roles ---

app.get('/roles', (req, res) => {
  const sql = 'SELECT * FROM roles';
  db.all(sql, [], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    const roles = rows.map(row => ({
      ...row,
      id: String(row.id),
      permissions: row.permissions ? JSON.parse(row.permissions) : []
    }));
    res.json(roles);
  });
});

app.post('/roles', (req, res) => {
  const { name, permissions } = req.body;
  const sql = 'INSERT INTO roles (name, permissions) VALUES (?, ?)';
  db.run(sql, [name, JSON.stringify(permissions || [])], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: String(this.lastID), name, permissions });
  });
});

app.put('/roles/:id', (req, res) => {
  const { name, permissions } = req.body;
  const sql = 'UPDATE roles SET name = ?, permissions = ? WHERE id = ?';
  db.run(sql, [name, JSON.stringify(permissions || []), req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: req.params.id, name, permissions });
  });
});

app.delete('/roles/:id', (req, res) => {
  const sql = 'DELETE FROM roles WHERE id = ?';
  db.run(sql, [req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ message: 'Deleted' });
  });
});

// --- Categories ---

app.get('/categories', (req, res) => {
  const sql = 'SELECT * FROM categories';
  db.all(sql, [], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(rows.map(row => ({ ...row, id: String(row.id) })));
  });
});

app.post('/categories', (req, res) => {
  const { name } = req.body;
  const sql = 'INSERT INTO categories (name) VALUES (?)';
  db.run(sql, [name], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: String(this.lastID), name });
  });
});

app.put('/categories/:id', (req, res) => {
  const { name } = req.body;
  const sql = 'UPDATE categories SET name = ? WHERE id = ?';
  db.run(sql, [name, req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: req.params.id, name });
  });
});

app.delete('/categories/:id', (req, res) => {
  const sql = 'DELETE FROM categories WHERE id = ?';
  db.run(sql, [req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ message: 'Deleted' });
  });
});

// --- Products ---

// GET /products — ?lite=1 omits heavy image blobs (mobile list performance)
app.get('/products', (req, res) => {
  const lite = req.query.lite === '1' || req.query.lite === 'true';
  const orderBy = isSqlServer
    ? 'ORDER BY TRY_CAST(id AS INT) DESC'
    : isPostgres
      ? 'ORDER BY id DESC'
      : 'ORDER BY CAST(id AS INTEGER) DESC';
  const sql = `SELECT * FROM products ${orderBy}`;
  db.all(sql, [], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    const products = rows.map(row => {
      const product = {
        ...row,
        id: String(row.id),
        versions: row.versions ? JSON.parse(row.versions) : [],
      };
      if (lite) delete product.image;
      return product;
    });
    res.json(products);
  });
});

// GET /products/stock-summary — مخزون رئيسي + موظفين لكل منتج
app.get('/products/stock-summary', (req, res) => {
  const sql = `
    SELECT
      CAST(p.id AS TEXT) AS productId,
      COALESCE(p.stock, 0) AS mainStock,
      COALESCE(ew.employeeStock, 0) AS employeeStock,
      COALESCE(p.stock, 0) + COALESCE(ew.employeeStock, 0) AS totalStock
    FROM products p
    LEFT JOIN (
      SELECT productId, SUM(quantity) AS employeeStock
      FROM employee_warehouses
      WHERE quantity > 0 AND COALESCE(productId, '') NOT LIKE 'ext:%'
      GROUP BY productId
    ) ew ON CAST(p.id AS TEXT) = CAST(ew.productId AS TEXT)
  `;
  db.all(sql, [], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json((rows || []).map((r) => ({
      productId: String(r.productId),
      mainStock: Number(r.mainStock) || 0,
      employeeStock: Number(r.employeeStock) || 0,
      totalStock: Number(r.totalStock) || 0,
    })));
  });
});

// GET /products/by-barcode/:code — يجب أن يسبق /products/:id حتى لا يُفسَّر by-barcode كمعرّف
app.get('/products/by-barcode/:code', (req, res) => {
  const code = String(req.params.code || '').trim();
  if (!code) return res.status(400).json({ error: 'Barcode required' });
  let sql;
  if (isSqlServer) {
    sql = `SELECT TOP 1 * FROM products WHERE LTRIM(RTRIM(CAST(ISNULL(barcode, N'') AS NVARCHAR(512)))) = CAST(? AS NVARCHAR(512))`;
  } else if (isPostgres) {
    sql = `SELECT * FROM products WHERE TRIM(COALESCE(barcode::text, '')) = TRIM(?) LIMIT 1`;
  } else {
    sql = `SELECT * FROM products WHERE TRIM(COALESCE(barcode, '')) = ? LIMIT 1`;
  }
  db.get(sql, [code], (err, row) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!row) return res.status(404).json({ error: 'Product not found' });
    res.json({
      ...row,
      id: String(row.id),
      versions: row.versions ? JSON.parse(row.versions) : [],
    });
  });
});

// GET /products/:id/history - سجل حركات المنتج (سحوبات، مبيعات، مرتجعات)
app.get('/products/:id/history', (req, res) => {
  const productId = String(req.params.id || '');

  const sqlWithdrawals = `
    SELECT w.date as date, w.employeeName as userName, wi.quantity
    FROM withdrawal_items wi
    JOIN withdrawals w ON w.id = wi.withdrawalId
    WHERE (wi.productId = ? OR CAST(wi.productId AS TEXT) = ?) AND w.status != 'مرفوض'
  `;

  const sqlSales = `
    SELECT s.createdAt as date, s.employeeName as userName, s.customerName, si.quantity
    FROM sale_items si
    JOIN sales s ON s.id = si.saleId
    WHERE (si.productId = ? OR CAST(si.productId AS TEXT) = ?)
  `;

  const sqlReturns = `
    SELECT r.date as date, r.employeeName, r.customerName, r.returnType, r.status, ri.quantity
    FROM return_items ri
    JOIN returns r ON r.id = ri.returnId
    WHERE (ri.productId = ? OR CAST(ri.productId AS TEXT) = ?)
  `;

  const sqlDamage = `
    SELECT createdAt as date, reason, quantity, sourceType, sourceId, createdBy
    FROM damage_records
    WHERE (productId = ? OR CAST(productId AS TEXT) = ?)
  `;

  const all = (sql, param) =>
    new Promise((resolve, reject) => {
      const p = param === undefined ? [] : [param, param];
      db.all(sql, p, (err, rows) => {
        if (err) reject(err);
        else resolve(rows || []);
      });
    });

  Promise.all([
    all(sqlWithdrawals, productId),
    all(sqlSales, productId),
    all(sqlReturns, productId),
    all(sqlDamage, productId),
  ])
    .then(([withdrawals, sales, returns, damages]) => {
      const history = [];

      (withdrawals || []).forEach(w => {
        history.push({
          date: w.date || new Date().toISOString(),
          action: `سحب لموظف`,
          quantity: -Math.abs(w.quantity || 0),
          user: w.userName || ''
        });
      });

      (sales || []).forEach(s => {
        history.push({
          date: s.date || new Date().toISOString(),
          action: s.customerName ? `بيع للعميل ${s.customerName}` : 'بيع',
          quantity: -Math.abs(s.quantity || 0),
          user: s.userName || ''
        });
      });

      (returns || []).forEach(r => {
        const base = {
          date: r.date || new Date().toISOString(),
          quantity: Math.abs(r.quantity || 0),
          user: r.employeeName || ''
        };
        const isAccepted = r.status === 'مقبول' || r.status === 'مقبول – تم الإخراج';
        const statusSuffix = isAccepted ? '' : ' (معلق)';

        if (r.returnType === 'عميل') {
          history.push({
            ...base,
            action: (r.customerName ? `مرتجع من العميل ${r.customerName}` : 'مرتجع من عميل') + statusSuffix
          });
        } else if (r.returnType === 'مستودعي') {
          history.push({
            ...base,
            action: 'مرتجع إلى المستودع' + statusSuffix
          });
        }
      });

      (damages || []).forEach((d) => {
        const src = d.sourceType === DAMAGE_SOURCE_RETURN ? `مرتجع #${d.sourceId || ''}` : 'إتلاف مباشر';
        history.push({
          date: d.date || new Date().toISOString(),
          action: `إتلاف (${src})${d.reason ? ': ' + d.reason : ''}`,
          quantity: -Math.abs(d.quantity || 0),
          user: d.createdBy || '',
        });
      });

      history.sort((a, b) => {
        const da = new Date(a.date).getTime();
        const db = new Date(b.date).getTime();
        return db - da;
      });

      res.json(history);
    })
    .catch(err => {
      console.error('Error building product history:', err);
      res.status(500).json({ error: 'Failed to build product history' });
    });
});

// GET /products/:id
app.get('/products/:id', (req, res) => {
  const sql = 'SELECT * FROM products WHERE id = ?';
  db.get(sql, [req.params.id], (err, row) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!row) return res.status(404).json({ error: 'Product not found' });
    res.json({
      ...row,
      id: String(row.id),
      versions: row.versions ? JSON.parse(row.versions) : []
    });
  });
});

// POST /products
app.post('/products', (req, res) => {
  const {
    name, category, price, priceVip, priceMid, priceLow, discount,
    minSellPrice, cost, stock, minStock, image, barcode, versions, createdAt, updatedAt
  } = req.body;

  const nameTrimmed = (name != null ? String(name) : '').trim();
  const categoryTrimmed = (category != null ? String(category) : '').trim();

  if (!nameTrimmed) {
    return res.status(400).json({ error: 'اسم المنتج مطلوب' });
  }
  if (!categoryTrimmed) {
    return res.status(400).json({ error: 'الفئة مطلوبة' });
  }

  const priceNum = parseFloat(price ?? priceVip ?? priceMid ?? priceLow) || 0;
  const discountNum = parseFloat(discount) || 0;
  const costNum = parseFloat(cost) || 0;
  const stockNum = parseInt(stock, 10) || 0;
  const minStockNum = parseInt(minStock, 10) || 0;
  const minSellPriceNum = parseFloat(minSellPrice) || 0;

  if (costNum < 0 || stockNum < 0 || minStockNum < 0 || minSellPriceNum < 0 || priceNum < 0 || discountNum < 0) {
    return res.status(400).json({ error: 'لا يمكن إدخال قيم سالبة' });
  }
  if (minStockNum > stockNum) {
    return res.status(400).json({ error: 'الحد الأدنى للمخزون لا يمكن أن يكون أكبر من الكمية' });
  }
  if (discountNum > priceNum && priceNum > 0) {
    return res.status(400).json({ error: 'الخصم لا يمكن أن يتجاوز السعر' });
  }

  const imageValue = (image && String(image).trim()) ? image : null;

  const sql = `INSERT INTO products (name, category, price, discount, priceVip, priceMid, priceLow, minSellPrice, cost, stock, minStock, image, barcode, versions, createdAt, updatedAt) 
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  const params = [
    nameTrimmed, categoryTrimmed, priceNum, discountNum,
    priceNum, priceNum, priceNum, minSellPrice, cost,
    stock, minStock, imageValue, barcode, JSON.stringify(versions || []),
    createdAt || new Date().toISOString(), updatedAt || new Date().toISOString()
  ];
  
  db.run(sql, params, function(err) {
    if (err) return res.status(400).json({ error: err.message });
    const newId = this.lastID;

    const qtyAdded = stockNum;
    if (qtyAdded > 0) {
      const unitCost = costNum;
      const totalCost = unitCost * qtyAdded;
      db.run(
        `INSERT INTO product_stock_additions (productId, quantityAdded, unitCost, totalCost, date, employeeId, employeeName, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId,
          qtyAdded,
          unitCost,
          totalCost,
          createdAt || new Date().toISOString(),
          req.body.employeeId || null,
          req.body.employeeName || null,
          'create_product',
        ],
        () => {}
      );
    }

    res.json({ id: String(newId), ...req.body });
  });
});

// PUT /products/:id
app.put('/products/:id', (req, res) => {
  const {
    name, category, price, priceVip, priceMid, priceLow, discount,
    minSellPrice, cost, stock, minStock, image, barcode, versions, updatedAt
  } = req.body;

  if (name !== undefined) {
    const nameTrimmed = String(name || '').trim();
    if (!nameTrimmed) return res.status(400).json({ error: 'اسم المنتج مطلوب' });
  }
  if (category !== undefined) {
    const categoryTrimmed = String(category || '').trim();
    if (!categoryTrimmed) return res.status(400).json({ error: 'الفئة مطلوبة' });
  }
  const priceNum = price !== undefined ? parseFloat(price) : NaN;
  const discountNum = discount !== undefined ? parseFloat(discount) : NaN;
  const costNum = parseFloat(cost);
  const stockNum = parseInt(stock, 10);
  const minStockNum = parseInt(minStock, 10);
  const minSellPriceNum = parseFloat(minSellPrice);
  if (!isNaN(priceNum) && priceNum < 0) return res.status(400).json({ error: 'لا يمكن إدخال قيم سالبة' });
  if (!isNaN(discountNum) && discountNum < 0) return res.status(400).json({ error: 'لا يمكن إدخال قيم سالبة' });
  if (!isNaN(costNum) && costNum < 0) return res.status(400).json({ error: 'لا يمكن إدخال قيم سالبة' });
  if (!isNaN(stockNum) && stockNum < 0) return res.status(400).json({ error: 'لا يمكن إدخال قيم سالبة' });
  if (!isNaN(minStockNum) && minStockNum < 0) return res.status(400).json({ error: 'لا يمكن إدخال قيم سالبة' });
  if (!isNaN(minSellPriceNum) && minSellPriceNum < 0) return res.status(400).json({ error: 'لا يمكن إدخال قيم سالبة' });
  if (!isNaN(minStockNum) && !isNaN(stockNum) && minStockNum > stockNum) {
    return res.status(400).json({ error: 'الحد الأدنى للمخزون لا يمكن أن يكون أكبر من الكمية' });
  }

  const effectivePrice = !isNaN(priceNum) ? priceNum : undefined;
  const effectiveDiscount = !isNaN(discountNum) ? discountNum : undefined;

  const sql = `UPDATE products SET 
    name = COALESCE(?, name), 
    category = COALESCE(?, category), 
    price = COALESCE(?, price), 
    discount = COALESCE(?, discount), 
    priceVip = COALESCE(?, price, priceVip), 
    priceMid = COALESCE(?, price, priceMid), 
    priceLow = COALESCE(?, price, priceLow), 
    minSellPrice = COALESCE(?, minSellPrice), 
    cost = COALESCE(?, cost), 
    stock = COALESCE(?, stock), 
    minStock = COALESCE(?, minStock), 
    image = COALESCE(?, image), 
    barcode = COALESCE(?, barcode), 
    versions = COALESCE(?, versions), 
    updatedAt = ?
    WHERE id = ?`;
    
  const params = [
    name, category,
    effectivePrice ?? null, effectiveDiscount ?? null,
    effectivePrice ?? null, effectivePrice ?? null, effectivePrice ?? null,
    minSellPrice, cost,
    stock, minStock, image, barcode, versions ? JSON.stringify(versions) : null,
    updatedAt || new Date().toISOString(), req.params.id
  ];
  
  db.get('SELECT stock, cost FROM products WHERE id = ?', [req.params.id], (getErr, prev) => {
    if (getErr) return res.status(400).json({ error: getErr.message });

    const prevStock = Number(prev?.stock) || 0;
    const nextStock = !isNaN(stockNum) ? stockNum : prevStock;
    const delta = nextStock - prevStock;

    const prevCost = Number(prev?.cost) || 0;
    const nextCost = !isNaN(costNum) ? costNum : prevCost;

    db.run(sql, params, function(err) {
      if (err) return res.status(400).json({ error: err.message });

      if (delta > 0) {
        const totalCost = nextCost * delta;
        db.run(
          `INSERT INTO product_stock_additions (productId, quantityAdded, unitCost, totalCost, date, employeeId, employeeName, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            req.params.id,
            delta,
            nextCost,
            totalCost,
            updatedAt || new Date().toISOString(),
            req.body.employeeId || null,
            req.body.employeeName || null,
            'restock',
          ],
          () => {}
        );
      }

      res.json({ id: req.params.id, ...req.body });
    });
  });
});

// DELETE /products/:id
// Remove dependent rows first: product_stock_additions (FK → products) and employee_warehouses
// lines for this numeric id (ext:* lots are left untouched).
app.delete('/products/:id', (req, res) => {
  const raw = String(req.params.id || '').trim();
  const idNum = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!raw || Number.isNaN(idNum)) {
    return res.status(400).json({ error: 'Invalid product id' });
  }

  const respondError = (err) => {
    const msg = err && err.message ? err.message : String(err);
    db.run('ROLLBACK', [], () => {
      res.status(400).json({ error: msg });
    });
  };

  db.get('SELECT id FROM products WHERE id = ?', [idNum], (getErr, row) => {
    if (getErr) return res.status(400).json({ error: getErr.message });
    if (!row) return res.status(404).json({ error: 'Product not found' });

    db.run('BEGIN TRANSACTION', [], (beginErr) => {
      if (beginErr) return res.status(400).json({ error: beginErr.message });

      db.run(
        'DELETE FROM product_stock_additions WHERE CAST(productId AS TEXT) = ?',
        [raw],
        (errA) => {
          if (errA) return respondError(errA);

          db.run(
            `DELETE FROM employee_warehouses
             WHERE TRIM(CAST(productId AS TEXT)) = ?
               AND TRIM(CAST(productId AS TEXT)) NOT LIKE 'ext:%'`,
            [raw],
            (errB) => {
              if (errB) return respondError(errB);

              db.run('DELETE FROM products WHERE id = ?', [idNum], function (errC) {
                if (errC) return respondError(errC);
                const deleted = this.changes;
                db.run('COMMIT', [], (commitErr) => {
                  if (commitErr) return res.status(400).json({ error: commitErr.message });
                  res.json({ message: 'Deleted', changes: deleted });
                });
              });
            }
          );
        }
      );
    });
  });
});

// --- Employees ---

app.get('/employees', (req, res) => {
  const sql = 'SELECT id, name, username, phone, role, salary, startDate, status FROM employees';
  db.all(sql, [], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(rows.map(row => ({ ...row, id: String(row.id) })));
  });
});

app.get('/employees/:id', (req, res) => {
  const sql = 'SELECT id, name, username, phone, role, salary, startDate, status FROM employees WHERE id = ?';
  db.get(sql, [req.params.id], (err, row) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json({ ...row, id: String(row.id) });
  });
});

app.post('/employees', (req, res) => {
  const { name, username, password, phone, role, salary, startDate, status } = req.body;
  if (!name || !username || !password || !role) {
    return res.status(400).json({ error: 'name, username, password and role are required' });
  }
  const sql = `INSERT INTO employees (name, username, password, phone, role, salary, startDate, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
  db.run(sql, [name, username, hashPassword(password), phone, role, salary, startDate, status || 'active'], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: String(this.lastID), name, username, phone, role, salary, startDate, status: status || 'active' });
  });
});

app.put('/employees/:id', (req, res) => {
  const { name, username, password, phone, role, salary, startDate, status } = req.body;
  
  let sql = `UPDATE employees SET name=?, phone=?, role=?, salary=?, startDate=?, status=?`;
  const params = [name, phone, role, salary, startDate, status];
  
  if (username) {
    sql += `, username=?`;
    params.push(username);
  }
  if (password) {
    sql += `, password=?`;
    params.push(hashPassword(password));
  }
  
  sql += ` WHERE id=?`;
  params.push(req.params.id);
  
  db.run(sql, params, function(err) {
    if (err) return res.status(400).json({ error: err.message });
    const { password: _password, ...safeBody } = req.body;
    res.json({ id: req.params.id, ...safeBody });
  });
});

app.delete('/employees/:id', (req, res) => {
  const sql = 'DELETE FROM employees WHERE id = ?';
  db.run(sql, [req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ message: 'Deleted' });
  });
});

// --- Sales ---

app.get('/sales', (req, res) => {
  const scopedId = resolveEmployeeListScope(req, 'manage_sales');
  const scope = sqlEmployeeMatch('employeeId', scopedId);
  const sql = `SELECT * FROM sales${scope.sql} ORDER BY createdAt DESC`;
  const params = scope.params;
  
  db.all(sql, params, (err, sales) => {
    if (err) return res.status(400).json({ error: err.message });
    hydrateSalesRows(sales, (hydrateErr, results) => {
      if (hydrateErr) return res.status(500).json({ error: hydrateErr.message });
      res.json(results);
    });
  });
});

app.get('/sales/daily', (req, res) => {
  const date = req.query.date; // YYYY-MM-DD
  if (!date) return res.status(400).json({ error: 'Date required' });
  const scopedId = resolveEmployeeListScope(req, 'manage_sales');
  const scope = sqlEmployeeMatch('employeeId', scopedId, { leading: 'AND' });
  const sql = `SELECT * FROM sales WHERE createdAt LIKE ?${scope.sql} ORDER BY createdAt DESC`;
  db.all(sql, [`${date}%`, ...scope.params], (err, sales) => {
    if (err) return res.status(400).json({ error: err.message });
    hydrateSalesRows(sales, (hydrateErr, results) => {
      if (hydrateErr) return res.status(500).json({ error: hydrateErr.message });
      res.json(results);
    });
  });
});

/** ملخص مبيعات يوم واحد — استعلامات مجمّعة دون تحميل كل الفواتير */
app.get('/sales/daily-summary', (req, res) => {
  const date =
    req.query.date && String(req.query.date).trim()
      ? String(req.query.date).trim().slice(0, 10)
      : new Date().toISOString().slice(0, 10);
  const dayPrefix = `${date}%`;
  const cancelled = "status IS NULL OR (status != 'cancelled' AND status != 'ملغي')";
  /** للإجماليات: تُعرض الفواتير المعلقة للرؤية لكن لا تُحسب حتى الإكمال */
  const countableOnly = `${cancelled} AND COALESCE(status, '') NOT IN ('suspended', 'pending_approval')`;
  const scopedId = resolveEmployeeListScope(req, 'manage_sales');
  const salesScope = sqlEmployeeMatch('employeeId', scopedId, { leading: 'AND' });
  const returnsScope = sqlEmployeeMatch('r.employeeId', scopedId, { leading: 'AND' });

  const salesAggSql = `
    SELECT
      COUNT(*) AS invoiceCount,
      COALESCE(SUM(COALESCE(total, 0)), 0) AS grossSales,
      COALESCE(SUM(COALESCE(discount, 0)), 0) AS totalDiscounts,
      COALESCE(SUM(COALESCE(paidAmount, 0)), 0) AS totalPaid
    FROM sales
    WHERE createdAt LIKE ? AND (${countableOnly})${salesScope.sql}
  `;

  const paymentSql = `
    SELECT COALESCE(paymentMethod, 'unknown') AS method, COUNT(*) AS cnt, COALESCE(SUM(COALESCE(total, 0)), 0) AS amount
    FROM sales
    WHERE createdAt LIKE ? AND (${countableOnly})${salesScope.sql}
    GROUP BY COALESCE(paymentMethod, 'unknown')
  `;

  const topProductsSql = `
    SELECT si.productId, si.productName, COALESCE(SUM(si.quantity), 0) AS qty, COALESCE(SUM(si.quantity * si.price), 0) AS revenue
    FROM sale_items si
    INNER JOIN sales s ON s.id = si.saleId
    WHERE s.createdAt LIKE ? AND (${countableOnly.replace(/status/g, 's.status')})${sqlEmployeeMatch('s.employeeId', scopedId, { leading: 'AND' }).sql}
    GROUP BY si.productId, si.productName
    ORDER BY qty DESC
  `;

  const returnsSql = `
    SELECT COALESCE(SUM(ri.quantity * COALESCE(si.price, 0)), 0) AS returnsValue, COUNT(DISTINCT r.id) AS returnsCount
    FROM returns r
    INNER JOIN return_items ri ON ri.returnId = r.id
    LEFT JOIN sale_items si ON CAST(si.saleId AS TEXT) = CAST(ri.invoiceId AS TEXT) AND CAST(si.productId AS TEXT) = CAST(ri.productId AS TEXT)
    WHERE r.date LIKE ? AND (r.status = 'مقبول' OR r.status = 'مقبول – تم الإخراج')${returnsScope.sql}
  `;

  const salesParams = [dayPrefix, ...salesScope.params];
  const topParams = [dayPrefix, ...sqlEmployeeMatch('s.employeeId', scopedId, { leading: 'AND' }).params];
  const returnsParams = [dayPrefix, ...returnsScope.params];

  db.get(salesAggSql, salesParams, (aggErr, agg) => {
    if (aggErr) return res.status(400).json({ error: aggErr.message });
    db.all(paymentSql, salesParams, (payErr, payments) => {
      if (payErr) return res.status(400).json({ error: payErr.message });
      db.all(topProductsSql, topParams, (topErr, topRows) => {
        if (topErr) return res.status(400).json({ error: topErr.message });
        db.get(returnsSql, returnsParams, (retErr, retRow) => {
          if (retErr) return res.status(400).json({ error: retErr.message });
          const grossSales = Number(agg?.grossSales) || 0;
          const totalDiscounts = Number(agg?.totalDiscounts) || 0;
          const returnsValue = Number(retRow?.returnsValue) || 0;
          const netSales = Math.round((grossSales - totalDiscounts - returnsValue) * 100) / 100;
          res.json({
            date,
            invoiceCount: Number(agg?.invoiceCount) || 0,
            grossSales: Math.round(grossSales * 100) / 100,
            totalDiscounts: Math.round(totalDiscounts * 100) / 100,
            netSales,
            totalPaid: Math.round((Number(agg?.totalPaid) || 0) * 100) / 100,
            returnsCount: Number(retRow?.returnsCount) || 0,
            returnsValue: Math.round(returnsValue * 100) / 100,
            salesByPaymentMethod: (payments || []).map((p) => ({
              method: p.method,
              count: Number(p.cnt) || 0,
              amount: Math.round((Number(p.amount) || 0) * 100) / 100,
            })),
            topProducts: (topRows || []).slice(0, 10).map((p) => ({
              productId: String(p.productId),
              productName: p.productName,
              quantity: Number(p.qty) || 0,
              revenue: Math.round((Number(p.revenue) || 0) * 100) / 100,
            })),
          });
        });
      });
    });
  });
});

app.get('/sales/employee/:id', (req, res) => {
  const canSeeAll = isAdminEmployeeRole(req.auth?.role) || req.auth?.permissions?.includes('manage_sales');
  if (!canSeeAll && String(req.params.id) !== String(req.auth?.id)) {
    return res.status(403).json({ error: 'Cannot view another employee sales' });
  }
  const sql = 'SELECT * FROM sales WHERE employeeId = ?';
  db.all(sql, [req.params.id], (err, sales) => {
    if (err) return res.status(400).json({ error: err.message });
    hydrateSalesRows(sales, (hydrateErr, results) => {
      if (hydrateErr) return res.status(500).json({ error: hydrateErr.message });
      res.json(results);
    });
  });
});

app.get('/sales/:id', (req, res) => {
  const saleId = String(req.params.id || '').trim();
  if (!saleId) return res.status(400).json({ error: 'Sale id required' });

  db.get(`SELECT * FROM sales WHERE ${sqlTextEq('id')}`, [saleId], (err, sale) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!sale) return res.status(404).json({ error: 'الفاتورة غير موجودة' });
    if (!enforceEmployeeOwner(req, res, sale.employeeId, 'manage_sales')) return;

    hydrateSalesRows([sale], (hydrateErr, results) => {
      if (hydrateErr) return res.status(500).json({ error: hydrateErr.message });
      if (!results || !results.length) return res.status(404).json({ error: 'الفاتورة غير موجودة' });
      res.json(results[0]);
    });
  });
});

app.get('/sales/:id/exchange-eligibility', (req, res) => {
  const saleId = req.params.id;
  db.get(`SELECT employeeId FROM sales WHERE ${sqlTextEq('id')}`, [saleId], (err, sale) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!sale) return res.status(404).json({ error: 'الفاتورة غير موجودة' });
    if (!enforceEmployeeOwner(req, res, sale.employeeId, 'manage_sales')) return;
    buildSaleExchangeEligibility(saleId, req.auth, (buildErr, payload) => {
      if (buildErr) return res.status(400).json({ error: buildErr.message });
      res.json(payload);
    });
  });
});

app.post('/sales/:id/exchange', (req, res) => {
  const saleId = req.params.id;
  db.get(`SELECT employeeId FROM sales WHERE ${sqlTextEq('id')}`, [saleId], (err, sale) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!sale) return res.status(404).json({ error: 'الفاتورة غير موجودة' });
    if (!enforceEmployeeOwner(req, res, sale.employeeId, 'manage_sales')) return;
    processSaleExchange(saleId, req.body, req.auth, (procErr, result) => {
      if (procErr) return res.status(400).json({ error: procErr.message });
      res.json(result);
    });
  });
});

app.post('/sales', (req, res) => {
  const {
    products,
    total,
    discount,
    paymentMethod,
    paidAmount,
    remainingAmount,
    paymentLines,
    employeeId,
    employeeName,
    customerId,
    customerName,
    createdAt,
    dueDate,
    lastPaymentDate,
    discount_percentage,
    discount_amount,
    final_total,
    status: bodyStatus,
    notes,
    customerRequestId,
    skipStockDeduction,
  } = req.body;
  const createdTs = createdAt || new Date().toISOString();
  const paid = Number(paidAmount) || 0;
  const rem = Number(remainingAmount) || 0;
  const initLastPay = lastPaymentDate || (paid > 0 ? createdTs : null);
  const saleStatus = bodyStatus || (paymentMethod === 'suspended' ? 'suspended' : null);
  const shouldSkipStock =
    skipStockDeduction === true ||
    saleStatus === 'pending_approval';

  // Validate discount server-side (frontend does the calculation)
  const pct = Math.max(0, Math.min(100, Number(discount_percentage) || 0));
  const dbDiscountAmount = Math.max(0, Number(discount_amount) || 0);
  const dbFinalTotal = Math.max(0, Number(final_total) || 0);

  db.get(
    'SELECT role FROM employees WHERE CAST(id AS TEXT) = CAST(? AS TEXT)',
    [String(employeeId || '')],
    (roleErr, empRow) => {
      if (roleErr) return res.status(400).json({ error: roleErr.message });
      const sellerIsAdmin = isAdminEmployeeRole(empRow?.role);

      const mainFlag = sellerIsAdmin ? 1 : 0;
      const sql = `INSERT INTO sales (total, discount, paymentMethod, paidAmount, remainingAmount, status, employeeId, employeeName, customerId, customerName, createdAt, dueDate, lastPaymentDate, mainStockSale, discount_percentage, discount_amount, final_total, notes, customerRequestId) 
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

      db.run(sql, [total, discount, paymentMethod, paid, rem, saleStatus, employeeId, employeeName, customerId, customerName, createdTs, dueDate || null, initLastPay, mainFlag, pct, dbDiscountAmount, dbFinalTotal, notes || null, customerRequestId || null], function (err) {
        if (err) return res.status(400).json({ error: err.message });

        const saleId = this.lastID;

        /** إدراج مدفوعات الفاتورة بالتسلسل قبل البنود/الخصم من المخزون حتى تظهر سطور الدفع فور جلب البيع */
        const insertPaymentRowsThen = (next) => {
          const rawLines = Array.isArray(paymentLines) ? paymentLines : [];
          const normalized = rawLines
            .map((l) => ({
              method: String(l.method || '').trim(),
              amount: Math.round((Number(l.amount) || 0) * 100) / 100,
            }))
            .filter((l) => l.amount > 0 && l.method);
          if (normalized.length > 0) {
            const stmt = `INSERT INTO sale_payments (saleId, amount, date, employeeId, employeeName, dueAfterPayment, payMethod) VALUES (?, ?, ?, ?, ?, ?, ?)`;
            let i = 0;
            const step = (err) => {
              if (err) return res.status(400).json({ error: err.message });
              if (i >= normalized.length) return next();
              const line = normalized[i++];
              db.run(
                stmt,
                [
                  saleId,
                  line.amount,
                  initLastPay || createdTs,
                  employeeId || null,
                  employeeName || null,
                  dueDate || null,
                  line.method,
                ],
                step
              );
            };
            step(null);
          } else if (paid > 0) {
            db.run(
              `INSERT INTO sale_payments (saleId, amount, date, employeeId, employeeName, dueAfterPayment, payMethod) VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [
                saleId,
                paid,
                initLastPay || createdTs,
                employeeId || null,
                employeeName || null,
                dueDate || null,
                String(paymentMethod || ''),
              ],
              (err) => {
                if (err) return res.status(400).json({ error: err.message });
                next();
              }
            );
          } else {
            next();
          }
        };

        insertPaymentRowsThen(() => {
        if (products && products.length > 0) {
          const placeholders = products.map(() => '(?, ?, ?, ?, ?, ?)').join(', ');
          const values = [];

          db.serialize(() => {
            db.run('BEGIN TRANSACTION');

            products.forEach((p) => {
              values.push(saleId, p.productId, p.productName, p.quantity, p.price, p.cost || 0);
            });

            const itemSql = `INSERT INTO sale_items (saleId, productId, productName, quantity, price, cost) VALUES ${placeholders}`;
            db.run(itemSql, values, function (err2) {
              if (err2) {
                db.run('ROLLBACK');
                return res.status(400).json({ error: err2.message });
              }

              let completed = 0;
              let hasError = false;
              const totalOps = products.length;

              const done = (err3) => {
                if (hasError) return;
                if (err3) {
                  hasError = true;
                  db.run('ROLLBACK');
                  return res.status(400).json({ error: err3.message });
                }
                completed++;
                if (completed === totalOps) {
                  db.run('COMMIT');
                  insertNotification(db, 'system', 'بيع جديد', 'New Sale', `فاتورة #${saleId} - إجمالي ${total}`, `Invoice #${saleId} - Total ${total}`, 'medium', String(saleId), null);
                  res.json({ id: String(saleId), ...req.body });
                }
              };

              if (shouldSkipStock) {
                db.run('COMMIT');
                insertNotification(db, 'system', 'بيع جديد', 'New Sale', `فاتورة #${saleId} - إجمالي ${total}`, `Invoice #${saleId} - Total ${total}`, 'medium', String(saleId), null);
                return res.json({ id: String(saleId), ...req.body, status: saleStatus });
              }

              products.forEach((p) => {
                applySaleStockDeduction(employeeId, p.productId, p.quantity, sellerIsAdmin, done);
              });
            });
          });
        } else {
          insertNotification(db, 'system', 'بيع جديد', 'New Sale', `فاتورة #${saleId} - إجمالي ${total}`, `Invoice #${saleId} - Total ${total}`, 'medium', String(saleId), null);
          res.json({ id: String(saleId), ...req.body });
        }
        });
      });
    }
  );
});

// PUT /sales/:id
app.put('/sales/:id', (req, res) => {
  const { total, discount, paymentMethod, paidAmount, remainingAmount, status, products, customerId, customerName, employeeId, employeeName, dueDate, lastPaymentDate, notes } = req.body;

  const updateSql = `UPDATE sales SET 
    total = COALESCE(?, total), 
    discount = COALESCE(?, discount), 
    paymentMethod = COALESCE(?, paymentMethod),
    paidAmount = COALESCE(?, paidAmount),
    remainingAmount = COALESCE(?, remainingAmount),
    status = COALESCE(?, status),
    customerId = COALESCE(?, customerId),
    customerName = COALESCE(?, customerName),
    employeeId = COALESCE(?, employeeId),
    employeeName = COALESCE(?, employeeName),
    dueDate = COALESCE(?, dueDate),
    lastPaymentDate = COALESCE(?, lastPaymentDate),
    notes = COALESCE(?, notes)
    WHERE id = ?`;

  db.serialize(() => {
    db.run('BEGIN TRANSACTION');

    db.get('SELECT paidAmount, employeeId, employeeName, mainStockSale, status FROM sales WHERE id = ?', [req.params.id], (getErr, prevRow) => {
      if (getErr) {
        db.run('ROLLBACK');
        return res.status(400).json({ error: getErr.message });
      }
      const prevPaid = Number(prevRow?.paidAmount) || 0;
      const payEmpId =
        employeeId !== undefined && employeeId !== null && String(employeeId).trim() !== ''
          ? employeeId
          : prevRow?.employeeId ?? null;
      const payEmpName =
        employeeName !== undefined && employeeName !== null && String(employeeName).trim() !== ''
          ? employeeName
          : prevRow?.employeeName ?? null;

      const fail = (msg) => {
        db.run('ROLLBACK');
        return res.status(400).json({ error: msg });
      };

      const runUpdatePaymentsAndMaybeItems = () => {
        db.run(
          updateSql,
          [
            total,
            discount,
            paymentMethod,
            paidAmount,
            remainingAmount,
            status,
            customerId,
            customerName,
            employeeId,
            employeeName,
            dueDate !== undefined ? dueDate : null,
            lastPaymentDate || null,
            notes !== undefined ? notes : null,
            req.params.id,
          ],
          function (err) {
            if (err) return fail(err.message);

            const newPaid = paidAmount !== undefined ? Number(paidAmount) || 0 : prevPaid;
            const delta = newPaid - prevPaid;
            if (delta > 0) {
              const payDate = lastPaymentDate || new Date().toISOString();
              const dueSnap = dueDate !== undefined ? dueDate : null;
              db.run(
                `INSERT INTO sale_payments (saleId, amount, date, employeeId, employeeName, dueAfterPayment, payMethod) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [req.params.id, delta, payDate, payEmpId, payEmpName, dueSnap, String(paymentMethod || '')],
                () => {}
              );
            }

            if (!products) {
              db.run('COMMIT');
              return res.json({ id: req.params.id, ...req.body });
            }

            db.run('DELETE FROM sale_items WHERE saleId = ?', [req.params.id], (delErr) => {
              if (delErr) return fail(delErr.message);

              if (products.length === 0) {
                db.run('UPDATE sales SET mainStockSale = 0 WHERE id = ?', [req.params.id], (zErr) => {
                  if (zErr) return fail(zErr.message);
                  db.run('COMMIT');
                  return res.json({ id: req.params.id, ...req.body });
                });
                return;
              }

              const placeholders = products.map(() => '(?, ?, ?, ?, ?, ?)').join(', ');
              const values = [];
              products.forEach((p) => {
                values.push(req.params.id, p.productId, p.productName, p.quantity, p.price, p.cost || 0);
              });

              const itemSql = `INSERT INTO sale_items (saleId, productId, productName, quantity, price, cost) VALUES ${placeholders}`;
              db.run(itemSql, values, function (insErr) {
                if (insErr) return fail(insErr.message);

                db.get(
                  'SELECT role FROM employees WHERE CAST(id AS TEXT) = CAST(? AS TEXT)',
                  [String(payEmpId || '')],
                  (roleErr, newEmpRow) => {
                    if (roleErr) return fail(roleErr.message);
                    const newSellerIsAdmin = isAdminEmployeeRole(newEmpRow?.role);

                    let completed = 0;
                    let hasError = false;
                    const totalOps = products.length;

                    const done = (err2) => {
                      if (hasError) return;
                      if (err2) {
                        hasError = true;
                        return fail(err2.message);
                      }
                      completed++;
                      if (completed === totalOps) {
                        const newMainFlag = newSellerIsAdmin ? 1 : 0;
                        db.run('UPDATE sales SET mainStockSale = ? WHERE id = ?', [newMainFlag, req.params.id], (msErr) => {
                          if (msErr) return fail(msErr.message);
                          db.run('COMMIT');
                          res.json({ id: req.params.id, ...req.body });
                        });
                      }
                    };

                    products.forEach((p) => {
                      applySaleStockDeduction(payEmpId, p.productId, p.quantity, newSellerIsAdmin, done);
                    });
                  }
                );
              });
            });
          }
        );
      };

      if (!products) {
        return runUpdatePaymentsAndMaybeItems();
      }

      db.all('SELECT * FROM sale_items WHERE saleId = ?', [req.params.id], (e1, oldItems) => {
        if (e1) return fail(e1.message);
        const oldUsedMain = saleUsedMainStock(prevRow);
        const list = oldItems || [];

        if (Array.isArray(products)) {
          const oldByPid = {};
          for (const it of list) {
            const pid = String(it.productId ?? '').trim();
            if (!pid) continue;
            oldByPid[pid] = (oldByPid[pid] || 0) + (Number(it.quantity) || 0);
          }
          const newByPid = {};
          for (const p of products) {
            const pid = String(p.productId ?? '').trim();
            if (!pid) continue;
            newByPid[pid] = (newByPid[pid] || 0) + (Number(p.quantity) || 0);
          }
          const isSuspendedEdit = String(prevRow?.status || '').trim() === 'suspended';
          for (const pid of Object.keys(oldByPid)) {
            const oq = oldByPid[pid];
            const nq = newByPid[pid] || 0;
            if (nq < oq && !isSuspendedEdit) {
              return fail(
                'لا يمكن تقليل كمية المنتجات في الفاتورة. استخدم المرتجع لتنقيص الكمية.'
              );
            }
          }
        }

        let pend = list.length;
        if (pend === 0) return runUpdatePaymentsAndMaybeItems();

        let failed = false;
        list.forEach((it) => {
          restoreSaleStockForItem(prevRow.employeeId, it.productId, it.quantity, oldUsedMain, (er) => {
            if (failed) return;
            if (er) {
              failed = true;
              return fail(er.message);
            }
            pend--;
            if (pend === 0) runUpdatePaymentsAndMaybeItems();
          });
        });
      });
    });
  });
});

app.post('/sales/:id/cancel-suspended', (req, res) => {
  const saleId = req.params.id;
  db.get('SELECT * FROM sales WHERE id = ?', [saleId], (err, sale) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!sale) return res.status(404).json({ error: 'الفاتورة غير موجودة' });
    if (String(sale.status || '').trim() !== 'suspended') {
      return res.status(400).json({ error: 'يمكن إلغاء الفواتير المعلقة فقط' });
    }
    if (!enforceEmployeeOwner(req, res, sale.employeeId, 'manage_sales')) return;

    db.all('SELECT * FROM sale_items WHERE saleId = ?', [saleId], (itemsErr, items) => {
      if (itemsErr) return res.status(400).json({ error: itemsErr.message });

      const useMain = saleUsedMainStock(sale);
      const invItems = items || [];

      db.serialize(() => {
        db.run('BEGIN TRANSACTION');

        const markCancelled = () => {
          db.run(
            `UPDATE sales SET status = 'cancelled', paymentMethod = 'suspended', remainingAmount = 0, paidAmount = 0 WHERE id = ?`,
            [saleId],
            function (updErr) {
              if (updErr) {
                db.run('ROLLBACK');
                return res.status(400).json({ error: updErr.message });
              }
              db.run('COMMIT');
              db.get('SELECT * FROM sales WHERE id = ?', [saleId], (gErr, row) => {
                if (gErr) return res.status(500).json({ error: gErr.message });
                res.json({
                  ...normalizeSaleReissueFields(row),
                  stockRestoredTo: useMain ? 'main' : 'employee',
                });
              });
            }
          );
        };

        if (invItems.length === 0) return markCancelled();

        let pend = invItems.length;
        let failed = false;
        invItems.forEach((it) => {
          restoreSaleStockForItem(sale.employeeId, it.productId, it.quantity, useMain, (eInv) => {
            if (failed) return;
            if (eInv) {
              failed = true;
              db.run('ROLLBACK');
              return res.status(400).json({ error: eInv.message });
            }
            pend -= 1;
            if (pend === 0) markCancelled();
          });
        });
      });
    });
  });
});

app.delete('/sales/:id', (req, res) => {
  const saleId = req.params.id;
  
  // First get the sale to find employee and products
  db.get('SELECT * FROM sales WHERE id = ?', [saleId], (err, sale) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!sale) return res.status(404).json({ error: 'Sale not found' });
    
    // Get sale items
    db.all('SELECT * FROM sale_items WHERE saleId = ?', [saleId], (err, items) => {
      if (err) return res.status(400).json({ error: err.message });
      
      db.serialize(() => {
        db.run('BEGIN TRANSACTION');

        // 1) Delete customer returns linked to this invoice (sale) to avoid orphaned returns
        // We delete return_items rows whose invoiceId matches this saleId, then delete empty return headers.
        db.all(
          `SELECT DISTINCT r.id as returnId
           FROM returns r
           JOIN return_items ri ON ri.returnId = r.id
           WHERE r.returnType = 'عميل'
             AND TRIM(COALESCE(CAST(ri.invoiceId AS TEXT), '')) = TRIM(CAST(? AS TEXT))`,
          [saleId],
          (e0, linkedReturnRows) => {
            if (e0) {
              db.run('ROLLBACK');
              return res.status(400).json({ error: e0.message });
            }
            const linkedReturnIds = (linkedReturnRows || []).map((r) => String(r.returnId));

            // Delete only the items tied to this invoice
            db.run(
              `DELETE FROM return_items
               WHERE TRIM(COALESCE(CAST(invoiceId AS TEXT), '')) = TRIM(CAST(? AS TEXT))`,
              [saleId],
              (e1) => {
                if (e1) {
                  db.run('ROLLBACK');
                  return res.status(400).json({ error: e1.message });
                }

                // Remove return headers that became empty after deleting their items
                const cleanupNext = () => {
                  const useMain = saleUsedMainStock(sale);
                  const invItems = items || [];
                  const saleStatus = String(sale.status || '').trim();
                  // Stock must be restored on delete ONLY if it is still deducted at this point.
                  // - 'pending_approval' (customer orders) never deducted stock -> nothing to restore.
                  // - 'cancelled'/'ملغي' (e.g. a previously cancelled suspended invoice) already had
                  //   its stock restored by /sales/:id/cancel-suspended -> restoring again would create
                  //   phantom inventory (double-restore). See Audit #1.
                  const alreadyRestored = saleStatus === 'cancelled' || saleStatus === 'ملغي';
                  const stockWasDeducted = saleStatus !== 'pending_approval' && !alreadyRestored;
                  let pendInv = stockWasDeducted ? invItems.length : 0;

                  const deleteSaleRows = () => {
                    db.run('DELETE FROM sale_payments WHERE saleId = ?', [saleId], (ePay) => {
                      if (ePay) {
                        db.run('ROLLBACK');
                        return res.status(400).json({ error: ePay.message });
                      }
                      db.run('DELETE FROM sale_items WHERE saleId = ?', [saleId], (e2) => {
                      if (e2) {
                        db.run('ROLLBACK');
                        return res.status(400).json({ error: e2.message });
                      }

                      db.run('DELETE FROM sales WHERE id = ?', [saleId], function (e3) {
                        if (e3) {
                          db.run('ROLLBACK');
                          return res.status(400).json({ error: e3.message });
                        }
                        db.run('COMMIT');
                        res.json({ message: 'Deleted' });
                      });
                    });
                    });
                  };

                  if (pendInv === 0) return deleteSaleRows();

                  let invFailed = false;
                  invItems.forEach((it) => {
                    restoreSaleStockForItem(sale.employeeId, it.productId, it.quantity, useMain, (eInv) => {
                      if (invFailed) return;
                      if (eInv) {
                        invFailed = true;
                        db.run('ROLLBACK');
                        return res.status(400).json({ error: eInv.message });
                      }
                      pendInv--;
                      if (pendInv === 0) deleteSaleRows();
                    });
                  });
                };

                if (!linkedReturnIds.length) return cleanupNext();

                let pending = linkedReturnIds.length;
                let failed = false;
                linkedReturnIds.forEach((rid) => {
                  db.get(
                    isSqlServer
                      ? 'SELECT TOP 1 1 as ok FROM return_items WHERE returnId = ?'
                      : 'SELECT 1 as ok FROM return_items WHERE returnId = ? LIMIT 1',
                    [rid],
                    (e2a, stillHas) => {
                      if (failed) return;
                      if (e2a) {
                        failed = true;
                        db.run('ROLLBACK');
                        return res.status(400).json({ error: e2a.message });
                      }
                      if (!stillHas) {
                        db.run('DELETE FROM returns WHERE id = ?', [rid], (e2b) => {
                          if (failed) return;
                          if (e2b) {
                            failed = true;
                            db.run('ROLLBACK');
                            return res.status(400).json({ error: e2b.message });
                          }
                          pending--;
                          if (pending === 0) cleanupNext();
                        });
                      } else {
                        pending--;
                        if (pending === 0) cleanupNext();
                      }
                    }
                  );
                });
              }
            );
          }
        );
      });
    });
  });
});

// --- Expenses ---

app.get('/expenses', (req, res) => {
  const scopedId = resolveEmployeeListScope(req, 'manage_expenses');
  const scope = sqlEmployeeMatch('employeeId', scopedId);
  const sql = `SELECT * FROM expenses${scope.sql} ORDER BY date DESC, id DESC`;
  db.all(sql, scope.params, (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(rows.map(row => ({ ...row, id: String(row.id) })));
  });
});

app.post('/expenses', (req, res) => {
  const { description, amount, category, date, notes } = req.body;
  const actor = actorEmployeeFields(req, 'manage_expenses');
  const sql = `INSERT INTO expenses (description, amount, category, date, employeeId, employeeName, notes) VALUES (?, ?, ?, ?, ?, ?, ?)`;
  db.run(sql, [description, amount, category, date, actor.employeeId, actor.employeeName, notes], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: String(this.lastID), ...req.body });
  });
});

app.put('/expenses/:id', (req, res) => {
  const { description, amount, category, date, employeeId, employeeName, notes } = req.body;
  const sql = `UPDATE expenses SET 
    description = COALESCE(?, description),
    amount = COALESCE(?, amount),
    category = COALESCE(?, category),
    date = COALESCE(?, date),
    employeeId = COALESCE(?, employeeId),
    employeeName = COALESCE(?, employeeName),
    notes = COALESCE(?, notes)
    WHERE id = ?`;
  db.run(sql, [description, amount, category, date, employeeId, employeeName, notes, req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: req.params.id, ...req.body });
  });
});

app.delete('/expenses/:id', (req, res) => {
  const sql = 'DELETE FROM expenses WHERE id = ?';
  db.run(sql, [req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ message: 'Deleted' });
  });
});

app.get('/expenses/categories', (req, res) => {
  const sql = 'SELECT * FROM expense_categories ORDER BY id';
  db.all(sql, [], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(rows.map(row => ({
      ...row,
      id: String(row.id),
      nameEn: row.nameEn || row.nameAr
    })));
  });
});

app.post('/expenses/categories', (req, res) => {
  const { nameAr, nameEn } = req.body;
  if (!nameAr) {
    return res.status(400).json({ error: 'nameAr is required' });
  }
  const sql = 'INSERT INTO expense_categories (nameAr, nameEn) VALUES (?, ?)';
  db.run(sql, [nameAr, nameEn || nameAr], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: String(this.lastID), nameAr, nameEn: nameEn || nameAr });
  });
});

app.delete('/expenses/categories/:id', (req, res) => {
  const sql = 'DELETE FROM expense_categories WHERE id = ?';
  db.run(sql, [req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ message: 'Deleted', changes: this.changes });
  });
});

// --- Cash ---

app.get('/cash', (req, res) => {
  const scopedId = resolveEmployeeListScope(req, 'manage_daily_cash');
  const scope = sqlEmployeeMatch('employeeId', scopedId);
  const sql = `SELECT * FROM cash${scope.sql} ORDER BY date DESC, createdAt DESC, id DESC`;
  db.all(sql, scope.params, (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(rows.map(row => ({ ...row, id: String(row.id) })));
  });
});

app.get('/cash/daily', (req, res) => {
  const date = req.query.date;
  if (!date) return res.status(400).json({ error: 'Date required' });
  const scopedId = resolveEmployeeListScope(req, 'manage_daily_cash');
  const scope = sqlEmployeeMatch('employeeId', scopedId, { leading: 'AND' });
  const sql = `SELECT * FROM cash WHERE date = ?${scope.sql} ORDER BY createdAt DESC, id DESC`;
  db.all(sql, [date, ...scope.params], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(rows.map(row => ({ ...row, id: String(row.id) })));
  });
});

app.post('/cash', (req, res) => {
  const { type, amount, description, category, date, createdAt } = req.body;
  const actor = actorEmployeeFields(req, 'manage_daily_cash');
  const sql = `INSERT INTO cash (type, amount, description, category, date, createdAt, employeeId, employeeName) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
  db.run(
    sql,
    [type, amount, description, category, date, createdAt || new Date().toISOString(), actor.employeeId || null, actor.employeeName || null],
    function (err) {
      if (err) return res.status(400).json({ error: err.message });
      const inserted = { id: String(this.lastID), ...req.body };

      // ربط الصندوق اليومي بالمحاسبة: أي "مصروف" في الصندوق يُسجّل أيضًا في جدول expenses
      // حتى يظهر مباشرة في صفحة المحاسبة والجرد (التي تعتمد على جدول expenses).
      if (String(type).toLowerCase() === 'expense') {
        const expSql = `INSERT INTO expenses (description, amount, category, date, employeeId, employeeName, notes) VALUES (?, ?, ?, ?, ?, ?, ?)`;
        db.run(
          expSql,
          [
            description || 'مصروف (من الصندوق اليومي)',
            amount,
            category || 'مصروفات',
            date || new Date().toISOString(),
            actor.employeeId || null,
            actor.employeeName || null,
            'auto:cash',
          ],
          () => {
            // تجاهل خطأ الإدراج الإضافي (لا يمنع حفظ القيد الأساسي في cash)
            res.json(inserted);
          }
        );
      } else {
        res.json(inserted);
      }
    }
  );
});

app.put('/cash/:id', (req, res) => {
  const { type, amount, description, category, date } = req.body;
  const sql = `UPDATE cash SET 
    type = COALESCE(?, type),
    amount = COALESCE(?, amount),
    description = COALESCE(?, description),
    category = COALESCE(?, category),
    date = COALESCE(?, date)
    WHERE id = ?`;
  db.run(sql, [type, amount, description, category, date, req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: req.params.id, ...req.body });
  });
});

app.delete('/cash/:id', (req, res) => {
  const sql = 'DELETE FROM cash WHERE id = ?';
  db.run(sql, [req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ message: 'Deleted' });
  });
});

// --- Transfers ---

const getEmployeeProductStock = (employeeId, productId) => {
  return new Promise((resolve, reject) => {
    const queries = [
      // 1. Withdrawals (+)
      `SELECT SUM(quantity) as total FROM withdrawal_items wi JOIN withdrawals w ON w.id = wi.withdrawalId WHERE w.employeeId = ? AND wi.productId = ? AND w.status != 'مرفوض'`,
      // 2. Transfers IN (+)
      `SELECT SUM(quantity) as total FROM transfer_items ti JOIN transfers t ON t.id = ti.transferId WHERE t.toEmployeeId = ? AND ti.productId = ? AND t.status = 'مكتمل'`,
      // 3. مرتجع العميل يذهب للمستودع الرئيسي وليس لمخزون الموظف (لا يُضاف للموظف)
      `SELECT 0 as total`,
      // 4. Sales (-)
      // NOTE: 'pending_approval' (customer orders awaiting approval) NEVER deducts physical stock
      //       (see shouldSkipStock in POST /sales and prepare-invoice), so it must NOT be subtracted
      //       here or recompute/transfer validation would understate employee stock. 'suspended'
      //       invoices DO live-deduct employee stock, so they remain subtracted. See Audit #1.
      `SELECT SUM(quantity) as total FROM sale_items si JOIN sales s ON s.id = si.saleId WHERE s.employeeId = ? AND si.productId = ? AND s.status != 'مرفوض' AND COALESCE(s.status, '') NOT IN ('cancelled', 'ملغي', 'pending_approval')`,
      // 5. Transfers OUT (-)
      `SELECT SUM(quantity) as total FROM transfer_items ti JOIN transfers t ON t.id = ti.transferId WHERE t.fromEmployeeId = ? AND ti.productId = ? AND t.status = 'مكتمل'`,
      // 6. Returns to Warehouse (-)
      `SELECT SUM(quantity) as total FROM return_items ri JOIN returns r ON r.id = ri.returnId WHERE r.employeeId = ? AND ri.productId = ? AND r.returnType = 'مستودعي' AND (r.status = 'مقبول' OR r.status = 'مقبول – تم الإخراج')`
    ];

    Promise.all(queries.map(q => new Promise((res, rej) => {
      db.get(q, [employeeId, productId], (err, row) => {
        if (err) rej(err);
        else res(row ? row.total || 0 : 0);
      });
    }))).then(results => {
      const [withdrawals, transfersIn, returnsIn, sales, transfersOut, returnsOut] = results;
      const stock = (withdrawals + transfersIn + returnsIn) - (sales + transfersOut + returnsOut);
      resolve(stock);
    }).catch(reject);
  });
};

// Normalize product ids for return-vs-sale reconciliation.
// SQLite/js often mixes numeric ids with string ids (and sometimes leading zeros on barcodes).
const canonicalProductIdForReturns = (raw) => {
  const s0 = String(raw ?? '').trim();
  if (!s0) return '';
  const lower = s0.toLowerCase();
  if (lower.startsWith('ext:')) {
    const rest = s0.slice(4).trim();
    const n = rest.replace(/^0+(?=\d)/, '');
    return `ext:${n || rest}`;
  }
  // If it's all digits, strip leading zeros for stable matching with INTEGER-stored ids.
  if (/^\d+$/.test(s0)) return s0.replace(/^0+(?=\d)/, '') || '0';
  return s0;
};

// Customer returns should be attributed to the invoice seller (not whoever created the return row in UI),
// otherwise joins like `returns r JOIN sales s ON s.id = ri.invoiceId WHERE r.employeeId = s.employeeId`
// under-count sales while still counting returns.
const alignCustomerReturnOwnerToInvoiceSeller = (returnId, items, cb) => {
  const rid = String(returnId || '').trim();
  if (!rid) return cb(null);

  const invoiceIds = Array.from(
    new Set(
      (items || [])
        .map((i) => String(i?.invoiceId ?? '').trim())
        .filter(Boolean)
    )
  );
  if (invoiceIds.length === 0) return cb(null);

  let pending = invoiceIds.length;
  let firstErr = null;
  let chosenSellerId = null;
  let chosenSellerName = null;
  let conflict = false;

  const finish = () => {
    if (firstErr) return cb(firstErr);
    if (conflict || !chosenSellerId) return cb(null);
    db.run(
      'UPDATE returns SET employeeId = ?, employeeName = ? WHERE id = ?',
      [String(chosenSellerId), chosenSellerName || null, rid],
      (e) => cb(e)
    );
  };

  invoiceIds.forEach((invId) => {
    db.get(
      isSqlServer
        ? 'SELECT TOP 1 employeeId, employeeName FROM sales WHERE TRIM(CAST(id AS NVARCHAR(MAX))) = TRIM(CAST(? AS NVARCHAR(MAX)))'
        : 'SELECT employeeId, employeeName FROM sales WHERE TRIM(CAST(id AS TEXT)) = TRIM(CAST(? AS TEXT)) LIMIT 1',
      [invId],
      (err, sale) => {
        if (firstErr) return;
        if (err) {
          firstErr = err;
          return finish();
        }
        const sid = sale?.employeeId != null ? String(sale.employeeId).trim() : '';
        if (!sid) {
          pending--;
          if (pending === 0) finish();
          return;
        }
        if (chosenSellerId == null) {
          chosenSellerId = sid;
          chosenSellerName = sale?.employeeName || null;
        } else if (String(chosenSellerId) !== sid) {
          conflict = true;
        }
        pending--;
        if (pending === 0) finish();
      }
    );
  });
};

// Keep employee_warehouses as the source of truth for "available" stock in the frontend.
// We apply deltas (+/-) on withdrawals/sales/transfers to keep it in sync.
const upsertEmployeeWarehouseFromProduct = (employeeId, productId, quantity, cb) => {
  if (!isSqlServer) {
    const ex = sqlUpsertExcluded();
    const conflictUpdate = isPostgres
      ? `quantity = employee_warehouses.quantity + ${ex}.quantity,
         cost = ${ex}.cost,
         priceVip = ${ex}.priceVip,
         priceMid = ${ex}.priceMid,
         priceLow = ${ex}.priceLow`
      : `quantity = quantity + ${ex}.quantity,
         cost = ${ex}.cost,
         priceVip = ${ex}.priceVip,
         priceMid = ${ex}.priceMid,
         priceLow = ${ex}.priceLow`;
    const sql = `
      INSERT INTO employee_warehouses (employeeId, productId, quantity, cost, priceVip, priceMid, priceLow)
      SELECT ?, ?, ?, p.cost, p.priceVip, p.priceMid, p.priceLow
      FROM products p
      WHERE CAST(p.id AS TEXT) = CAST(? AS TEXT)
      ON CONFLICT(employeeId, productId) DO UPDATE SET
        ${conflictUpdate}
    `;
    return db.run(sql, [employeeId, productId, quantity, String(productId)], (err) => cb(err));
  }

  const sql = `
    MERGE employee_warehouses AS target
    USING (
      SELECT
        CAST(? AS NVARCHAR(MAX)) AS employeeId,
        CAST(? AS NVARCHAR(MAX)) AS productId,
        CAST(? AS INT) AS quantity,
        p.cost AS cost,
        p.priceVip AS priceVip,
        p.priceMid AS priceMid,
        p.priceLow AS priceLow
      FROM products p
      WHERE CAST(p.id AS NVARCHAR(MAX)) = CAST(? AS NVARCHAR(MAX))
    ) AS source
    ON target.employeeId = source.employeeId AND target.productId = source.productId
    WHEN MATCHED THEN
      UPDATE SET
        quantity = target.quantity + source.quantity,
        cost = source.cost,
        priceVip = source.priceVip,
        priceMid = source.priceMid,
        priceLow = source.priceLow
    WHEN NOT MATCHED THEN
      INSERT (employeeId, productId, quantity, cost, priceVip, priceMid, priceLow)
      VALUES (source.employeeId, source.productId, source.quantity, source.cost, source.priceVip, source.priceMid, source.priceLow);
  `;
  db.run(sql, [employeeId, productId, quantity, String(productId)], (err) => cb(err));
};

const restoreEmployeeWarehouseQuantity = (employeeId, productId, qty, cb) => {
  const eid = String(employeeId || '').trim();
  const pid = String(productId || '').trim();
  const q = Math.abs(Number(qty) || 0);
  if (!eid || !pid || q === 0) return cb(null);

  const addSql = `UPDATE employee_warehouses SET quantity = COALESCE(quantity, 0) + ?
    WHERE ${sqlTextEq('employeeId')} AND ${sqlTextEq('productId')}`;
  db.run(addSql, [q, eid, pid], function (updErr) {
    if (updErr) return cb(updErr);
    if (this.changes > 0) return cb(null);
    upsertEmployeeWarehouseFromProduct(eid, pid, q, cb);
  });
};

const upsertEmployeeWarehouseSnapshot = (employeeId, productId, quantity, cost, priceVip, priceMid, priceLow, cb) => {
  if (!isSqlServer) {
    const ex = sqlUpsertExcluded();
    return db.run(
      `INSERT INTO employee_warehouses (employeeId, productId, quantity, cost, priceVip, priceMid, priceLow)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (employeeId, productId) DO UPDATE SET
         quantity = ${ex}.quantity,
         cost = ${ex}.cost,
         priceVip = ${ex}.priceVip,
         priceMid = ${ex}.priceMid,
         priceLow = ${ex}.priceLow`,
      [employeeId, productId, quantity, cost, priceVip, priceMid, priceLow],
      (err) => cb(err)
    );
  }

  const sql = `
    MERGE employee_warehouses AS target
    USING (
      SELECT
        CAST(? AS NVARCHAR(MAX)) AS employeeId,
        CAST(? AS NVARCHAR(MAX)) AS productId,
        CAST(? AS INT) AS quantity,
        CAST(? AS FLOAT) AS cost,
        CAST(? AS FLOAT) AS priceVip,
        CAST(? AS FLOAT) AS priceMid,
        CAST(? AS FLOAT) AS priceLow
    ) AS source
    ON target.employeeId = source.employeeId AND target.productId = source.productId
    WHEN MATCHED THEN
      UPDATE SET
        quantity = source.quantity,
        cost = source.cost,
        priceVip = source.priceVip,
        priceMid = source.priceMid,
        priceLow = source.priceLow
    WHEN NOT MATCHED THEN
      INSERT (employeeId, productId, quantity, cost, priceVip, priceMid, priceLow)
      VALUES (source.employeeId, source.productId, source.quantity, source.cost, source.priceVip, source.priceMid, source.priceLow);
  `;
  db.run(sql, [employeeId, productId, quantity, cost, priceVip, priceMid, priceLow], (err) => cb(err));
};

const applyEmployeeWarehouseDelta = (employeeId, productId, delta, cb) => {
  const d = Number(delta) || 0;
  if (d === 0) return cb(null);
  // كمية سالبة: تحديث فقط — لا INSERT (يصلح إرجاع مستودعي عندما لا يوجد صف موظف)
  if (d < 0) {
    const need = Math.abs(d);
    const decSql = `UPDATE employee_warehouses SET quantity = quantity + ?
      WHERE ${sqlTextEq('employeeId')} AND ${sqlTextEq('productId')}
      AND COALESCE(quantity, 0) >= ?`;
    return dbRunExpectRowChanges(
      decSql,
      [d, String(employeeId), String(productId), need],
      `تعذر خصم المنتج ${String(productId)} من مخزون الموظف: لا يوجد سجل مطابق أو الرصيد غير كافٍ (تأكد من المزامنة بعد تعديل الفاتورة).`,
      cb
    );
  }
  return upsertEmployeeWarehouseFromProduct(employeeId, productId, d, cb);
};

/** خصم مخزون موظف لإرجاع مستودعي — يُزامن صف employee_warehouses من الحركات إن كان الجدول ناقصاً */
const deductEmployeeWarehouseForWarehouseReturn = (employeeId, productId, qty, cb) => {
  const eid = String(employeeId || '').trim();
  const pid = String(productId || '').trim();
  const need = Math.abs(Number(qty) || 0);
  if (!eid || !pid || need === 0) return cb(null);

  const insufficientMsg = (computedQty) =>
    `تعذر خصم المنتج ${pid} من مخزون الموظف: الرصيد المتاح ${computedQty} والمطلوب ${need}. ` +
    (computedQty <= 0
      ? 'تأكد أن نوع الإرجاع «عميل» إن كان المنتج مرتجعاً من فاتورة بيع (وليس «مستودعي»).'
      : 'قد يكون تم بيع أو تحويل الكمية بعد إنشاء الطلب — راجع مستودع الموظف أو أعد المزامنة.');

  const tryDeduct = (onFail) => {
    applyEmployeeWarehouseDelta(eid, pid, -need, (dedErr) => {
      if (!dedErr) return cb(null);
      if (typeof onFail !== 'function') return cb(dedErr);
      onFail(dedErr);
    });
  };

  tryDeduct((firstErr) => {
    getEmployeeProductStock(eid, pid)
      .then((computed) => {
        const computedQty = Math.max(0, Number(computed) || 0);
        if (computedQty < need) return cb(new Error(insufficientMsg(computedQty)));

        db.get(
          `SELECT COALESCE(quantity, 0) as quantity FROM employee_warehouses
           WHERE ${sqlTextEq('employeeId')} AND ${sqlTextEq('productId')}`,
          [eid, pid],
          (rowErr, row) => {
            if (rowErr) return cb(firstErr);
            const tableQty = Math.max(0, Number(row?.quantity) || 0);
            if (tableQty >= need) return cb(firstErr);

            db.get(
              `SELECT cost, priceVip, priceMid, priceLow FROM products WHERE ${sqlTextEq('id')}`,
              [pid],
              (prodErr, prod) => {
                if (prodErr || !prod) return cb(firstErr);
                upsertEmployeeWarehouseSnapshot(
                  eid,
                  pid,
                  computedQty,
                  prod.cost,
                  prod.priceVip,
                  prod.priceMid,
                  prod.priceLow,
                  (snapErr) => {
                    if (snapErr) return cb(firstErr);
                    tryDeduct(() => cb(firstErr));
                  }
                );
              }
            );
          }
        );
      })
      .catch(() => cb(firstErr));
  });
};

/** بيع المدير من المخزون العام: خصم من products.stock */
const applyMainWarehouseProductSaleDelta = (productId, saleQty, cb) => {
  const q = Math.abs(Number(saleQty) || 0);
  if (q === 0) return cb(null);
  const id = String(productId || '').trim();
  if (!id) return cb(new Error('معرّف منتج غير صالح'));
  const sql = `UPDATE products SET stock = COALESCE(stock, 0) - ? WHERE ${sqlTextEq('id')} AND COALESCE(stock, 0) >= ?`;
  dbRunExpectRowChanges(sql, [q, id, q], `رصيد المخزون العام غير كافٍ للمنتج ${id}`, cb);
};

const restoreMainWarehouseProductStock = (productId, qty, cb) => {
  const q = Math.abs(Number(qty) || 0);
  if (q === 0) return cb(null);
  const id = String(productId || '').trim();
  if (!id) return cb(new Error('معرّف منتج غير صالح'));
  db.run(
    `UPDATE products SET stock = COALESCE(stock, 0) + ? WHERE CAST(id AS TEXT) = CAST(? AS TEXT)`,
    [q, id],
    (err) => cb(err)
  );
};

const MOVEMENT_DAMAGE = 'Damage';
const DAMAGE_SOURCE_PRODUCT = 'Product';
const DAMAGE_SOURCE_RETURN = 'Return';
const DAMAGE_SOURCE_EMPLOYEE = 'EmployeeWarehouse';
const DAMAGE_SOURCE_SALE = 'Sale';

const exchangedQtyBySale = (saleId, cb) => {
  db.all(
    `SELECT CAST(productId AS ${SQL_CAST_TEXT}) as productId, SUM(COALESCE(quantity, 0)) as qty
     FROM damage_records
     WHERE sourceType = ? AND ${sqlTextEq('sourceId')}
     GROUP BY CAST(productId AS ${SQL_CAST_TEXT})`,
    [DAMAGE_SOURCE_SALE, String(saleId)],
    (err, rows) => {
      if (err) return cb(err);
      const map = new Map();
      (rows || []).forEach((r) => {
        map.set(String(r.productId).trim(), Number(r.qty) || 0);
      });
      cb(null, map);
    }
  );
};

const readMainProductStock = (productId, cb) => {
  db.get(
    `SELECT id, name, COALESCE(stock, 0) as stock, COALESCE(cost, 0) as cost FROM products WHERE ${sqlTextEq('id')}`,
    [String(productId).trim()],
    (err, row) => cb(err, row)
  );
};

const readEmployeeWarehouseQty = (employeeId, productId, cb) => {
  db.get(
    `SELECT COALESCE(quantity, 0) as quantity FROM employee_warehouses
     WHERE ${sqlTextEq('employeeId')} AND ${sqlTextEq('productId')}`,
    [String(employeeId).trim(), String(productId).trim()],
    (err, row) => cb(err, Number(row?.quantity) || 0)
  );
};

const processSaleExchangeItem = (ctx, cb) => {
  const {
    saleId,
    item,
    reason,
    notes,
    actorIsAdmin,
    actorId,
    actorName,
    sellerId,
  } = ctx;
  const pid = String(item.productId || '').trim();
  const qty = Math.abs(Number(item.quantity) || 0);
  const isExt = pid.toLowerCase().startsWith('ext:');

  const finishDamage = (productName, unitPrice, dedErr) => {
    if (dedErr) return cb(dedErr);
    const ts = damageNowIso();
    recordDamageAuditTrail(
      {
        productId: pid,
        productName: item.productName || productName || pid,
        quantity: qty,
        unitPrice: Number(unitPrice) || 0,
        reason,
        sourceType: DAMAGE_SOURCE_SALE,
        sourceId: String(saleId),
        createdBy: actorName,
        notes: notes || `استبدال;فاتورة=${saleId}`,
        employeeId: actorIsAdmin ? null : actorId,
        employeeName: actorIsAdmin ? null : actorName,
        createdAt: ts,
      },
      (recErr, damageId) => {
        if (recErr) return cb(recErr);
        cb(null, {
          id: damageId,
          productId: pid,
          productName: item.productName || productName,
          quantity: qty,
        });
      }
    );
  };

  if (actorIsAdmin && !isExt) {
    return readMainProductStock(pid, (err, row) => {
      if (err) return cb(err);
      if (!row) return cb(new Error('المنتج غير موجود في المخزون الرئيسي'));
      const available = Number(row.stock) || 0;
      if (qty > available) {
        return cb(new Error(`الكمية غير متوفرة في المخزون الرئيسي (المتوفر: ${available})`));
      }
      applyMainWarehouseProductSaleDelta(String(row.id), qty, (dedErr) => {
        finishDamage(row.name, row.cost, dedErr);
      });
    });
  }

  const warehouseEmployeeId = isExt && actorIsAdmin ? String(sellerId || actorId) : actorId;
  if (!warehouseEmployeeId) return cb(new Error('تعذر تحديد مستودع الموظف للاستبدال'));

  const resolveExtMeta = (next) => {
    if (!isExt) {
      return readMainProductStock(pid, (pErr, row) => {
        if (pErr) return cb(pErr);
        next(row?.name || item.productName, Number(row?.cost) || 0);
      });
    }
    const extId = pid.replace(/^ext:/i, '').trim();
    db.get(
      'SELECT productName, priceMin FROM external_purchases WHERE CAST(id AS TEXT) = CAST(? AS TEXT)',
      [extId],
      (extErr, extRow) => {
        if (extErr) return cb(extErr);
        next(extRow?.productName || item.productName || pid, Number(extRow?.priceMin) || 0);
      }
    );
  };

    readEmployeeWarehouseQty(warehouseEmployeeId, pid, (whErr, available) => {
    if (whErr) return cb(whErr);
    if (qty > available) {
      const who = actorIsAdmin ? 'مستودع البائع' : 'مستودعك';
      return cb(new Error(`الكمية غير متوفرة في ${who} (المتوفر: ${available})`));
    }
    const deduct = isExt
      ? (emp, p, q, c) => applyEmployeeWarehouseExtDelta(emp, p, q, c)
      : (emp, p, q, c) => applyEmployeeWarehouseDelta(emp, p, q, c);
    deduct(warehouseEmployeeId, pid, -qty, (dedErr) => {
      if (dedErr) {
        const who = actorIsAdmin ? 'مستودع البائع' : 'مستودعك';
        return cb(new Error(`الكمية غير متوفرة في ${who}`));
      }
      resolveExtMeta((name, cost) => finishDamage(name, cost, null));
    });
  });
};

const buildSaleExchangeEligibility = (saleId, actor, cb) => {
  const actorIsAdmin = isExchangeMainStockActor(actor);
  const actorId = String(actor?.id || '');

  db.get(`SELECT * FROM sales WHERE ${sqlTextEq('id')}`, [String(saleId)], (err, sale) => {
    if (err) return cb(err);
    if (!sale) return cb(new Error('الفاتورة غير موجودة'));

    db.all(
      `SELECT * FROM sale_items WHERE ${sqlTextEq('saleId')}`,
      [String(saleId)],
      (itemsErr, saleItems) => {
        if (itemsErr) return cb(itemsErr);
        exchangedQtyBySale(saleId, (exErr, exchangedMap) => {
          if (exErr) return cb(exErr);

          const lines = (saleItems || []).map((si) => {
            const pid = String(si.productId ?? '').trim();
            const sold = Number(si.quantity) || 0;
            const exchanged = exchangedMap.get(pid) || 0;
            const remainingExchangeable = Math.max(0, sold - exchanged);
            return {
              productId: pid,
              productName: si.productName || pid,
              soldQuantity: sold,
              exchangedQuantity: exchanged,
              remainingExchangeable,
              availableStock: 0,
            };
          });

          let pending = lines.length;
          if (pending === 0) return cb(null, { saleId: String(saleId), items: [] });

          lines.forEach((line) => {
            const isExt = line.productId.toLowerCase().startsWith('ext:');
            const stockCb = (stockErr, stock) => {
              if (!stockErr) line.availableStock = Number(stock) || 0;
              pending--;
              if (pending === 0) cb(null, { saleId: String(saleId), items: lines });
            };
            if (actorIsAdmin && !isExt) {
              readMainProductStock(line.productId, (pErr, row) => {
                stockCb(pErr, row?.stock);
              });
            } else {
              const whEmp = isExt && actorIsAdmin ? String(sale.employeeId || actorId) : actorId;
              readEmployeeWarehouseQty(whEmp, line.productId, (wErr, qty) => stockCb(wErr, qty));
            }
          });
        });
      }
    );
  });
};

const processSaleExchange = (saleId, body, actor, cb) => {
  const reason = String(body.reason || '').trim();
  const notes = body.notes != null ? String(body.notes) : null;
  const rawItems = Array.isArray(body.items) ? body.items : [];
  const items = rawItems
    .map((i) => ({
      productId: String(i.productId || '').trim(),
      productName: i.productName != null ? String(i.productName) : null,
      quantity: Math.abs(Number(i.quantity) || 0),
    }))
    .filter((i) => i.productId && i.quantity > 0);

  if (!reason) return cb(new Error('سبب الاستبدال مطلوب'));
  if (!items.length) return cb(new Error('يرجى اختيار منتج وكمية للاستبدال'));

  const actorIsAdmin = isExchangeMainStockActor(actor);
  const actorId = String(actor?.id || '');
  const actorName = actor?.name || actor?.username || '';

  db.get(`SELECT * FROM sales WHERE ${sqlTextEq('id')}`, [String(saleId)], (err, sale) => {
    if (err) return cb(err);
    if (!sale) return cb(new Error('الفاتورة غير موجودة'));
    const st = String(sale.status || '');
    if (st === 'ملغي' || st === 'cancelled') return cb(new Error('لا يمكن الاستبدال على فاتورة ملغاة'));

    db.all(
      `SELECT * FROM sale_items WHERE ${sqlTextEq('saleId')}`,
      [String(saleId)],
      (itemsErr, saleItems) => {
        if (itemsErr) return cb(itemsErr);
        const soldByProduct = new Map();
        (saleItems || []).forEach((si) => {
          soldByProduct.set(String(si.productId ?? '').trim(), {
            quantity: Number(si.quantity) || 0,
            productName: si.productName,
          });
        });

        exchangedQtyBySale(saleId, (exErr, exchangedMap) => {
          if (exErr) return cb(exErr);

          for (const item of items) {
            const sold = soldByProduct.get(item.productId);
            if (!sold) return cb(new Error(`المنتج ${item.productId} غير موجود في هذه الفاتورة`));
            const exchanged = exchangedMap.get(item.productId) || 0;
            const remaining = Math.max(0, sold.quantity - exchanged);
            if (item.quantity > remaining) {
              return cb(
                new Error(
                  `كمية الاستبدال للمنتج "${sold.productName || item.productId}" أكبر من المتبقي (${remaining})`
                )
              );
            }
            if (!item.productName) item.productName = sold.productName;
          }

          db.run('BEGIN TRANSACTION', (beginErr) => {
            if (beginErr) return cb(beginErr);
            const results = [];
            let idx = 0;
            const step = (stepErr) => {
              if (stepErr) {
                return db.run('ROLLBACK', () => cb(stepErr));
              }
              if (idx >= items.length) {
                return db.run('COMMIT', (cErr) => {
                  if (cErr) return cb(cErr);
                  cb(null, { saleId: String(saleId), reason, records: results });
                });
              }
              const current = items[idx++];
              processSaleExchangeItem(
                {
                  saleId,
                  item: current,
                  reason,
                  notes,
                  actorIsAdmin,
                  actorId,
                  actorName,
                  sellerId: sale.employeeId,
                },
                (itemErr, rec) => {
                  if (itemErr) return step(itemErr);
                  results.push(rec);
                  step(null);
                }
              );
            };
            step(null);
          });
        });
      }
    );
  });
};

const damageNowIso = () => new Date().toISOString();

const insertStockMovementRow = (row, cb) => {
  const sql = `INSERT INTO stock_movements (productId, productName, movementType, quantity, referenceType, referenceId, employeeId, employeeName, notes, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  db.run(
    sql,
    [
      String(row.productId || ''),
      row.productName || null,
      row.movementType || MOVEMENT_DAMAGE,
      Number(row.quantity) || 0,
      row.referenceType || null,
      row.referenceId != null ? String(row.referenceId) : null,
      row.employeeId != null ? String(row.employeeId) : null,
      row.employeeName || null,
      row.notes || null,
      row.createdAt || damageNowIso(),
    ],
    cb
  );
};

const insertDamageRecordRow = (row, cb) => {
  const qty = Math.abs(Number(row.quantity) || 0);
  const unitPrice = Number(row.unitPrice) || 0;
  const total = Math.round(qty * unitPrice * 100) / 100;
  const sql = `INSERT INTO damage_records (productId, productName, quantity, unitPrice, total, reason, sourceType, sourceId, createdBy, createdAt, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  db.run(
    sql,
    [
      String(row.productId || ''),
      row.productName || null,
      qty,
      unitPrice,
      total,
      row.reason || null,
      row.sourceType || DAMAGE_SOURCE_PRODUCT,
      row.sourceId != null ? String(row.sourceId) : null,
      row.createdBy || null,
      row.createdAt || damageNowIso(),
      row.notes || null,
    ],
    function (err) {
      if (err) return cb(err);
      cb(null, this.lastID);
    }
  );
};

/** تسجيل إتلاف + حركة مخزون (بدون خصم مخزون — يُستدعى بعد خصم المخزون في مسار المرتجعات) */
const recordDamageAuditTrail = (row, cb) => {
  const qty = Math.abs(Number(row.quantity) || 0);
  if (qty <= 0) return cb(new Error('الكمية يجب أن تكون أكبر من صفر'));
  const ts = row.createdAt || damageNowIso();
  insertDamageRecordRow({ ...row, createdAt: ts }, (err, damageId) => {
    if (err) return cb(err);
    insertStockMovementRow(
      {
        productId: row.productId,
        productName: row.productName,
        movementType: MOVEMENT_DAMAGE,
        quantity: -qty,
        referenceType: row.sourceType,
        referenceId: row.sourceId != null ? row.sourceId : damageId,
        employeeId: row.employeeId,
        employeeName: row.employeeName,
        notes: row.reason || row.notes || null,
        createdAt: ts,
      },
      (mErr) => cb(mErr, damageId)
    );
  });
};

const resolveProductCostForDamage = (productId, cb) => {
  const id = String(productId || '').trim();
  if (!id || id.toLowerCase().startsWith('ext:')) return cb(null, 0, null);
  db.get(
    'SELECT id, name, cost FROM products WHERE CAST(id AS TEXT) = CAST(? AS TEXT)',
    [id],
    (err, row) => {
      if (err) return cb(err);
      cb(null, Number(row?.cost) || 0, row?.name || null);
    }
  );
};

const damageProductFromMainStock = (body, cb) => {
  const productId = String(body.productId || '').trim();
  const qty = Math.abs(Number(body.quantity) || 0);
  const reason = String(body.reason || '').trim() || 'إتلاف';
  const notes = body.notes != null ? String(body.notes) : null;
  const createdBy = body.createdBy != null ? String(body.createdBy) : null;

  if (!productId) return cb(new Error('معرّف المنتج مطلوب'));
  if (qty <= 0) return cb(new Error('الكمية يجب أن تكون أكبر من صفر'));
  if (productId.toLowerCase().startsWith('ext:')) {
    return cb(new Error('لا يمكن إتلاف منتج خارجي من المستودع الرئيسي'));
  }

  db.serialize(() => {
    db.run('BEGIN TRANSACTION');
    db.get(
      'SELECT id, name, stock, cost FROM products WHERE CAST(id AS TEXT) = CAST(? AS TEXT)',
      [productId],
      (err, row) => {
        if (err) {
          db.run('ROLLBACK');
          return cb(err);
        }
        if (!row) {
          db.run('ROLLBACK');
          return cb(new Error('المنتج غير موجود'));
        }
        const available = Number(row.stock) || 0;
        if (qty > available) {
          db.run('ROLLBACK');
          return cb(new Error(`الكمية المطلوبة (${qty}) أكبر من المتوفر في المخزون (${available})`));
        }
        const unitPrice = Number(row.cost) || 0;
        applyMainWarehouseProductSaleDelta(String(row.id), qty, (dedErr) => {
          if (dedErr) {
            db.run('ROLLBACK');
            return cb(dedErr);
          }
          const ts = damageNowIso();
          recordDamageAuditTrail(
            {
              productId: String(row.id),
              productName: row.name,
              quantity: qty,
              unitPrice,
              reason,
              sourceType: DAMAGE_SOURCE_PRODUCT,
              sourceId: String(row.id),
              createdBy,
              notes,
              createdAt: ts,
            },
            (recErr, damageId) => {
              if (recErr) {
                db.run('ROLLBACK');
                return cb(recErr);
              }
              db.run('COMMIT', (cErr) => {
                if (cErr) return cb(cErr);
                cb(null, {
                  id: damageId,
                  productId: String(row.id),
                  productName: row.name,
                  quantity: qty,
                  unitPrice,
                  total: Math.round(qty * unitPrice * 100) / 100,
                  reason,
                  sourceType: DAMAGE_SOURCE_PRODUCT,
                  sourceId: String(row.id),
                  createdBy,
                  createdAt: ts,
                  notes,
                });
              });
            }
          );
        });
      }
    );
  });
};

/** إتلاف من مستودع الموظف — يخصم من employee_warehouses ويسجّل في damage_records */
const damageProductFromEmployeeStock = (body, cb) => {
  const employeeId = String(body.employeeId || '').trim();
  const employeeName = body.employeeName != null ? String(body.employeeName) : null;
  const productId = String(body.productId || '').trim();
  const qty = Math.abs(Number(body.quantity) || 0);
  const reason = String(body.reason || '').trim() || 'إتلاف';
  const notes = body.notes != null ? String(body.notes) : null;
  const createdBy = body.createdBy != null ? String(body.createdBy) : null;

  if (!employeeId) return cb(new Error('معرّف الموظف مطلوب'));
  if (!productId) return cb(new Error('معرّف المنتج مطلوب'));
  if (qty <= 0) return cb(new Error('الكمية يجب أن تكون أكبر من صفر'));

  const finishDamage = (productName, unitPrice) => {
    const ts = damageNowIso();
    recordDamageAuditTrail(
      {
        productId,
        productName,
        quantity: qty,
        unitPrice,
        reason,
        sourceType: DAMAGE_SOURCE_EMPLOYEE,
        sourceId: employeeId,
        createdBy,
        notes,
        createdAt: ts,
        employeeId,
        employeeName,
      },
      (recErr, damageId) => {
        if (recErr) {
          db.run('ROLLBACK');
          return cb(recErr);
        }
        db.run('COMMIT', (cErr) => {
          if (cErr) return cb(cErr);
          cb(null, {
            id: damageId,
            productId,
            productName,
            quantity: qty,
            unitPrice,
            total: Math.round(qty * unitPrice * 100) / 100,
            reason,
            sourceType: DAMAGE_SOURCE_EMPLOYEE,
            sourceId: employeeId,
            employeeId,
            employeeName,
            createdBy,
            createdAt: ts,
            notes,
          });
        });
      }
    );
  };

  db.serialize(() => {
    db.run('BEGIN TRANSACTION');

    if (productId.toLowerCase().startsWith('ext:')) {
      const extId = productId.replace(/^ext:/i, '').trim();
      db.get('SELECT productName, cost FROM external_purchases WHERE id = ?', [extId], (extErr, extRow) => {
        if (extErr) {
          db.run('ROLLBACK');
          return cb(extErr);
        }
        const productName = extRow?.productName || productId;
        const unitPrice = Number(extRow?.cost) || 0;
        applyEmployeeWarehouseExtDelta(employeeId, productId, -qty, (dedErr) => {
          if (dedErr) {
            db.run('ROLLBACK');
            return cb(dedErr);
          }
          finishDamage(productName, unitPrice);
        });
      });
      return;
    }

    db.get(
      'SELECT id, name, cost FROM products WHERE CAST(id AS TEXT) = CAST(? AS TEXT)',
      [productId],
      (err, row) => {
        if (err) {
          db.run('ROLLBACK');
          return cb(err);
        }
        if (!row) {
          db.run('ROLLBACK');
          return cb(new Error('المنتج غير موجود'));
        }
        const unitPrice = Number(row.cost) || 0;
        applyEmployeeWarehouseDelta(employeeId, String(row.id), -qty, (dedErr) => {
          if (dedErr) {
            db.run('ROLLBACK');
            return cb(dedErr);
          }
          finishDamage(row.name, unitPrice);
        });
      }
    );
  });
};

const applyLostItemStockDelta = (employeeId, productId, delta, cb) => {
  const pid = String(productId || '');
  const d = Number(delta) || 0;
  if (d === 0) return cb(null);
  if (pid.toLowerCase().startsWith('ext:')) {
    return applyEmployeeWarehouseExtDelta(employeeId, pid, d, cb);
  }
  return applyEmployeeWarehouseDelta(employeeId, pid, d, cb);
};

const applySaleStockDeduction = (employeeId, productId, qty, sellerIsAdmin, cb) => {
  const pid = String(productId || '');
  const q = Math.abs(Number(qty) || 0);
  if (q === 0) return cb(null);
  if (pid.toLowerCase().startsWith('ext:')) {
    return applyEmployeeWarehouseExtDelta(employeeId, pid, -q, cb);
  }
  if (sellerIsAdmin) {
    return applyMainWarehouseProductSaleDelta(pid, q, cb);
  }
  return applyEmployeeWarehouseDelta(employeeId, pid, -q, cb);
};

const restoreSaleStockForItem = (employeeId, productId, qty, useMainWarehouse, cb) => {
  const pid = String(productId || '');
  const q = Math.abs(Number(qty) || 0);
  if (q === 0) return cb(null);
  if (pid.toLowerCase().startsWith('ext:')) {
    return applyEmployeeWarehouseExtDelta(employeeId, pid, q, cb);
  }
  if (useMainWarehouse) {
    return restoreMainWarehouseProductStock(pid, q, cb);
  }
  return restoreEmployeeWarehouseQuantity(employeeId, pid, q, cb);
};

// External inventory (`ext:<external_purchase_id>`) is not a row in `products`, so `applyEmployeeWarehouseDelta` cannot upsert it.
// This helper keeps `employee_warehouses` aligned with sales/returns/completed external purchases.
const applyEmployeeWarehouseExtDelta = (employeeId, extPid, delta, cb) => {
  const d = Number(delta) || 0;
  if (d === 0) return cb(null);
  const pid = String(extPid || '').trim();
  if (!/^ext:/i.test(pid)) return cb(new Error('Invalid external product id'));
  const extId = pid.replace(/^ext:/i, '').trim();
  if (!employeeId || !extId) return cb(new Error('Missing employee or external purchase id'));

  if (d < 0) {
    const decSql = `UPDATE employee_warehouses SET quantity = quantity + ?
      WHERE CAST(employeeId AS TEXT) = CAST(? AS TEXT) AND CAST(productId AS TEXT) = CAST(? AS TEXT)`;
    return db.run(decSql, [d, String(employeeId), pid], function (err) {
      if (err) return cb(err);
      if (this.changes === 0) {
        return cb(
          new Error(
            `لا يوجد رصيد كافٍ في مخزون الموظف لمنتج خارجي (${pid}). أكمل شراء خارجي أو أعد المزامنة.`
          )
        );
      }
      cb(null);
    });
  }

  db.run(
    `UPDATE employee_warehouses SET quantity = quantity + ?
     WHERE CAST(employeeId AS TEXT) = CAST(? AS TEXT) AND CAST(productId AS TEXT) = CAST(? AS TEXT)`,
    [d, String(employeeId), pid],
    function (err) {
      if (err) return cb(err);
      if (this.changes > 0) return cb(null);
      db.get('SELECT priceMin, priceVip, priceMid, priceLow FROM external_purchases WHERE id = ?', [extId], (e2, row) => {
        if (e2) return cb(e2);
        if (!row) return cb(new Error('external purchase not found'));
        db.run(
          'INSERT INTO employee_warehouses (employeeId, productId, quantity, cost, priceVip, priceMid, priceLow) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [
            String(employeeId),
            pid,
            d,
            Number(row.priceMin) || 0,
            Number(row.priceVip) || 0,
            Number(row.priceMid) || 0,
            Number(row.priceLow) || 0,
          ],
          cb
        );
      });
    }
  );
};

// When an external purchase becomes `مكتمل`, set physical employee stock for that lot (baseline).
const seedExternalPurchaseToEmployeeWarehouse = (employeeId, extPid, quantity, cb) => {
  const pid = String(extPid || '').trim();
  const q = Math.max(0, Math.floor(Number(quantity) || 0));
  if (!/^ext:/i.test(pid)) return cb(new Error('Invalid external product id'));
  const extId = pid.replace(/^ext:/i, '').trim();
  db.get('SELECT priceMin, priceVip, priceMid, priceLow FROM external_purchases WHERE id = ?', [extId], (e2, row) => {
    if (e2) return cb(e2);
    if (!row) return cb(new Error('external purchase not found'));
    const cost = Number(row.priceMin) || 0;
    const pv = Number(row.priceVip) || 0;
    const pm = Number(row.priceMid) || 0;
    const pl = Number(row.priceLow) || 0;
    db.run(
      `UPDATE employee_warehouses SET quantity = ?, cost = ?, priceVip = ?, priceMid = ?, priceLow = ?
       WHERE CAST(employeeId AS TEXT) = CAST(? AS TEXT) AND CAST(productId AS TEXT) = CAST(? AS TEXT)`,
      [q, cost, pv, pm, pl, String(employeeId), pid],
      function (err) {
        if (err) return cb(err);
        if (this.changes > 0) return cb(null);
        db.run(
          'INSERT INTO employee_warehouses (employeeId, productId, quantity, cost, priceVip, priceMid, priceLow) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [String(employeeId), pid, q, cost, pv, pm, pl],
          cb
        );
      }
    );
  });
};

const isExtProductId = (productId) => String(productId || '').trim().toLowerCase().startsWith('ext:');

const getEmployeeAvailableQty = (employeeId, productId) => {
  const pid = String(productId || '').trim();
  if (isExtProductId(pid)) {
    return new Promise((resolve, reject) => {
      readEmployeeWarehouseQty(employeeId, pid, (err, qty) => {
        if (err) reject(err);
        else resolve(Number(qty) || 0);
      });
    });
  }
  return getEmployeeProductStock(employeeId, productId);
};

const applyEmployeeStockDelta = (employeeId, productId, delta, cb) => {
  const pid = String(productId || '').trim();
  if (isExtProductId(pid)) {
    return applyEmployeeWarehouseExtDelta(employeeId, pid, delta, cb);
  }
  return applyEmployeeWarehouseDelta(employeeId, pid, delta, cb);
};

const canManageExternalPurchaseScope = (req) =>
  canManageScope(req, 'manage_external_purchase') || authPermissions(req).includes('edit_external_purchase');

const isExternalPurchaseAwaitingApproval = (status) => {
  const st = String(status || '').trim();
  return st === 'معلق' || st === 'قيد التنفيذ';
};

const recomputeEmployeeWarehouses = () => {
  return new Promise((resolve, reject) => {
    db.run('DELETE FROM employee_warehouses', [], (clearErr) => {
      if (clearErr) return reject(clearErr);
      db.all('SELECT id FROM employees', [], (empErr, employees) => {
        if (empErr) return reject(empErr);
        db.all('SELECT * FROM products', [], async (prodErr, products) => {
          if (prodErr) return reject(prodErr);
          try {
            for (const employee of employees) {
              for (const product of products) {
                const stock = await getEmployeeProductStock(employee.id, product.id);
                if (stock > 0) {
                  await new Promise((res, rej) => {
                    upsertEmployeeWarehouseSnapshot(
                      employee.id,
                      product.id,
                      stock,
                      product.cost,
                      product.priceVip,
                      product.priceMid,
                      product.priceLow,
                      (err) => (err ? rej(err) : res())
                    );
                  });
                }
              }
            }
            resolve();
          } catch (e) {
            reject(e);
          }
        });
      });
    });
  });
};

// --- Employee Warehouses ---
// استعلام واحد: كل الصفوف من employee_warehouses مع المنتج والموظف، ثم تجميع في الذاكرة

app.get('/employee-warehouses/debug', (req, res) => {
  db.all('SELECT * FROM employee_warehouses WHERE quantity > 0', [], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ count: (rows || []).length, rows: rows || [] });
  });
});

app.get('/employee-warehouses', (req, res) => {
  let employeeId = req.query.employeeId;
  if (employeeId != null && (typeof employeeId !== 'string' || employeeId === '[object Object]' || employeeId === '')) {
    employeeId = undefined;
  }

  const scopedId = resolveEmployeeListScope(req, 'manage_employee_warehouses');
  if (scopedId && !employeeId) {
    employeeId = scopedId;
  }

  // First get ALL employees so new employees appear even with no products
  const employeesSql = employeeId ? 'SELECT id, name, role FROM employees WHERE id = ?' : 'SELECT id, name, role FROM employees';
  const employeesParams = employeeId ? [employeeId] : [];

  db.all(employeesSql, employeesParams, (err, employees) => {
    if (err) {
      console.error('employee-warehouses employees query error:', err.message);
      return res.status(500).json({ error: err.message });
    }
    const empList = employees || [];

    // IMPORTANT: exclude external lots (productId LIKE 'ext:%') from this pass.
    // They are aggregated in a second pass below from `external_purchases`
    // (with net sold / returned), so including them here would double-count
    // them once as "withdrawn" and once as "external" in the UI.
    const fullSql = `
      SELECT ew.employeeId, ew.productId, ew.quantity,
             COALESCE(p.name, 'منتج #' || ew.productId) as productName,
             p.category, COALESCE(ew.cost, p.cost) as cost, p.image as productImage,
             COALESCE(ew.priceMid, p.priceMid) as priceMid,
             COALESCE(ew.priceVip, p.priceVip) as priceVip,
             COALESCE(ew.priceLow, p.priceLow) as priceLow,
             e.name as employeeName, e.role as employeeRole
      FROM employee_warehouses ew
      LEFT JOIN products p ON CAST(p.id AS TEXT) = CAST(ew.productId AS TEXT)
      LEFT JOIN employees e ON e.id = ew.employeeId
      WHERE ew.quantity > 0
        AND CAST(ew.productId AS TEXT) NOT LIKE 'ext:%'
      ORDER BY ew.employeeId, p.name
    `;

    const sql = employeeId
      ? `
      SELECT ew.employeeId, ew.productId, ew.quantity,
             COALESCE(p.name, 'منتج #' || ew.productId) as productName,
             p.category, COALESCE(ew.cost, p.cost) as cost, p.image as productImage,
             COALESCE(ew.priceMid, p.priceMid) as priceMid,
             COALESCE(ew.priceVip, p.priceVip) as priceVip,
             COALESCE(ew.priceLow, p.priceLow) as priceLow,
             e.name as employeeName, e.role as employeeRole
      FROM employee_warehouses ew
      LEFT JOIN products p ON CAST(p.id AS TEXT) = CAST(ew.productId AS TEXT)
      LEFT JOIN employees e ON e.id = ew.employeeId
      WHERE ew.quantity > 0 AND ew.employeeId = ?
        AND CAST(ew.productId AS TEXT) NOT LIKE 'ext:%'
      ORDER BY p.name
    `
      : fullSql;

    const params = employeeId ? [employeeId] : [];

    db.all(sql, params, (err, rows) => {
      if (err) {
        console.error('employee-warehouses warehouse query error:', err.message);
        return res.status(500).json({ error: err.message });
      }
      const list = rows || [];

      const byEmployee = {};
      empList.forEach((e) => {
        const eid = String(e.id);
        byEmployee[eid] = {
          id: String(eid),
          nameAr: e.name || ('موظف #' + eid),
          nameEn: e.name || ('موظف #' + eid),
          roleAr: e.role || '',
          roleEn: e.role || '',
          products: [],
        };
      });

      list.forEach((r) => {
        const eid = String(r.employeeId);
        if (!byEmployee[eid]) {
          byEmployee[eid] = {
            id: String(eid),
            nameAr: r.employeeName || ('موظف #' + eid),
            nameEn: r.employeeName || ('موظف #' + eid),
            roleAr: r.employeeRole || '',
            roleEn: r.employeeRole || '',
            products: [],
          };
        }
        byEmployee[eid].products.push({
          id: `stock-${eid}-${r.productId}`,
          productId: String(r.productId),
          nameAr: r.productName,
          nameEn: r.productName,
          image: r.productImage || null,
          quantity: r.quantity || 0,
          withdrawDate: '',
          status: 'withdrawn',
          costPrice: Number(r.cost) || 0,
          soldPrice: null,
          priceMid: Number(r.priceMid) || null,
          priceVip: Number(r.priceVip) || null,
          priceLow: Number(r.priceLow) || null,
        });
      });

      // Add sold products from sale_items for each employee
      const empIds = Object.keys(byEmployee);
      const sendResponse = () => {
        const result = Object.values(byEmployee);
        res.json(employeeId && result.length === 0 ? [] : result);
      };
      if (empIds.length === 0) {
        return sendResponse();
      }
      const soldSql = `
        SELECT s.employeeId, si.productId, si.productName, si.quantity, si.price, si.cost, s.createdAt, p.image as productImage
        FROM sale_items si
        JOIN sales s ON s.id = si.saleId
        LEFT JOIN products p ON CAST(p.id AS TEXT) = CAST(si.productId AS TEXT) AND CAST(si.productId AS TEXT) NOT LIKE 'ext:%'
        WHERE s.employeeId IN (${empIds.map(() => '?').join(',')})
          AND COALESCE(s.status, '') NOT IN ('cancelled', 'ملغي', 'suspended', 'pending_approval')
      `;
      db.all(soldSql, empIds, (err2, soldRows) => {
        if (err2) {
          console.error('employee-warehouses sold query error:', err2.message);
          return sendResponse();
        }
        if (soldRows && soldRows.length > 0) {
          soldRows.forEach((sr) => {
            const eid = String(sr.employeeId);
            if (byEmployee[eid]) {
              // External products are represented via `external_purchases` + net sales/returns aggregation below.
              // Including raw `sale_items` rows for `ext:*` duplicates the story and breaks UI totals.
              if (String(sr.productId || '').startsWith('ext:')) return;
              byEmployee[eid].products.push({
                id: `sold-${eid}-${sr.productId}-${sr.createdAt || ''}`,
                productId: String(sr.productId),
                nameAr: sr.productName,
                nameEn: sr.productName,
                image: sr.productImage || null,
                quantity: sr.quantity || 0,
                withdrawDate: (sr.createdAt || '').split('T')[0],
                status: 'sold',
                costPrice: Number(sr.cost) || 0,
                soldPrice: Number(sr.price) || null,
              });
            }
          });
        }
        const suspendedSql = `
          SELECT s.employeeId, s.id as saleId, si.productId, si.productName, si.quantity, si.price, si.cost, s.createdAt,
                 p.image as productImage
          FROM sale_items si
          JOIN sales s ON s.id = si.saleId
          LEFT JOIN products p ON CAST(p.id AS TEXT) = CAST(si.productId AS TEXT) AND CAST(si.productId AS TEXT) NOT LIKE 'ext:%'
          WHERE s.employeeId IN (${empIds.map(() => '?').join(',')})
            AND COALESCE(s.status, '') = 'suspended'
        `;
        db.all(suspendedSql, empIds, (errSuspended, suspendedRows) => {
          if (errSuspended) {
            console.error('employee-warehouses suspended query error:', errSuspended.message);
          }
          (suspendedRows || []).forEach((sr) => {
            const eid = String(sr.employeeId);
            if (!byEmployee[eid]) return;
            if (String(sr.productId || '').startsWith('ext:')) return;
            byEmployee[eid].products.push({
              id: `suspended-${eid}-${sr.productId}-${sr.saleId || ''}`,
              productId: String(sr.productId),
              nameAr: sr.productName,
              nameEn: sr.productName,
              image: sr.productImage || null,
              quantity: sr.quantity || 0,
              withdrawDate: (sr.createdAt || '').split('T')[0],
              status: 'suspended',
              costPrice: Number(sr.cost) || 0,
              soldPrice: Number(sr.price) || null,
              saleId: sr.saleId != null ? String(sr.saleId) : null,
            });
          });
        const extWarehouseSql = `
          SELECT employeeId, productId, quantity, cost, priceVip, priceMid, priceLow
          FROM employee_warehouses
          WHERE quantity > 0
            AND productId LIKE 'ext:%'
            AND employeeId IN (${empIds.map(() => '?').join(',')})
        `;
        db.all(extWarehouseSql, empIds, (err3, extRows) => {
          if (err3) {
            console.error('[employee-warehouses] external warehouse query error:', err3.message);
            return sendResponse();
          }
          if (!extRows || extRows.length === 0) {
            return sendResponse();
          }

          const extPurchaseSql = `
            SELECT id, productName, quantity, date, priceMin, priceVip, priceMid, priceLow, employeeId, invoiceImage
            FROM external_purchases
            WHERE status = 'مكتمل'
              AND employeeId IN (${empIds.map(() => '?').join(',')})
          `;
          db.all(extPurchaseSql, empIds, (err4, extPurchases) => {
            if (err4) {
              console.error('[employee-warehouses] external purchases lookup error:', err4.message);
            }

            const purchasesById = new Map();
            (extPurchases || []).forEach((purchase) => {
              purchasesById.set(String(purchase.id), purchase);
            });

            (extRows || []).forEach((row) => {
              const eid = String(row.employeeId);
              if (!byEmployee[eid]) return;

              const pid = String(row.productId || '').trim();
              if (!pid.startsWith('ext:')) return;

              const purchaseId = pid.replace(/^ext:/i, '').trim();
              const purchase = purchasesById.get(purchaseId);
              const remaining = Math.max(0, Number(row.quantity) || 0);
              const originalQty = Math.max(remaining, Number(purchase?.quantity) || 0);
              const soldQty = Math.max(0, originalQty - remaining);
              const productName = purchase?.productName || `شراء خارجي #${purchaseId}`;
              const dateValue = (purchase?.date || '').split('T')[0];
              const costPrice = Number(purchase?.priceMin ?? row.cost) || 0;

              if (soldQty > 0) {
                byEmployee[eid].products.push({
                  id: `sold-ext-${eid}-${purchaseId}`,
                  productId: pid,
                  nameAr: productName,
                  nameEn: productName,
                  image: purchase?.invoiceImage || null,
                  quantity: soldQty,
                  withdrawDate: dateValue,
                  status: 'sold',
                  costPrice,
                  soldPrice: null,
                });
              }

              byEmployee[eid].products.push({
                id: `stock-ext-${eid}-${purchaseId}`,
                productId: pid,
                nameAr: productName,
                nameEn: productName,
                image: purchase?.invoiceImage || null,
                quantity: remaining,
                withdrawDate: dateValue,
                status: 'external',
                costPrice,
                soldPrice: null,
                priceMid: Number(purchase?.priceMid ?? row.priceMid) || null,
                priceVip: Number(purchase?.priceVip ?? row.priceVip) || null,
                priceLow: Number(purchase?.priceLow ?? row.priceLow) || null,
              });
            });

            sendResponse();
          });
        });
        });
      });
    });
  });
});

// Get full employee record: withdrawals, sales, transfers, returns, current inventory
app.get('/employees/:id/record', (req, res) => {
  const employeeId = req.params.id;

  const sqlWithdrawals = 'SELECT * FROM withdrawals WHERE employeeId = ? ORDER BY date DESC';
  const sqlSales = 'SELECT * FROM sales WHERE employeeId = ? ORDER BY createdAt DESC';
  const sqlTransfersOut = 'SELECT * FROM transfers WHERE fromEmployeeId = ? ORDER BY date DESC';
  const sqlTransfersIn = 'SELECT * FROM transfers WHERE toEmployeeId = ? ORDER BY date DESC';
  const sqlReturns = 'SELECT * FROM returns WHERE employeeId = ? ORDER BY date DESC';
  const sqlWarehouse = 'SELECT ew.*, p.name as productName, p.cost FROM employee_warehouses ew LEFT JOIN products p ON CAST(p.id AS TEXT) = CAST(ew.productId AS TEXT) WHERE ew.employeeId = ? AND ew.quantity > 0';

  const getWithItems = (table, idCol, itemsTable, fkCol) => {
    return new Promise((resolve, reject) => {
      db.all(`SELECT * FROM ${table} WHERE ${idCol} = ?`, [employeeId], (err, rows) => {
        if (err) return reject(err);
        const promises = (rows || []).map(row => {
          return new Promise((res2, rej2) => {
            db.all(`SELECT * FROM ${itemsTable} WHERE ${fkCol} = ?`, [row.id], (e, items) => {
              if (e) rej2(e);
              else res2({ ...row, id: String(row.id), products: items || [] });
            });
          });
        });
        Promise.all(promises).then(resolve).catch(reject);
      });
    });
  };

  const getTransfersWithItems = (sql, params) => {
    return new Promise((resolve, reject) => {
      db.all(sql, params, (err, rows) => {
        if (err) return reject(err);
        const promises = (rows || []).map(row => {
          return new Promise((res2, rej2) => {
            db.all('SELECT * FROM transfer_items WHERE transferId = ?', [row.id], (e, items) => {
              if (e) rej2(e);
              else res2({ ...row, id: String(row.id), products: items || [] });
            });
          });
        });
        Promise.all(promises).then(resolve).catch(reject);
      });
    });
  };

  Promise.all([
    getWithItems('withdrawals', 'employeeId', 'withdrawal_items', 'withdrawalId'),
    getWithItems('sales', 'employeeId', 'sale_items', 'saleId'),
    getTransfersWithItems(sqlTransfersOut, [employeeId]),
    getTransfersWithItems(sqlTransfersIn, [employeeId]),
    getWithItems('returns', 'employeeId', 'return_items', 'returnId'),
    new Promise((resolve, reject) => db.all(sqlWarehouse, [employeeId], (err, rows) => err ? reject(err) : resolve(rows || [])))
  ]).then(([withdrawals, sales, transfersOut, transfersIn, returns, warehouse]) => {
    const currentInventory = warehouse.map(r => ({
      productId: String(r.productId),
      productName: r.productName,
      quantity: r.quantity,
      cost: r.cost,
      totalValue: (r.quantity || 0) * (r.cost || 0)
    }));
    res.json({
      withdrawals: withdrawals.map(w => ({ ...w, id: String(w.id) })),
      sales: sales.map(s => ({ ...s, id: String(s.id) })),
      transfersOut: transfersOut.map(t => ({ ...t, id: String(t.id) })),
      transfersIn: transfersIn.map(t => ({ ...t, id: String(t.id) })),
      returns: returns.map(r => ({ ...r, id: String(r.id) })),
      currentInventory
    });
  }).catch(err => res.status(500).json({ error: err.message }));
});

// Admin: delete employee warehouse data (clears employee_warehouses for this employee)
app.delete('/employees/:id/warehouse-data', (req, res) => {
  const employeeId = req.params.id;
  db.run('DELETE FROM employee_warehouses WHERE employeeId = ?', [employeeId], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ message: 'Deleted', deletedRows: this.changes });
  });
});

// Get employee withdrawn summary (products with quantities)
app.get('/employees/:id/withdrawn-summary', (req, res) => {
  const employeeId = req.params.id;

  // Read available stock directly from employee_warehouses
  const sql = `
    SELECT ew.productId as productId, p.name as productName, ew.quantity as available
    FROM employee_warehouses ew
    JOIN products p ON CAST(p.id AS TEXT) = CAST(ew.productId AS TEXT)
    WHERE ew.employeeId = ? AND ew.quantity > 0
    ORDER BY p.name ASC
  `;
  db.all(sql, [employeeId], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json((rows || []).map((r) => ({
      productId: String(r.productId),
      productName: r.productName,
      available: r.available || 0
    })));
  });
});

// Get products available for sale for an employee (stock > 0) — includes external purchase lots (ext:*)
app.get('/employees/:id/available-products', (req, res) => {
  const employeeId = req.params.id;

  const regularSql = `
    SELECT
      p.*,
      ew.quantity as availableStock,
      COALESCE(ew.cost, p.cost) as warehouseCost
    FROM employee_warehouses ew
    JOIN products p ON CAST(p.id AS ${SQL_CAST_TEXT}) = CAST(ew.productId AS ${SQL_CAST_TEXT})
    WHERE CAST(ew.employeeId AS ${SQL_CAST_TEXT}) = CAST(? AS ${SQL_CAST_TEXT})
      AND COALESCE(ew.quantity, 0) > 0
    ORDER BY p.name ASC
  `;

  db.all(regularSql, [employeeId], (err, products) => {
    if (err) return res.status(400).json({ error: err.message });

    const regular = (products || []).map((product) => ({
      ...product,
      id: String(product.id),
      availableStock: Number(product.availableStock) || 0,
      cost: Number(product.warehouseCost ?? product.cost) || 0,
    }));

    const extSql = `
      SELECT ew.productId, ew.quantity, ew.cost, ew.priceMid
      FROM employee_warehouses ew
      WHERE CAST(ew.employeeId AS ${SQL_CAST_TEXT}) = CAST(? AS ${SQL_CAST_TEXT})
        AND CAST(ew.productId AS ${SQL_CAST_TEXT}) LIKE 'ext:%'
        AND COALESCE(ew.quantity, 0) > 0
    `;
    db.all(extSql, [employeeId], (extErr, extRows) => {
      if (extErr) return res.status(400).json({ error: extErr.message });
      if (!extRows || extRows.length === 0) return res.json(regular);

      const purchaseIds = extRows.map((r) => String(r.productId || '').replace(/^ext:/i, '').trim()).filter(Boolean);
      if (purchaseIds.length === 0) return res.json(regular);

      const placeholders = purchaseIds.map(() => '?').join(',');
      db.all(
        `SELECT id, productName, priceMin, priceMid FROM external_purchases WHERE id IN (${placeholders})`,
        purchaseIds,
        (pErr, purchases) => {
          if (pErr) return res.status(400).json({ error: pErr.message });
          const byId = new Map((purchases || []).map((p) => [String(p.id), p]));
          const extProducts = extRows.map((row) => {
            const pid = String(row.productId || '').trim();
            const purchaseId = pid.replace(/^ext:/i, '').trim();
            const purchase = byId.get(purchaseId);
            const name = purchase?.productName || `شراء خارجي #${purchaseId}`;
            return {
              id: pid,
              name,
              cost: Number(row.cost ?? purchase?.priceMin) || 0,
              price: Number(row.priceMid ?? purchase?.priceMid) || 0,
              availableStock: Number(row.quantity) || 0,
              isExternal: true,
            };
          });
          res.json([...regular, ...extProducts].sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar')));
        }
      );
    });
  });
});

app.get('/transfers', (req, res) => {
  const canAll = canManageScope(req, 'manage_transfers');
  const listAll = canAll && (req.query.listAll === '1' || req.query.listAll === 'true');
  let employeeId;
  if (listAll) {
    employeeId = null;
  } else if (canAll && req.query.employeeId != null && String(req.query.employeeId).trim() !== '') {
    employeeId = String(req.query.employeeId).trim();
  } else {
    employeeId = String(req.auth?.id || '').trim();
  }

  let sql;
  let params = [];

  if (listAll) {
    sql = 'SELECT * FROM transfers ORDER BY date DESC, id DESC';
  } else if (employeeId) {
    sql = 'SELECT * FROM transfers WHERE fromEmployeeId = ? OR toEmployeeId = ? ORDER BY date DESC, id DESC';
    params = [employeeId, employeeId];
  } else {
    return res.json([]);
  }

  db.all(sql, params, (err, transfers) => {
    if (err) return res.status(400).json({ error: err.message });

    const transferIds = (transfers || []).map((transfer) => transfer.id);
    selectRowsByIds('SELECT * FROM transfer_items WHERE transferId IN', transferIds, '', (itemsErr, items) => {
      if (itemsErr) return res.status(500).json({ error: itemsErr.message });
      const itemsByTransfer = groupRowsByColumn(items, 'transferid');
      res.json((transfers || []).map((transfer) => {
        const key = String(transfer.id);
        return {
          ...transfer,
          id: key,
          products: itemsByTransfer.get(key) || []
        };
      }));
    });
  });
});

app.post('/transfers', async (req, res) => {
  const { fromEmployeeId, fromEmployeeName, toEmployeeId, toEmployeeName, products, date, status } = req.body;

  if (
    fromEmployeeId != null &&
    toEmployeeId != null &&
    String(fromEmployeeId).trim() !== '' &&
    String(toEmployeeId).trim() !== '' &&
    String(fromEmployeeId).trim() === String(toEmployeeId).trim()
  ) {
    return res.status(400).json({ error: 'لا يمكن التحويل إلى نفس الموظف' });
  }
  
  if (products && products.length > 0) {
    try {
      for (const p of products) {
        // If status is 'مكتمل' or even for 'طلب', we should check if they HAVE the stock.
        // Even for a request, it makes sense to validate availability.
        const currentStock = await getEmployeeAvailableQty(fromEmployeeId, p.productId);
        if (currentStock < p.quantity) {
           return res.status(400).json({ error: `Insufficient stock for ${p.name || 'Product'}. Available: ${currentStock}, Requested: ${p.quantity}` });
        }
      }
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  const sql = `INSERT INTO transfers (fromEmployeeId, fromEmployeeName, toEmployeeId, toEmployeeName, date, status) 
               VALUES (?, ?, ?, ?, ?, ?)`;
  
  db.run(sql, [fromEmployeeId, fromEmployeeName, toEmployeeId, toEmployeeName, date || new Date().toISOString(), status || 'طلب'], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    
    const transferId = this.lastID;
    
    if (products && products.length > 0) {
      const placeholders = products.map(() => '(?, ?, ?, ?, ?)').join(', ');
      const values = [];
      products.forEach(p => {
        values.push(transferId, p.productId, p.name, p.quantity, p.availableStock);
      });
      
      const itemSql = `INSERT INTO transfer_items (transferId, productId, name, quantity, availableStock) VALUES ${placeholders}`;
      db.run(itemSql, values, function(err) {
        if (err) return res.status(400).json({ error: err.message });
        res.json({ id: String(transferId), ...req.body });
      });
    } else {
      res.json({ id: String(transferId), ...req.body });
    }
  });
});

app.patch('/transfers/:id/status', (req, res) => {
  const { status, employeeId: requesterEmployeeId } = req.body;
  
  if (status === 'مكتمل' || status === 'مرفوض') {
    db.get('SELECT * FROM transfers WHERE id = ?', [req.params.id], (err, transfer) => {
      if (err) return res.status(400).json({ error: err.message });
      if (!transfer) return res.status(404).json({ error: 'Transfer not found' });
      if (transfer.status === 'مكتمل') {
        return res.json({ id: req.params.id, status: 'مكتمل' });
      }
      // Only the recipient can accept or reject the transfer
      if (!requesterEmployeeId || String(transfer.toEmployeeId) !== String(requesterEmployeeId)) {
        return res.status(403).json({ error: 'Only the recipient can accept or reject this transfer' });
      }
      
      if (status === 'مرفوض') {
        const sql = 'UPDATE transfers SET status = ? WHERE id = ?';
        db.run(sql, [status, req.params.id], function(err2) {
          if (err2) return res.status(400).json({ error: err2.message });
          res.json({ id: req.params.id, status });
        });
        return;
      }
      
      db.all('SELECT * FROM transfer_items WHERE transferId = ?', [req.params.id], async (err, items) => {
        if (err) return res.status(400).json({ error: err.message });
        
        try {
          for (const item of items) {
             const currentStock = await getEmployeeAvailableQty(transfer.fromEmployeeId, item.productId);
             if (currentStock < item.quantity) {
                 return res.status(400).json({ error: `Cannot complete transfer. Insufficient stock for ${item.name}. Available: ${currentStock}` });
             }
          }
          
          db.serialize(() => {
            db.run('BEGIN TRANSACTION');

            const sql = 'UPDATE transfers SET status = ? WHERE id = ?';
            db.run(sql, [status, req.params.id], function(err2) {
              if (err2) {
                db.run('ROLLBACK');
                return res.status(400).json({ error: err2.message });
              }

              if (!items || items.length === 0) {
                db.run('COMMIT');
                return res.json({ id: req.params.id, status });
              }

              let completed = 0;
              let hasError = false;
              const totalOps = items.length * 2;

              const done = (err3) => {
                if (hasError) return;
                if (err3) {
                  hasError = true;
                  db.run('ROLLBACK');
                  return res.status(400).json({ error: err3.message });
                }
                completed++;
                if (completed === totalOps) {
                  db.run('COMMIT');
                  res.json({ id: req.params.id, status });
                }
              };

              items.forEach((item) => {
                applyEmployeeStockDelta(transfer.fromEmployeeId, item.productId, -Math.abs(item.quantity || 0), done);
                applyEmployeeStockDelta(transfer.toEmployeeId, item.productId, Math.abs(item.quantity || 0), done);
              });
            });
          });
        } catch (e) {
          res.status(500).json({ error: e.message });
        }
      });
    });
  } else {
    const sql = 'UPDATE transfers SET status = ? WHERE id = ?';
    db.run(sql, [status, req.params.id], function(err) {
      if (err) return res.status(400).json({ error: err.message });
      res.json({ id: req.params.id, status });
    });
  }
});

app.delete('/transfers/:id', (req, res) => {
  const transferId = req.params.id;
  db.get('SELECT * FROM transfers WHERE id = ?', [transferId], (err, transfer) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!transfer) return res.status(404).json({ error: 'Transfer not found' });

    db.all('SELECT * FROM transfer_items WHERE transferId = ?', [transferId], (err2, items) => {
      if (err2) return res.status(400).json({ error: err2.message });

      db.serialize(() => {
        db.run('BEGIN TRANSACTION');

        const finishDelete = () => {
          db.run('DELETE FROM transfer_items WHERE transferId = ?', [transferId], (e3) => {
            if (e3) {
              db.run('ROLLBACK');
              return res.status(400).json({ error: e3.message });
            }
            db.run('DELETE FROM transfers WHERE id = ?', [transferId], function(e4) {
              if (e4) {
                db.run('ROLLBACK');
                return res.status(400).json({ error: e4.message });
              }
              db.run('COMMIT');
              res.json({ message: 'Deleted' });
            });
          });
        };

        // If it was completed, reverse its effect on employee_warehouses before deleting.
        if (String(transfer.status) !== 'مكتمل' || !items || items.length === 0) {
          return finishDelete();
        }

        let pending = items.length * 2;
        let failed = false;
        const done = (e) => {
          if (failed) return;
          if (e) {
            failed = true;
            db.run('ROLLBACK');
            return res.status(400).json({ error: e.message || String(e) });
          }
          pending--;
          if (pending === 0) finishDelete();
        };

        items.forEach((item) => {
          const qty = Math.abs(Number(item.quantity) || 0);
          applyEmployeeWarehouseDelta(transfer.fromEmployeeId, item.productId, qty, done);
          applyEmployeeWarehouseDelta(transfer.toEmployeeId, item.productId, -qty, done);
        });
      });
    });
  });
});

// --- Withdrawals ---

app.get('/withdrawals', (req, res) => {
  const scopedId = resolveEmployeeListScope(req, 'manage_withdrawals');
  const scope = sqlEmployeeMatch('employeeId', scopedId);
  const sql = `SELECT * FROM withdrawals${scope.sql} ORDER BY COALESCE(createdAt, date) DESC, id DESC`;
  const params = scope.params;
  
  db.all(sql, params, (err, withdrawals) => {
    if (err) return res.status(400).json({ error: err.message });

    const withdrawalRows = withdrawals || [];
    const withdrawalIds = withdrawalRows.map((withdrawal) => withdrawal.id);
    selectRowsByIds('SELECT * FROM withdrawal_items WHERE withdrawalId IN', withdrawalIds, '', (itemsErr, allItems) => {
      if (itemsErr) return res.status(500).json({ error: itemsErr.message });
      const itemsByWithdrawal = groupRowsByColumn(allItems, 'withdrawalid');

      const promises = withdrawalRows.map(withdrawal => {
        return new Promise((resolve, reject) => {
          const key = String(withdrawal.id);
          const items = itemsByWithdrawal.get(key) || [];
          const withdrawalDate = (withdrawal.date || '').substring(0, 10);
          const empId = withdrawal.employeeId;
          if (!empId || items.length === 0) {
            return resolve({
              ...withdrawal,
              id: key,
              products: items,
              soldQuantity: 0,
              withdrawnQuantity: items.reduce((s, i) => s + (i.quantity || 0), 0),
              employeeSoldTotal: 0,
              soldPercentage: 0
            });
          }
          const cutoff = withdrawal.createdAt || (withdrawalDate + 'T00:00:00.000Z');
          const sqlSales = `SELECT si.productId, SUM(si.quantity) as soldQty, SUM(si.price * si.quantity) as revenue 
            FROM sale_items si 
            JOIN sales s ON si.saleId = s.id 
            WHERE TRIM(COALESCE(CAST(s.employeeId AS ${SQL_CAST_TEXT}), '')) = ?
              AND s.createdAt > ?
              AND (s.status IS NULL OR s.status = '' OR (s.status != 'cancelled' AND s.status != 'ملغي'))
            GROUP BY si.productId`;
          db.all(sqlSales, [String(empId).trim(), cutoff], (err2, soldRows) => {
            if (err2) return reject(err2);
            const soldMap = {};
            (soldRows || []).forEach(r => {
              soldMap[String(r.productId)] = { soldQty: r.soldQty || 0, revenue: r.revenue || 0 };
            });
            let soldQuantity = 0;
            let employeeSoldTotal = 0;
            let totalWithdrawnQuantity = 0;
            items.forEach(item => {
              const wid = String(item.productId);
              const withdrawn = item.quantity || 0;
              totalWithdrawnQuantity += withdrawn;
              const sold = soldMap[wid];
              const soldQty = sold ? sold.soldQty : 0;
              const revenue = sold ? sold.revenue : 0;
              const attributedQty = Math.min(withdrawn, soldQty);
              soldQuantity += attributedQty;
              if (soldQty > 0 && revenue > 0) {
                employeeSoldTotal += (attributedQty / soldQty) * revenue;
              }
            });
            const soldPercentage = totalWithdrawnQuantity > 0
              ? Math.min(100, Math.round((soldQuantity / totalWithdrawnQuantity) * 100))
              : 0;
            resolve({
              ...withdrawal,
              id: key,
              products: items,
              soldQuantity,
              withdrawnQuantity: totalWithdrawnQuantity,
              employeeSoldTotal: Math.round(employeeSoldTotal * 100) / 100,
              soldPercentage
            });
          });
        });
      });

      Promise.all(promises)
        .then(results => res.json(results))
        .catch(err => res.status(500).json({ error: err.message }));
    });
  });
});

app.post('/withdrawals', (req, res) => {
  const { employeeId, employeeName, employeeRole, products, date, status, totalValue, soldValue } = req.body;
  
  db.serialize(() => {
    db.run('BEGIN TRANSACTION');

    const nowIso = new Date().toISOString();
    const dateVal = date || nowIso;
    const sql = `INSERT INTO withdrawals (employeeId, employeeName, employeeRole, date, status, totalValue, soldValue, createdAt) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
    
    db.run(sql, [employeeId, employeeName, employeeRole, dateVal, status || 'مسحوب', totalValue, soldValue, nowIso], function(err) {
      if (err) {
        db.run('ROLLBACK');
        return res.status(400).json({ error: err.message });
      }
      
      const withdrawalId = this.lastID;
      
      if (products && products.length > 0) {
        const placeholders = products.map(() => '(?, ?, ?, ?, ?, ?)').join(', ');
        const values = [];
        
        products.forEach(p => {
          values.push(withdrawalId, p.productId, p.name, p.quantity, p.price, p.minSellPrice);
        });
        
        const itemSql = `INSERT INTO withdrawal_items (withdrawalId, productId, name, quantity, price, minSellPrice) VALUES ${placeholders}`;
        db.run(itemSql, values, function(err) {
          if (err) {
            db.run('ROLLBACK');
            return res.status(400).json({ error: err.message });
          }

          // Update stock levels (main warehouse) + employee_warehouses.quantity
          let completed = 0;
          let hasError = false;
          const totalOps = products.length * 2;

          const done = (err2) => {
            if (hasError) return;
            if (err2) {
              hasError = true;
              db.run('ROLLBACK');
              return res.status(400).json({ error: err2.message });
            }
            completed++;
            if (completed === totalOps) {
              db.run('COMMIT');
              insertNotification(db, 'system', 'سحب جديد', 'New Withdrawal', `سحب #${withdrawalId} - ${employeeName}`, `Withdrawal #${withdrawalId} - ${employeeName}`, 'medium', String(withdrawalId), null);
              res.json({ id: String(withdrawalId), ...req.body });
            }
          };

          products.forEach((p) => {
            db.run('UPDATE products SET stock = stock - ? WHERE id = ?', [p.quantity, p.productId], done);
            applyEmployeeWarehouseDelta(employeeId, p.productId, Math.abs(p.quantity || 0), done);
          });
        });
      } else {
        db.run('COMMIT');
        insertNotification(db, 'system', 'سحب جديد', 'New Withdrawal', `سحب #${withdrawalId} - ${employeeName}`, `Withdrawal #${withdrawalId} - ${employeeName}`, 'medium', String(withdrawalId), null);
        res.json({ id: String(withdrawalId), ...req.body });
      }
    });
  });
});

app.delete('/withdrawals/:id', (req, res) => {
  db.serialize(() => {
    db.run('BEGIN TRANSACTION');

    db.get('SELECT employeeId FROM withdrawals WHERE id = ?', [req.params.id], (err, withdrawal) => {
      if (err || !withdrawal) {
        db.run('ROLLBACK');
        return res.status(400).json({ error: err ? err.message : 'Withdrawal not found' });
      }
      const empId = withdrawal.employeeId;

      db.all('SELECT productId, quantity FROM withdrawal_items WHERE withdrawalId = ?', [req.params.id], (err, items) => {
        if (err) {
          db.run('ROLLBACK');
          return res.status(400).json({ error: err.message });
        }

        const proceedToDelete = () => {
          db.run('DELETE FROM withdrawal_items WHERE withdrawalId = ?', [req.params.id], (err) => {
            if (err) {
              db.run('ROLLBACK');
              return res.status(400).json({ error: err.message });
            }
            db.run('DELETE FROM withdrawals WHERE id = ?', [req.params.id], (err) => {
              if (err) {
                db.run('ROLLBACK');
                return res.status(400).json({ error: err.message });
              }
              db.run('COMMIT');
              res.json({ message: 'Deleted' });
            });
          });
        };

        if (items && items.length > 0) {
          let completed = 0;
          let hasError = false;
          const totalOps = items.length * 2;
          const done = (opErr) => {
            if (hasError) return;
            if (opErr) {
              hasError = true;
              db.run('ROLLBACK');
              return res.status(400).json({ error: opErr.message });
            }
            completed++;
            if (completed === totalOps) proceedToDelete();
          };
          items.forEach((item) => {
            db.run('UPDATE products SET stock = stock + ? WHERE id = ?', [item.quantity, item.productId], (err) => done(err));
            applyEmployeeWarehouseDelta(empId, item.productId, -Math.abs(item.quantity || 0), (err) => done(err));
          });
        } else {
          proceedToDelete();
        }
      });
    });
  });
});

app.put('/withdrawals/:id', (req, res) => {
  const { employeeId, employeeName, employeeRole, products, date, status, totalValue, soldValue } = req.body;
  
  const updateSql = `UPDATE withdrawals SET 
    employeeId = COALESCE(?, employeeId), 
    employeeName = COALESCE(?, employeeName), 
    employeeRole = COALESCE(?, employeeRole), 
    date = COALESCE(?, date), 
    status = COALESCE(?, status),
    totalValue = COALESCE(?, totalValue),
    soldValue = COALESCE(?, soldValue)
    WHERE id = ?`;

  db.serialize(() => {
    db.run('BEGIN TRANSACTION');

    db.run(updateSql, [employeeId, employeeName, employeeRole, date, status, totalValue, soldValue, req.params.id], function(err) {
      if (err) {
        db.run('ROLLBACK');
        return res.status(400).json({ error: err.message });
      }

      if (products) {
        // Get OLD items to restore stock
        db.all('SELECT productId, quantity FROM withdrawal_items WHERE withdrawalId = ?', [req.params.id], (err, oldItems) => {
           if (err) {
              db.run('ROLLBACK');
              return res.status(400).json({ error: err.message });
           }

           const proceedToUpdateItems = () => {
               db.run('DELETE FROM withdrawal_items WHERE withdrawalId = ?', [req.params.id], (err) => {
                  if (err) {
                     db.run('ROLLBACK');
                     return res.status(400).json({ error: err.message });
                  }

                  if (products.length > 0) {
                     const placeholders = products.map(() => '(?, ?, ?, ?, ?, ?)').join(', ');
                     const values = [];
                     products.forEach(p => {
                       values.push(req.params.id, p.productId, p.name, p.quantity, p.price, p.minSellPrice);
                     });
                     
                     const itemSql = `INSERT INTO withdrawal_items (withdrawalId, productId, name, quantity, price, minSellPrice) VALUES ${placeholders}`;
                     db.run(itemSql, values, function(err) {
                       if (err) {
                         db.run('ROLLBACK');
                         return res.status(400).json({ error: err.message });
                       }
                       
                       // Deduct NEW stock
                       let completed = 0;
                       let hasError = false;
                       products.forEach(p => {
                          if (hasError) return;
                          db.run('UPDATE products SET stock = stock - ? WHERE id = ?', [p.quantity, p.productId], (err) => {
                             if (hasError) return;
                             if (err) {
                                hasError = true;
                                db.run('ROLLBACK');
                                return res.status(400).json({ error: err.message });
                             }
                             completed++;
                             if (completed === products.length) {
                                db.run('COMMIT');
                                res.json({ id: req.params.id, ...req.body });
                             }
                          });
                       });
                     });
                  } else {
                     db.run('COMMIT');
                     res.json({ id: req.params.id, ...req.body });
                  }
               });
           };

           if (oldItems && oldItems.length > 0) {
              let restored = 0;
              let restoreError = false;
              oldItems.forEach(item => {
                 if (restoreError) return;
                 db.run('UPDATE products SET stock = stock + ? WHERE id = ?', [item.quantity, item.productId], (err) => {
                    if (restoreError) return;
                    if (err) {
                       restoreError = true;
                       db.run('ROLLBACK');
                       return res.status(400).json({ error: err.message });
                    }
                    restored++;
                    if (restored === oldItems.length) proceedToUpdateItems();
                 });
              });
           } else {
              proceedToUpdateItems();
           }
        });
      } else {
        db.run('COMMIT');
        res.json({ id: req.params.id, ...req.body });
      }
    });
  });
});

// --- Damage warehouse & stock movements ---

/**
 * عزل بيانات مستودع الإتلاف: الموظف العادي يرى فقط سجلاته
 * (إتلاف من مستودعه، أو استبدال على فواتيره، أو إتلاف مرتجعاته).
 * المدير ومن يملك manage_damage_warehouse يرى كل السجلات.
 * تُعيد جملة شرطية تُضاف إلى WHERE مع معاملاتها (أو فارغة للمدير).
 */
function damageRecordsEmployeeScope(req) {
  if (canViewAllEmployeeData(req)) return { sql: '', params: [] };
  const empId = String(req.auth?.id || '').trim();
  if (!empId) return { sql: ' AND 1=0', params: [] };
  const sql =
    ` AND (` +
    `(damage_records.sourceType = ? AND CAST(damage_records.sourceId AS TEXT) = CAST(? AS TEXT))` +
    ` OR (damage_records.sourceType = ? AND CAST(damage_records.sourceId AS TEXT) IN (SELECT CAST(id AS TEXT) FROM sales WHERE CAST(employeeId AS TEXT) = CAST(? AS TEXT)))` +
    ` OR (damage_records.sourceType = ? AND CAST(damage_records.sourceId AS TEXT) IN (SELECT CAST(id AS TEXT) FROM returns WHERE CAST(employeeId AS TEXT) = CAST(? AS TEXT)))` +
    `)`;
  const params = [
    DAMAGE_SOURCE_EMPLOYEE, empId,
    DAMAGE_SOURCE_SALE, empId,
    DAMAGE_SOURCE_RETURN, empId,
  ];
  return { sql, params };
}

app.get('/damage-records', (req, res) => {
  const { date, dateFrom, dateTo, productId, employeeId, sourceType } = req.query;
  let sql = 'SELECT * FROM damage_records WHERE 1=1';
  const params = [];
  if (productId) {
    sql += ' AND CAST(productId AS TEXT) = CAST(? AS TEXT)';
    params.push(String(productId));
  }
  if (employeeId) {
    sql += ' AND sourceType = ? AND CAST(sourceId AS TEXT) = CAST(? AS TEXT)';
    params.push(DAMAGE_SOURCE_EMPLOYEE, String(employeeId));
  }
  if (sourceType) {
    sql += ' AND sourceType = ?';
    params.push(String(sourceType));
  }
  const damageScope = damageRecordsEmployeeScope(req);
  sql += damageScope.sql;
  params.push(...damageScope.params);
  if (date) {
    sql += ' AND createdAt LIKE ?';
    params.push(`${String(date).slice(0, 10)}%`);
  } else {
    if (dateFrom) {
      sql += ' AND createdAt >= ?';
      params.push(`${String(dateFrom).slice(0, 10)}T00:00:00.000Z`);
    }
    if (dateTo) {
      sql += ' AND createdAt <= ?';
      params.push(`${String(dateTo).slice(0, 10)}T23:59:59.999Z`);
    }
  }
  sql += ' ORDER BY createdAt DESC, id DESC';
  db.all(sql, params, (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(
      (rows || []).map((r) => ({
        ...r,
        id: String(r.id),
        productId: String(r.productId),
        quantity: Number(r.quantity) || 0,
        unitPrice: Number(r.unitPrice) || 0,
        total: Number(r.total) || 0,
      }))
    );
  });
});

// GET /damage-records/export — تصدير Excel لمستودع الإتلاف
app.get('/damage-records/export', (req, res) => {
  const damageScope = damageRecordsEmployeeScope(req);
  const sql = `SELECT * FROM damage_records WHERE 1=1${damageScope.sql} ORDER BY createdAt DESC, id DESC`;
  db.all(sql, damageScope.params, async (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });

    try {
      const ExcelJS = require('exceljs');
      const data = (rows || []).map((r) => ({
        'Item ID': String(r.productId || ''),
        'Item Name': r.productName || '',
        'Quantity Destroyed': Number(r.quantity) || 0,
        'Reason for Disposal': r.reason || '',
        'Date of Disposal': r.createdAt || '',
        'Responsible Employee': r.createdBy || '',
      }));

      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Damage Records');
      const headers = Object.keys(data[0] || {
        'Item ID': '',
        'Item Name': '',
        'Quantity Destroyed': '',
        'Reason for Disposal': '',
        'Date of Disposal': '',
        'Responsible Employee': '',
      });
      worksheet.addRow(headers);
      worksheet.addRows(data.map((row) => headers.map((header) => row[header])));
      [12, 30, 18, 25, 22, 22].forEach((width, index) => {
        worksheet.getColumn(index + 1).width = width;
      });
      worksheet.getRow(1).font = { bold: true };
      const buf = await workbook.xlsx.writeBuffer();

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="damage-records-${Date.now()}.xlsx"`);
      res.send(buf);
    } catch (xerr) {
      res.status(500).json({ error: 'Excel generation failed: ' + (xerr.message || String(xerr)) });
    }
  });
});

app.post('/damage-records', (req, res) => {
  const { productId, quantity, reason, notes, createdBy } = req.body || {};
  damageProductFromMainStock({ productId, quantity, reason, notes, createdBy }, (err, result) => {
    if (err) return res.status(400).json({ error: err.message });
    res.status(201).json(result);
  });
});

// POST /damage-records/manual — إضافة تالف يدوي (نقطة دخول مخصصة لواجهة مستودع الإتلاف)
app.post('/damage-records/manual', (req, res) => {
  const { productId, quantity, reason, notes } = req.body || {};
  damageProductFromMainStock({ productId, quantity, reason, notes }, (err, result) => {
    if (err) return res.status(400).json({ error: err.message });
    res.status(201).json(result);
  });
});

// POST /damage-records/employee — إتلاف من مستودع الموظف
app.post('/damage-records/employee', (req, res) => {
  const { employeeId, employeeName, productId, quantity, reason, notes, createdBy } = req.body || {};
  damageProductFromEmployeeStock(
    { employeeId, employeeName, productId, quantity, reason, notes, createdBy },
    (err, result) => {
      if (err) return res.status(400).json({ error: err.message });
      res.status(201).json(result);
    }
  );
});

app.get('/stock-movements', (req, res) => {
  const { productId, movementType, date } = req.query;
  let sql = 'SELECT * FROM stock_movements WHERE 1=1';
  const params = [];
  if (productId) {
    sql += ' AND CAST(productId AS TEXT) = CAST(? AS TEXT)';
    params.push(String(productId));
  }
  if (movementType) {
    sql += ' AND movementType = ?';
    params.push(String(movementType));
  }
  if (date) {
    sql += ' AND createdAt LIKE ?';
    params.push(`${String(date).slice(0, 10)}%`);
  }
  sql += ' ORDER BY createdAt DESC, id DESC LIMIT 500';
  db.all(sql, params, (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json((rows || []).map((r) => ({ ...r, id: String(r.id), productId: String(r.productId) })));
  });
});

// --- Returns ---

app.get('/returns', (req, res) => {
  const scopedId = resolveEmployeeListScope(req, 'manage_returns');
  const scope = sqlEmployeeMatch('employeeId', scopedId);
  const sql = `SELECT * FROM returns${scope.sql} ORDER BY date DESC, id DESC`;
  const params = scope.params;
  
  db.all(sql, params, (err, returns) => {
    if (err) return res.status(400).json({ error: err.message });
    
    const promises = returns.map(ret => {
      return new Promise((resolve, reject) => {
        const query = `
          SELECT ri.*, 
                 (${SQL_RETURN_LINE_PRICE}) as price,
                 (${SQL_RETURN_LINE_COST}) as cost
          FROM return_items ri
          JOIN returns r ON r.id = ri.returnId
          LEFT JOIN products p ON (CAST(ri.productId AS TEXT) NOT LIKE 'ext:%') AND CAST(p.id AS TEXT) = CAST(ri.productId AS TEXT)
          LEFT JOIN external_purchases ep ON CAST(ri.productId AS TEXT) LIKE 'ext:%' AND CAST(ep.id AS TEXT) = TRIM(REPLACE(CAST(ri.productId AS TEXT), 'ext:', ''))
          WHERE ri.returnId = ?
        `;
        db.all(query, [ret.id], (err, items) => {
          if (err) reject(err);
          resolve({
            ...ret,
            id: String(ret.id),
            products: items
          });
        });
      });
    });

    Promise.all(promises)
      .then(results => res.json(results))
      .catch(err => res.status(500).json({ error: err.message }));
  });
});

app.post('/returns', (req, res) => {
  const { returnType, reason, customerId, customerName, date, status, adminAction, products } = req.body;
  const actor = actorEmployeeFields(req, 'manage_returns');
  const sql = `INSERT INTO returns (returnType, reason, employeeId, employeeName, customerId, customerName, date, status, adminAction) 
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  
  db.run(sql, [returnType, reason, actor.employeeId, actor.employeeName, customerId, customerName, date || new Date().toISOString(), status || 'معلق', adminAction], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    
    const returnId = this.lastID;
    
    if (products && products.length > 0) {
      const placeholders = products.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
      const values = [];
      products.forEach(p => {
        values.push(returnId, p.productId, p.productName, p.quantity, p.availableStock, p.invoiceId, p.saleDate, p.soldQuantity);
      });
      
      const itemSql = `INSERT INTO return_items (returnId, productId, productName, quantity, availableStock, invoiceId, saleDate, soldQuantity) VALUES ${placeholders}`;
      db.run(itemSql, values, function(err) {
        if (err) return res.status(400).json({ error: err.message });
        insertNotification(db, 'system', 'إرجاع جديد', 'New Return', `إرجاع #${returnId} - ${actor.employeeName}`, `Return #${returnId} - ${actor.employeeName}`, 'medium', String(returnId), null);
        res.json({ id: String(returnId), ...req.body });
      });
    } else {
      insertNotification(db, 'system', 'إرجاع جديد', 'New Return', `إرجاع #${returnId} - ${actor.employeeName}`, `Return #${returnId} - ${actor.employeeName}`, 'medium', String(returnId), null);
      res.json({ id: String(returnId), ...req.body });
    }
  });
});

app.patch('/returns/:id/status', (req, res) => {
  const { status, adminAction } = req.body;
  const returnId = req.params.id;
  const effectiveAdminAction = adminAction === 'employee_warehouse_only' ? 'warehouse' : adminAction;

  // إرجاع مستودعي: عند الموافقة نضيف للمستودع الرئيسي ونخصم من مستودع الموظف
  const isWarehouseReturn = (status === 'مقبول' && effectiveAdminAction === 'warehouse');
  const isDiscardReturn = ((status === 'مقبول – تم الإخراج' || status === 'مقبول') && effectiveAdminAction === 'discard');
  const isDamageWarehouseReturn =
    (status === 'مقبول – تم الإخراج' || status === 'مقبول') && effectiveAdminAction === 'damage_warehouse';
  const isExchangeDamage =
    (status === 'مقبول – تم الإخراج' || status === 'مقبول') && effectiveAdminAction === 'exchange_damage';
  const isEmployeeWarehouseOnly = false;
  const needsStockOrEmployeeUpdate = isWarehouseReturn || isDiscardReturn || isDamageWarehouseReturn || isExchangeDamage;

  db.get('SELECT * FROM returns WHERE id = ?', [returnId], (err, ret) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!ret) return res.status(404).json({ error: 'Return not found' });

    // منع المعالجة المزدوجة: فقط إذا كان الطلب معلقاً
    if (ret.status !== 'معلق' && needsStockOrEmployeeUpdate) {
      return res.json({ id: returnId, status: ret.status, adminAction: ret.adminAction });
    }

    // معالجة إرجاع مستودعي ومرتجع عميل: كليهما يضاف للمستودع الرئيسي (products) ما عدا employee_warehouse_only
    if (needsStockOrEmployeeUpdate && (ret.returnType === 'مستودعي' || ret.returnType === 'عميل')) {
      db.all('SELECT * FROM return_items WHERE returnId = ?', [returnId], (err, items) => {
        if (err) return res.status(400).json({ error: err.message });

        const beginWork = (workingRet) => {
          const retRow = workingRet || ret;
        db.serialize(() => {
          db.run('BEGIN TRANSACTION');

          // تحديث الحالة فقط إذا كانت معلقة (منع التكرار عند النقر المزدوج)
          const updateSql = 'UPDATE returns SET status = ?, adminAction = ? WHERE id = ? AND status = ?';
          db.run(updateSql, [status, effectiveAdminAction, returnId, 'معلق'], function(err) {
            if (err) {
              db.run('ROLLBACK');
              return res.status(400).json({ error: err.message });
            }
            if (this.changes === 0) {
              db.run('ROLLBACK');
              return res.json({ id: returnId, status: ret.status, adminAction: ret.adminAction });
            }

            if (!items || items.length === 0) {
              db.run('COMMIT');
              return res.json({ id: returnId, status, adminAction: effectiveAdminAction });
            }

            const empId = retRow.employeeId;
            const syncReturnOwnerToSeller = (targetEmpId, next) => {
              if (!targetEmpId || String(targetEmpId) === String(retRow.employeeId)) return next();
              db.get('SELECT name FROM employees WHERE id = ?', [targetEmpId], (empErr, empRow) => {
                if (empErr) return next();
                db.run(
                  'UPDATE returns SET employeeId = ?, employeeName = ? WHERE id = ?',
                  [String(targetEmpId), empRow?.name || retRow.employeeName || null, returnId],
                  () => next()
                );
              });
            };
            let completed = 0;
            let hasError = false;
            const totalOps = isEmployeeWarehouseOnly ? items.length : items.length * 2;
            const markFullyReturnedInvoicesCancelled = (next) => {
              if (retRow.returnType !== 'عميل' || (status !== 'مقبول' && status !== 'مقبول – تم الإخراج')) return next();
              const invoiceIds = Array.from(new Set((items || []).map(i => String(i.invoiceId || '').trim()).filter(Boolean)));
              if (!invoiceIds.length) return next();

              let pendingInvoices = invoiceIds.length;
              let failed = false;
              const doneInvoice = (err) => {
                if (failed) return;
                if (err) {
                  failed = true;
                  return next(err);
                }
                pendingInvoices--;
                if (pendingInvoices === 0) next();
              };

              invoiceIds.forEach((invoiceId) => {
                db.get(
                  "SELECT COALESCE(status, '') as st FROM sales WHERE CAST(id AS TEXT) = CAST(? AS TEXT)",
                  [invoiceId],
                  (gstErr, stRow) => {
                    if (gstErr) return doneInvoice(gstErr);
                    if (stRow && (stRow.st === 'ملغي' || stRow.st === 'cancelled')) return doneInvoice(null);

                db.all(
                  'SELECT CAST(productId AS TEXT) as productId, COALESCE(quantity, 0) as quantity, COALESCE(price, 0) as price FROM sale_items WHERE CAST(saleId AS TEXT) = CAST(? AS TEXT)',
                  [invoiceId],
                  (saleErr, soldItems) => {
                    if (saleErr) return doneInvoice(saleErr);
                    if (!soldItems || soldItems.length === 0) return doneInvoice(null);

                    db.all(
                      `SELECT CAST(ri.productId AS TEXT) as productId, COALESCE(SUM(ri.quantity), 0) as quantity
                       FROM return_items ri
                       JOIN returns r ON r.id = ri.returnId
                       WHERE CAST(ri.invoiceId AS TEXT) = CAST(? AS TEXT)
                         AND (r.status = 'مقبول' OR r.status = 'مقبول – تم الإخراج')
                       GROUP BY CAST(ri.productId AS TEXT)`,
                      [invoiceId],
                      (retErr, returnedItems) => {
                        if (retErr) return doneInvoice(retErr);
                        const returnedByProduct = {};
                        (returnedItems || []).forEach((ri) => {
                          const pidKey = canonicalProductIdForReturns(ri.productId);
                          if (!pidKey) return;
                          const q = Number(ri.quantity) || 0;
                          returnedByProduct[pidKey] = (Number(returnedByProduct[pidKey]) || 0) + q;
                        });
                        
                        const fullyReturned = soldItems.every((si) => {
                          const pid = canonicalProductIdForReturns(si.productId);
                          const soldQty = Number(si.quantity) || 0;
                          const retQty = Number(returnedByProduct[pid]) || 0;
                          return soldQty <= 0 || retQty >= soldQty;
                        });
                        
                        if (fullyReturned) {
                          db.run("UPDATE sales SET status = 'ملغي', remainingAmount = 0 WHERE CAST(id AS TEXT) = CAST(? AS TEXT)", [invoiceId], (updErr) => doneInvoice(updErr));
                        } else {
                          // مرتجع جزئي: إلغاء الفاتورة القديمة وإنشاء فاتورة جديدة بالبنود المتبقية فقط (بدون خصم إضافي من مخزون الموظف — البيع الأصلي والمرتجع يحدّدان المخزون فعلياً)
                          db.get('SELECT * FROM sales WHERE CAST(id AS TEXT) = CAST(? AS TEXT)', [invoiceId], (sErr, sale) => {
                            if (sErr) return doneInvoice(sErr);
                            if (!sale) return doneInvoice(null);
                            db.all('SELECT * FROM sale_items WHERE CAST(saleId AS TEXT) = CAST(? AS TEXT)', [invoiceId], (iErr, allRows) => {
                              if (iErr) return doneInvoice(iErr);
                              const newItems = [];
                              for (const row of allRows || []) {
                                const pid = canonicalProductIdForReturns(row.productId);
                                const soldQty = Number(row.quantity) || 0;
                                const retQty = Math.min(soldQty, Number(returnedByProduct[pid]) || 0);
                                const q = soldQty - retQty;
                                if (q > 0) newItems.push({ ...row, quantity: q });
                              }
                              if (newItems.length === 0) return doneInvoice(null);

                              const oldTotal = Number(sale.total) || 0;
                              const oldPaid = Number(sale.paidAmount) || 0;
                              let newTotal = 0;
                              for (const it of newItems) {
                                newTotal += (Number(it.quantity) || 0) * (Number(it.price) || 0);
                              }
                              newTotal = Math.round(newTotal * 100) / 100;
                              let newPaid =
                                oldTotal > 0
                                  ? Math.min(newTotal, Math.round(oldPaid * (newTotal / oldTotal) * 100) / 100)
                                  : 0;
                              if (newPaid > newTotal) newPaid = newTotal;
                              const newRem = Math.round(Math.max(0, newTotal - newPaid) * 100) / 100;

                              const payMethod = sale.paymentMethod || 'cash';
                              let newStatus = 'completed';
                              if (payMethod === 'credit' || payMethod === 'installment') {
                                newStatus = newRem > 0 ? 'pending' : 'completed';
                              }
                              const oldDisc = Number(sale.discount) || 0;
                              const newDisc =
                                oldTotal > 0 ? Math.round(oldDisc * (newTotal / oldTotal) * 100) / 100 : 0;

                              const inheritedMain = saleUsedMainStock(sale) ? 1 : 0;
                              const insertSql = `INSERT INTO sales (total, discount, paymentMethod, paidAmount, remainingAmount, status, employeeId, employeeName, customerId, customerName, createdAt, dueDate, lastPaymentDate, reissuedFromInvoiceId, reissueSourceReturnId, mainStockSale) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`;
                              const createdAt = new Date().toISOString();
                              db.run(
                                insertSql,
                                [
                                  newTotal,
                                  newDisc,
                                  payMethod,
                                  newPaid,
                                  newRem,
                                  newStatus,
                                  sale.employeeId,
                                  sale.employeeName,
                                  sale.customerId,
                                  sale.customerName,
                                  createdAt,
                                  sale.dueDate || null,
                                  sale.lastPaymentDate || null,
                                  String(invoiceId),
                                  String(returnId),
                                  inheritedMain,
                                ],
                                function (insErr) {
                                  if (insErr) return doneInvoice(insErr);
                                  const newSaleId = this.lastID;
                                  // احتياط: بعض محركات SQL قد لا تربط آخر أعمدة في INSERT — نثبت القيم صراحة
                                  db.run(
                                    `UPDATE sales SET reissuedFromInvoiceId = ?, reissueSourceReturnId = ? WHERE CAST(id AS TEXT) = CAST(? AS TEXT)`,
                                    [String(invoiceId), String(returnId), String(newSaleId)],
                                    (upReErr) => {
                                      if (upReErr) console.error('reissue link UPDATE:', upReErr.message);
                                      db.run(
                                    'UPDATE sale_payments SET saleId = ? WHERE CAST(saleId AS TEXT) = CAST(? AS TEXT)',
                                    [newSaleId, invoiceId],
                                    (payErr) => {
                                      if (payErr) return doneInvoice(payErr);
                                      let pending = newItems.length;
                                      let firstItemErr = null;
                                      const afterItems = () => {
                                        if (firstItemErr) return doneInvoice(firstItemErr);
                                        db.run(
                                          "UPDATE sales SET status = 'ملغي', remainingAmount = 0 WHERE CAST(id AS TEXT) = CAST(? AS TEXT)",
                                          [invoiceId],
                                          doneInvoice
                                        );
                                      };
                                      newItems.forEach((it) => {
                                        db.run(
                                          'INSERT INTO sale_items (saleId, productId, productName, quantity, price, cost) VALUES (?,?,?,?,?,?)',
                                          [
                                            newSaleId,
                                            it.productId,
                                            it.productName,
                                            it.quantity,
                                            it.price,
                                            it.cost != null ? it.cost : 0,
                                          ],
                                          (e) => {
                                            if (e && !firstItemErr) firstItemErr = e;
                                            pending--;
                                            if (pending === 0) afterItems();
                                          }
                                        );
                                      });
                                    });
                                  });
                                }
                              );
                            });
                          });
                        }
                      }
                    );
                  }
                );
                  }
                );
              });
            };

            const recordReturnDamageEntries = (next) => {
              if (!isDamageWarehouseReturn && !isExchangeDamage) return next();
              if (!items || !items.length) return next();
              let pending = items.length;
              let firstDamageErr = null;
              const ts = damageNowIso();
              const damageReason = String(retRow.damage_reason || retRow.reason || '').trim() || 'مرتجع إلى مستودع الإتلاف';
              items.forEach((item) => {
                const pid = String(item.productId || '').trim();
                const qty = Math.abs(Number(item.quantity) || 0);
                if (!pid || qty <= 0) {
                  pending--;
                  if (pending === 0) return next(firstDamageErr);
                  return;
                }
                if (pid.toLowerCase().startsWith('ext:')) {
                  const extId = pid.replace(/^ext:/i, '').trim();
                  db.get(
                    'SELECT productName, priceMin FROM external_purchases WHERE id = ?',
                    [extId],
                    (extErr, extRow) => {
                      if (extErr && !firstDamageErr) firstDamageErr = extErr;
                      const unitPrice = Number(extRow?.priceMin) || 0;
                      recordDamageAuditTrail(
                        {
                          productId: pid,
                          productName: item.productName || extRow?.productName || pid,
                          quantity: qty,
                          unitPrice,
                          reason: damageReason,
                          sourceType: DAMAGE_SOURCE_RETURN,
                          sourceId: String(returnId),
                          createdBy: retRow.employeeName || null,
                          notes: `returnType=${retRow.returnType};ext=1`,
                          employeeId: retRow.employeeId,
                          employeeName: retRow.employeeName,
                          createdAt: ts,
                        },
                        (dErr) => {
                          if (dErr && !firstDamageErr) firstDamageErr = dErr;
                          pending--;
                          if (pending === 0) next(firstDamageErr);
                        }
                      );
                    }
                  );
                  return;
                }
                resolveProductCostForDamage(pid, (costErr, unitPrice, resolvedName) => {
                  if (costErr && !firstDamageErr) firstDamageErr = costErr;
                  recordDamageAuditTrail(
                    {
                      productId: pid,
                      productName: item.productName || resolvedName,
                      quantity: qty,
                      unitPrice,
                      reason: damageReason,
                      sourceType: DAMAGE_SOURCE_RETURN,
                      sourceId: String(returnId),
                      createdBy: retRow.employeeName || null,
                      notes: `returnType=${retRow.returnType}`,
                      employeeId: retRow.employeeId,
                      employeeName: retRow.employeeName,
                      createdAt: ts,
                    },
                    (dErr) => {
                      if (dErr && !firstDamageErr) firstDamageErr = dErr;
                      pending--;
                      if (pending === 0) next(firstDamageErr);
                    }
                  );
                });
              });
            };

            const applyExchangeDeduction = (next) => {
              if (!isExchangeDamage || !items || !items.length) return next();
              // Only customer ('عميل') exchange-returns deduct a REPLACEMENT unit here. For warehouse
              // ('مستودعي') returns the item loop already deducted the employee stock once, so running
              // this again double-counts the deduction. See Audit (returns/exchange double-deduct).
              if (retRow.returnType !== 'عميل') return next();
              let pendingX = items.length;
              let firstXErr = null;
              const empId = String(retRow.employeeId || '');
              const isAdmin = isAdminEmployeeRole(retRow.employeeRole || '');
              items.forEach((item) => {
                const pid = String(item.productId || '').trim();
                const qty = Math.abs(Number(item.quantity) || 0);
                if (!pid || qty <= 0) {
                  pendingX--;
                  if (pendingX === 0) return next(firstXErr);
                  return;
                }
                const doDeduct = (err) => {
                  if (err && !firstXErr) firstXErr = err;
                  pendingX--;
                  if (pendingX === 0) next(firstXErr);
                };
                if (pid.toLowerCase().startsWith('ext:')) {
                  const deductExt = (targetEmpId) => {
                    if (!targetEmpId) return doDeduct(null);
                    applyEmployeeWarehouseExtDelta(targetEmpId, pid, -qty, doDeduct);
                  };
                  if (item.invoiceId) {
                    db.get('SELECT employeeId FROM sales WHERE id = ?', [item.invoiceId], (saleErr, saleRow) => {
                      if (saleErr) return deductExt(empId);
                      deductExt(String(saleRow?.employeeId || empId));
                    });
                  } else {
                    deductExt(empId);
                  }
                  return;
                }
                if (isAdmin) {
                  // Admin → deduct from main warehouse
                  const sql = `UPDATE products SET stock = COALESCE(stock, 0) - ? WHERE CAST(id AS TEXT) = CAST(? AS TEXT) AND COALESCE(stock, 0) >= ?`;
                  db.run(sql, [qty, pid, qty], function(e) {
                    if (e) return doDeduct(e);
                    if (!this.changes) return doDeduct(new Error(`رصيد المخزون العام غير كافٍ للمنتج ${pid}`));
                    doDeduct(null);
                  });
                } else if (empId) {
                  // Regular employee → deduct from employee warehouse
                  applyEmployeeWarehouseDelta(empId, pid, -qty, doDeduct);
                } else {
                  doDeduct(null);
                }
              });
            };

            const done = (opErr) => {
              if (hasError) return;
              if (opErr) {
                hasError = true;
                db.run('ROLLBACK');
                return res.status(400).json({ error: opErr.message });
              }
              completed++;
              if (completed === totalOps) {
                markFullyReturnedInvoicesCancelled((finalizeErr) => {
                  if (finalizeErr) {
                    hasError = true;
                    db.run('ROLLBACK');
                    return res.status(400).json({ error: finalizeErr.message });
                  }
                  recordReturnDamageEntries((damageErr) => {
                    if (damageErr) {
                      hasError = true;
                      db.run('ROLLBACK');
                      return res.status(400).json({ error: damageErr.message });
                    }
                    applyExchangeDeduction((xErr) => {
                      if (xErr) {
                        hasError = true;
                        db.run('ROLLBACK');
                        return res.status(400).json({ error: xErr.message });
                      }
                      db.run('COMMIT');
                      res.json({ id: returnId, status, adminAction: effectiveAdminAction });
                    });
                  });
                });
              }
            };

            items.forEach(item => {
              const pid = String(item.productId || '').trim();
              const qty = Math.abs(Number(item.quantity) || 0);
              const isExtProduct = pid.startsWith('ext:');

              if (isEmployeeWarehouseOnly) {
                // إرجاع لمستودع الموظف فقط: نضيف الكمية لمستودع الموظف دون المستودع الرئيسي
                const applyEmployeeWarehouseOnly = (targetEmpId) => {
                  if (!targetEmpId) return done(null);
                  if (isExtProduct) {
                    const extId = pid.replace('ext:', '');
                    db.run('UPDATE employee_warehouses SET quantity = quantity + ? WHERE employeeId = ? AND productId = ?', [qty, targetEmpId, pid], function(e) {
                      if (e) return done(e);
                      if (this.changes === 0) {
                        db.get('SELECT priceMin, priceVip, priceMid, priceLow FROM external_purchases WHERE id = ?', [extId], (e2, row) => {
                          if (e2 || !row) return done(null);
                          db.run('INSERT INTO employee_warehouses (employeeId, productId, quantity, cost, priceVip, priceMid, priceLow) VALUES (?, ?, ?, ?, ?, ?, ?)',
                            [targetEmpId, pid, qty, Number(row.priceMin) || 0, Number(row.priceVip) || 0, Number(row.priceMid) || 0, Number(row.priceLow) || 0], (e3) => done(e3));
                        });
                      } else done(null);
                    });
                  } else {
                    applyEmployeeWarehouseDelta(targetEmpId, pid, qty, (err) => done(err));
                  }
                };
                if (retRow.returnType === 'عميل' && item.invoiceId) {
                  db.get('SELECT employeeId FROM sales WHERE id = ?', [item.invoiceId], (saleErr, saleRow) => {
                    if (saleErr) return applyEmployeeWarehouseOnly(empId);
                    const targetEmpId = saleRow?.employeeId || empId;
                    syncReturnOwnerToSeller(targetEmpId, () => applyEmployeeWarehouseOnly(targetEmpId));
                  });
                } else {
                  applyEmployeeWarehouseOnly(empId);
                }
              } else {
                const canBumpMainStock = isWarehouseReturn && !isExtProduct && pid.length > 0;
                if (canBumpMainStock) {
                  db.run(
                    'UPDATE products SET stock = stock + ? WHERE CAST(id AS TEXT) = CAST(? AS TEXT)',
                    [qty, pid],
                    (err) => done(err)
                  );
                } else if (
                  isWarehouseReturn &&
                  retRow.returnType === 'عميل' &&
                  isExtProduct &&
                  pid.length > 0 &&
                  item.invoiceId
                ) {
                  // مرتجع عميل لمنتج خارجي إلى المستودع: يعيد الكمية لمخزون الموظف (ext) كما في حساب المتبقي من الشراء الخارجي
                  db.get('SELECT employeeId FROM sales WHERE id = ?', [item.invoiceId], (saleErr, saleRow) => {
                    if (saleErr) return done(saleErr);
                    const targetEmpId = saleRow?.employeeId || empId;
                    syncReturnOwnerToSeller(targetEmpId, () =>
                      applyEmployeeWarehouseExtDelta(targetEmpId, pid, qty, (e) => done(e))
                    );
                  });
                } else {
                  done(null);
                }
                if (empId && retRow.returnType === 'مستودعي') {
                  if (isExtProduct) {
                    db.run(
                      'UPDATE employee_warehouses SET quantity = quantity - ? WHERE CAST(employeeId AS TEXT) = CAST(? AS TEXT) AND CAST(productId AS TEXT) = CAST(? AS TEXT)',
                      [qty, String(empId), pid],
                      (err) => done(err)
                    );
                  } else {
                    deductEmployeeWarehouseForWarehouseReturn(empId, pid, qty, (err) => done(err));
                  }
                } else {
                  done(null);
                }
              }
            });
          });
        });
        };

        // مهم: قبل بدء المعاملة، اربط مرتجع العميل بموظف الفاتورة الفعلي لتفادي تقارير SQL المنحازة لموظف آخر.
        if (ret.returnType === 'عميل') {
          return alignCustomerReturnOwnerToInvoiceSeller(returnId, items, (alignErr) => {
            if (alignErr) return res.status(400).json({ error: alignErr.message });
            db.get('SELECT * FROM returns WHERE id = ?', [returnId], (e2, ret2) => {
              if (e2) return res.status(400).json({ error: e2.message });
              beginWork(ret2 || ret);
            });
          });
        }

        beginWork(ret);
      });
    } else {
      const sql = 'UPDATE returns SET status = ?, adminAction = ? WHERE id = ?';
      db.run(sql, [status, effectiveAdminAction, returnId], function(err) {
        if (err) return res.status(400).json({ error: err.message });
        res.json({ id: returnId, status, adminAction: effectiveAdminAction });
      });
    }
  });
});

app.delete('/returns/:id', (req, res) => {
  const sql = 'DELETE FROM returns WHERE id = ?';
  db.run(sql, [req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    
    // Also delete items
    db.run('DELETE FROM return_items WHERE returnId = ?', [req.params.id], (err) => {
        if (err) console.error("Error deleting return items:", err);
    });
    
    res.json({ message: 'Deleted' });
  });
});

app.put('/returns/:id', (req, res) => {
  const { returnType, reason, employeeId, employeeName, customerId, customerName, date, status, adminAction, products } = req.body;
  
  const updateSql = `UPDATE returns SET 
    returnType = COALESCE(?, returnType), 
    reason = COALESCE(?, reason), 
    employeeId = COALESCE(?, employeeId), 
    employeeName = COALESCE(?, employeeName), 
    customerId = COALESCE(?, customerId), 
    customerName = COALESCE(?, customerName), 
    date = COALESCE(?, date), 
    status = COALESCE(?, status), 
    adminAction = COALESCE(?, adminAction) 
    WHERE id = ?`;

  db.serialize(() => {
    db.run('BEGIN TRANSACTION');

    db.run(updateSql, [returnType, reason, employeeId, employeeName, customerId, customerName, date, status, adminAction, req.params.id], function(err) {
      if (err) {
        db.run('ROLLBACK');
        return res.status(400).json({ error: err.message });
      }

      if (products) {
        db.run('DELETE FROM return_items WHERE returnId = ?', [req.params.id], (err) => {
          if (err) {
            db.run('ROLLBACK');
            return res.status(400).json({ error: err.message });
          }

          const itemSql = `INSERT INTO return_items (returnId, productId, productName, quantity, availableStock, invoiceId, saleDate, soldQuantity) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
          const stmt = db.prepare(itemSql);
          
          products.forEach(p => {
            stmt.run([req.params.id, p.productId, p.productName, p.quantity, p.availableStock, p.invoiceId, p.saleDate, p.soldQuantity]);
          });
          
          stmt.finalize((err) => {
            if (err) {
              db.run('ROLLBACK');
              return res.status(400).json({ error: err.message });
            }
            db.run('COMMIT');
            res.json({ id: req.params.id, ...req.body });
          });
        });
      } else {
        db.run('COMMIT');
        res.json({ id: req.params.id, ...req.body });
      }
    });
  });
});

// --- External Purchases ---

app.get('/external-purchases', (req, res) => {
  const scopedId = resolveEmployeeListScope(req, 'manage_external_purchase');
  const scope = sqlEmployeeMatch('employeeId', scopedId);
  const sql = `SELECT * FROM external_purchases${scope.sql} ORDER BY date DESC, id DESC`;
  const params = scope.params;
  db.all(sql, params, (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json((rows || []).map(row => {
      const r = { ...row, id: String(row.id) };
      if (row.invoiceImage) {
        r.invoiceFile = { name: 'invoice', url: row.invoiceImage };
      }
      return r;
    }));
  });
});

app.post('/external-purchases', (req, res) => {
  const { 
    productName, quantity, totalCost, supplier, invoiceNumber, date, notes, status,
    priceMin, priceVip, priceMid, priceLow, invoiceImage
  } = req.body;
  const actor = actorEmployeeFields(req, 'manage_external_purchase');
  const canManage = canManageExternalPurchaseScope(req);
  let finalStatus = status || 'معلق';
  if (!canManage && finalStatus === 'مكتمل') {
    finalStatus = 'معلق';
  }
  const sql = `INSERT INTO external_purchases 
    (productName, quantity, totalCost, supplier, invoiceNumber, date, notes, status, employeeId, employeeName, priceMin, priceVip, priceMid, priceLow, invoiceImage) 
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  db.run(sql, [
    productName, quantity, totalCost, supplier, invoiceNumber, date, notes, finalStatus,
    actor.employeeId || null, actor.employeeName || null, priceMin || null, priceVip || null, priceMid || null, priceLow || null,
    invoiceImage || null
  ], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    const newId = this.lastID;
    if (finalStatus === 'مكتمل' && actor.employeeId) {
      const pid = `ext:${newId}`;
      return seedExternalPurchaseToEmployeeWarehouse(String(actor.employeeId), pid, quantity, (e) => {
        if (e) return res.status(400).json({ error: e.message });
        res.json({ id: String(newId), ...req.body, status: finalStatus });
      });
    }
    res.json({ id: String(newId), ...req.body, status: finalStatus });
  });
});

app.put('/external-purchases/:id', (req, res) => {
  const { productName, quantity, totalCost, supplier, invoiceNumber, date, notes, status, employeeId, employeeName, priceMin, priceVip, priceMid, priceLow, invoiceImage, clearInvoice } = req.body;
  const finalInvoiceImage = clearInvoice ? null : invoiceImage;

  if (status === 'مكتمل' || status === 'مرفوض') {
    if (!canManageExternalPurchaseScope(req)) {
      return res.status(403).json({ error: 'غير مصرح بتأكيد أو رفض عملية الشراء' });
    }
  }

  const sql = `UPDATE external_purchases SET 
    productName = COALESCE(?, productName),
    quantity = COALESCE(?, quantity),
    totalCost = COALESCE(?, totalCost),
    supplier = COALESCE(?, supplier),
    invoiceNumber = COALESCE(?, invoiceNumber),
    date = COALESCE(?, date),
    notes = COALESCE(?, notes),
    status = COALESCE(?, status),
    employeeId = COALESCE(?, employeeId),
    employeeName = COALESCE(?, employeeName),
    priceMin = COALESCE(?, priceMin),
    priceVip = COALESCE(?, priceVip),
    priceMid = COALESCE(?, priceMid),
    priceLow = COALESCE(?, priceLow),
    invoiceImage = CASE WHEN ? = 1 THEN NULL ELSE COALESCE(?, invoiceImage) END
    WHERE id = ?`;
  const clearFlag = clearInvoice ? 1 : 0;
  db.get('SELECT * FROM external_purchases WHERE id = ?', [req.params.id], (gErr, prev) => {
    if (gErr) return res.status(400).json({ error: gErr.message });
    if (!prev) return res.status(404).json({ error: 'Not found' });

    if (!canManageExternalPurchaseScope(req)) {
      if (!enforceEmployeeOwner(req, res, prev.employeeId, 'manage_external_purchase')) return;
      if (!isExternalPurchaseAwaitingApproval(prev.status)) {
        return res.status(403).json({ error: 'يمكن تعديل طلبات الشراء المعلقة فقط' });
      }
    }

    db.run(
      sql,
      [
        productName,
        quantity,
        totalCost,
        supplier,
        invoiceNumber,
        date,
        notes,
        status,
        employeeId,
        employeeName,
        priceMin,
        priceVip,
        priceMid,
        priceLow,
        clearFlag,
        finalInvoiceImage,
        req.params.id,
      ],
      function (err) {
        if (err) return res.status(400).json({ error: err.message });
        db.get('SELECT * FROM external_purchases WHERE id = ?', [req.params.id], (gErr2, next) => {
          if (gErr2) return res.status(400).json({ error: gErr2.message });
          if (!next) return res.json({ id: req.params.id, ...req.body });

          const pid = `ext:${next.id}`;
          const prevSt = String(prev.status || '');
          const nextSt = String(next.status || '');
          const pq = Number(prev.quantity) || 0;
          const nq = Number(next.quantity) || 0;
          const prevEmp = prev.employeeId != null ? String(prev.employeeId) : '';
          const nextEmp = next.employeeId != null ? String(next.employeeId) : '';

          const finish = () => res.json({ id: req.params.id, ...req.body });

          if (nextSt !== 'مكتمل' || !nextEmp) return finish();

          if (prevSt !== 'مكتمل' && nextSt === 'مكتمل') {
            return seedExternalPurchaseToEmployeeWarehouse(nextEmp, pid, nq, (e) => {
              if (e) return res.status(400).json({ error: e.message });
              finish();
            });
          }

          if (prevSt === 'مكتمل' && nextSt === 'مكتمل' && prevEmp === nextEmp && pq !== nq) {
            return applyEmployeeWarehouseExtDelta(nextEmp, pid, nq - pq, (e) => {
              if (e) return res.status(400).json({ error: e.message });
              finish();
            });
          }

          finish();
        });
      }
    );
  });
});

app.delete('/external-purchases/:id', (req, res) => {
  db.get('SELECT * FROM external_purchases WHERE id = ?', [req.params.id], (gErr, row) => {
    if (gErr) return res.status(400).json({ error: gErr.message });
    if (!row) return res.status(404).json({ error: 'Not found' });

    if (!canManageExternalPurchaseScope(req)) {
      if (!enforceEmployeeOwner(req, res, row.employeeId, 'manage_external_purchase')) return;
      if (!isExternalPurchaseAwaitingApproval(row.status)) {
        return res.status(403).json({ error: 'يمكن حذف طلبات الشراء المعلقة فقط' });
      }
    }

    const finishDelete = () => {
      db.run('DELETE FROM external_purchases WHERE id = ?', [req.params.id], function(err) {
        if (err) return res.status(400).json({ error: err.message });
        res.json({ message: 'Deleted', changes: this.changes });
      });
    };

    if (String(row.status || '') === 'مكتمل' && row.employeeId) {
      const pid = `ext:${row.id}`;
      const qty = Number(row.quantity) || 0;
      return applyEmployeeWarehouseExtDelta(String(row.employeeId), pid, -qty, (dedErr) => {
        if (dedErr) return res.status(400).json({ error: dedErr.message });
        finishDelete();
      });
    }

    finishDelete();
  });
});

// --- External Inventory for an Employee (Remaining from external purchases) ---
app.get('/employees/:id/external-inventory', (req, res) => {
  const employeeId = req.params.id;
  const extWarehouseSql = `
    SELECT productId, quantity, cost, priceVip, priceMid, priceLow
    FROM employee_warehouses
    WHERE employeeId = ?
      AND quantity > 0
      AND productId LIKE 'ext:%'
  `;
  db.all(extWarehouseSql, [employeeId], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    if (!rows || rows.length === 0) return res.json([]);

    const sqlPurchases = `
      SELECT id, productName, quantity, employeeId, employeeName, priceMin, priceVip, priceMid, priceLow, date
      FROM external_purchases
      WHERE employeeId = ? AND status = 'مكتمل'
    `;
    db.all(sqlPurchases, [employeeId], (err2, purchases) => {
      if (err2) return res.status(400).json({ error: err2.message });

      const purchasesById = new Map();
      (purchases || []).forEach((purchase) => {
        purchasesById.set(String(purchase.id), purchase);
      });

      const list = rows.map((row) => {
        const pid = String(row.productId || '').trim();
        const purchaseId = pid.replace(/^ext:/i, '').trim();
        const purchase = purchasesById.get(purchaseId);
        return {
          id: pid,
          purchaseId,
          name: purchase?.productName || `شراء خارجي #${purchaseId}`,
          remaining: Math.max(0, Number(row.quantity) || 0),
          date: purchase?.date || null,
          priceMin: purchase?.priceMin ?? row.cost ?? null,
          priceVip: purchase?.priceVip ?? row.priceVip ?? null,
          priceMid: purchase?.priceMid ?? row.priceMid ?? null,
          priceLow: purchase?.priceLow ?? row.priceLow ?? null
        };
      });

      res.json(list.filter((item) => item.remaining > 0));
    });
  });
});

// --- Customer Requests ---

app.get('/customer-requests', (req, res) => {
  const scopedId = resolveEmployeeListScope(req, 'manage_customer_requests');
  const scope = sqlEmployeeMatch('employeeId', scopedId);
  const sql = `SELECT * FROM customer_requests${scope.sql} ORDER BY date DESC, id DESC`;
  db.all(sql, scope.params, (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(rows.map(row => {
      let imageUrls = [];
      if (row.images) {
        try {
          imageUrls = JSON.parse(row.images);
        } catch (e) {
          imageUrls = [];
        }
      }
      return {
        ...row,
        id: String(row.id),
        imageUrls,
        preparedProducts: row.preparedProducts ? (() => { try { return JSON.parse(row.preparedProducts); } catch { return row.preparedProducts; } })() : null,
      };
    }));
  });
});

app.post('/customer-requests', (req, res) => {
  const { customerName, customerPhone, productDescription, quantity, notes, date, status, imageUrls, requestType, preparedProducts } = req.body;
  const actor = actorEmployeeFields(req, 'manage_customer_requests');
  const requestedBy = actor.employeeName || String(req.auth?.username || '');
  const imagesJson = imageUrls && Array.isArray(imageUrls) ? JSON.stringify(imageUrls) : null;
  const preparedJson = preparedProducts && Array.isArray(preparedProducts) ? JSON.stringify(preparedProducts) : null;
  const reqType = requestType ? String(requestType) : (preparedJson ? 'warehouse' : 'product_request');
  const sql = `INSERT INTO customer_requests (customerName, customerPhone, productDescription, quantity, notes, date, status, requestedBy, employeeId, employeeName, images, preparedProducts, requestType) 
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  db.run(sql, [customerName, customerPhone, productDescription, quantity, notes, date, status || 'معلق', requestedBy, actor.employeeId, actor.employeeName, imagesJson, preparedJson, reqType], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({
      id: String(this.lastID),
      customerName,
      customerPhone,
      productDescription,
      quantity,
      notes,
      date,
      status: status || 'معلق',
      requestedBy,
      employeeId: actor.employeeId,
      employeeName: actor.employeeName,
      imageUrls: imageUrls || [],
      requestType: reqType,
      preparedProducts: preparedProducts || null,
    });
  });
});

app.put('/customer-requests/:id', (req, res) => {
  const { customerName, customerPhone, productDescription, quantity, notes, date, status, imageUrls, rejectionReason } = req.body;
  const imagesJson = imageUrls && Array.isArray(imageUrls) ? JSON.stringify(imageUrls) : null;
  // Cancelling/rejecting a request via PUT must carry a reason (requirement #13: rejection reason
  // is mandatory and visible to employees). The dedicated /reject endpoint already enforces this;
  // this guard closes the alternate PUT-to-'ملغي' path.
  const isCancelTransition = String(status || '').trim() === 'ملغي';
  if (isCancelTransition && !String(rejectionReason || '').trim()) {
    return res.status(400).json({ error: 'سبب الإلغاء/الرفض مطلوب' });
  }
  const rejReason = isCancelTransition ? String(rejectionReason).trim() : null;
  const applyUpdate = (requestedBy) => {
    const sql = `UPDATE customer_requests SET 
      customerName = COALESCE(?, customerName),
      customerPhone = COALESCE(?, customerPhone),
      productDescription = COALESCE(?, productDescription),
      quantity = COALESCE(?, quantity),
      notes = COALESCE(?, notes),
      date = COALESCE(?, date),
      status = COALESCE(?, status),
      requestedBy = COALESCE(?, requestedBy),
      images = COALESCE(?, images),
      rejectionReason = COALESCE(?, rejectionReason)
      WHERE id = ?`;
    db.run(sql, [customerName, customerPhone, productDescription, quantity, notes, date, status, requestedBy, imagesJson, rejReason, req.params.id], function(err) {
      if (err) return res.status(400).json({ error: err.message });
      res.json({ id: req.params.id, customerName, customerPhone, productDescription, quantity, notes, date, status, requestedBy, imageUrls: imageUrls || [], rejectionReason: rejReason });
    });
  };
  if (canManageScope(req, 'manage_customer_requests')) return applyUpdate(req.body.requestedBy);
  db.get('SELECT employeeId FROM customer_requests WHERE id = ?', [req.params.id], (gErr, row) => {
    if (gErr) return res.status(400).json({ error: gErr.message });
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (!enforceEmployeeOwner(req, res, row.employeeId, 'manage_customer_requests')) return;
    applyUpdate(undefined);
  });
});

app.delete('/customer-requests/:id', (req, res) => {
  const runDelete = () => {
    db.run('DELETE FROM customer_requests WHERE id = ?', [req.params.id], function(err) {
      if (err) return res.status(400).json({ error: err.message });
      res.json({ message: 'Deleted', changes: this.changes });
    });
  };
  if (canManageScope(req, 'manage_customer_requests')) return runDelete();
  db.get('SELECT employeeId FROM customer_requests WHERE id = ?', [req.params.id], (gErr, row) => {
    if (gErr) return res.status(400).json({ error: gErr.message });
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (!enforceEmployeeOwner(req, res, row.employeeId, 'manage_customer_requests')) return;
    runDelete();
  });
});

/** تجهيز طلب عميل → فاتورة بانتظار موافقة الإدارة (بدون خصم مخزون) */
app.post('/customer-requests/:id/prepare-invoice', (req, res) => {
  const requestId = req.params.id;
  const {
    products,
    total,
    discount,
    discount_percentage,
    discount_amount,
    final_total,
    notes,
    employeeId,
    employeeName,
  } = req.body;

  if (!Array.isArray(products) || products.length === 0) {
    return res.status(400).json({ error: 'يجب اختيار منتج واحد على الأقل' });
  }

  db.get('SELECT * FROM customer_requests WHERE id = ?', [requestId], (gErr, request) => {
    if (gErr) return res.status(400).json({ error: gErr.message });
    if (!request) return res.status(404).json({ error: 'الطلب غير موجود' });
    if (!enforceEmployeeOwner(req, res, request.employeeId, 'manage_customer_requests')) return;

    const preparedJson = JSON.stringify(products);
    const createdTs = new Date().toISOString();
    const customerName = request.customerName || 'عميل';
    const pct = Math.max(0, Math.min(100, Number(discount_percentage) || 0));
    const dbDiscountAmount = Math.max(0, Number(discount_amount) || 0);
    const dbFinalTotal = Math.max(0, Number(final_total) || Number(total) || 0);
    const saleTotal = Number(total) || dbFinalTotal;

    db.get(
      'SELECT role FROM employees WHERE CAST(id AS TEXT) = CAST(? AS TEXT)',
      [String(employeeId || request.employeeId || '')],
      (roleErr, empRow) => {
        if (roleErr) return res.status(400).json({ error: roleErr.message });
        const sellerIsAdmin = isAdminEmployeeRole(empRow?.role);
        const mainFlag = sellerIsAdmin ? 1 : 0;
        const empId = employeeId || request.employeeId;
        const empName = employeeName || request.employeeName;

        const insertSql = `INSERT INTO sales (total, discount, paymentMethod, paidAmount, remainingAmount, status, employeeId, employeeName, customerId, customerName, createdAt, mainStockSale, discount_percentage, discount_amount, final_total, notes, customerRequestId)
          VALUES (?, ?, ?, 0, ?, 'pending_approval', ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`;

        db.run(
          insertSql,
          [saleTotal, discount || 0, 'pending', saleTotal, empId, empName, customerName, createdTs, mainFlag, pct, dbDiscountAmount, dbFinalTotal, notes || null, requestId],
          function (insErr) {
            if (insErr) return res.status(400).json({ error: insErr.message });
            const saleId = this.lastID;
            const placeholders = products.map(() => '(?, ?, ?, ?, ?, ?)').join(', ');
            const values = [];
            products.forEach((p) => {
              values.push(saleId, p.productId, p.productName, p.quantity, p.price, p.cost || 0);
            });
            db.run(`INSERT INTO sale_items (saleId, productId, productName, quantity, price, cost) VALUES ${placeholders}`, values, (itemErr) => {
              if (itemErr) return res.status(400).json({ error: itemErr.message });
              db.run(
                `UPDATE customer_requests SET status = ?, linkedSaleId = ?, preparedAt = ?, preparedProducts = ?, rejectionReason = NULL WHERE id = ?`,
                ['بانتظار الموافقة', String(saleId), createdTs, preparedJson, requestId],
                (upErr) => {
                  if (upErr) return res.status(400).json({ error: upErr.message });
                  res.json({ saleId: String(saleId), requestId, status: 'بانتظار الموافقة' });
                }
              );
            });
          }
        );
      }
    );
  });
});

/** موافقة الإدارة على طلب عميل — خصم مخزون + إتمام الدفع */
app.post('/customer-requests/:id/approve', (req, res) => {
  const requestId = req.params.id;
  // Approval is management-only. Accept either the broad manage permission, the dedicated
  // approve_customer_requests permission, or admin role (requirement #20).
  const canApprove =
    canManageScope(req, 'manage_customer_requests') ||
    isAdminEmployeeRole(req.auth?.role) ||
    (Array.isArray(req.auth?.permissions) && req.auth.permissions.includes('approve_customer_requests'));
  if (!canApprove) {
    return res.status(403).json({ error: 'صلاحية الإدارة مطلوبة للموافقة' });
  }

  const { paymentMethod, paidAmount, remainingAmount, dueDate, products, total, discount, discount_percentage, discount_amount, final_total } = req.body;

  db.get('SELECT * FROM customer_requests WHERE id = ?', [requestId], (gErr, request) => {
    if (gErr) return res.status(400).json({ error: gErr.message });
    if (!request) return res.status(404).json({ error: 'الطلب غير موجود' });
    if (request.status !== 'بانتظار الموافقة' || !request.linkedSaleId) {
      return res.status(400).json({ error: 'الطلب ليس بانتظار الموافقة' });
    }

    const saleId = String(request.linkedSaleId);
    const paid = Number(paidAmount) || 0;
    const rem = Number(remainingAmount) || 0;
    const approvedAt = new Date().toISOString();
    const approvedBy = req.auth?.name || req.auth?.username || 'admin';
    const saleProducts = Array.isArray(products) && products.length > 0
      ? products
      : (request.preparedProducts ? JSON.parse(request.preparedProducts) : []);

    db.get('SELECT * FROM sales WHERE id = ?', [saleId], (sErr, sale) => {
      if (sErr) return res.status(400).json({ error: sErr.message });
      if (!sale) return res.status(404).json({ error: 'الفاتورة المرتبطة غير موجودة' });

      db.serialize(() => {
        db.run('BEGIN TRANSACTION');

        const finish = (errMsg) => {
          if (errMsg) {
            db.run('ROLLBACK');
            return res.status(400).json({ error: errMsg });
          }
          db.run('COMMIT');
          res.json({ saleId, requestId, status: 'مكتمل' });
        };

        db.run(
          `UPDATE sales SET total = ?, discount = ?, paymentMethod = ?, paidAmount = ?, remainingAmount = ?, status = 'completed', dueDate = ?, lastPaymentDate = ?, discount_percentage = ?, discount_amount = ?, final_total = ? WHERE id = ?`,
          [total ?? sale.total, discount ?? sale.discount, paymentMethod, paid, rem, dueDate || null, paid > 0 ? approvedAt : null, discount_percentage ?? sale.discount_percentage, discount_amount ?? sale.discount_amount, final_total ?? sale.final_total, saleId],
          (uErr) => {
            if (uErr) return finish(uErr.message);

            const applyItemsAndStock = () => {
              db.get('SELECT role FROM employees WHERE CAST(id AS TEXT) = CAST(? AS TEXT)', [String(sale.employeeId || '')], (rErr, empRow) => {
                if (rErr) return finish(rErr.message);
                const sellerIsAdmin = isAdminEmployeeRole(empRow?.role);
                let done = 0;
                const totalOps = saleProducts.length;
                if (totalOps === 0) {
                  db.run(`UPDATE customer_requests SET status = ?, approvedAt = ?, approvedBy = ? WHERE id = ?`, ['مكتمل', approvedAt, approvedBy, requestId], (crErr) => finish(crErr?.message));
                  if (paid > 0) {
                    db.run(`INSERT INTO sale_payments (saleId, amount, date, employeeId, employeeName, dueAfterPayment, payMethod) VALUES (?, ?, ?, ?, ?, ?, ?)`, [saleId, paid, approvedAt, sale.employeeId, sale.employeeName, dueDate || null, paymentMethod]);
                  }
                  return;
                }
                saleProducts.forEach((p) => {
                  applySaleStockDeduction(sale.employeeId, p.productId, p.quantity, sellerIsAdmin, (stErr) => {
                    if (stErr) return finish(stErr.message);
                    done++;
                    if (done === totalOps) {
                      if (paid > 0) {
                        db.run(`INSERT INTO sale_payments (saleId, amount, date, employeeId, employeeName, dueAfterPayment, payMethod) VALUES (?, ?, ?, ?, ?, ?, ?)`, [saleId, paid, approvedAt, sale.employeeId, sale.employeeName, dueDate || null, paymentMethod]);
                      }
                      db.run(`UPDATE customer_requests SET status = ?, approvedAt = ?, approvedBy = ? WHERE id = ?`, ['مكتمل', approvedAt, approvedBy, requestId], (crErr) => finish(crErr?.message));
                    }
                  });
                });
              });
            };

            if (Array.isArray(products) && products.length > 0) {
              db.run('DELETE FROM sale_items WHERE saleId = ?', [saleId], (dErr) => {
                if (dErr) return finish(dErr.message);
                const placeholders = products.map(() => '(?, ?, ?, ?, ?, ?)').join(', ');
                const values = [];
                products.forEach((p) => values.push(saleId, p.productId, p.productName, p.quantity, p.price, p.cost || 0));
                db.run(`INSERT INTO sale_items (saleId, productId, productName, quantity, price, cost) VALUES ${placeholders}`, values, (iErr) => {
                  if (iErr) return finish(iErr.message);
                  applyItemsAndStock();
                });
              });
            } else {
              applyItemsAndStock();
            }
          }
        );
      });
    });
  });
});

/** رفض طلب عميل — يُشطب مع سبب الرفض */
app.post('/customer-requests/:id/reject', (req, res) => {
  const requestId = req.params.id;
  const { rejectionReason } = req.body;
  const canReject =
    canManageScope(req, 'manage_customer_requests') ||
    isAdminEmployeeRole(req.auth?.role) ||
    (Array.isArray(req.auth?.permissions) && req.auth.permissions.includes('approve_customer_requests'));
  if (!canReject) {
    return res.status(403).json({ error: 'صلاحية الإدارة مطلوبة للرفض' });
  }
  if (!rejectionReason || !String(rejectionReason).trim()) {
    return res.status(400).json({ error: 'سبب الرفض مطلوب' });
  }

  db.get('SELECT * FROM customer_requests WHERE id = ?', [requestId], (gErr, request) => {
    if (gErr) return res.status(400).json({ error: gErr.message });
    if (!request) return res.status(404).json({ error: 'الطلب غير موجود' });

    const cleanup = () => {
      db.run(
        `UPDATE customer_requests SET status = ?, rejectionReason = ?, linkedSaleId = NULL WHERE id = ?`,
        ['ملغي', String(rejectionReason).trim(), requestId],
        (uErr) => {
          if (uErr) return res.status(400).json({ error: uErr.message });
          res.json({ requestId, status: 'ملغي', rejectionReason });
        }
      );
    };

    if (request.linkedSaleId) {
      db.run('DELETE FROM sale_items WHERE saleId = ?', [request.linkedSaleId], () => {
        db.run('DELETE FROM sale_payments WHERE saleId = ?', [request.linkedSaleId], () => {
          db.run('DELETE FROM sales WHERE id = ?', [request.linkedSaleId], cleanup);
        });
      });
    } else {
      cleanup();
    }
  });
});

// --- Notifications ---
// employeeId = NULL => إشعار نظام (للأدمن فقط)
// employeeId = X => إشعار خاص بالموظف X

function insertNotification(db, type, titleAr, titleEn, messageAr, messageEn, priority, relatedId, employeeId, cb) {
  const sql = `INSERT INTO notifications (type, titleAr, titleEn, messageAr, messageEn, date, isRead, priority, relatedId, employeeId) 
               VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`;
  db.run(sql, [type, titleAr, titleEn, messageAr, messageEn, new Date().toISOString(), priority || 'medium', relatedId || null, employeeId || null], cb || (() => {}));
}

app.get('/notifications', (req, res) => {
  const isAdminUser = isAdminEmployeeRole(req.auth?.role);
  const employeeId = isAdminUser ? null : String(req.auth?.id || '').trim();

  const runQuery = (cb) => {
    let sql, params;
    if (isAdminUser) {
      // إشعارات النظام فقط (الموظف غير محدد) — لا تظهر إشعارات الموظفين الخاصة للأدمن
      sql = "SELECT * FROM notifications WHERE NULLIF(TRIM(CAST(employeeId AS TEXT)), '') IS NULL ORDER BY date DESC";
      params = [];
    } else if (employeeId) {
      // الموظف يرى إشعاراته الخاصة فقط — لا تظهر له إشعارات الأدمن (employeeId NULL) ولا إشعارات زملائه
      sql = "SELECT * FROM notifications WHERE NULLIF(TRIM(CAST(employeeId AS TEXT)), '') IS NOT NULL AND TRIM(CAST(employeeId AS TEXT)) = ? ORDER BY date DESC";
      params = [employeeId];
    } else {
      sql = 'SELECT * FROM notifications WHERE 1=0 ORDER BY date DESC';
      params = [];
    }
    db.all(sql, params, cb);
  };

  const ensurePaymentDueNotifications = (err, rows, cb) => {
    if (err) return cb(err);
    if (isAdminUser || !employeeId) return cb(null, rows);
    const today = new Date().toISOString().split('T')[0];
    db.all(
      `SELECT id, total, remainingAmount, customerName, dueDate FROM sales 
       WHERE employeeId = ? AND paymentMethod = 'credit' AND remainingAmount > 0 
       AND dueDate IS NOT NULL AND SUBSTR(dueDate, 1, 10) <= ?`,
      [employeeId, today],
      (err2, dueSales) => {
        if (err2) return cb(null, rows);
        if (!dueSales || dueSales.length === 0) return cb(null, rows);
        let pending = dueSales.length;
        dueSales.forEach((sale) => {
          db.get('SELECT id FROM notifications WHERE type = ? AND relatedId = ? AND employeeId = ?', ['payment_due', String(sale.id), employeeId], (err3, existing) => {
            if (!err3 && !existing) {
              const msgAr = `استحقاق ذمة: مبلغ ${sale.remainingAmount} للعميل ${sale.customerName || '—'} (فاتورة #${sale.id})`;
              const msgEn = `Payment due: ${sale.remainingAmount} for ${sale.customerName || '—'} (Invoice #${sale.id})`;
              insertNotification(db, 'payment_due', 'موعد استحقاق ذمة', 'Payment Due', msgAr, msgEn, 'high', String(sale.id), employeeId, () => {
                pending--;
                if (pending === 0) runQuery(cb);
              });
            } else {
              pending--;
              if (pending === 0) runQuery(cb);
            }
          });
        });
      }
    );
  };

  runQuery((err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    ensurePaymentDueNotifications(err, rows, (err2, finalRows) => {
      if (err2) return res.status(400).json({ error: err2.message });
      const result = (finalRows || rows).map(row => ({
        ...row,
        id: String(row.id),
        isRead: row.isRead === 1,
      }));
      res.json(result);
    });
  });
});

app.post('/notifications', (req, res) => {
  const { type, titleAr, titleEn, messageAr, messageEn, date, isRead, priority, relatedId, employeeId } = req.body;
  const sql = `INSERT INTO notifications (type, titleAr, titleEn, messageAr, messageEn, date, isRead, priority, relatedId, employeeId) 
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  db.run(sql, [type, titleAr, titleEn, messageAr, messageEn, date || new Date().toISOString(), isRead ? 1 : 0, priority, relatedId, employeeId || null], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: String(this.lastID), ...req.body });
  });
});

app.patch('/notifications/:id/read', (req, res) => {
  // المطلوب: الإشعار بعد رؤيته يختفي ولا يبقى متراكم
  const sql = 'DELETE FROM notifications WHERE id = ?';
  db.run(sql, [req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: req.params.id, deleted: true });
  });
});

app.patch('/notifications/read-all', (req, res) => {
  const isAdminUser = isAdminEmployeeRole(req.auth?.role);
  const employeeId = isAdminUser ? null : String(req.auth?.id || '').trim();
  let sql, params;
  if (isAdminUser) {
    sql = "DELETE FROM notifications WHERE NULLIF(TRIM(CAST(employeeId AS TEXT)), '') IS NULL";
    params = [];
  } else if (employeeId) {
    sql = "DELETE FROM notifications WHERE NULLIF(TRIM(CAST(employeeId AS TEXT)), '') IS NOT NULL AND TRIM(CAST(employeeId AS TEXT)) = ?";
    params = [employeeId];
  } else {
    sql = 'DELETE FROM notifications WHERE 1=0';
    params = [];
  }
  db.run(sql, params, function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ message: 'All cleared' });
  });
});

app.delete('/notifications/:id', (req, res) => {
  const sql = 'DELETE FROM notifications WHERE id = ?';
  db.run(sql, [req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ message: 'Deleted' });
  });
});

// --- Customers ---

function canManageAllCustomers(req) {
  return canManageScope(req, 'manage_customers');
}

function getCustomerScopeSql(req) {
  const scopedId = resolveEmployeeListScope(req, 'manage_customers');
  const scope = sqlEmployeeMatch('employeeId', scopedId);
  return {
    sql: `SELECT * FROM customers${scope.sql} ORDER BY name`,
    params: scope.params,
  };
}

app.get('/customers', (req, res) => {
  const { sql, params } = getCustomerScopeSql(req);
  db.all(sql, params, (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(rows.map(row => ({ ...row, id: String(row.id) })));
  });
});

/**
 * كشف حساب العميل: حركة مدين/دائن عبر فترة زمنية اختيارية مع رصيد افتتاحي ورصيد ختامي.
 * - كل فاتورة بيع => مدين (على العميل) بقيمة إجمالي الفاتورة
 * - كل دفعة (sale_payments) => دائن (للعميل)
 * تُستثنى الفواتير الملغاة والمعلّقة وغير المعتمدة من الحساب.
 * الموظف العادي يرى فواتيره فقط لهذا العميل؛ المدير/صاحب manage_sales يرى الكل.
 */
app.get('/customers/:id/statement', (req, res) => {
  const customerId = String(req.params.id || '').trim();
  if (!customerId) return res.status(400).json({ error: 'Customer id required' });

  const dateFrom = req.query.dateFrom ? String(req.query.dateFrom).slice(0, 10) : null;
  const dateTo = req.query.dateTo ? String(req.query.dateTo).slice(0, 10) : null;

  const canSeeAllSales = canManageScope(req, 'manage_sales');
  const empId = canSeeAllSales ? null : String(req.auth?.id || '').trim();

  db.get(
    'SELECT * FROM customers WHERE CAST(id AS TEXT) = CAST(? AS TEXT)',
    [customerId],
    (custErr, customer) => {
      if (custErr) return res.status(400).json({ error: custErr.message });

      let salesScope = '';
      const salesParams = [customerId];
      if (empId) {
        salesScope = ' AND CAST(employeeId AS TEXT) = CAST(? AS TEXT)';
        salesParams.push(empId);
      }
      const excludeStatuses =
        "COALESCE(status, '') NOT IN ('ملغي', 'cancelled', 'suspended', 'pending_approval')";
      const salesSql =
        `SELECT id, total, discount, paidAmount, remainingAmount, paymentMethod, status, createdAt, employeeName ` +
        `FROM sales WHERE CAST(customerId AS TEXT) = CAST(? AS TEXT) AND ${excludeStatuses}${salesScope} ` +
        `ORDER BY createdAt ASC, id ASC`;

      db.all(salesSql, salesParams, (sErr, sales) => {
        if (sErr) return res.status(400).json({ error: sErr.message });
        const saleRows = sales || [];
        const saleIds = saleRows.map((s) => s.id);

        const fetchPayments = (cb) => {
          if (saleIds.length === 0) return cb(null, []);
          const placeholders = saleIds.map(() => '?').join(',');
          db.all(
            `SELECT saleId, amount, date, payMethod FROM sale_payments WHERE saleId IN (${placeholders}) ORDER BY date ASC, id ASC`,
            saleIds,
            cb
          );
        };

        fetchPayments((pErr, payments) => {
          if (pErr) return res.status(400).json({ error: pErr.message });

          const dayOf = (d) => String(d || '').slice(0, 10);
          const isBefore = (d) => (dateFrom ? dayOf(d) < dateFrom : false);
          const inRange = (d) => {
            const day = dayOf(d);
            if (dateFrom && day < dateFrom) return false;
            if (dateTo && day > dateTo) return false;
            return true;
          };

          let opening = 0;
          const events = [];

          saleRows.forEach((s) => {
            const amt = Number(s.total) || 0;
            if (isBefore(s.createdAt)) {
              opening += amt;
            } else if (inRange(s.createdAt)) {
              events.push({
                date: s.createdAt,
                type: 'invoice',
                invoiceId: String(s.id),
                description: `فاتورة بيع #${s.id}`,
                paymentMethod: s.paymentMethod || null,
                debit: amt,
                credit: 0,
              });
            }
          });

          (payments || []).forEach((p) => {
            const amt = Number(p.amount) || 0;
            if (amt <= 0) return;
            if (isBefore(p.date)) {
              opening -= amt;
            } else if (inRange(p.date)) {
              events.push({
                date: p.date,
                type: 'payment',
                invoiceId: String(p.saleId),
                description: `دفعة على فاتورة #${p.saleId}`,
                paymentMethod: p.payMethod || null,
                debit: 0,
                credit: amt,
              });
            }
          });

          events.sort((a, b) => String(a.date).localeCompare(String(b.date)));

          let balance = opening;
          let totalDebit = 0;
          let totalCredit = 0;
          const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
          const transactions = events.map((e) => {
            balance += e.debit - e.credit;
            totalDebit += e.debit;
            totalCredit += e.credit;
            return {
              date: e.date,
              type: e.type,
              invoiceId: e.invoiceId,
              description: e.description,
              paymentMethod: e.paymentMethod,
              debit: round2(e.debit),
              credit: round2(e.credit),
              balance: round2(balance),
            };
          });

          res.json({
            customer: customer
              ? {
                  id: String(customer.id),
                  name: customer.name || null,
                  phone: customer.phone || null,
                  shopName: customer.shopName || null,
                }
              : { id: customerId, name: null, phone: null, shopName: null },
            dateFrom,
            dateTo,
            openingBalance: round2(opening),
            transactions,
            totals: { debit: round2(totalDebit), credit: round2(totalCredit) },
            closingBalance: round2(balance),
          });
        });
      });
    }
  );
});

app.post('/customers', (req, res) => {
  const { name, phone, email, address, notes, shopName } = req.body;
  const actor = actorEmployeeFields(req, 'manage_customers');
  const employeeId = actor.employeeId;
  const employeeName = actor.employeeName;
  const sql = `INSERT INTO customers (name, phone, email, address, notes, shopName, employeeId, employeeName)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
  const params = [name, phone, email, address, notes, shopName || null, employeeId || null, employeeName || null];
  db.run(sql, params, function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({
      id: String(this.lastID),
      name,
      phone,
      email,
      address,
      notes,
      shopName: shopName || null,
      employeeId: employeeId || null,
      employeeName: employeeName || null,
      totalPurchases: 0,
      lastPurchaseDate: null,
    });
  });
});

app.put('/customers/:id', (req, res) => {
  const { name, phone, email, address, notes, shopName } = req.body;
  const applyUpdate = () => {
    const sql = 'UPDATE customers SET name = ?, phone = ?, email = ?, address = ?, notes = ?, shopName = ? WHERE id = ?';
    const params = [name, phone, email, address, notes, shopName || null, req.params.id];
    db.run(sql, params, function(err) {
      if (err) return res.status(400).json({ error: err.message });
      res.json({ id: req.params.id, name, phone, email, address, notes, shopName: shopName || null });
    });
  };
  if (canManageAllCustomers(req)) return applyUpdate();
  db.get('SELECT employeeId FROM customers WHERE id = ?', [req.params.id], (gErr, row) => {
    if (gErr) return res.status(400).json({ error: gErr.message });
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (String(row.employeeId || '') !== String(req.auth?.id || '')) {
      return res.status(403).json({ error: 'Cannot edit another employee\'s customer' });
    }
    applyUpdate();
  });
});

app.delete('/customers/:id', (req, res) => {
  const runDelete = () => {
    db.run('DELETE FROM customers WHERE id = ?', [req.params.id], function(err) {
      if (err) return res.status(400).json({ error: err.message });
      res.json({ message: 'Deleted' });
    });
  };
  if (canManageAllCustomers(req)) return runDelete();
  db.get('SELECT employeeId FROM customers WHERE id = ?', [req.params.id], (gErr, row) => {
    if (gErr) return res.status(400).json({ error: gErr.message });
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (String(row.employeeId || '') !== String(req.auth?.id || '')) {
      return res.status(403).json({ error: 'Cannot delete another employee\'s customer' });
    }
    runDelete();
  });
});

// --- Suppliers ---

app.get('/suppliers', (req, res) => {
  const sql = 'SELECT * FROM suppliers ORDER BY name';
  db.all(sql, [], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(rows.map(row => ({ ...row, id: String(row.id) })));
  });
});

app.post('/suppliers', (req, res) => {
  const { name, phone, email, address, notes } = req.body;
  const sql = 'INSERT INTO suppliers (name, phone, email, address, notes, createdAt) VALUES (?, ?, ?, ?, ?, ?)';
  db.run(sql, [name, phone, email, address, notes, new Date().toISOString()], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: String(this.lastID), ...req.body });
  });
});

app.put('/suppliers/:id', (req, res) => {
  const { name, phone, email, address, notes } = req.body;
  const sql = 'UPDATE suppliers SET name = ?, phone = ?, email = ?, address = ?, notes = ? WHERE id = ?';
  db.run(sql, [name, phone, email, address, notes, req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: req.params.id, ...req.body });
  });
});

app.delete('/suppliers/:id', (req, res) => {
  const sql = 'DELETE FROM suppliers WHERE id = ?';
  db.run(sql, [req.params.id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ message: 'Deleted' });
  });
});

// --- Accounting ---

const getPeriodFilter = (period, dateColumn) => {
  const now = new Date();
  let startDate;

  if (period === 'today') {
    startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  } else if (period === 'thisWeek') {
    const day = now.getDay(); // 0 is Sunday
    const diff = now.getDate() - day + (day === 0 ? -6 : 1); // Monday of current week
    const monday = new Date(now.getFullYear(), now.getMonth(), diff);
    startDate = monday.toISOString();
  } else if (period === 'thisMonth') {
    startDate = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  } else if (period === 'thisYear') {
    startDate = new Date(now.getFullYear(), 0, 1).toISOString();
  }

  return startDate ? `${dateColumn} >= '${startDate}'` : '1=1';
};

// Returns { filter, params } for use with parameterized queries. Use for dashboard when dateFrom/dateTo provided.
const getDateRangeFilter = (period, dateFrom, dateTo, dateColumn) => {
  const fromRaw = dateFrom != null && String(dateFrom).trim() !== '' ? String(dateFrom).trim() : '';
  const toRaw = dateTo != null && String(dateTo).trim() !== '' ? String(dateTo).trim() : '';

  if (fromRaw || toRaw) {
    if (fromRaw && toRaw) {
      let fromD = new Date(fromRaw);
      let toD = new Date(toRaw);
      if (Number.isNaN(fromD.getTime()) || Number.isNaN(toD.getTime())) {
        const filter = getPeriodFilter(period, dateColumn);
        return { filter, params: [] };
      }
      if (fromD > toD) {
        const tmp = fromD;
        fromD = toD;
        toD = tmp;
      }
      // إن وصل تاريخ "إلى" عند منتصف الليل (تقويم فقط) نضمّن كامل ذلك اليوم
      if (
        toD.getUTCHours() === 0 &&
        toD.getUTCMinutes() === 0 &&
        toD.getUTCSeconds() === 0 &&
        toD.getUTCMilliseconds() === 0
      ) {
        toD.setUTCHours(23, 59, 59, 999);
      }
      return { filter: `${dateColumn} >= ? AND ${dateColumn} <= ?`, params: [fromD.toISOString(), toD.toISOString()] };
    }
    if (fromRaw) {
      const fromD = new Date(fromRaw);
      if (Number.isNaN(fromD.getTime())) {
        const filter = getPeriodFilter(period, dateColumn);
        return { filter, params: [] };
      }
      return { filter: `${dateColumn} >= ?`, params: [fromD.toISOString()] };
    }
    const toD = new Date(toRaw);
    if (Number.isNaN(toD.getTime())) {
      const filter = getPeriodFilter(period, dateColumn);
      return { filter, params: [] };
    }
    if (
      toD.getUTCHours() === 0 &&
      toD.getUTCMinutes() === 0 &&
      toD.getUTCSeconds() === 0 &&
      toD.getUTCMilliseconds() === 0
    ) {
      toD.setUTCHours(23, 59, 59, 999);
    }
    return { filter: `${dateColumn} <= ?`, params: [toD.toISOString()] };
  }
  const filter = getPeriodFilter(period, dateColumn);
  return { filter, params: [] };
};

app.get('/accounting/financial', (req, res) => {
  const { employeeId, period } = req.query;
  
  const salesFilter = getPeriodFilter(period, 'createdAt');
  const salesFilterForJoins = getPeriodFilter(period, 's.createdAt');
  const expensesFilter = getPeriodFilter(period, 'date');
  const returnsFilter = getPeriodFilter(period, 'date');
  
  const empFilterSales = employeeId && employeeId !== 'all' ? `AND employeeId = '${employeeId}'` : '';
  const empFilterExpenses = employeeId && employeeId !== 'all' ? `AND employeeId = '${employeeId}'` : '';
  const empFilterReturns = employeeId && employeeId !== 'all' ? `AND employeeId = '${employeeId}'` : '';

  const statusFilter = `AND COALESCE(status, '') NOT IN ('cancelled', 'ملغي')`;
  const returnAggJoinsFin = `
      FROM return_items ri
      JOIN returns r ON ri.returnId = r.id
      LEFT JOIN products p ON (CAST(ri.productId AS TEXT) NOT LIKE 'ext:%') AND CAST(p.id AS TEXT) = CAST(ri.productId AS TEXT)
      LEFT JOIN external_purchases ep ON CAST(ri.productId AS TEXT) LIKE 'ext:%' AND CAST(ep.id AS TEXT) = TRIM(REPLACE(CAST(ri.productId AS TEXT), 'ext:', ''))`;
  const returnAggWhereFin = `(r.status = 'مقبول' OR r.status = 'مقبول – تم الإخراج') AND ${returnsFilter.replace('date', 'r.date')} ${empFilterReturns.replace('employeeId', 'r.employeeId')} AND ${SQL_RETURN_COUNTS_IN_REVENUE_NET}`;
  const returnAggSqlFin = isSqlServer
    ? `SELECT
         COALESCE(SUM(src.returnSalesValue), 0) as returnSalesValue,
         COALESCE(SUM(src.returnCogsValue), 0) as returnCogsValue
       FROM (
         SELECT
           ri.quantity * (${SQL_RETURN_LINE_PRICE}) as returnSalesValue,
           ri.quantity * (${SQL_RETURN_LINE_COST}) as returnCogsValue
         ${returnAggJoinsFin}
         WHERE ${returnAggWhereFin}
       ) src`
    : `SELECT
         COALESCE(SUM(ri.quantity * (${SQL_RETURN_LINE_PRICE})), 0) as returnSalesValue,
         COALESCE(SUM(ri.quantity * (${SQL_RETURN_LINE_COST})), 0) as returnCogsValue
       ${returnAggJoinsFin}
       WHERE ${returnAggWhereFin}`;

  const queries = {
    sales: `SELECT * FROM sales WHERE ${salesFilter} ${empFilterSales} ${statusFilter}`,
    expenses: `SELECT * FROM expenses WHERE ${expensesFilter} ${empFilterExpenses}`,
    externalPurchases: `SELECT * FROM external_purchases WHERE status = 'معلق' AND ${getPeriodFilter(period, 'date')}`,
    saleItems: `SELECT si.quantity, COALESCE(si.cost, p.cost) as cost FROM sale_items si JOIN products p ON CAST(p.id AS TEXT) = CAST(si.productId AS TEXT) AND CAST(si.productId AS TEXT) NOT LIKE 'ext:%' JOIN sales s ON si.saleId = s.id WHERE ${salesFilterForJoins} ${empFilterSales.replace('employeeId', 's.employeeId')} AND COALESCE(s.status, '') NOT IN ('cancelled', 'ملغي')`
  };

  Promise.all([
    new Promise((resolve, reject) => db.all(queries.sales, [], (err, rows) => err ? reject(err) : resolve(rows))),
    new Promise((resolve, reject) => db.all(queries.expenses, [], (err, rows) => err ? reject(err) : resolve(rows))),
    new Promise((resolve, reject) => db.all(queries.externalPurchases, [], (err, rows) => err ? reject(err) : resolve(rows))),
    new Promise((resolve, reject) => db.all(returnAggSqlFin, [], (err, rows) => err ? reject(err) : resolve(rows))),
    new Promise((resolve, reject) => db.all(queries.saleItems, [], (err, rows) => err ? reject(err) : resolve(rows)))
  ]).then(([sales, expenses, externalPurchases, returnAggRows, saleItems]) => {
    const grossSalesTotal = sales.reduce((sum, s) => sum + s.total, 0);
    const cashSales = sales.filter(s => s.paymentMethod === 'cash').reduce((sum, s) => sum + s.total, 0);
    const installmentSales = sales.filter(s => s.paymentMethod === 'installment').reduce((sum, s) => sum + s.total, 0);
    const totalExpenses = expenses.reduce((sum, e) => sum + e.amount, 0);

    const totalCosts = saleItems.reduce((sum, item) => sum + (item.cost * item.quantity), 0);

    const retRow = returnAggRows[0] || {};
    const returnsSaleVal = Number(retRow.returnSalesValue) || 0;
    const returnsCogsVal = Number(retRow.returnCogsValue) || 0;
    const totalSales = Math.max(0, grossSalesTotal - returnsSaleVal);
    const netCosts = Math.max(0, totalCosts - returnsCogsVal);

    const grossProfit = totalSales - netCosts;
    const netProfit = grossProfit - totalExpenses;
    const receivables = sales.reduce((sum, s) => sum + (s.remainingAmount || 0), 0);
    const payables = externalPurchases.reduce((sum, p) => sum + p.totalCost, 0);
    const discounts = sales.reduce((sum, s) => sum + (s.discount || 0), 0);

    res.json({
      totalSales,
      cashSales,
      installmentSales,
      totalExpenses,
      totalCosts: netCosts,
      grossProfit,
      netProfit,
      receivables,
      payables,
      returns: returnsSaleVal,
      discounts
    });
  }).catch(err => res.status(500).json({ error: err.message }));
});

app.get('/accounting/inventory', (req, res) => {
  const { employeeId } = req.query;
  
  if (employeeId && employeeId !== 'all') {
    // Reuse logic from /employee-warehouses for specific employee
    // For brevity, I'll copy the logic but simplified for value calculation
    const sqlWithdrawals = `
      SELECT wi.*, p.cost 
      FROM withdrawal_items wi 
      JOIN withdrawals w ON w.id = wi.withdrawalId 
      JOIN products p ON CAST(p.id AS TEXT) = CAST(wi.productId AS TEXT) AND CAST(wi.productId AS TEXT) NOT LIKE 'ext:%'
      WHERE w.employeeId = ?
      ORDER BY w.date ASC
    `;
    const sqlSales = `
      SELECT si.* 
      FROM sale_items si 
      JOIN sales s ON s.id = si.saleId 
      WHERE s.employeeId = ?
      ORDER BY s.createdAt ASC
    `;
    
    Promise.all([
      new Promise((resolve, reject) => db.all(sqlWithdrawals, [employeeId], (err, rows) => err ? reject(err) : resolve(rows))),
      new Promise((resolve, reject) => db.all(sqlSales, [employeeId], (err, rows) => err ? reject(err) : resolve(rows)))
    ]).then(([withdrawals, sales]) => {
      // FIFO Logic to calculate remaining stock
      const productWithdrawals = {};
      withdrawals.forEach(w => {
        if (!productWithdrawals[w.productId]) productWithdrawals[w.productId] = [];
        productWithdrawals[w.productId].push({ ...w, remainingQuantity: w.quantity });
      });
      
      sales.forEach(sale => {
        const batches = productWithdrawals[sale.productId];
        if (batches) {
          let qty = sale.quantity;
          for (const batch of batches) {
            if (qty <= 0) break;
            const take = Math.min(batch.remainingQuantity, qty);
            batch.remainingQuantity -= take;
            qty -= take;
          }
        }
      });
      
      const inventory = [];
      Object.values(productWithdrawals).forEach(batches => {
        batches.forEach(batch => {
          if (batch.remainingQuantity > 0) {
            inventory.push({
              id: batch.productId,
              name: batch.name,
              category: 'General', // We didn't fetch category in withdrawal_items
              stock: batch.remainingQuantity,
              costPrice: batch.cost,
              sellPrice: batch.minSellPrice, // Using minSellPrice as reference
              totalValue: batch.remainingQuantity * batch.cost
            });
          }
        });
      });
      
      // Group by product ID to avoid duplicates in list
      const aggregatedInventory = {};
      inventory.forEach(item => {
        if (!aggregatedInventory[item.id]) {
          aggregatedInventory[item.id] = { ...item };
        } else {
          aggregatedInventory[item.id].stock += item.stock;
          aggregatedInventory[item.id].totalValue += item.totalValue;
        }
      });
      
      res.json(Object.values(aggregatedInventory));
    }).catch(err => res.status(500).json({ error: err.message }));
    
  } else {
    // Global inventory
    const sql = 'SELECT * FROM products';
    db.all(sql, [], (err, products) => {
      if (err) return res.status(400).json({ error: err.message });
      const inventory = products.map(p => ({
        id: String(p.id),
        name: p.name,
        category: p.category,
        stock: p.stock,
        costPrice: p.cost,
        sellPrice: p.priceVip, // Using VIP price as reference
        totalValue: p.stock * p.cost
      }));
      res.json(inventory);
    });
  }
});

app.get('/accounting/expenses-breakdown', (req, res) => {
  const { period } = req.query;
  const filter = getPeriodFilter(period, 'date');
  const sql = `SELECT category as name, SUM(amount) as amount FROM expenses WHERE ${filter} GROUP BY category`;
  
  db.all(sql, [], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(rows);
  });
});

app.get('/accounting/revenue-breakdown', (req, res) => {
  const { period } = req.query;
  const filter = getPeriodFilter(period, 's.createdAt');
  // Need to join sales and sale_items and products to get category
  const sql = `
    SELECT p.category as name, SUM(si.price * si.quantity) as amount 
    FROM sale_items si 
    JOIN sales s ON si.saleId = s.id 
    JOIN products p ON CAST(p.id AS TEXT) = CAST(si.productId AS TEXT) AND CAST(si.productId AS TEXT) NOT LIKE 'ext:%' 
    WHERE ${filter} AND COALESCE(s.status, '') NOT IN ('cancelled', 'ملغي')
    GROUP BY p.category
  `;
  
  db.all(sql, [], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(rows);
  });
});

app.get('/accounting/monthly-performance', (req, res) => {
  const year = new Date().getFullYear();
  const startDate = `${year}-01-01`;
  const endDate = `${year}-12-31`;
  
  // مبيعات المعروضة في الرسم: للذمة نحسب المدفوع فقط، غير ذلك إجمالي الفاتورة
  // GROUP BY must repeat the month expression — SQL Server does not allow grouping by the SELECT alias `month`.
  const sqlSales = `SELECT SUBSTR(createdAt, 6, 2) as month, SUM(CASE WHEN COALESCE(paymentMethod,'') = 'credit' THEN COALESCE(paidAmount,0) ELSE COALESCE(total,0) END) as sales FROM sales WHERE createdAt BETWEEN ? AND ? AND COALESCE(status, '') NOT IN ('cancelled', 'ملغي') GROUP BY SUBSTR(createdAt, 6, 2)`;
  const sqlExpenses = `SELECT SUBSTR(date, 6, 2) as month, SUM(amount) as expenses FROM expenses WHERE date BETWEEN ? AND ? GROUP BY SUBSTR(date, 6, 2)`;
  // Costs calculation is harder in SQL directly with SQLite without complex joins, let's do approximations or simplified
  // We'll calculate costs from sale_items
  const sqlCosts = `
    SELECT SUBSTR(s.createdAt, 6, 2) as month, SUM(si.quantity * p.cost) as costs 
    FROM sale_items si 
    JOIN sales s ON si.saleId = s.id 
    JOIN products p ON CAST(p.id AS TEXT) = CAST(si.productId AS TEXT) AND CAST(si.productId AS TEXT) NOT LIKE 'ext:%' 
    WHERE s.createdAt BETWEEN ? AND ? AND COALESCE(s.status, '') NOT IN ('cancelled', 'ملغي')
    GROUP BY SUBSTR(s.createdAt, 6, 2)
  `;
  const sqlReturnByMonth = isSqlServer
    ? `
    SELECT src.month, COALESCE(SUM(src.retSales), 0) as retSales, COALESCE(SUM(src.retCogs), 0) as retCogs
    FROM (
      SELECT SUBSTRING(r.date, 6, 2) as month,
        ri.quantity * (${SQL_RETURN_LINE_PRICE}) as retSales,
        ri.quantity * (${SQL_RETURN_LINE_COST}) as retCogs
      FROM return_items ri
      JOIN returns r ON ri.returnId = r.id
      LEFT JOIN products p ON (CAST(ri.productId AS TEXT) NOT LIKE 'ext:%') AND CAST(p.id AS TEXT) = CAST(ri.productId AS TEXT)
      LEFT JOIN external_purchases ep ON CAST(ri.productId AS TEXT) LIKE 'ext:%' AND CAST(ep.id AS TEXT) = TRIM(REPLACE(CAST(ri.productId AS TEXT), 'ext:', ''))
      WHERE r.date BETWEEN ? AND ? AND (r.status = 'مقبول' OR r.status = 'مقبول – تم الإخراج') AND ${SQL_RETURN_COUNTS_IN_REVENUE_NET}
    ) src
    GROUP BY src.month
  `
    : `
    SELECT SUBSTR(r.date, 6, 2) as month,
      COALESCE(SUM(ri.quantity * (${SQL_RETURN_LINE_PRICE})), 0) as retSales,
      COALESCE(SUM(ri.quantity * (${SQL_RETURN_LINE_COST})), 0) as retCogs
    FROM return_items ri
    JOIN returns r ON ri.returnId = r.id
    LEFT JOIN products p ON (CAST(ri.productId AS TEXT) NOT LIKE 'ext:%') AND CAST(p.id AS TEXT) = CAST(ri.productId AS TEXT)
    LEFT JOIN external_purchases ep ON CAST(ri.productId AS TEXT) LIKE 'ext:%' AND CAST(ep.id AS TEXT) = TRIM(REPLACE(CAST(ri.productId AS TEXT), 'ext:', ''))
    WHERE r.date BETWEEN ? AND ? AND (r.status = 'مقبول' OR r.status = 'مقبول – تم الإخراج') AND ${SQL_RETURN_COUNTS_IN_REVENUE_NET}
    GROUP BY month
  `;

  Promise.all([
    new Promise((resolve, reject) => db.all(sqlSales, [startDate, endDate], (err, rows) => err ? reject(err) : resolve(rows))),
    new Promise((resolve, reject) => db.all(sqlExpenses, [startDate, endDate], (err, rows) => err ? reject(err) : resolve(rows))),
    new Promise((resolve, reject) => db.all(sqlCosts, [startDate, endDate], (err, rows) => err ? reject(err) : resolve(rows))),
    new Promise((resolve, reject) => db.all(sqlReturnByMonth, [startDate, endDate], (err, rows) => err ? reject(err) : resolve(rows)))
  ]).then(([salesRows, expensesRows, costsRows, returnRows]) => {
    const months = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
    const monthNames = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
    
    const result = months.map((m, index) => {
      const sales = salesRows.find(r => r.month === m)?.sales || 0;
      const expenses = expensesRows.find(r => r.month === m)?.expenses || 0;
      const costs = costsRows.find(r => r.month === m)?.costs || 0;
      const retRow = returnRows.find(r => r.month === m) || {};
      const retSales = Number(retRow.retSales) || 0;
      const retCogs = Number(retRow.retCogs) || 0;
      const netSales = Math.max(0, sales - retSales);
      const netCosts = Math.max(0, costs - retCogs);
      const profit = netSales - netCosts - expenses;
      
      return {
        month: monthNames[index],
        sales: netSales,
        expenses,
        costs: netCosts,
        profit
      };
    });
    
    res.json(result);
  }).catch(err => res.status(500).json({ error: err.message }));
});

// GET /accounting/dashboard - full dashboard for new Accounting UI (admin + per-employee + inventory)
app.get('/accounting/dashboard', (req, res) => {
  const { period = 'thisMonth', dateFrom, dateTo } = req.query;
  const salesDateFilter = getDateRangeFilter(period, dateFrom, dateTo, 's.createdAt');
  const salesDateFilterNoAlias = getDateRangeFilter(period, dateFrom, dateTo, 'createdAt');
  const expensesDateFilter = getDateRangeFilter(period, dateFrom, dateTo, 'e.date');
  const returnsDateFilter = getDateRangeFilter(period, dateFrom, dateTo, 'r.date');
  const extPurchDateFilter = getDateRangeFilter(period, dateFrom, dateTo, 'ep.date');
  const withdrawalDateFilter = getDateRangeFilter(period, dateFrom, dateTo, "COALESCE(w.createdAt, w.date)");
  const transferDateFilter = getDateRangeFilter(period, dateFrom, dateTo, 't.date');

  const statusFilter = `AND COALESCE(s.status, '') NOT IN ('cancelled', 'ملغي')`;
  const statusFilterNoAlias = `AND COALESCE(status, '') NOT IN ('cancelled', 'ملغي')`;
  const returnsStatusFilter = `AND (r.status = 'مقبول' OR r.status = 'مقبول – تم الإخراج')`;
  const adminEmployeeIdsSubquery = `(SELECT TRIM(CAST(id AS TEXT)) FROM employees WHERE LOWER(TRIM(COALESCE(role, ''))) = 'admin' OR TRIM(COALESCE(role, '')) = 'مدير النظام')`;
  const adminEmployeeFilter = `(s.employeeId IS NULL OR TRIM(CAST(s.employeeId AS TEXT)) = '' OR TRIM(CAST(s.employeeId AS TEXT)) IN ${adminEmployeeIdsSubquery})`;
  const adminEmployeeFilterNoAlias = `(employeeId IS NULL OR TRIM(CAST(employeeId AS TEXT)) = '' OR TRIM(CAST(employeeId AS TEXT)) IN ${adminEmployeeIdsSubquery})`;
  const adminExpenseFilter = `(e.employeeId IS NULL OR TRIM(CAST(e.employeeId AS TEXT)) = '' OR TRIM(CAST(e.employeeId AS TEXT)) IN ${adminEmployeeIdsSubquery})`;
  const adminReturnFilter = `(r.employeeId IS NULL OR TRIM(CAST(r.employeeId AS TEXT)) = '' OR TRIM(CAST(r.employeeId AS TEXT)) IN ${adminEmployeeIdsSubquery})`;
  const adminExtPurchFilter = `(ep.employeeId IS NULL OR TRIM(CAST(ep.employeeId AS TEXT)) = '' OR TRIM(CAST(ep.employeeId AS TEXT)) IN ${adminEmployeeIdsSubquery})`;

  function run(sql, params = []) {
    return new Promise((resolve, reject) => {
      db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows || []));
    });
  }

  run('SELECT SUM(stock * cost) as val FROM products').then(warehouseRows => {
    const adminWarehouseValue = Number(warehouseRows[0]?.val) || 0;
    // Treat admin activity as "admin account" even when employeeId is filled (admin user selling/adding expenses).
    const adminSalesSql = `SELECT s.id, s.total, s.remainingAmount FROM sales s WHERE ${adminEmployeeFilter} AND ${salesDateFilter.filter} ${statusFilter}`;
    const adminSaleItemsSql = `SELECT si.quantity, COALESCE(si.cost, p.cost) as cost FROM sale_items si JOIN products p ON CAST(p.id AS TEXT) = CAST(si.productId AS TEXT) AND CAST(si.productId AS TEXT) NOT LIKE 'ext:%' JOIN sales s ON si.saleId = s.id WHERE ${adminEmployeeFilter} AND ${salesDateFilter.filter} ${statusFilter}`;
    const adminSaleItemsExtSql = `SELECT si.quantity, COALESCE(si.cost, 0) as cost FROM sale_items si JOIN sales s ON si.saleId = s.id WHERE ${adminEmployeeFilter} AND CAST(si.productId AS TEXT) LIKE 'ext:%' AND ${salesDateFilter.filter} ${statusFilter}`;
    const adminExpensesSql = `SELECT SUM(e.amount) as total FROM expenses e WHERE ${adminExpenseFilter} AND ${expensesDateFilter.filter}`;
    const returnAggJoins = `
      FROM return_items ri
      JOIN returns r ON ri.returnId = r.id
      LEFT JOIN products p ON (CAST(ri.productId AS TEXT) NOT LIKE 'ext:%') AND CAST(p.id AS TEXT) = CAST(ri.productId AS TEXT)
      LEFT JOIN external_purchases ep ON CAST(ri.productId AS TEXT) LIKE 'ext:%' AND CAST(ep.id AS TEXT) = TRIM(REPLACE(CAST(ri.productId AS TEXT), 'ext:', ''))`;
    const adminReturnsWhere = `${adminReturnFilter} AND ${returnsDateFilter.filter} ${returnsStatusFilter} AND ${SQL_RETURN_COUNTS_IN_REVENUE_NET}`;
    const adminReturnsSql = isSqlServer
      ? `SELECT
           COALESCE(SUM(src.returnSalesValue), 0) as returnSalesValue,
           COALESCE(SUM(src.returnCogsValue), 0) as returnCogsValue
         FROM (
           SELECT
             ri.quantity * (${SQL_RETURN_LINE_PRICE}) as returnSalesValue,
             ri.quantity * (${SQL_RETURN_LINE_COST}) as returnCogsValue
           ${returnAggJoins}
           WHERE ${adminReturnsWhere}
         ) src`
      : `SELECT
           COALESCE(SUM(ri.quantity * (${SQL_RETURN_LINE_PRICE})), 0) as returnSalesValue,
           COALESCE(SUM(ri.quantity * (${SQL_RETURN_LINE_COST})), 0) as returnCogsValue
         ${returnAggJoins}
         WHERE ${adminReturnsWhere}`;
    const adminExtPurchSql = `SELECT SUM(ep.totalCost) as total FROM external_purchases ep WHERE ${adminExtPurchFilter} AND ep.status IN ('معلق', 'قيد التنفيذ') AND ${extPurchDateFilter.filter}`;
    const adminExtPurchCompletedSql = `SELECT SUM(ep.totalCost) as total FROM external_purchases ep WHERE ${adminExtPurchFilter} AND ep.status = 'مكتمل' AND ${extPurchDateFilter.filter}`;

    Promise.all([
      run(adminSalesSql, salesDateFilter.params),
      run(adminSaleItemsSql, salesDateFilter.params),
      run(adminSaleItemsExtSql, salesDateFilter.params),
      run(adminExpensesSql, expensesDateFilter.params),
      run(adminReturnsSql, returnsDateFilter.params),
      run(adminExtPurchSql, extPurchDateFilter.params),
      run(adminExtPurchCompletedSql, extPurchDateFilter.params)
    ]).then(([adminSales, adminSaleItems, adminSaleItemsExt, adminExpenses, adminReturns, adminExtPurch, adminExtCompl]) => {
      const adminTotalSales = (adminSales || []).reduce((s, r) => s + (r.total || 0), 0);
      const adminCogsRegular = (adminSaleItems || []).reduce((s, r) => s + (r.quantity * (r.cost || 0)), 0);
      const adminCogsExt = (adminSaleItemsExt || []).reduce((s, r) => s + (r.quantity * (r.cost || 0)), 0);
      const adminCogs = adminCogsRegular + adminCogsExt;
      const adminReturnsRow = adminReturns[0] || {};
      const adminReturnsSaleVal = Number(adminReturnsRow.returnSalesValue) || 0;
      const adminReturnsCogsVal = Number(adminReturnsRow.returnCogsValue) || 0;
      const adminNetSales = Math.max(0, adminTotalSales - adminReturnsSaleVal);
      const adminNetCogs = Math.max(0, adminCogs - adminReturnsCogsVal);

      return run(`SELECT COALESCE(SUM(remainingAmount), 0) as val FROM sales WHERE ${adminEmployeeFilterNoAlias} AND COALESCE(remainingAmount, 0) > 0 ${statusFilterNoAlias} AND (${salesDateFilterNoAlias.filter})`, salesDateFilterNoAlias.params).then(adminRecRows => {
        const adminReceivables = Number(adminRecRows[0]?.val) || 0;
        return run(`SELECT COALESCE(SUM(totalCost), 0) as val FROM product_stock_additions`).then(addRows => {
        const cumulativeAddedCosts = Number(addRows[0]?.val) || 0;

        const adminExpTotal = Number(adminExpenses[0]?.total) || 0;
        const adminData = {
          // "إجمالي التكاليف (شامل)" المطلوب = تراكمي لتكاليف المنتجات التي تمت إضافتها (يزيد فقط)
          purchaseCosts: cumulativeAddedCosts,
          expensesCosts: adminExpTotal,
          adminWarehouseValue,
          // صافي المبيعات بعد خصم قيمة المرتجعات؛ الربح يخصم COGS والمصروفات
          adminSales: adminNetSales,
          adminProfit: adminNetSales - adminNetCogs - adminExpTotal,
          adminReturns: adminReturnsSaleVal,
          adminExternalPurchases: Number(adminExtCompl[0]?.total) || 0,
          adminExternalPurchasePayable: Number(adminExtPurch[0]?.total) || 0,
          adminExternalSales: 0,
          adminCustomerDebts: adminReceivables
        };

        return run('SELECT id, name, role FROM employees').then(employees => {
          const empListAll = employees || [];
          const isExcludedFromStaffAccounting = (role) => {
            const r = String(role ?? '').trim();
            if (!r) return false;
            if (/^admin$/i.test(r)) return true;
            if (r === 'مدير النظام') return true;
            return false;
          };
          const empList = empListAll.filter((e) => !isExcludedFromStaffAccounting(e.role));
          const employeePromises = empList.map(emp => {
            const eid = String(emp.id);
            const salesSql = `SELECT s.id, s.total, s.remainingAmount FROM sales s WHERE s.employeeId = ? AND ${salesDateFilter.filter} ${statusFilter}`;
            const saleItemsSql = `SELECT si.quantity, COALESCE(si.cost, p.cost) as cost, si.price FROM sale_items si JOIN products p ON CAST(p.id AS TEXT) = CAST(si.productId AS TEXT) AND CAST(si.productId AS TEXT) NOT LIKE 'ext:%' JOIN sales s ON si.saleId = s.id WHERE s.employeeId = ? AND ${salesDateFilter.filter} ${statusFilter}`;
            const saleItemsExtSql = `SELECT si.quantity, COALESCE(si.cost, 0) as cost, si.price FROM sale_items si JOIN sales s ON si.saleId = s.id WHERE s.employeeId = ? AND CAST(si.productId AS TEXT) LIKE 'ext:%' AND ${salesDateFilter.filter} ${statusFilter}`;
            const expensesSql = `SELECT SUM(e.amount) as total FROM expenses e WHERE e.employeeId = ? AND ${expensesDateFilter.filter}`;
            const returnsWhere = `r.employeeId = ? AND ${returnsDateFilter.filter} ${returnsStatusFilter} AND ${SQL_RETURN_COUNTS_IN_REVENUE_NET}`;
            const returnsSql = isSqlServer
              ? `SELECT
                   COALESCE(SUM(src.returnSalesValue), 0) as returnSalesValue,
                   COALESCE(SUM(src.returnCogsValue), 0) as returnCogsValue
                 FROM (
                   SELECT
                     ri.quantity * (${SQL_RETURN_LINE_PRICE}) as returnSalesValue,
                     ri.quantity * (${SQL_RETURN_LINE_COST}) as returnCogsValue
                   ${returnAggJoins}
                   WHERE ${returnsWhere}
                 ) src`
              : `SELECT
                   COALESCE(SUM(ri.quantity * (${SQL_RETURN_LINE_PRICE})), 0) as returnSalesValue,
                   COALESCE(SUM(ri.quantity * (${SQL_RETURN_LINE_COST})), 0) as returnCogsValue
                 ${returnAggJoins}
                 WHERE ${returnsWhere}`;
            const extPurchSql = `SELECT SUM(ep.totalCost) as total FROM external_purchases ep WHERE ep.employeeId = ? AND ep.status IN ('معلق', 'قيد التنفيذ') AND ${extPurchDateFilter.filter}`;
            const extPurchCompletedSql = `SELECT SUM(ep.totalCost) as total FROM external_purchases ep WHERE ep.employeeId = ? AND ep.status = 'مكتمل' AND ${extPurchDateFilter.filter}`;
            const receivablesSql = `SELECT COALESCE(SUM(remainingAmount), 0) as val FROM sales WHERE employeeId = ? AND COALESCE(remainingAmount, 0) > 0 ${statusFilterNoAlias} AND (${salesDateFilterNoAlias.filter})`;
            const warehouseSql = `SELECT SUM(ew.quantity * COALESCE(ew.cost, p.cost)) as val FROM employee_warehouses ew LEFT JOIN products p ON CAST(p.id AS TEXT) = CAST(ew.productId AS TEXT) WHERE ew.employeeId = ? AND ew.quantity > 0`;
            const lostItemsSql = `SELECT COALESCE(SUM(quantity * COALESCE(costPrice, 0)), 0) as val FROM lost_items WHERE CAST(employeeId AS TEXT) = CAST(? AS TEXT) AND COALESCE(status, 'missing') = 'missing'`;
            const employeeDamageSql = `
              SELECT COALESCE(SUM(COALESCE(dr.total, dr.quantity * dr.unitPrice, 0)), 0) as val
              FROM damage_records dr
              LEFT JOIN returns r ON dr.sourceType = ? AND CAST(dr.sourceId AS TEXT) = CAST(r.id AS TEXT)
              LEFT JOIN sales s ON dr.sourceType = ? AND CAST(dr.sourceId AS TEXT) = CAST(s.id AS TEXT)
              WHERE (dr.sourceType = ? AND CAST(dr.sourceId AS TEXT) = CAST(? AS TEXT))
                 OR (dr.sourceType = ? AND CAST(r.employeeId AS TEXT) = CAST(? AS TEXT))
                 OR (dr.sourceType = ? AND CAST(s.employeeId AS TEXT) = CAST(? AS TEXT))`;
            const transfersReceivedSql = `SELECT SUM(ti.quantity * COALESCE(p.cost, 0)) as val FROM transfer_items ti LEFT JOIN products p ON CAST(p.id AS TEXT) = CAST(ti.productId AS TEXT) AND CAST(ti.productId AS TEXT) NOT LIKE 'ext:%' JOIN transfers t ON t.id = ti.transferId WHERE t.toEmployeeId = ? AND t.status = 'مكتمل' AND ${transferDateFilter.filter}`;
            const withdrawalCostSql = `SELECT SUM(wi.quantity * COALESCE(p.cost, 0)) as val FROM withdrawal_items wi JOIN withdrawals w ON w.id = wi.withdrawalId JOIN products p ON CAST(p.id AS TEXT) = CAST(wi.productId AS TEXT) AND CAST(wi.productId AS TEXT) NOT LIKE 'ext:%' WHERE w.employeeId = ? AND COALESCE(w.status, '') != 'مرفوض' AND ${withdrawalDateFilter.filter}`;
            const salesFromTransfersSql = `SELECT COALESCE(SUM(si.quantity * si.price), 0) as val FROM sale_items si JOIN sales s ON si.saleId = s.id WHERE s.employeeId = ? AND ${salesDateFilter.filter} ${statusFilter} AND EXISTS (SELECT 1 FROM transfer_items ti JOIN transfers t ON t.id = ti.transferId WHERE t.toEmployeeId = s.employeeId AND ti.productId = si.productId AND t.status = 'مكتمل')`;

            const pSales = [eid, ...salesDateFilter.params];
            const pExp = [eid, ...expensesDateFilter.params];
            const pRet = [eid, ...returnsDateFilter.params];
            const pExt = [eid, ...extPurchDateFilter.params];
            const pWith = [eid, ...withdrawalDateFilter.params];
            const pTrans = [eid, ...transferDateFilter.params];
            const pExtCompl = [eid, ...extPurchDateFilter.params];
            const pRec = [eid, ...salesDateFilterNoAlias.params];

            return Promise.all([
              run(salesSql, pSales),
              run(saleItemsSql, pSales),
              run(saleItemsExtSql, pSales),
              run(expensesSql, pExp),
              run(returnsSql, pRet),
              run(extPurchSql, pExt),
              run(extPurchCompletedSql, pExtCompl),
              run(receivablesSql, pRec),
              run(warehouseSql, [eid]),
              run(lostItemsSql, [eid]),
              run(employeeDamageSql, [DAMAGE_SOURCE_RETURN, DAMAGE_SOURCE_SALE, DAMAGE_SOURCE_EMPLOYEE, eid, DAMAGE_SOURCE_RETURN, eid, DAMAGE_SOURCE_SALE, eid]),
              run(transfersReceivedSql, pTrans),
              run(withdrawalCostSql, pWith),
              run(salesFromTransfersSql, pSales)
            ]).then(([sales, saleItems, saleItemsExt, expenses, returns, extPurch, extCompl, recRows, whRows, lostRows, damageRows, transRows, withRows, sftRows]) => {
              const grossSales = (sales || []).reduce((s, r) => s + (r.total || 0), 0);
              const cogsRegular = (saleItems || []).reduce((s, r) => s + (r.quantity * (r.cost || 0)), 0);
              const cogsExt = (saleItemsExt || []).reduce((s, r) => s + (r.quantity * (r.cost || 0)), 0);
              const cogsSales = cogsRegular + cogsExt;
              const expTotal = Number(expenses[0]?.total) || 0;
              const retRow = returns[0] || {};
              const returnsSaleVal = Number(retRow.returnSalesValue) || 0;
              const returnsCogsVal = Number(retRow.returnCogsValue) || 0;
              const totalSales = Math.max(0, grossSales - returnsSaleVal);
              const netCogs = Math.max(0, cogsSales - returnsCogsVal);
              const profit = totalSales - netCogs - expTotal;
              const salesFromTransfersVal = Number(sftRows[0]?.val) || 0;
              const externalSalesVal = (saleItemsExt || []).reduce((s, r) => s + (r.quantity * (r.price || 0)), 0);
              const warehouseValue = Number(whRows[0]?.val) || 0;
              const lostItemsValue = Math.round((Number(lostRows[0]?.val) || 0) * 100) / 100;
              const damageValue = Math.round((Number(damageRows[0]?.val) || 0) * 100) / 100;
              const lossesValue = Math.round((lostItemsValue + damageValue) * 100) / 100;
              return {
                id: eid,
                name: emp.name,
                role: emp.role || '',
                expenses: expTotal,
                profit: Math.round((profit - lossesValue) * 100) / 100,
                returnsValue: returnsSaleVal,
                transfersReceived: Number(transRows[0]?.val) || 0,
                salesFromTransfers: salesFromTransfersVal,
                externalPurchaseValue: Number(extCompl[0]?.total) || 0,
                externalPurchasePayable: Number(extPurch[0]?.total) || 0,
                externalSalesValue: externalSalesVal,
                customerDebts: Number(recRows[0]?.val) || 0,
                totalSales,
                // يبقى للموظف "تكلفة المخزون الحالية" (ليس تراكمي الإضافات) — المطلب الأساسي كان مؤشر الأدمن
                totalCosts: warehouseValue,
                warehouseValue,
                lostItemsValue,
                damageValue,
                lossesValue,
              };
            });
          });

          return Promise.all(employeePromises).then(employeesData =>
            // Inventory: include items held in employee warehouses so "withdrawn" doesn't look like zero stock.
            run(
              `SELECT 
                p.id,
                p.name,
                p.category,
                (COALESCE(p.stock, 0) + COALESCE(ew_agg.qty, 0)) AS stock,
                p.cost AS costPrice,
                p.priceMid AS sellPrice,
                COALESCE(p.minStock, 0) AS minStock,
                COALESCE(p.minSellPrice, 0) AS minSellPrice
              FROM products p
              LEFT JOIN (
                SELECT productId, SUM(quantity) AS qty
                FROM employee_warehouses
                WHERE quantity > 0
                GROUP BY productId
              ) ew_agg ON CAST(ew_agg.productId AS TEXT) = CAST(p.id AS TEXT)`
            ).then(products => {
              const inventory = (products || []).map(p => ({
                id: String(p.id),
                name: p.name,
                category: p.category || '',
                stock: Number(p.stock) || 0,
                minStock: Number(p.minStock) || 0,
                costPrice: Number(p.costPrice) || 0,
                sellPrice: Number(p.sellPrice) || 0,
                minSellPrice: Number(p.minSellPrice) || 0
              }));
              const allSalesSql = isSqlServer
                ? `SELECT s.id,
                    s.total - COALESCE(ret.retTotal, 0) as total,
                    s.total as grossTotal,
                    s.createdAt, s.employeeId, s.customerId, s.customerName, s.paymentMethod,
                    c.phone as customerPhone, c.shopName as customerShopName,
                    CASE
                      WHEN EXISTS (
                        SELECT 1
                        FROM sale_items si
                        WHERE si.saleId = s.id AND CAST(si.productId AS TEXT) LIKE 'ext:%'
                      ) THEN 'external'
                      WHEN EXISTS (
                        SELECT 1
                        FROM sale_items si
                        WHERE si.saleId = s.id
                          AND EXISTS (
                            SELECT 1
                            FROM transfer_items ti
                            JOIN transfers t ON t.id = ti.transferId
                            WHERE t.toEmployeeId = s.employeeId
                              AND ti.productId = si.productId
                              AND t.status = '\u0645\u0643\u062a\u0645\u0644'
                          )
                      ) THEN 'transfer'
                      ELSE 'normal'
                    END AS saleType
                  FROM sales s
                  LEFT JOIN customers c ON CAST(c.id AS TEXT) = CAST(s.customerId AS TEXT)
                  OUTER APPLY (
                    SELECT SUM(src.lineAmount) as retTotal
                    FROM (
                      SELECT ri.quantity * (${SQL_RETURN_LINE_PRICE}) as lineAmount
                      FROM return_items ri
                      JOIN returns r ON r.id = ri.returnId
                      LEFT JOIN products p ON (CAST(ri.productId AS TEXT) NOT LIKE 'ext:%') AND CAST(p.id AS TEXT) = CAST(ri.productId AS TEXT)
                      LEFT JOIN external_purchases ep ON CAST(ri.productId AS TEXT) LIKE 'ext:%' AND CAST(ep.id AS TEXT) = TRIM(REPLACE(CAST(ri.productId AS TEXT), 'ext:', ''))
                      WHERE CAST(ri.invoiceId AS TEXT) = CAST(s.id AS TEXT) AND (r.status = 'مقبول' OR r.status = 'مقبول – تم الإخراج')
                    ) src
                  ) ret
                  WHERE ${salesDateFilter.filter} ${statusFilter}`
                : `SELECT s.id, 
                    s.total - COALESCE((
                      SELECT SUM(ri.quantity * (${SQL_RETURN_LINE_PRICE}))
                      FROM return_items ri
                      JOIN returns r ON r.id = ri.returnId
                      LEFT JOIN products p ON (CAST(ri.productId AS TEXT) NOT LIKE 'ext:%') AND CAST(p.id AS TEXT) = CAST(ri.productId AS TEXT)
                      LEFT JOIN external_purchases ep ON CAST(ri.productId AS TEXT) LIKE 'ext:%' AND CAST(ep.id AS TEXT) = TRIM(REPLACE(CAST(ri.productId AS TEXT), 'ext:', ''))
                      WHERE CAST(ri.invoiceId AS TEXT) = CAST(s.id AS TEXT) AND (r.status = 'مقبول' OR r.status = 'مقبول – تم الإخراج')
                    ), 0) as total,
                    s.total as grossTotal,
                    s.createdAt, s.employeeId, s.customerId, s.customerName, s.paymentMethod,
                    c.phone as customerPhone, c.shopName as customerShopName,
                    CASE
                      WHEN EXISTS (
                        SELECT 1
                        FROM sale_items si
                        WHERE si.saleId = s.id AND CAST(si.productId AS TEXT) LIKE 'ext:%'
                      ) THEN 'external'
                      WHEN EXISTS (
                        SELECT 1
                        FROM sale_items si
                        WHERE si.saleId = s.id
                          AND EXISTS (
                            SELECT 1
                            FROM transfer_items ti
                            JOIN transfers t ON t.id = ti.transferId
                            WHERE t.toEmployeeId = s.employeeId
                              AND ti.productId = si.productId
                              AND t.status = '\u0645\u0643\u062a\u0645\u0644'
                          )
                      ) THEN 'transfer'
                      ELSE 'normal'
                    END AS saleType
                    FROM sales s
                    LEFT JOIN customers c ON CAST(c.id AS TEXT) = CAST(s.customerId AS TEXT)
                    WHERE ${salesDateFilter.filter} ${statusFilter}`;
              const expenseLinesSql = `SELECT e.id, e.amount, e.description, e.category, e.date, e.employeeId, e.notes, e.employeeName
                FROM expenses e
                WHERE ${expensesDateFilter.filter}`;
              const returnLinesSql = isSqlServer
                ? `SELECT src.id, COALESCE(SUM(src.amount), 0) as amount, src.date, src.returnType, src.employeeId
                   FROM (
                     SELECT r.id, r.date, r.returnType, r.employeeId,
                       ri.quantity * (${SQL_RETURN_LINE_PRICE}) as amount
                     FROM returns r
                     LEFT JOIN return_items ri ON ri.returnId = r.id
                     LEFT JOIN products p ON (CAST(ri.productId AS TEXT) NOT LIKE 'ext:%') AND CAST(p.id AS TEXT) = CAST(ri.productId AS TEXT)
                     LEFT JOIN external_purchases ep ON CAST(ri.productId AS TEXT) LIKE 'ext:%' AND CAST(ep.id AS TEXT) = TRIM(REPLACE(CAST(ri.productId AS TEXT), 'ext:', ''))
                     WHERE ${returnsDateFilter.filter} ${returnsStatusFilter}
                   ) src
                   GROUP BY src.id, src.date, src.returnType, src.employeeId`
                : `SELECT r.id,
                    COALESCE(SUM(ri.quantity * (${SQL_RETURN_LINE_PRICE})), 0) as amount,
                    r.date,
                    r.returnType,
                    r.employeeId
                    FROM returns r
                    LEFT JOIN return_items ri ON ri.returnId = r.id
                    LEFT JOIN products p ON (CAST(ri.productId AS TEXT) NOT LIKE 'ext:%') AND CAST(p.id AS TEXT) = CAST(ri.productId AS TEXT)
                    LEFT JOIN external_purchases ep ON CAST(ri.productId AS TEXT) LIKE 'ext:%' AND CAST(ep.id AS TEXT) = TRIM(REPLACE(CAST(ri.productId AS TEXT), 'ext:', ''))
                    WHERE ${returnsDateFilter.filter} ${returnsStatusFilter}
                    GROUP BY r.id, r.date, r.returnType, r.employeeId`;

              Promise.all([
                run(allSalesSql, salesDateFilter.params),
                run(expenseLinesSql, expensesDateFilter.params),
                run(returnLinesSql, returnsDateFilter.params),
              ])
                .then(([allSales, expenseLines, returnLines]) => {
                  const saleIds = (allSales || []).map((s) => s.id).filter(Boolean);
                  const returnIds = (returnLines || []).map((r) => r.id).filter(Boolean);

                  const fetchSaleItems = () => {
                    if (saleIds.length === 0) return Promise.resolve([]);
                    const ph = saleIds.map(() => '?').join(',');
                    return run(
                      `SELECT saleId, productId, productName, quantity, price, cost FROM sale_items WHERE saleId IN (${ph}) ORDER BY saleId, id`,
                      saleIds
                    );
                  };

                  const fetchReturnItems = () => {
                    if (returnIds.length === 0) return Promise.resolve([]);
                    const ph = returnIds.map(() => '?').join(',');
                    return run(
                      `SELECT returnId, invoiceId, productId, productName, quantity FROM return_items WHERE returnId IN (${ph}) ORDER BY returnId, id`,
                      returnIds
                    );
                  };

                  return Promise.all([fetchSaleItems(), fetchReturnItems()]).then(([saleItems, returnItems]) => {
                  const saleItemsBySale = {};
                  (saleItems || []).forEach((it) => {
                    const sid = String(it.saleId);
                    if (!saleItemsBySale[sid]) saleItemsBySale[sid] = [];
                    saleItemsBySale[sid].push({
                      productId: it.productId != null ? String(it.productId) : '',
                      productName: it.productName || '',
                      quantity: Number(it.quantity) || 0,
                      price: Number(it.price) || 0,
                      cost: Number(it.cost) || 0,
                    });
                  });

                  const returnItemsByReturn = {};
                  (returnItems || []).forEach((it) => {
                    const rid = String(it.returnId);
                    if (!returnItemsByReturn[rid]) returnItemsByReturn[rid] = [];
                    returnItemsByReturn[rid].push({
                      invoiceId: it.invoiceId != null ? String(it.invoiceId) : '',
                      productId: it.productId != null ? String(it.productId) : '',
                      productName: it.productName || '',
                      quantity: Number(it.quantity) || 0,
                    });
                  });

                  const salesById = {};
                  (allSales || []).forEach((s) => {
                    salesById[String(s.id)] = s;
                  });

                  const isAdminEmployee = (employeeId) =>
                    employeeId == null ||
                    String(employeeId).trim() === "" ||
                    empListAll.some(
                      (emp) =>
                        String(emp.id) === String(employeeId).trim() &&
                        (/^admin$/i.test(String(emp.role || "").trim()) ||
                          String(emp.role || "").trim() === "مدير النظام")
                    );

                  function mapSaleRows(rows) {
                    return (rows || []).map((s) => ({
                      id: String(s.id),
                      total: Number(s.total) || 0,
                      grossTotal: Number(s.grossTotal ?? s.total) || 0,
                      date: s.createdAt || "",
                      customerId: s.customerId != null ? String(s.customerId) : "",
                      customerName: s.customerName || "",
                      customerPhone: s.customerPhone || "",
                      customerShopName: s.customerShopName || "",
                      paymentMethod: s.paymentMethod || "",
                      type: s.saleType === "external" || s.saleType === "transfer" ? s.saleType : "normal",
                      items: saleItemsBySale[String(s.id)] || [],
                    }));
                  }

                  function mapExpenseRows(rows) {
                    return (rows || []).map((e) => ({
                      id: String(e.id),
                      amount: Number(e.amount) || 0,
                      description: e.description || "",
                      category: e.category || "",
                      date: e.date || "",
                      employeeId: e.employeeId != null ? String(e.employeeId) : "",
                      employeeName: e.employeeName || "",
                      notes: e.notes || "",
                    }));
                  }

                  function mapReturnRows(rows) {
                    return (rows || []).map((r) => {
                      const rid = String(r.id);
                      const items = returnItemsByReturn[rid] || [];
                      const invoiceId = items.find((it) => it.invoiceId)?.invoiceId || "";
                      const linkedSale = invoiceId ? salesById[invoiceId] : null;
                      return {
                        id: rid,
                        amount: Number(r.amount) || 0,
                        date: r.date || "",
                        returnType: r.returnType || "",
                        employeeId: r.employeeId != null ? String(r.employeeId) : "",
                        invoiceId,
                        customerName: linkedSale?.customerName || "",
                        items,
                      };
                    });
                  }

                  const adminSalesLedger = mapSaleRows(
                    allSales.filter((s) => isAdminEmployee(s.employeeId))
                  );
                  const allExpenseLines = mapExpenseRows(expenseLines);
                  const allReturnLines = mapReturnRows(returnLines);

                  const adminLedger = {
                    sales: adminSalesLedger,
                    expenses: allExpenseLines.filter((e) => isAdminEmployee(e.employeeId)),
                    returns: allReturnLines.filter((r) => isAdminEmployee(r.employeeId)),
                  };

                  const employeesOut = employeesData.map((emp) => {
                    const eid = String(emp.id);
                    return {
                      ...emp,
                      ledger: {
                        sales: mapSaleRows(
                          allSales.filter(
                            (s) => s.employeeId != null && String(s.employeeId).trim() === eid
                          )
                        ),
                        expenses: allExpenseLines.filter((e) => String(e.employeeId) === eid),
                        returns: allReturnLines.filter((r) => String(r.employeeId) === eid),
                      },
                    };
                  });

                  const staffSalesNet = employeesData.reduce((sum, e) => sum + e.totalSales, 0);
                  const adminSalesNet = Number(adminData.adminSales) || 0;
                  const grandSalesNet = adminSalesNet + staffSalesNet;

                  const grandExpenses = employeesData.reduce((sum, e) => sum + e.expenses, 0);
                  const adminExpensesTotal = Number(adminData.expensesCosts) || 0;
                  const overviewExpenses = adminExpensesTotal + grandExpenses;

                  const grandReturns = employeesData.reduce((sum, e) => sum + e.returnsValue, 0);
                  const adminReturnsVal = Number(adminData.adminReturns) || 0;
                  const overviewReturns = adminReturnsVal + grandReturns;

                  const grandCustomerDebts = employeesData.reduce((sum, e) => sum + e.customerDebts, 0);
                  const adminDebts = Number(adminData.adminCustomerDebts) || 0;
                  const overviewCustomerDebts = adminDebts + grandCustomerDebts;

                  const inventoryCostTotal = inventory.reduce(
                    (acc, p) => acc + (Number(p.stock) || 0) * (Number(p.costPrice) || 0),
                    0
                  );

                  const staffNetProfit = employeesData.reduce((sum, e) => sum + e.profit, 0);
                  const adminNetProfit = Number(adminData.adminProfit) || 0;

                  const lostItemsPromise = run(
                    `SELECT COALESCE(SUM(quantity * COALESCE(costPrice, 0)), 0) as val FROM lost_items WHERE COALESCE(status, 'missing') = 'missing'`
                  );
                  const damagePromise = run(
                    `SELECT COALESCE(SUM(COALESCE(total, quantity * unitPrice, 0)), 0) as val FROM damage_records`
                  );
                  const adminLostPromise = run(
                    `SELECT COALESCE(SUM(quantity * COALESCE(costPrice, 0)), 0) as val
                     FROM lost_items
                     WHERE COALESCE(status, 'missing') = 'missing'
                       AND (
                         NULLIF(TRIM(employeeId), '') IS NULL
                         OR TRIM(COALESCE(employeeName, '')) IN ('المخزون الرئيسي', 'Main stock')
                       )`
                  );
                  const adminDamagePromise = run(
                    `SELECT COALESCE(SUM(COALESCE(total, quantity * unitPrice, 0)), 0) as val
                     FROM damage_records WHERE sourceType = ?`,
                    [DAMAGE_SOURCE_PRODUCT]
                  );

                  Promise.all([lostItemsPromise, damagePromise, adminLostPromise, adminDamagePromise]).then(
                    ([lostRows, damageRows, adminLostRows, adminAdminDamageRows]) => {
                  const lostItemsValue = Math.round((Number(lostRows[0]?.val) || 0) * 100) / 100;
                  const damageValue = Math.round((Number(damageRows[0]?.val) || 0) * 100) / 100;
                  const lossesValue = Math.round((lostItemsValue + damageValue) * 100) / 100;
                  const adminLostItemsValue = Math.round((Number(adminLostRows[0]?.val) || 0) * 100) / 100;
                  const adminDamageValue = Math.round((Number(adminAdminDamageRows[0]?.val) || 0) * 100) / 100;
                  const adminLossesValue = Math.round((adminLostItemsValue + adminDamageValue) * 100) / 100;
                  const totalNetProfit =
                    Math.round((adminNetProfit - adminLossesValue + staffNetProfit) * 100) / 100;

                  res.json({
                    admin: {
                      ...adminData,
                      adminProfit: Math.round((adminNetProfit - adminLossesValue) * 100) / 100,
                      lostItemsValue: adminLostItemsValue,
                      damageValue: adminDamageValue,
                      lossesValue: adminLossesValue,
                      ledger: adminLedger,
                    },
                    employees: employeesOut,
                    inventory,
                    overview: {
                      totalSales: grandSalesNet,
                      totalCustomerDebts: overviewCustomerDebts,
                      totalProductCosts: adminData.purchaseCosts,
                      totalInventoryCost: inventoryCostTotal,
                      lostItemsValue,
                      damageValue,
                      lossesValue,
                      totalExpenses: overviewExpenses,
                      totalReturns: overviewReturns,
                      totalNetProfit,
                    },
                  });
                  }).catch((err) => {
                  res.status(500).json({ error: err.message });
                  });
                  }); // sale/return items fetch
                })
                .catch((err) => {
                  console.error("Accounting dashboard ledger error:", err);
                  res.status(500).json({ error: err.message });
                });
            })
          );
        });
        });
      });
    }).catch(err => {
      console.error('Accounting dashboard error:', err);
      res.status(500).json({ error: err.message });
    });
  }).catch(err => {
    console.error('Accounting dashboard error:', err);
    res.status(500).json({ error: err.message });
  });
});

/** يحدد البائع المسؤول عن المفقود: من السجل، أو الطلب، أو مطابقة createdBy باسم موظف */
const resolveLostItemSeller = (item, body, cb) => {
  const storedEmpId = String(item?.employeeId || '').trim();
  if (storedEmpId) {
    return cb(null, storedEmpId, item.employeeName || body?.employeeName || null);
  }
  const bodyEmpId = String(body?.employeeId || '').trim();
  if (bodyEmpId) {
    return db.get(
      'SELECT id, name FROM employees WHERE CAST(id AS TEXT) = CAST(? AS TEXT)',
      [bodyEmpId],
      (err, row) => {
        if (err) return cb(err);
        if (!row) return cb(new Error('البائع المحدد غير موجود'));
        cb(null, String(row.id), row.name);
      }
    );
  }
  const createdBy = String(item?.createdBy || '').trim();
  if (createdBy) {
    return db.get(
      'SELECT id, name FROM employees WHERE TRIM(name) = TRIM(?)',
      [createdBy],
      (err, row) => {
        if (err) return cb(err);
        if (row) return cb(null, String(row.id), row.name);
        cb(new Error('لا يوجد بائع مرتبط بهذا العنصر — اختر البائع يدوياً'));
      }
    );
  }
  cb(new Error('لا يوجد بائع مرتبط بهذا العنصر — اختر البائع يدوياً'));
};

/** سعر التكلفة/البيع عند تسجيل مفقود — من مستودع الموظف (جرد) أو المخزون الرئيسي للأدمن */
const resolveLostItemPricing = ({ employeeId, productId, fromMainStock, fallbackName }, cb) => {
  const pid = String(productId || '').trim();
  const fallback = String(fallbackName || '').trim();

  if (pid.toLowerCase().startsWith('ext:')) {
    if (fromMainStock) return cb(new Error('لا يمكن تسجيل منتج خارجي من المخزون الرئيسي'));
    const extId = pid.replace(/^ext:/i, '').trim();
    db.get(
      `SELECT ew.cost AS warehouseCost, ew.priceMid AS warehousePriceMid,
              ep.productName, ep.priceMin, ep.priceMid
       FROM employee_warehouses ew
       LEFT JOIN external_purchases ep ON CAST(ep.id AS TEXT) = CAST(? AS TEXT)
       WHERE CAST(ew.employeeId AS TEXT) = CAST(? AS TEXT)
         AND CAST(ew.productId AS TEXT) = CAST(? AS TEXT)`,
      [extId, String(employeeId), pid],
      (err, row) => {
        if (err) return cb(err);
        if (!row) return cb(new Error('المنتج غير موجود في مستودع البائع'));
        const costPrice = Number(row.warehouseCost ?? row.priceMin) || 0;
        const salePrice = Number(row.warehousePriceMid ?? row.priceMid) || costPrice;
        cb(null, {
          name: row.productName || fallback,
          costPrice,
          salePrice,
        });
      }
    );
    return;
  }

  if (fromMainStock) {
    db.get(
      'SELECT name, cost, price FROM products WHERE CAST(id AS TEXT) = CAST(? AS TEXT)',
      [pid],
      (err, row) => {
        if (err) return cb(err);
        if (!row) return cb(new Error('المنتج غير موجود'));
        const costPrice = Number(row.cost) || 0;
        cb(null, {
          name: row.name || fallback,
          costPrice,
          salePrice: Number(row.price) || costPrice,
        });
      }
    );
    return;
  }

  db.get(
    `SELECT p.name, p.cost AS productCost, p.price AS productPrice,
            COALESCE(ew.cost, p.cost) AS costPrice
     FROM employee_warehouses ew
     JOIN products p ON CAST(p.id AS TEXT) = CAST(ew.productId AS TEXT)
     WHERE CAST(ew.employeeId AS TEXT) = CAST(? AS TEXT)
       AND CAST(ew.productId AS TEXT) = CAST(? AS TEXT)`,
    [String(employeeId), pid],
    (err, row) => {
      if (err) return cb(err);
      if (!row) return cb(new Error('المنتج غير موجود في مستودع البائع'));
      const costPrice = Number(row.costPrice) || 0;
      cb(null, {
        name: row.name || fallback,
        costPrice,
        salePrice: Number(row.productPrice) || costPrice,
      });
    }
  );
};

// Lost Items CRUD Endpoints
app.get('/lost-items', (req, res) => {
  // عزل البيانات: مدير النظام فقط يرى الكل؛ أي موظف آخر يرى مفقوداته فقط
  const canSeeAll = canViewAllEmployeeData(req);
  const empId = canSeeAll ? null : String(req.auth?.id || '').trim();
  let scopeSql = '';
  const params = [];
  if (!canSeeAll) {
    if (!empId) {
      return res.json([]);
    }
    scopeSql = ` WHERE CAST(li.employeeId AS TEXT) = CAST(? AS TEXT)`;
    params.push(empId);
  }
  const sql = `
    SELECT li.*,
      CASE
        WHEN NULLIF(TRIM(li.employeeId), '') IS NOT NULL THEN TRIM(li.employeeId)
        WHEN TRIM(COALESCE(li.employeeName, '')) IN ('المخزون الرئيسي', 'Main stock') THEN NULL
        ELSE CAST(e.id AS TEXT)
      END AS employeeId,
      COALESCE(NULLIF(TRIM(e.name), ''), NULLIF(TRIM(li.employeeName), '')) AS employeeName
    FROM lost_items li
    LEFT JOIN employees e ON CAST(e.id AS TEXT) = CAST(NULLIF(TRIM(li.employeeId), '') AS TEXT)${scopeSql}
    ORDER BY li.createdAt DESC
  `;
  db.all(sql, params, (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(
      (rows || []).map((r) => ({
        ...r,
        id: String(r.id),
        employeeId: r.employeeId != null ? String(r.employeeId) : undefined,
        costPrice: r.costPrice != null ? Number(r.costPrice) : undefined,
        salePrice: r.salePrice != null ? Number(r.salePrice) : undefined,
      }))
    );
  });
});

app.post('/lost-items', (req, res) => {
  const { productId, productName, quantity, dateLost, notes, createdBy, employeeId, employeeName, mainStock } = req.body;
  const qty = Math.abs(Number(quantity) || 1);
  const fromMainStock = Boolean(mainStock);
  const empId = fromMainStock ? '' : String(employeeId || '').trim();

  if (!fromMainStock && !empId) return res.status(400).json({ error: 'معرّف البائع (الموظف) مطلوب' });
  if (!productId) return res.status(400).json({ error: 'معرّف المنتج مطلوب' });
  if (qty <= 0) return res.status(400).json({ error: 'الكمية يجب أن تكون أكبر من صفر' });

  const createdAt = new Date().toISOString();
  const pid = String(productId);
  const storedEmpId = fromMainStock ? null : empId;
  const storedEmpName = fromMainStock ? 'المخزون الرئيسي' : (employeeName || null);

  const insertLostItem = (resolvedName, costPrice, salePrice) => {
    const sql = `INSERT INTO lost_items (productId, productName, quantity, dateLost, notes, createdBy, createdAt, employeeId, employeeName, costPrice, salePrice, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'missing')`;
    db.run(
      sql,
      [pid, resolvedName || productName, qty, dateLost, notes, createdBy, createdAt, storedEmpId, storedEmpName, costPrice, salePrice],
      function (err) {
        if (err) {
          db.run('ROLLBACK');
          return res.status(400).json({ error: err.message });
        }
        db.run('COMMIT', (commitErr) => {
          if (commitErr) return res.status(400).json({ error: commitErr.message });
          res.json({
            id: String(this.lastID),
            productId: pid,
            productName: resolvedName || productName,
            quantity: qty,
            dateLost,
            notes,
            createdBy,
            createdAt,
            employeeId: storedEmpId || undefined,
            employeeName: storedEmpName,
            costPrice,
            salePrice,
            status: 'missing',
            stockAdjusted: true,
            stockDelta: -qty,
          });
        });
      }
    );
  };

  db.serialize(() => {
    db.run('BEGIN TRANSACTION');

    resolveLostItemPricing(
      { employeeId: empId, productId: pid, fromMainStock, fallbackName: productName },
      (priceErr, pricing) => {
        if (priceErr) {
          db.run('ROLLBACK');
          return res.status(400).json({ error: priceErr.message });
        }

        const deductStock = fromMainStock
          ? (cb) => applyMainWarehouseProductSaleDelta(pid, qty, cb)
          : (cb) =>
              pid.toLowerCase().startsWith('ext:')
                ? applyEmployeeWarehouseExtDelta(empId, pid, -qty, cb)
                : applyEmployeeWarehouseDelta(empId, pid, -qty, cb);

        deductStock((dedErr) => {
          if (dedErr) {
            db.run('ROLLBACK');
            return res.status(400).json({ error: dedErr.message });
          }
          insertLostItem(pricing.name, pricing.costPrice, pricing.salePrice);
        });
      }
    );
  });
});

app.put('/lost-items/:id', (req, res) => {
  const { id } = req.params;
  const { productId, productName, quantity, dateLost, notes, status, action, employeeId, employeeName } = req.body;

  console.log('[lost-items PUT] id=%s body=%j', id, req.body);

  // If no status field → legacy field update (edit dialog)
  if (status === undefined) {
    if (!productId) {
      return res.status(400).json({ error: 'productId is required for update' });
    }
    const sql = `UPDATE lost_items SET productId = ?, productName = ?, quantity = ?, dateLost = ?, notes = ?,
      employeeId = COALESCE(?, employeeId), employeeName = COALESCE(?, employeeName) WHERE id = ?`;
    db.run(sql, [productId, productName, quantity, dateLost, notes, employeeId || null, employeeName || null, id], function(err) {
      if (err) return res.status(400).json({ error: err.message });
      if (!this.changes) return res.status(404).json({ error: 'Lost item not found' });
      res.json({ id, productId, productName, quantity, dateLost, notes, employeeId, employeeName });
    });
    return;
  }

  // --- Status change with potential stock adjustment ---
  db.get('SELECT * FROM lost_items WHERE id = ?', [id], (getErr, item) => {
    if (getErr) return res.status(400).json({ error: getErr.message });
    if (!item) return res.status(404).json({ error: 'Lost item not found' });

    const currentStatus = item.status || 'missing';
    if (status === currentStatus && !action) {
      return res.json({ ...item, status: currentStatus });
    }

    const respondError = (err) => {
      const msg = err && err.message ? err.message : String(err);
      console.error('[lost-items PUT] rolling back transaction:', msg);
      db.run('ROLLBACK', [], () => res.status(400).json({ error: msg }));
    };

    // --- Action: delete (found + hard delete) ---
    if (action === 'delete') {
      db.run('BEGIN TRANSACTION', [], (beginErr) => {
        if (beginErr) return res.status(400).json({ error: beginErr.message });
        db.run('DELETE FROM lost_items WHERE id = ?', [id], function(delErr) {
          if (delErr) return respondError(delErr);
          const deleted = this.changes;
          db.run('COMMIT', [], (commitErr) => {
            if (commitErr) return res.status(400).json({ error: commitErr.message });
            res.json({ message: 'تم حذف العنصر من قائمة المفقودات', changes: deleted });
          });
        });
      });
      return;
    }

    // --- Action: restock → إرجاع لمستودع البائع + حذف السجل ---
    if (action === 'restock') {
      resolveLostItemSeller(item, req.body, (resolveErr, empId, empName) => {
        if (resolveErr) return res.status(400).json({ error: resolveErr.message });

        db.run('BEGIN TRANSACTION', [], (beginErr) => {
          if (beginErr) return res.status(400).json({ error: beginErr.message });

          applyLostItemStockDelta(empId, item.productId, item.quantity, (stockErr) => {
            if (stockErr) return respondError(stockErr);

            db.run('DELETE FROM lost_items WHERE id = ?', [id], function(delErr) {
              if (delErr) return respondError(delErr);

              db.run('COMMIT', [], (commitErr) => {
                if (commitErr) return res.status(400).json({ error: commitErr.message });
                res.json({
                  message: 'تم إرجاع العنصر إلى مستودع البائع وحذفه من قائمة المفقودات',
                  stockAdjusted: true,
                  stockDelta: item.quantity,
                  employeeId: empId,
                  employeeName: empName || null,
                });
              });
            });
          });
        });
      });
      return;
    }

    // --- Reversal: changing from 'found' back to 'missing' → خصم من مستودع البائع ---
    if (currentStatus === 'found' && status !== 'found') {
      resolveLostItemSeller(item, req.body, (resolveErr, empId) => {
        if (resolveErr) return res.status(400).json({ error: resolveErr.message });

        db.run('BEGIN TRANSACTION', [], (beginErr) => {
          if (beginErr) return res.status(400).json({ error: beginErr.message });

          applyLostItemStockDelta(empId, item.productId, -item.quantity, (stockErr) => {
            if (stockErr) return respondError(stockErr);

            db.run(
              'UPDATE lost_items SET status = ? WHERE id = ?',
              [status, id],
              function(statusErr) {
                if (statusErr) return respondError(statusErr);

                db.run('COMMIT', [], (commitErr) => {
                  if (commitErr) return res.status(400).json({ error: commitErr.message });
                  res.json({
                    id,
                    productId: item.productId,
                    productName: item.productName,
                    quantity: item.quantity,
                    status,
                    stockAdjusted: true,
                    stockDelta: -item.quantity,
                    employeeId: empId,
                  });
                });
              }
            );
          });
        });
      });
      return;
    }

    // Simple status update (no stock change)
    db.run('UPDATE lost_items SET status = ? WHERE id = ?', [status, id], function(statusErr) {
      if (statusErr) return res.status(400).json({ error: statusErr.message });
      if (!this.changes) return res.status(404).json({ error: 'Lost item not found' });
      res.json({ id, ...item, status });
    });
  });
});

app.delete('/lost-items/:id', (req, res) => {
  const { id } = req.params;
  const sql = 'DELETE FROM lost_items WHERE id = ?';
  db.run(sql, [id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ message: 'Lost item deleted', changes: this.changes });
  });
});

// Categories Endpoints
app.get('/categories', (req, res) => {
  const sql = 'SELECT * FROM categories ORDER BY name';
  db.all(sql, [], (err, rows) => {
    if (err) return res.status(400).json({ error: err.message });
    res.json(rows.map(row => ({ ...row, id: String(row.id) })));
  });
});

app.post('/categories', (req, res) => {
  const { name } = req.body;
  const sql = 'INSERT INTO categories (name) VALUES (?)';
  db.run(sql, [name], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ id: String(this.lastID), name });
  });
});

app.delete('/categories/:id', (req, res) => {
  const { id } = req.params;
  const sql = 'DELETE FROM categories WHERE id = ?';
  db.run(sql, [id], function(err) {
    if (err) return res.status(400).json({ error: err.message });
    res.json({ message: 'Category deleted', changes: this.changes });
  });
});

function listenServer() {
  app.listen(PORT, () => {
    console.log('Server is running on port ' + PORT);
  });
}

// Ensure sales table has createdAt/dueDate/lastPaymentDate before accepting requests (SQLiteCloud / legacy SQLite only)
function ensureSalesColumnsThenListen() {
  db.run('ALTER TABLE sales ADD COLUMN createdAt TEXT', [], (err) => {
    if (err && !/duplicate column|already exists/i.test(err.message)) console.log('ensure sales.createdAt:', err.message);
    db.run('ALTER TABLE sales ADD COLUMN dueDate TEXT', [], (err2) => {
      if (err2 && !/duplicate column|already exists/i.test(err2.message)) console.log('ensure sales.dueDate:', err2.message);
      db.run('ALTER TABLE sales ADD COLUMN lastPaymentDate TEXT', [], (err3) => {
        if (err3 && !/duplicate column|already exists/i.test(err3.message)) console.log('ensure sales.lastPaymentDate:', err3.message);
        db.run(
          `CREATE TABLE IF NOT EXISTS sale_payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            saleId INTEGER NOT NULL,
            amount REAL NOT NULL,
            date TEXT NOT NULL,
            employeeId TEXT,
            employeeName TEXT,
            dueAfterPayment TEXT,
            FOREIGN KEY(saleId) REFERENCES sales(id)
          )`,
          [],
          (err4) => {
            if (err4) console.log('ensure sale_payments:', err4.message);
            db.run('ALTER TABLE sale_payments ADD COLUMN dueAfterPayment TEXT', [], (err4b) => {
              if (err4b && !/duplicate column|already exists/i.test(err4b.message)) console.log('ensure sale_payments.dueAfterPayment:', err4b.message);
            });
            db.run(
              `CREATE TABLE IF NOT EXISTS product_stock_additions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                productId INTEGER NOT NULL,
                quantityAdded INTEGER NOT NULL,
                unitCost REAL NOT NULL,
                totalCost REAL NOT NULL,
                date TEXT NOT NULL,
                employeeId TEXT,
                employeeName TEXT,
                notes TEXT
              )`,
              [],
              (err5) => {
                if (err5) console.log('ensure product_stock_additions:', err5.message);
                db.run(
                  `CREATE TABLE IF NOT EXISTS lost_items (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    productId TEXT NOT NULL,
                    productName TEXT,
                    quantity INTEGER NOT NULL DEFAULT 1,
                    dateLost TEXT,
                    notes TEXT,
                    createdBy TEXT,
                    createdAt TEXT
                  )`,
                  [],
                  (err6) => {
                    if (err6) console.log('ensure lost_items:', err6.message);
                    listenServer();
                  }
                );
              }
            );
          }
        );
      });
    });
  });
}

db.ready
  .then(() => {
    if (isPostgres || isSqlServer || dbDialect === 'sqlitecloud') {
      // SQLite Cloud: full schema + migrations in database-sqlitecloud.js
      listenServer();
    } else {
      ensureSalesColumnsThenListen();
    }
  })
  .catch((err) => {
    console.error('Database initialization failed:', err);
    process.exit(1);
  });
