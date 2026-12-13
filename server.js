import http from "node:http";
import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve, extname } from "node:path";
import { connect, atomic } from "./lib/db.js";
import { transact, str, check } from "./lib/market.js";
const dev = process.env.LOCAL_OTP === "1",
  port = Number(process.env.PORT || 8080);
const hash = (v) => createHash("sha256").update(v).digest("hex");
const secret =
  process.env.OTP_SECRET || (dev ? randomBytes(32).toString("hex") : "");
if (
  !secret ||
  (!dev &&
    !["SMS_SID", "SMS_TOKEN", "SMS_FROM", "PUBLIC_ORIGIN"].every(
      (k) => process.env[k],
    ))
)
  throw Error(
    "Configure SMS, OTP_SECRET and PUBLIC_ORIGIN, or use LOCAL_OTP=1 on localhost",
  );
const origin = dev ? "http://localhost:" + port : process.env.PUBLIC_ORIGIN;
mkdirSync("data", { recursive: true });
const db = connect(process.env.DB_FILE || "data/market.sqlite");
const one = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);
const now = () => Math.floor(Date.now() / 1000);
function phone(value) {
  const n = String(value)
    .normalize("NFKC")
    .replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c)))
    .replace(/[\s()-]/g, "")
    .replace(/^(?:\+966|00966|966|0)/, "");
  check(/^5\d{8}$/.test(n), "أدخل رقم جوال سعودي صحيح");
  return "+966" + n;
}
const digest = (p, c) =>
  createHmac("sha256", secret)
    .update(p + ":" + c)
    .digest("hex");
