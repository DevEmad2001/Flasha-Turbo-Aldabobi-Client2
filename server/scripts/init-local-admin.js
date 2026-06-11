const { hashPassword } = require('../auth-security');
const { db } = require('../database-sqlite');

const pw = hashPassword('admin');

db.serialize(() => {
  db.run("INSERT OR IGNORE INTO roles (name, permissions) VALUES ('admin', '[\"all\"]')");
  db.run(
    "INSERT OR IGNORE INTO employees (name, username, password, phone, role, salary, startDate, status) VALUES ('مدير النظام', 'admin', ?, '', 'admin', 0, '', 'active')",
    [pw],
    (err) => {
      if (err) {
        console.error(err);
        process.exit(1);
      }
      console.log('Admin ready — username: admin / password: admin');
      process.exit(0);
    }
  );
});
