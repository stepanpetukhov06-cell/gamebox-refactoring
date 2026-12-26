const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { seedDemoCatalog, localizeCatalogImages } = require('./catalog-bootstrap');

function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return salt + ':' + hash;
}

function verifyPassword(password, stored) {
    const [salt, hash] = stored.split(':');
    if (!salt || !hash) return false;
    const candidate = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return expected.length === candidate.length && crypto.timingSafeEqual(candidate, expected);
}

function withTransaction(db, begin, run) {
    db.exec(begin);
    try {
        const result = run();
        db.exec('COMMIT');
        return result;
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

function openDatabase(filename = process.env.DB_PATH || path.join(__dirname, 'data', 'gamebox.sqlite')) {
    if (filename !== ':memory:') fs.mkdirSync(path.dirname(filename), { recursive: true });
    const db = new DatabaseSync(filename);
    db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
    withTransaction(db, 'BEGIN IMMEDIATE', () => {
        const columns = db.prepare('PRAGMA table_info(orders)').all();
        if (!columns.some(column => column.name === 'status')) {
            db.exec("ALTER TABLE orders ADD COLUMN status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'processing', 'completed', 'cancelled'))");
        }
        if (!columns.some(column => column.name === 'stock_reserved')) {
            db.exec('ALTER TABLE orders ADD COLUMN stock_reserved INTEGER NOT NULL DEFAULT 0 CHECK (stock_reserved IN (0, 1))');
        }
        if (!db.prepare('PRAGMA table_info(products)').all().some(column => column.name === 'stock')) {
            db.exec('ALTER TABLE products ADD COLUMN stock INTEGER NOT NULL DEFAULT 20 CHECK (stock >= 0)');
        }
    });
    db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    if (!db.prepare("SELECT value FROM settings WHERE key='seeded'").get()) {
        withTransaction(db, 'BEGIN', () => {
            const adminEmail = process.env.ADMIN_EMAIL || 'admin@gamebox.local';
            const adminPassword = process.env.ADMIN_PASSWORD || 'Admin123!';
            db.prepare('INSERT OR IGNORE INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)').run('Администратор', adminEmail.toLowerCase(), hashPassword(adminPassword), 'admin');
            seedDemoCatalog(db);
            db.prepare("INSERT INTO settings (key, value) VALUES ('seeded', '1')").run();
        });
    }
    localizeCatalogImages(db, withTransaction);
    return db;
}

module.exports = { openDatabase, hashPassword, verifyPassword, withTransaction };

