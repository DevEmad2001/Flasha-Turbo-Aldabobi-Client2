const db = require('./server/database');

db.all("PRAGMA table_info(employees)", [], (err, rows) => {
    if (err) {
        console.error(err);
    } else {
        console.log(rows);
    }
});
