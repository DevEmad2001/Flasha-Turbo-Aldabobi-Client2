const crypto = require('crypto');

const TOKEN_TTL_SECONDS = Math.max(300, Number(process.env.AUTH_TOKEN_TTL_SECONDS) || 12 * 60 * 60);
const TOKEN_SECRET = String(process.env.AUTH_TOKEN_SECRET || '').trim()
  || (process.env.NODE_ENV === 'production' ? '' : 'flasha-local-development-secret-change-me');

if (!TOKEN_SECRET) {
  throw new Error('AUTH_TOKEN_SECRET is required in production');
}
if (!process.env.AUTH_TOKEN_SECRET) {
  console.warn('[auth] Using development token secret. Set AUTH_TOKEN_SECRET outside local development.');
}

const b64url = (value) => Buffer.from(value).toString('base64url');
const sign = (value) => crypto.createHmac('sha256', TOKEN_SECRET).update(value).digest('base64url');

function issueToken(userId) {
  const payload = b64url(JSON.stringify({
    sub: String(userId),
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
  }));
  return `${payload}.${sign(payload)}`;
}

function verifyToken(token) {
  const [payload, signature] = String(token || '').split('.');
  if (!payload || !signature) return null;
  const expected = sign(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed.sub || Number(parsed.exp) <= Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(String(password), salt, 64);
  return `scrypt$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

function verifyPassword(password, stored) {
  const value = String(stored || '');
  if (!value.startsWith('scrypt$')) {
    return {
      valid: value.length > 0 && value === String(password),
      needsUpgrade: value.length > 0 && value === String(password),
    };
  }
  const [, saltText, hashText] = value.split('$');
  if (!saltText || !hashText) return { valid: false, needsUpgrade: false };
  const actual = crypto.scryptSync(String(password), Buffer.from(saltText, 'base64url'), 64);
  const expected = Buffer.from(hashText, 'base64url');
  return {
    valid: actual.length === expected.length && crypto.timingSafeEqual(actual, expected),
    needsUpgrade: false,
  };
}

function parsePermissions(raw) {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function isAdmin(user) {
  const role = String(user?.role || '').trim();
  return /^admin$/i.test(role) || role === 'مدير النظام';
}

function requiredPermissions(req) {
  const method = req.method.toUpperCase();
  const path = req.path;
  const read = method === 'GET';
  const byMethod = (view, create, edit, remove, manage) => {
    if (read) return view;
    if (method === 'POST') return [create, manage].filter(Boolean);
    if (method === 'PUT' || method === 'PATCH') return [edit, manage].filter(Boolean);
    if (method === 'DELETE') return [remove, manage].filter(Boolean);
    return [];
  };

  if (path === '/' || path === '/login') return null;
  if (path === '/me') return null;
  if (path === '/seed' && /^(1|true|yes)$/i.test(String(process.env.ALLOW_SEED || ''))) return null;
  if (path === '/sqlitecloud-test' || path === '/employee-warehouses/recompute') return ['admin'];
  if (/^\/app-settings/.test(path)) return read ? ['view_settings'] : ['admin'];
  if (/^\/roles/.test(path)) return read ? ['view_roles'] : ['manage_roles'];
  if (/^\/employees\/[^/]+\/(record|withdrawn-summary|available-products)/.test(path)) {
    return ['view_employee_warehouses', 'manage_employee_warehouses'];
  }
  if (/^\/employees\/[^/]+\/external-inventory/.test(path)) {
    return ['view_external_purchase', 'view_employee_warehouses'];
  }
  if (/^\/employees\/[^/]+\/warehouse-data/.test(path)) return ['manage_employee_warehouses'];
  if (/^\/employees/.test(path)) {
    const employeePerms = byMethod(
      ['view_employees'],
      'create_employees',
      'edit_employees',
      'delete_employees',
      'manage_employees'
    );
    if (read) {
      return [...new Set([...employeePerms, 'view_external_purchase', 'create_external_purchase'])];
    }
    return employeePerms;
  }
  if (/^\/employee-warehouses/.test(path)) {
    return read ? ['view_employee_warehouses'] : ['manage_employee_warehouses'];
  }
  if (/^\/products/.test(path)) {
    return byMethod(['view_products', 'view_pos', 'view_sales'], 'create_products', 'edit_products', 'delete_products', 'manage_products');
  }
  if (/^\/categories/.test(path)) {
    return byMethod(['view_categories', 'view_products'], 'create_categories', 'edit_categories', 'delete_categories', 'manage_products');
  }
  if (/^\/sales\/[^/]+\/exchange/.test(path)) {
    if (read) return ['view_sales', 'view_damage_warehouse'];
    return [
      'manage_damage_warehouse',
      'create_returns',
      'manage_returns',
      'manage_sales',
      'create_sales',
    ];
  }
  if (/^\/sales\/[^/]+\/cancel-suspended/.test(path)) {
    return ['cancel_suspended_sales', 'create_suspended_sales', 'manage_sales'];
  }
  if (/^\/sales/.test(path)) {
    if (read && (/daily-summary/.test(path) || /\/daily$/.test(path))) {
      return ['view_daily_sales_summary', 'view_sales'];
    }
    // Pending (suspended) invoice creation uses a SEPARATE permission from normal sales
    // (requirement #19). A user with create_sales but not create_suspended_sales cannot create
    // a suspended invoice, and vice-versa.
    if (method === 'POST' && /^\/sales\/?$/.test(path)) {
      const body = req.body || {};
      const isSuspended =
        String(body.status || '').trim() === 'suspended' ||
        String(body.paymentMethod || '').trim() === 'suspended';
      if (isSuspended) return ['create_suspended_sales', 'manage_sales'];
    }
    return byMethod(['view_sales'], 'create_sales', 'edit_sales', 'delete_sales', 'manage_sales').concat(method === 'POST' ? ['view_pos'] : []);
  }
  if (/^\/returns/.test(path)) {
    return byMethod(['view_returns'], 'create_returns', 'edit_returns', 'delete_returns', 'manage_returns');
  }
  if (/^\/transfers/.test(path)) {
    return byMethod(['view_transfers'], 'create_transfers', 'edit_transfers', 'delete_transfers', 'manage_transfers');
  }
  if (/^\/withdrawals/.test(path)) {
    return byMethod(['view_withdrawals'], 'create_withdrawals', 'edit_withdrawals', 'delete_withdrawals', 'manage_withdrawals');
  }
  if (/^\/(damage-records|stock-movements)/.test(path)) {
    return read ? ['view_damage_warehouse'] : ['manage_damage_warehouse'];
  }
  if (/^\/external-purchases/.test(path)) {
    return byMethod(['view_external_purchase', 'view_employee_warehouses'], 'create_external_purchase', 'edit_external_purchase', 'delete_external_purchase', 'manage_external_purchase');
  }
  if (/^\/customer-requests\/[^/]+\/(approve|reject)$/.test(path)) {
    // Customer-order approval/rejection is management-only (requirement #20).
    return ['approve_customer_requests', 'manage_customer_requests'];
  }
  if (/^\/customer-requests/.test(path)) {
    return byMethod(['view_customer_requests'], 'create_customer_requests', 'edit_customer_requests', 'delete_customer_requests', 'manage_customer_requests');
  }
  if (/^\/notifications/.test(path)) return ['view_notifications'];
  if (/^\/customers/.test(path)) {
    return byMethod(['view_customers'], 'create_customers', 'edit_customers', 'delete_customers', 'manage_customers');
  }
  if (/^\/suppliers/.test(path)) {
    if (read) {
      return ['view_external_purchase', 'view_accounting'];
    }
    // Anyone who can work with external purchases can maintain the supplier list.
    return [
      'create_external_purchase',
      'edit_external_purchase',
      'delete_external_purchase',
      'manage_external_purchase',
      'manage_accounting',
    ];
  }
  if (/^\/expenses/.test(path)) {
    return byMethod(['view_expenses'], 'create_expenses', 'edit_expenses', 'delete_expenses', 'manage_expenses');
  }
  if (/^\/cash/.test(path)) return read ? ['view_daily_cash'] : ['manage_daily_cash'];
  if (/^\/accounting/.test(path)) return ['view_accounting'];
  if (/^\/lost-items/.test(path)) {
    return byMethod(
      ['view_lost_items', 'manage_lost_items'],
      'create_lost_items',
      'edit_lost_items',
      'delete_lost_items',
      'manage_lost_items'
    );
  }
  return ['admin'];
}

function createAccessControlMiddleware(db) {
  return (req, res, next) => {
    const required = requiredPermissions(req);
    const authOnly = req.path === '/me';
    if (required === null && !authOnly) return next();

    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const payload = verifyToken(token);
    if (!payload) return res.status(401).json({ error: 'Authentication required' });

    db.get(
      `SELECT e.id, e.name, e.username, e.role, e.status, r.permissions
       FROM employees e LEFT JOIN roles r ON r.name = e.role WHERE e.id = ?`,
      [payload.sub],
      (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!row || String(row.status || 'active').toLowerCase() !== 'active') {
          return res.status(401).json({ error: 'Account is inactive or missing' });
        }
        const user = { ...row, id: String(row.id), permissions: parsePermissions(row.permissions) };
        req.auth = user;
        if (authOnly) return next();
        if (isAdmin(user) || user.permissions.includes('all')) return next();
        const allowed = required.some((permission) =>
          permission === 'admin' ? false : user.permissions.includes(permission)
        );
        if (!allowed) return res.status(403).json({ error: 'Insufficient permission' });
        next();
      }
    );
  };
}

function enforceActorIdentity(req, res, next) {
  const user = req.auth;
  if (!user || isAdmin(user) || user.permissions.includes('all')) return next();
  if (!req.body || typeof req.body !== 'object') return next();

  const userId = String(user.id);
  const rejectMismatch = (field) => {
    const value = req.body[field];
    return value != null && String(value).trim() !== '' && String(value) !== userId;
  };
  if (rejectMismatch('employeeId') || rejectMismatch('fromEmployeeId')) {
    return res.status(403).json({ error: 'Cannot perform actions as another employee' });
  }

  const employeeScoped = /^\/(sales|returns|withdrawals|expenses|cash|external-purchases)(\/|$)/.test(req.path);
  if (employeeScoped && req.method !== 'GET') {
    req.body.employeeId = userId;
    req.body.employeeName = user.name;
  }
  if (/^\/transfers(\/|$)/.test(req.path) && req.method === 'POST') {
    req.body.fromEmployeeId = userId;
    req.body.fromEmployeeName = user.name;
  }
  next();
}

module.exports = {
  createAccessControlMiddleware,
  enforceActorIdentity,
  hashPassword,
  issueToken,
  parsePermissions,
  verifyPassword,
};
