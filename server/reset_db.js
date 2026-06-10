const db = require('./database');

const tables = [
  'products',
  'categories',
  'employees',
  'sales',
  'sale_items',
  'expenses',
  'cash',
  'transfers',
  'transfer_items',
  'withdrawals',
  'withdrawal_items',
  'returns',
  'return_items',
  'external_purchases',
  'customer_requests',
  'notifications',
  'customers',
  'suppliers'
];

db.serialize(() => {
  console.log('Starting database reset...');
  
  tables.forEach(table => {
    db.run(`DELETE FROM ${table}`, (err) => {
      if (err) {
        console.error(`Error clearing table ${table}:`, err.message);
      } else {
        console.log(`Table ${table} cleared.`);
      }
    });
    
    // Reset auto-increment counters
    db.run(`DELETE FROM sqlite_sequence WHERE name='${table}'`, (err) => {
      if (!err) {
        console.log(`Reset sequence for ${table}.`);
      }
    });
  });
  
  console.log('Database reset complete.');
});
