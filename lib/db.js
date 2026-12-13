import { schema } from "./schema.js";
import { DatabaseSync } from "node:sqlite";
export function connect(file) {
  const db = new DatabaseSync(file);
  db.exec(schema);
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
