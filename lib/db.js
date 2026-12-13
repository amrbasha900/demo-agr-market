import { DatabaseSync } from "node:sqlite";
export function connect(file) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, phone TEXT UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL, registry TEXT UNIQUE, verified INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS staff(uid INTEGER PRIMARY KEY REFERENCES users, office INTEGER REFERENCES users);
  CREATE TABLE IF NOT EXISTS invites(phone TEXT PRIMARY KEY, office INTEGER REFERENCES users);
  CREATE TABLE IF NOT EXISTS catalog_requests(id INTEGER PRIMARY KEY, office INTEGER REFERENCES users, details TEXT, closed INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS otp(phone TEXT PRIMARY KEY, digest TEXT, expires INTEGER, tries INTEGER, sent INTEGER);
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, uid INTEGER REFERENCES users, expires INTEGER);
  CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, code TEXT UNIQUE, category TEXT, crop TEXT, size TEXT, pack TEXT, grams INTEGER, UNIQUE(crop,size,pack,grams));
  CREATE TABLE IF NOT EXISTS listings(id INTEGER PRIMARY KEY, office INTEGER REFERENCES users, product INTEGER REFERENCES products, mode TEXT, basis TEXT, whole INTEGER, original INTEGER, stock INTEGER CHECK(stock>=0), price INTEGER, location TEXT, photo TEXT, ends INTEGER, closed INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS offers(id INTEGER PRIMARY KEY, listing INTEGER REFERENCES listings, buyer INTEGER REFERENCES users, qty INTEGER, price INTEGER, status TEXT, revised INTEGER, created INTEGER DEFAULT(unixepoch()));
  CREATE TABLE IF NOT EXISTS deals(id INTEGER PRIMARY KEY, offer INTEGER UNIQUE REFERENCES offers, total INTEGER, status TEXT, rating INTEGER, buyer_fee INTEGER DEFAULT 0, office_fee INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS movements(id INTEGER PRIMARY KEY, listing INTEGER REFERENCES listings, actor INTEGER REFERENCES users, qty INTEGER, reason TEXT, created INTEGER DEFAULT(unixepoch()));
  CREATE TABLE IF NOT EXISTS commands(actor INTEGER, key TEXT, PRIMARY KEY(actor,key));
  CREATE TABLE IF NOT EXISTS fee_policies(id INTEGER PRIMARY KEY, party TEXT, fixed_halalas INTEGER, basis_points INTEGER, starts INTEGER, ends INTEGER);
  CREATE TABLE IF NOT EXISTS promotions(id INTEGER PRIMARY KEY, office INTEGER REFERENCES users, category TEXT, starts INTEGER, ends INTEGER);
  INSERT OR IGNORE INTO products(code,category,crop,size,pack,grams) VALUES('TOM-L-5','خضروات','طماطم','كبير','فلين',5000);`);
  return db;
}
export function atomic(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
