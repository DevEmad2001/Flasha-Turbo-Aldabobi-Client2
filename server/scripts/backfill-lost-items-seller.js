const { db } = require('../database-sqlite');

const sql = `
  UPDATE lost_items
  SET employeeId = (
    SELECT CAST(e.id AS TEXT) FROM employees e
    WHERE TRIM(e.name) = TRIM(lost_items.createdBy) LIMIT 1
  ),
  employeeName = (
    SELECT e.name FROM employees e
    WHERE TRIM(e.name) = TRIM(lost_items.createdBy) LIMIT 1
  )
  WHERE employeeId IS NULL OR TRIM(employeeId) = ''
`;

db.run(sql, [], function (err) {
  if (err) {
    console.error(err);
    process.exit(1);
  }
  console.log(`Backfilled ${this.changes} lost item(s) with seller from createdBy`);
  process.exit(0);
});
