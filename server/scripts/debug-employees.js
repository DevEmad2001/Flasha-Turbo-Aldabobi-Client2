require('../postgres-env');
const db = require('../database');
const { verifyPassword } = require('../auth-security');

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });
}

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve({ changes: this.changes });
    });
  });
}

(async () => {
  await (db.ready || Promise.resolve());
  await new Promise((r) => setTimeout(r, 5000));

  const tables = await all("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
  console.log('tables:', tables.map((t) => t.name).join(', '));

  const count = await get('SELECT COUNT(*) as c FROM employees');
  console.log('employees count:', count?.c);

  const allEmps = await all('SELECT id, username, password, role, status FROM employees');
  console.log('all employees:', JSON.stringify(allEmps, null, 2));

  const admin = await get('SELECT * FROM employees WHERE username = ?', ['admin']);
  console.log('admin row:', admin ? { id: admin.id, user: admin.username, pwd: admin.password, role: admin.role } : null);

  if (admin) {
    console.log('verify admin/admin:', verifyPassword('admin', admin.password));
    const upd = await run('UPDATE employees SET password = ? WHERE id = ?', ['admin', admin.id]);
    console.log('force update changes:', upd.changes);
    const admin2 = await get('SELECT password FROM employees WHERE id = ?', [admin.id]);
    console.log('password after update:', admin2?.password);
    console.log('verify after update:', verifyPassword('admin', admin2?.password));
  } else {
    console.log('inserting admin...');
    try {
      await run(
        `INSERT INTO employees (name, username, password, phone, role, salary, startDate, status)
         VALUES ('مدير النظام', 'admin', 'admin', '', 'admin', 0, '', 'active')`
      );
      console.log('inserted');
    } catch (e) {
      console.log('insert error:', e.message);
    }
  }

  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