async function sendCode(p) {
  const t = now();
  check(
    !one("SELECT 1 FROM otp WHERE phone=? AND sent>?", p, t - 60),
    "انتظر دقيقة قبل طلب رمز جديد",
  );
  const code = String(randomInt(100000, 1000000));
  run(
    "INSERT OR REPLACE INTO otp VALUES(?,?,?,?,?)",
    p,
    digest(p, code),
    t + 300,
    0,
    t,
  );
  if (dev) {
    console.log("Local verification", p, code);
    return;
  }
  const sid = process.env.SMS_SID;
  const response = await fetch(
    "https://api.twilio.com/2010-04-01/Accounts/" +
      encodeURIComponent(sid) +
      "/Messages.json",
    {
      method: "POST",
      headers: {
        Authorization:
          "Basic " +
          Buffer.from(sid + ":" + process.env.SMS_TOKEN).toString("base64"),
      },
      body: new URLSearchParams({
        To: p,
        From: process.env.SMS_FROM,
        Body: "رمز دخول سوق المحاصيل " + code,
      }),
      signal: AbortSignal.timeout(15000),
    },
  );
  check(response.ok, "تعذر إرسال رمز التحقق");
}
function login(p, d, res) {
  const row = one("SELECT * FROM otp WHERE phone=?", p);
  check(row && row.expires > now() && row.tries < 5, "اطلب رمز تحقق جديد");
  run("UPDATE otp SET tries=tries+1 WHERE phone=?", p);
  check(row.digest === digest(p, String(d.code)), "رمز التحقق غير صحيح");
  const token = randomBytes(32).toString("hex");
  atomic(db, () => {
    let user = one("SELECT id FROM users WHERE phone=?", p);
    if (!user) {
      const invite = one("SELECT office FROM invites WHERE phone=?", p);
      const role =
        p === process.env.ADMIN_PHONE ? "admin" : invite ? "staff" : d.role;
      check(
        (["buyer", "office", "admin"].includes(role) ||
          (Boolean(invite) && role === "staff")) &&
          (role !== "admin" || p === process.env.ADMIN_PHONE),
        "اختر نوع الحساب",
      );
      const registry = role === "office" ? str(d.registry) : null;
      check(
        !registry || /^\d{10}$/.test(registry),
        "أدخل معرّف المنشأة من عشرة أرقام",
      );
      run(
        "INSERT INTO users(phone,name,role,registry) VALUES(?,?,?,?)",
        p,
        str(d.name),
        role,
        registry,
      );
      user = one("SELECT id FROM users WHERE phone=?", p);
      if (role === "staff") {
        run("INSERT INTO staff VALUES(?,?)", user.id, invite.office);
        run("DELETE FROM invites WHERE phone=?", p);
      }
    }
    run("DELETE FROM otp WHERE phone=?", p);
    run("DELETE FROM sessions WHERE expires<=?", now());
    run(
      "INSERT INTO sessions VALUES(?,?,?)",
      hash(token),
      user.id,
      now() + 2592000,
    );
  });
  res.setHeader(
    "Set-Cookie",
    "session=" +
      token +
      "; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000" +
      (dev ? "" : "; Secure"),
  );
}
function state(u) {
  const office = u?.officeId ?? u?.id ?? 0;
  const catalog = all("SELECT * FROM products ORDER BY category,crop,size");
  const listings = all(
    `SELECT l.*,u.name office_name,u.verified,p.category,p.crop,p.size,p.pack,p.grams,p.code,
    (SELECT max(price) FROM offers WHERE listing=l.id AND l.mode='auction') high,
    (SELECT round(avg(d.rating),1) FROM deals d JOIN offers o ON o.id=d.offer JOIN listings x ON x.id=o.listing WHERE x.office=l.office) rating,
    (SELECT count(d.rating) FROM deals d JOIN offers o ON o.id=d.offer JOIN listings x ON x.id=o.listing WHERE x.office=l.office) reviews
    FROM listings l JOIN products p ON p.id=l.product JOIN users u ON u.id=l.office
    WHERE (l.closed=0 AND l.stock>0 AND (l.ends=0 OR l.ends>?)) OR l.office=? OR EXISTS(SELECT 1 FROM offers o WHERE o.listing=l.id AND o.buyer=?) ORDER BY l.id DESC`,
    now(),
    office,
    u?.id ?? 0,
  );
  const orders = u
    ? all(
        `SELECT o.*,u.name buyer_name,d.id deal,d.status stage,d.total,d.rating,
    (SELECT count(*) FROM deals t JOIN offers b ON b.id=t.offer WHERE t.status='complete' AND b.buyer=o.buyer) trades,
    (SELECT count(*) FROM deals t JOIN offers b ON b.id=t.offer JOIN listings x ON x.id=b.listing WHERE t.status='complete' AND b.buyer=o.buyer AND x.office=l.office) shared
    FROM offers o JOIN users u ON u.id=o.buyer JOIN listings l ON l.id=o.listing LEFT JOIN deals d ON d.offer=o.id WHERE o.buyer=? OR l.office=? ORDER BY o.id DESC`,
        u.id,
        office,
      )
    : [];
  return {
    user: u ?? null,
    catalog,
    listings,
    orders,
    offices:
      u?.role === "admin"
        ? all("SELECT id,name,registry,verified FROM users WHERE role='office'")
        : [],
    requests:
      u?.role === "admin"
        ? all("SELECT * FROM catalog_requests WHERE closed=0 ORDER BY id")
        : [],
    movements: ["staff", "office"].includes(u?.role)
      ? all(
          "SELECT m.*,u.name actor_name FROM movements m JOIN listings l ON l.id=m.listing JOIN users u ON u.id=m.actor WHERE l.office=? ORDER BY m.id DESC",
          office,
        )
      : [],
  };
}
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
};
const assets = new Set([
  "/fonts/400.woff2",
  "/fonts/600.woff2",
  "/fonts/700.woff2",
  "/",
  "/app.js",
  "/style.css",
  "/img/aerial.jpg",
  "/img/tomatoes.jpg",
  "/img/leaves.jpg",
  "/img/welcome.jpg",
]);
const smsLimit = new Map();
http
  .createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    const send = (obj) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(obj));
    };
    try {
      if (assets.has(req.url) && req.method === "GET") {
        const f = req.url === "/" ? "index.html" : req.url.slice(1);
        res.setHeader("Content-Type", mime[extname(f)]);
        res.end(readFileSync(resolve("static", f)));
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      const token =
        (req.headers.cookie || "").match(
          /(?:^|; )session=([a-f0-9]{64})(?:;|$)/,
        )?.[1] || "";
      const u = one(
        "SELECT u.id,u.name,u.role,u.verified,(SELECT office FROM staff WHERE uid=u.id) officeId FROM sessions s JOIN users u ON u.id=s.uid WHERE token=? AND expires>?",
        hash(token),
        now(),
      );
      if (req.url === "/api/state" && req.method === "GET") {
        send(state(u));
        return;
      }
      check(
        req.url === "/api/action" &&
          req.method === "POST" &&
          req.headers.origin === origin &&
          req.headers["content-type"] === "application/json",
        "طلب غير مسموح",
      );
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        check(size < 1500000, "الطلب كبير");
        chunks.push(chunk);
      }
      const d = JSON.parse(Buffer.concat(chunks));
      const a = d.action;
      if (a === "code") {
        const ip = req.socket.remoteAddress,
          t = now();
        for (const [k, v] of smsLimit) if (v.until <= t) smsLimit.delete(k);
        const counter = smsLimit.get(ip) || { count: 0, until: t + 600 };
        check(counter.count < 30, "تجاوزت حد طلب الرموز");
        counter.count++;
        smsLimit.set(ip, counter);
        await sendCode(phone(d.phone));
      } else if (a === "login") login(phone(d.phone), d, res);
      else {
        check(u, "سجّل الدخول أولاً");
        if (a === "logout") {
          run("DELETE FROM sessions WHERE token=?", hash(token));
          res.setHeader("Set-Cookie", "session=; Path=/; Max-Age=0");
        } else
          atomic(db, () => {
            check(/^[a-zA-Z0-9-]{16,80}$/.test(d.key), "معرف العملية غير صالح");
            if (a === "invite") d.phone = phone(d.phone);
            if (
              run("INSERT OR IGNORE INTO commands VALUES(?,?)", u.id, d.key)
                .changes
            )
              transact(db, u, a, d);
          });
      }
      send({ ok: true });
    } catch (e) {
      res.statusCode = 400;
      const msg = e.message;
      send({
        error: msg.includes("UNIQUE")
          ? "الرقم أو الصنف مسجل بالفعل"
          : /[\u0600-\u06ff]/.test(msg)
            ? msg
            : "تعذرت العملية. راجع البيانات وحاول مجدداً",
      });
    }
  })
  .listen(port, dev ? "127.0.0.1" : process.env.HOST || "127.0.0.1", () =>
    console.log("Listening:", origin),
  );
