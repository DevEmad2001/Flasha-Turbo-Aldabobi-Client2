const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const sqlServer = require('mssql');

const dbPath = path.resolve(__dirname, 'mq.db');
const db = new sqlite3.Database(dbPath);

const SQL_SERVER_CONNECTION_STRING = process.env.SQL_SERVER_CONNECTION_STRING;

if (!SQL_SERVER_CONNECTION_STRING) {
  console.error('SQL_SERVER_CONNECTION_STRING not set');
  process.exit(1);
}

async function migrateData() {
  try {
    console.log('Connecting to SQL Server...');
    const pool = await sqlServer.connect(SQL_SERVER_CONNECTION_STRING);
    console.log('Connected to SQL Server');

    // Migrate roles
    console.log('Migrating roles...');
    db.all('SELECT * FROM roles', [], async (err, roles) => {
      if (err) {
        console.error('Error reading roles:', err);
        return;
      }

      for (const role of roles) {
        try {
          const request = pool.request();
          request.input('name', sqlServer.NVarChar, role.name);
          request.input('permissions', sqlServer.NVarChar, role.permissions || '[]');
          await request.query(`
            IF NOT EXISTS (SELECT * FROM roles WHERE name = @name)
            INSERT INTO roles (name, permissions) VALUES (@name, @permissions)
          `);
          console.log(`Migrated role: ${role.name}`);
        } catch (e) {
          console.error(`Error migrating role ${role.name}:`, e.message);
        }
      }
      console.log('Roles migrated!');

      // Migrate employees
      console.log('Migrating employees...');
      db.all('SELECT * FROM employees', [], async (err, employees) => {
        if (err) {
          console.error('Error reading employees:', err);
          return;
        }

        for (const emp of employees) {
          try {
            const request = pool.request();
            request.input('name', sqlServer.NVarChar, emp.name || '');
            request.input('username', sqlServer.NVarChar, emp.username || '');
            request.input('password', sqlServer.NVarChar, emp.password || '');
            request.input('phone', sqlServer.NVarChar, emp.phone || '');
            request.input('role', sqlServer.NVarChar, emp.role || 'employee');
            request.input('salary', sqlServer.Real, emp.salary || 0);
            request.input('startDate', sqlServer.NVarChar, emp.startDate || '');
            request.input('status', sqlServer.NVarChar, emp.status || 'active');
            
            await request.query(`
              IF NOT EXISTS (SELECT * FROM employees WHERE username = @username)
              INSERT INTO employees (name, username, password, phone, role, salary, startDate, status)
              VALUES (@name, @username, @password, @phone, @role, @salary, @startDate, @status)
            `);
            console.log(`Migrated employee: ${emp.name}`);
          } catch (e) {
            console.error(`Error migrating employee ${emp.name}:`, e.message);
          }
        }
        console.log('Employees migrated!');

        // Migrate categories
        console.log('Migrating categories...');
        db.all('SELECT * FROM categories', [], async (err, categories) => {
          if (err) {
            console.error('Error reading categories:', err);
            return;
          }

          for (const cat of categories) {
            try {
              const request = pool.request();
              request.input('name', sqlServer.NVarChar, cat.name);
              await request.query(`
                IF NOT EXISTS (SELECT * FROM categories WHERE name = @name)
                INSERT INTO categories (name) VALUES (@name)
              `);
              console.log(`Migrated category: ${cat.name}`);
            } catch (e) {
              console.error(`Error migrating category ${cat.name}:`, e.message);
            }
          }
          console.log('Categories migrated!');

          // Migrate products
          console.log('Migrating products...');
          db.all('SELECT * FROM products', [], async (err, products) => {
            if (err) {
              console.error('Error reading products:', err);
              return;
            }

            for (const prod of products) {
              try {
                const request = pool.request();
                request.input('name', sqlServer.NVarChar, prod.name || '');
                request.input('category', sqlServer.NVarChar, prod.category || '');
                request.input('priceVip', sqlServer.Real, prod.priceVip || 0);
                request.input('priceMid', sqlServer.Real, prod.priceMid || 0);
                request.input('priceLow', sqlServer.Real, prod.priceLow || 0);
                request.input('minSellPrice', sqlServer.Real, prod.minSellPrice || 0);
                request.input('cost', sqlServer.Real, prod.cost || 0);
                request.input('stock', sqlServer.Int, prod.stock || 0);
                request.input('minStock', sqlServer.Int, prod.minStock || 0);
                request.input('image', sqlServer.NVarChar, prod.image || '');
                request.input('barcode', sqlServer.NVarChar, prod.barcode || '');
                request.input('versions', sqlServer.NVarChar, prod.versions || '[]');
                request.input('createdAt', sqlServer.NVarChar, prod.createdAt || '');
                request.input('updatedAt', sqlServer.NVarChar, prod.updatedAt || '');
                
                await request.query(`
                  INSERT INTO products (name, category, priceVip, priceMid, priceLow, minSellPrice, cost, stock, minStock, image, barcode, versions, createdAt, updatedAt)
                  VALUES (@name, @category, @priceVip, @priceMid, @priceLow, @minSellPrice, @cost, @stock, @minStock, @image, @barcode, @versions, @createdAt, @updatedAt)
                `);
                console.log(`Migrated product: ${prod.name}`);
              } catch (e) {
                console.error(`Error migrating product ${prod.name}:`, e.message);
              }
            }
            console.log('Products migrated!');

            console.log('=== Migration Complete ===');
            process.exit(0);
          });
        });
      });
    });
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  }
}

migrateData();
