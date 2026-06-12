/**
 * Reset login passwords on SQLite Cloud (plain text for dev/seed accounts).
 * Usage: node scripts/reset-cloud-passwords.js
 */
require('../postgres-env');
const db = require('../database');

const ACCOUNTS = [
  { username: 'admin', password: 'admin', name: 'مدير النظام', role: 'admin' },
  { username: 'ahmed', password: 'ahmed', name: 'أحمد محمد', role: 'admin' },
  { username: 'sara', password: 'sara', name: 'سارة علي', role: 'employee' },
];

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve({ changes: this.changes });
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });
}

async function main() {
  await (db.ready || Promise.resolve());
  await new Promise((r) => setTimeout(r, 2000));
  console.log('Dialect:', require('../database').dialect || 'unknown');

  const before = await all('SELECT id, username, password, role, status FROM employees ORDER BY id');
  console.log('\nEmployees before (' + before.length + '):');
  before.forEach((e) =>
    console.log(`  id=${e.id} user=${e.username} role=${e.role} pwd_len=${String(e.password || '').length}`)
  );

  for (const acc of ACCOUNTS) {
    const rows = await all('SELECT id FROM employees WHERE LOWER(TRIM(username)) = LOWER(TRIM(?))', [acc.username]);
    if (rows.length) {
      await run('UPDATE employees SET password = ?, role = ?, status = ? WHERE id = ?', [
        acc.password,
        acc.role,
        'active',
        rows[0].id,
      ]);
      console.log(`Updated ${acc.username} -> password "${acc.password}"`);
    } else {
      try {
        await run(
          `INSERT INTO employees (name, username, password, phone, role, salary, startDate, status)
           VALUES (?, ?, ?, '', ?, 0, ?, 'active')`,
          [acc.name, acc.username, acc.password, acc.role, new Date().toISOString()]
        );
        console.log(`Created ${acc.username} / ${acc.password}`);
      } catch (insErr) {
        if (/UNIQUE|unique/i.test(String(insErr.message))) {
          await run('UPDATE employees SET password = ?, role = ?, status = ? WHERE LOWER(TRIM(username)) = LOWER(TRIM(?))', [
            acc.password,
            acc.role,
            'active',
            acc.username,
          ]);
          console.log(`Updated (retry) ${acc.username}`);
        } else throw insErr;
      }
    }
  }

  await run(
    `INSERT OR IGNORE INTO roles (name, permissions) VALUES ('admin', '["all"]')`
  );
  await run(
    `INSERT OR IGNORE INTO roles (name, permissions) VALUES ('employee', ?)`,
    [
      JSON.stringify([
        'view_dashboard',
        'view_products',
        'view_sales',
        'view_pos',
        'view_returns',
        'create_returns',
        'view_customers',
        'create_customers',
        'view_external_purchase',
        'create_external_purchase',
        'view_lost_items',
        'create_lost_items',
        'view_damage_warehouse',
        'manage_damage_warehouse',
        'view_employee_warehouses',
      ]),
    ]
  );

  const after = await all('SELECT id, username, role, status FROM employees ORDER BY id');
  console.log('\nEmployees after:');
  after.forEach((e) => console.log(`  id=${e.id} user=${e.username} role=${e.role}`));
  console.log('\nDone. Try login: admin/admin or ahmed/ahmed');
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
