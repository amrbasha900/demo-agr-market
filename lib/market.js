export function check(ok, message) {
  if (!ok) throw new Error(message);
}
export function str(value, max = 100) {
  const s = String(value ?? "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ");
  check(s.length > 0 && s.length <= max, "راجع النص المدخل");
  return s;
}
export function number(v, max = 1000000) {
  const n = Number(v);
  check(
    Number.isSafeInteger(n) && n > 0 && n <= max,
    "الكمية أو الرقم غير صحيح",
  );
  return n;
}
function money(v) {
  check(
    /^\d{1,7}(\.\d{1,2})?$/.test(String(v)),
    "أدخل السعر بالريال حتى منزلتين عشريتين",
  );
  return number(Math.round(Number(v) * 100), 999999999);
}
export function total(l, q, p) {
  return l.basis === "lot"
    ? p
    : l.basis === "kg"
      ? Math.round((p * q * l.grams) / 1000)
      : q * p;
}
export function transact(db, u, a, d, now = Math.floor(Date.now() / 1000)) {
  const one = (sql, ...v) => db.prepare(sql).get(...v),
    run = (sql, ...v) => db.prepare(sql).run(...v);
  const office = u.officeId ?? u.id;
  const role = (r) =>
    check(
      u.role === r || (r === "office" && u.role === "staff"),
      "الصلاحية غير متاحة",
    );
  if (a === "invite") {
    check(u.role === "office", "الدعوات لصاحب المكتب");
    check(
      !one("SELECT id FROM users WHERE phone=?", d.phone),
      "الجوال مرتبط بحساب قائم",
    );
    run("INSERT INTO invites VALUES(?,?)", d.phone, office);
    return;
  }
  if (a === "requestProduct") {
    role("office");
    run(
      "INSERT INTO catalog_requests(office,details) VALUES(?,?)",
      office,
      str(d.details, 400),
    );
    return;
  }
  if (a === "resolveProduct") {
    role("admin");
    run("UPDATE catalog_requests SET closed=1 WHERE id=?", number(d.id));
    return;
  }
  if (a === "product") {
    role("admin");
    run(
      "INSERT INTO products(code,category,crop,size,pack,grams) VALUES(?,?,?,?,?,?)",
      str(d.code).toUpperCase(),
      str(d.category),
      str(d.crop),
      str(d.size),
      str(d.pack),
      number(d.grams),
    );
    return;
  }
  if (a === "verify") {
    role("admin");
    check(
      run(
        "UPDATE users SET verified=? WHERE id=? AND role='office'",
        d.verified ? 1 : 0,
        number(d.id),
      ).changes,
      "المكتب غير موجود",
    );
    return;
  }
  if (a === "publish") {
    role("office");
    const qty = number(d.qty);
    check(
      ["fixed", "auction", "offers"].includes(d.mode) &&
        ["pack", "kg", "lot"].includes(d.basis),
      "طريقة البيع غير صحيحة",
    );
    const ends = d.mode === "auction" ? number(d.ends, 9999999999) : 0;
    check(!ends || ends > now, "اختر وقت إغلاق مستقبلي");
    const photo = String(d.photo || "");
    check(
      !photo ||
        (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo) &&
          photo.length < 1400000),
      "الصورة غير مدعومة أو كبيرة",
    );
    run(
      "INSERT INTO listings(office,product,mode,basis,whole,original,stock,price,location,photo,ends) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      office,
      number(d.product),
      d.mode,
      d.basis,
      d.whole || d.mode === "auction" || d.basis === "lot" ? 1 : 0,
      qty,
      qty,
      d.mode === "offers" ? 0 : money(d.price),
      str(d.location),
      photo,
      ends,
    );
    return;
  }
  const o = d.offer
    ? one("SELECT * FROM offers WHERE id=?", number(d.offer))
    : null;
  const l = one(
    "SELECT l.*,p.grams FROM listings l JOIN products p ON p.id=l.product WHERE l.id=?",
    number(o?.listing ?? d.listing),
  );
  check(l, "الإعلان غير موجود");
  const owner = () => check(office === l.office, "متاح لصاحب الإعلان فقط");
  const top = () =>
    one(
      "SELECT * FROM offers WHERE listing=? ORDER BY price DESC,id LIMIT 1",
      l.id,
    );
  function debit(q, why) {
    check(q <= l.stock, "الكمية المتاحة تغيرت");
    run("UPDATE listings SET stock=stock-? WHERE id=?", q, l.id);
    run(
      "INSERT INTO movements(listing,actor,qty,reason) VALUES(?,?,?,?)",
      l.id,
      u.id,
      q,
      why,
    );
  }
  function close() {
    run("UPDATE listings SET closed=1 WHERE id=?", l.id);
    run(
      "UPDATE offers SET status='closed' WHERE listing=? AND status IN ('pending','counter')",
      l.id,
    );
  }
  if (a === "offer") {
    role("buyer");
    check(!l.closed && l.stock > 0, "الإعلان مغلق");
    const q = l.whole ? l.stock : number(d.qty);
    check(q <= l.stock, "الكمية أكبر من المتاح");
    const p = l.mode === "fixed" ? l.price : money(d.price);
    if (l.mode === "auction") {
      check(now < l.ends, "انتهى وقت المزاد");
      check(
        p >= l.price && p > (top()?.price ?? 0),
        "السومة يجب أن تتجاوز أعلى سومة وتغطي سعر البداية",
      );
    }
    check(
      Number.isSafeInteger(total(l, q, p)) &&
        total(l, q, p) > 0 &&
        (l.basis !== "kg" || Number.isSafeInteger(p * q * l.grams)),
      "قيمة العرض خارج النطاق",
    );
    run(
      "INSERT INTO offers(listing,buyer,qty,price,status) VALUES(?,?,?,?,'pending')",
      l.id,
      u.id,
      q,
      p,
    );
    return;
  }
  if (a === "external") {
    owner();
    check(!l.closed, "الإعلان مغلق");
    const q = number(d.qty);
    const voidAuction = l.mode === "auction" && top();
    check(
      !voidAuction || d.confirm === true,
      "أكد إنهاء المزاد الحالي قبل تسجيل البيع",
    );
    debit(q, "external");
    if (voidAuction || q === l.stock) close();
    return;
  }
  if (a === "close") {
    owner();
    close();
    return;
  }
  check(o, "الطلب غير موجود");
  if (a === "dispatch" || a === "receive" || a === "rate") {
    const deal = one("SELECT * FROM deals WHERE offer=?", o.id);
    check(deal, "الصفقة غير موجودة");
    if (a === "dispatch") {
      owner();
      check(deal.status === "approved", "تم تسجيل التسليم بالفعل");
      run("UPDATE deals SET status='sent' WHERE id=?", deal.id);
    } else {
      check(o.buyer === u.id, "متاح للمشتري فقط");
      if (a === "receive") {
        check(deal.status === "sent", "بانتظار تسليم المكتب");
        run("UPDATE deals SET status='complete' WHERE id=?", deal.id);
      } else {
        check(
          deal.status === "complete" && deal.rating === null,
          "التقييم غير متاح",
        );
        run(
          "UPDATE deals SET rating=? WHERE id=?",
          number(d.rating, 5),
          deal.id,
        );
      }
    }
    return;
  }
  check(!l.closed && ["pending", "counter"].includes(o.status), "الطلب مغلق");
  if (a === "declineCounter") {
    check(u.id === o.buyer && o.status === "counter", "متاح لصاحب الطلب");
    run("UPDATE offers SET status='rejected' WHERE id=?", o.id);
    return;
  }
  if (a === "acceptCounter") {
    check(u.id === o.buyer && o.status === "counter", "موافقة المشتري مطلوبة");
  } else {
    owner();
    check(a !== "approve" || o.status === "pending", "بانتظار رد المشتري");
    if (l.mode === "auction")
      check(
        now >= l.ends && top()?.id === o.id && a === "approve",
        "التعميد لأعلى سومة بعد الإغلاق",
      );
    if (a === "reject") {
      run("UPDATE offers SET status='rejected' WHERE id=?", o.id);
      return;
    }
    if (a === "counter") {
      const q = number(d.qty);
      check(!l.whole && q < o.qty && q <= l.stock, "الكمية المقترحة غير متاحة");
      run("UPDATE offers SET revised=?,status='counter' WHERE id=?", q, o.id);
      return;
    }
    check(a === "approve", "عملية غير معروفة");
  }
  const q = a === "acceptCounter" ? o.revised : o.qty;
  check(!l.whole || q === l.stock, "تغيرت كمية الدفعة، يلزم طلب جديد");
  debit(q, "deal");
  run("UPDATE offers SET qty=?,status='approved' WHERE id=?", q, o.id);
  run(
    "INSERT INTO deals(offer,total,status) VALUES(?,?,'approved')",
    o.id,
    total(l, q, o.price),
  );
  if (q === l.stock) close();
}
