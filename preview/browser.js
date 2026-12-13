import { schema } from "./schema.js";
import { state } from "./state.js";
import { transact } from "./market.js";

const roles = { buyer: 1, office: 2, admin: 3 };
const sessionKey = "mahsoul-preview-role";
const snapshotKey = "market-v1";
function openStorage() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("mahsoul-preview", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("snapshots");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
// Each operation reads the latest snapshot inside the same read/write IDB
// transaction. A second tab therefore observes committed inventory changes.
function operate(storage, SQL, action) {
  return new Promise((resolve, reject) => {
    const tx = storage.transaction("snapshots", "readwrite");
    const store = tx.objectStore("snapshots");
    const request = store.get(snapshotKey);
    let result, failure;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure || tx.error);
    request.onsuccess = () => {
      let sql;
      try {
        sql = new SQL.Database(request.result);
        sql.run("PRAGMA foreign_keys=ON");
        const all = (query, ...params) => {
          const stmt = sql.prepare(query, params);
          try {
            const rows = [];
            while (stmt.step()) rows.push(stmt.getAsObject());
            return rows;
          } finally {
            stmt.free();
          }
        };
        const db = {
          prepare: (query) => ({
            get: (...args) => all(query, ...args)[0],
            run: (...args) => {
              sql.run(query, args);
              return { changes: sql.getRowsModified() };
            },
          }),
        };
        if (!request.result) {
          sql.run(schema);
          sql.run(
            "INSERT INTO users(id,name,role,verified) VALUES (1,'مشتري تجريبي','buyer',0),(2,'مكتب السوق التجريبي','office',1),(3,'مدير التجربة','admin',0)",
          );
          transact(db, { id: 2, role: "office" }, "publish", {
            product: 1,
            qty: 80,
            price: 30,
            mode: "fixed",
            basis: "pack",
            location: "الرياض",
          });
        }
        const role = sessionStorage.getItem(sessionKey);
        const user = Object.hasOwn(roles, role)
          ? all(
              "SELECT id,name,role,verified FROM users WHERE id=?",
              roles[role],
            )[0]
          : null;
        if (action) {
          if (!user) throw Error("اختر دور التجربة أولاً");
          if (action.action === "invite")
            throw Error("دعوات الجوال متاحة في التشغيل الفعلي");
          if (
            db
              .prepare("INSERT OR IGNORE INTO commands VALUES(?,?)")
              .run(user.id, action.key).changes
          )
            transact(db, user, action.action, action);
        } else result = state(user, all, Math.floor(Date.now() / 1000));
        if (action || !request.result) store.put(sql.export(), snapshotKey);
      } catch (err) {
        failure = err;
        tx.abort();
      } finally {
        sql?.close();
      }
    };
  });
}
try {
  const [storage, SQL] = await Promise.all([
    openStorage(),
    globalThis.initSqlJs(),
  ]);
  globalThis.marketPreview = {
    select(role) {
      if (Object.hasOwn(roles, role)) sessionStorage.setItem(sessionKey, role);
    },
    read() {
      return operate(storage, SQL);
    },
    write(data) {
      if (data.action === "logout") {
        sessionStorage.removeItem(sessionKey);
        return;
      }
      return operate(storage, SQL, data);
    },
  };
  await import("./app.js");
} catch {
  document.getElementById("notice").textContent =
    "تعذر تشغيل التجربة. اسمح بالتخزين المحلي ثم أعد تحميل الصفحة.";
}
