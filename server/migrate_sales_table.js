const db = require('./database');

async function migrate() {
    console.log('Migrating sales table...');
    
    const runQuery = (sql) => new Promise((resolve, reject) => {
        db.run(sql, (err) => {
            if (err) reject(err);
            else resolve();
        });
    });

    try {
        await runQuery("ALTER TABLE sales ADD COLUMN paidAmount REAL DEFAULT 0");
        console.log('Added paidAmount column');
    } catch (e) { console.log('paidAmount might already exist or error:', e.message); }

    try {
        await runQuery("ALTER TABLE sales ADD COLUMN remainingAmount REAL DEFAULT 0");
        console.log('Added remainingAmount column');
    } catch (e) { console.log('remainingAmount might already exist or error:', e.message); }

    try {
        await runQuery("ALTER TABLE sales ADD COLUMN status TEXT DEFAULT 'completed'");
        console.log('Added status column');
    } catch (e) { console.log('status might already exist or error:', e.message); }
    
    console.log('Migration finished.');
}

migrate();
