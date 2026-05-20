const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.resolve(__dirname, 'mq.db');
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
    // 1. Create roles table
    db.run(`CREATE TABLE IF NOT EXISTS roles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        permissions TEXT
    )`);

    // 2. Check if roles exist, if not seed them
    db.get("SELECT count(*) as count FROM roles", (err, row) => {
        if (err) {
            console.error(err);
            return;
        }
        if (row.count === 0) {
            console.log("Seeding default roles...");
            const allPermissions = [
                'view_dashboard', 
                'view_products', 'manage_products', 
                'view_categories', 'manage_categories',
                'view_sales', 'manage_sales', 
                'view_employees', 'manage_employees', 
                'view_roles', 'manage_roles',
                'view_transfers', 'manage_transfers',
                'view_returns', 'manage_returns',
                'view_expenses', 'manage_expenses',
                'view_reports',
                'view_settings'
            ];
            
            const employeePermissions = [
                'view_dashboard',
                'view_products',
                'view_sales', 'manage_sales',
                'view_returns'
            ];

            const stmt = db.prepare("INSERT INTO roles (name, permissions) VALUES (?, ?)");
            stmt.run(['admin', JSON.stringify(allPermissions)]);
            stmt.run(['employee', JSON.stringify(employeePermissions)], function() {
                console.log("Roles seeded.");
                stmt.finalize();
            });
        } else {
            console.log("Roles table already has data.");
        }
    });

    // 3. Ensure categories table exists
    db.run(`CREATE TABLE IF NOT EXISTS categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE
    )`);
});
