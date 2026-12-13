const $ = (s) => document.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const modes = {
  fixed: "طلب بالسعر المعلن",
  auction: "مزاد الدفعة كاملة",
  offers: "عروض سعر وكمية",
};
const basis = { kg: "كيلو", pack: "عبوة", lot: "دفعة" };
const status = {
  pending: "بانتظار تعميد المكتب",
  counter: "بانتظار موافقة المشتري على الكمية",
  closed: "مغلق",
  rejected: "مرفوض",
  approved: "تم التعميد",
  sent: "بانتظار تأكيد الاستلام",
  complete: "مكتملة",
};
const pages = {
  market: "السوق",
  listings: "إعلانات المكتب",
  publish: "نشر محصول",
  orders: "التعاملات",
  admin: "إدارة السوق",
  login: "دخول أو تسجيل",
};
const price = (c) =>
  (c / 100).toLocaleString("ar-SA", { maximumFractionDigits: 2 }) + " ر.س";
const dt = (t) =>
  new Date(t * 1000).toLocaleString("ar-SA", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Riyadh",
  });
const title = (p) =>
  esc([p.crop, p.size, p.pack, p.grams / 1000 + " كجم"].join(" · "));
const opts = (obj) =>
  Object.entries(obj)
    .map(([v, t]) => '<option value="' + esc(v) + '">' + esc(t) + "</option>")
    .join("");
const input = (key, label, type = "text", extra = "") =>
  "<label>" +
  label +
  '<input name="' +
  key +
  '" type="' +
  type +
  '" required ' +
  extra +
  "></label>";
const select = (key, label, options) =>
  "<label>" +
  label +
  '<select name="' +
  key +
  '">' +
  options +
  "</select></label>";
const button = (s) => "<button>" + s + "</button>";
const panel = (action, body, attrs = "") =>
  '<form class="panel" data-action="' +
  action +
  '" ' +
  attrs +
  ">" +
  body +
  "</form>";
const hidden = (k, v) =>
  '<input type="hidden" name="' + k + '" value="' + esc(v) + '">';
let state,
  page = location.hash.slice(1) || "market",
  phone = "",
  busy = false,
  query = "",
  category = "";
function note(s) {
  $("#notice").textContent = s;
}
async function load() {
  if (globalThis.marketPreview) {
    state = await globalThis.marketPreview.read();
    render();
    return;
  }
  const r = await fetch("/api/state", { cache: "no-store" });
  if (!r.ok) throw Error("تعذر تحميل السوق");
  state = await r.json();
  render();
}
function go(p) {
  page = p;
  history.pushState(null, "", "#" + p);
  if (["orders", "listings", "admin", "market"].includes(p)) {
    load().catch((e) => note(e.message));
  } else {
    render();
  }
  window.scrollTo(0, 0);
}
function render() {
  const u = state.user;
  const allowed = [
    "market",
    ...(["office", "staff"].includes(u?.role) ? ["listings", "publish"] : []),
    ...(u && u.role !== "admin" ? ["orders"] : []),
    ...(u?.role === "admin" ? ["admin"] : []),
    ...(!u ? ["login"] : []),
  ];
  if (!allowed.includes(page)) page = "market";
  $("#nav").innerHTML =
    allowed
      .map(
        (p) =>
          '<button data-page="' +
          p +
          '" class="' +
          (page === p ? "active" : "") +
          '">' +
          pages[p] +
          "</button>",
      )
      .join("") +
    (u ? "<button data-logout>خروج · " + esc(u.name) + "</button>" : "");
  const views = { market, login, publish, listings, orders, admin };
  $("#app").innerHTML = views[page]();
  if (page === "market") {
    filterCards();
  }
  if (page === "publish") publishFields();
}
function login() {
  if (globalThis.marketPreview)
    return (
      '<section class="panel"><h1>تجربة السوق</h1><p>اختر دوراً لتجربة دورة البيع على هذا الجهاز.</p>' +
      [
        ["buyer", "المشتري"],
        ["office", "مكتب التسويق"],
        ["admin", "إدارة المنصة"],
      ]
        .map(
          ([role, label]) =>
            '<button data-preview-role="' + role + '">' + label + "</button>",
        )
        .join(" ") +
      "</section>"
    );
  return (
    '<div class="narrow"><h1>حسابك في السوق</h1>' +
    (!phone
      ? panel(
          "code",
          input("phone", "رقم الجوال السعودي", "tel", 'autocomplete="tel"') +
            button("إرسال رمز التحقق"),
        )
      : panel(
          "login",
          "<p>رمز التحقق المرسل إلى " +
            esc(phone) +
            "</p>" +
            hidden("phone", phone) +
            input(
              "code",
              "رمز التحقق",
              "text",
              'inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}"',
            ) +
            "<details><summary>بيانات إنشاء حساب جديد</summary>" +
            select(
              "role",
              "نوع الحساب",
              opts({ buyer: "مشتري", office: "مكتب تسويق" }),
            ) +
            '<label>اسم المشتري أو المكتب<input name="name"></label><label id="reg" hidden>معرّف المنشأة<input name="registry" inputmode="numeric" maxlength="10"></label></details>' +
            button("دخول أو إنشاء حساب") +
            ' <button type="button" data-reset>تغيير الجوال أو إعادة الإرسال</button>',
        )) +
    "</div>"
  );
}
function market() {
  return (
    '<section class="hero"><h1>سوق المحاصيل</h1><p>محاصيل المكاتب المتاحة اليوم</p></section><div class="row">' +
    '<label>بحث<input id="search" value="' +
    esc(query) +
    '" placeholder="اسم المحصول أو المكتب أو كود الصنف"></label>' +
    '<label>التصنيف<select id="category"><option value="">كل التصنيفات</option>' +
    [...new Set(state.catalog.map((p) => p.category))]
      .map(
        (c) =>
          "<option " +
          (c === category ? "selected" : "") +
          ">" +
          esc(c) +
          "</option>",
      )
      .join("") +
    '</select></label></div><div id="cards" class="grid"></div>'
  );
}
function filterCards() {
  const items = state.listings.filter(
    (l) =>
      !l.closed &&
      l.stock > 0 &&
      (!l.ends || Date.now() < l.ends * 1000) &&
      (!category || category === l.category) &&
      [l.crop, l.office_name, l.code, l.location, l.size]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  $("#cards").innerHTML =
    items.map((l) => card(l, false)).join("") ||
    "<p>لا توجد إعلانات متاحة بهذه المواصفات.</p>";
}
function card(l, manage) {
  let content = "";
  if (manage && !l.closed) {
    content =
      panel(
        "external",
        hidden("listing", l.id) +
          input(
            "qty",
            "كمية البيع خارج التطبيق (" + esc(l.pack) + ")",
            "number",
            'min="1" max="' + l.stock + '"',
          ) +
          button("تسجيل بيع خارج التطبيق"),
      ) +
      panel(
        "close",
        hidden("listing", l.id) + button("إنهاء الإعلان بدون بيع"),
      );
  } else if (!manage && state.user?.role === "buyer") {
    content = panel(
      "offer",
      hidden("listing", l.id) +
        (l.whole
          ? "<p>الطلب على الدفعة كاملة</p>"
          : input(
              "qty",
              "عدد العبوات",
              "number",
              'min="1" max="' + l.stock + '"',
            )) +
        (l.mode === "fixed"
          ? ""
          : input(
              "price",
              "سعرك بالريال لكل " + basis[l.basis],
              "number",
              'min="0.01" step="0.01"',
            )) +
        "<output></output><br>" +
        button(l.mode === "auction" ? "إرسال السومة" : "إرسال الطلب") +
        "<p><small>يُعتمد البيع من المكتب</small></p>",
    );
  } else if (!manage && !state.user)
    content = '<button data-page="login">الدخول للشراء</button>';
  return (
    '<article class="card"><img alt="" src="' +
    esc(
      l.photo || (l.crop === "طماطم" ? "/img/tomatoes.jpg" : "/img/aerial.jpg"),
    ) +
    '"><span class="pill">' +
    modes[l.mode] +
    "</span><h2>" +
    title(l) +
    "</h2><p>" +
    esc(l.office_name) +
    (l.verified ? ' <span class="verified">✓ مكتب معتمد</span>' : "") +
    "</p><small>" +
    esc(l.location) +
    " · " +
    (l.reviews
      ? "★ " + l.rating + " (" + l.reviews + ")"
      : "لا توجد تقييمات بعد") +
    "</small><p>" +
    (l.closed ? "إعلان مغلق · رصيد " : "المتاح ") +
    l.stock +
    " " +
    esc(l.pack) +
    "</p>" +
    (l.price
      ? "<b>" +
        (l.mode === "auction" ? "سعر البداية " : "") +
        price(l.price) +
        " / " +
        basis[l.basis] +
        "</b>"
      : "") +
    (l.ends
      ? "<p>الإغلاق " +
        dt(l.ends) +
        " بتوقيت الرياض</p><p>أعلى سومة " +
        (l.high ? price(l.high) : "لم تبدأ") +
        "</p>"
      : "") +
    content +
    "</article>"
  );
}
function listings() {
  return (
    (state.user.role === "office"
      ? "<details><summary>إضافة موظف للمكتب</summary>" +
        panel(
          "invite",
          input("phone", "رقم جوال الموظف", "tel") +
            button("السماح بالتسجيل ضمن المكتب"),
        ) +
        "</details>"
      : "") +
    '<h1>إعلانات المكتب</h1><div class="grid">' +
    (state.listings
      .filter((l) => l.office === (state.user.officeId ?? state.user.id))
      .map((l) => card(l, true))
      .join("") || "<p>انشر أول محصول للمكتب.</p>") +
    "</div><h2>حركة الكمية</h2>" +
    state.movements
      .map(
        (m) =>
          '<div class="entry">إعلان #' +
          m.listing +
          " · " +
          (m.reason === "external" ? "بيع في السوق" : "تعميد صفقة") +
          " · " +
          m.qty +
          " عبوة · " +
          esc(m.actor_name) +
          " · " +
          dt(m.created) +
          "</div>",
      )
      .join("")
  );
}
function publish() {
  return (
    '<div class="narrow"><h1>نشر محصول</h1>' +
    panel(
      "publish",
      select(
        "product",
        "الصنف المعتمد",
        state.catalog
          .map(
            (p) =>
              '<option value="' +
              p.id +
              '">' +
              title(p) +
              " · " +
              esc(p.code) +
              "</option>",
          )
          .join(""),
      ) +
        input("location", "مكان الاستلام") +
        input("qty", "عدد العبوات المتاحة", "number", 'min="1"') +
        select("mode", "طريقة البيع", opts(modes)) +
        select("basis", "أساس السعر", opts(basis)) +
        select(
          "whole",
          "الكمية المطلوبة",
          opts({ partial: "يقبل طلبات جزئية", whole: "الدفعة كاملة" }),
        ) +
        input(
          "price",
          "السعر أو سعر البداية بالريال",
          "number",
          'min="0.01" step="0.01"',
        ) +
        input(
          "ends",
          "موعد إغلاق المزاد بالتوقيت المحلي للجهاز",
          "datetime-local",
        ) +
        '<label>صورة الدفعة (اختياري)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label>' +
        button("نشر الإعلان"),
    ) +
    "<details><summary>الصنف غير موجود؟</summary>" +
    panel(
      "requestProduct",
      input("details", "المحصول والحجم والعبوة والوزن") +
        button("إرسال طلب تكويد للإدارة"),
    ) +
    "</details></div>"
  );
}
function publishFields() {
  const f = $('[data-action="publish"]');
  for (const [k, show] of [
    ["ends", f.mode.value === "auction"],
    ["price", f.mode.value !== "offers"],
    ["whole", f.mode.value !== "auction" && f.basis.value !== "lot"],
  ]) {
    f.elements[k].disabled = !show;
    f.elements[k].closest("label").hidden = !show;
  }
}
function orders() {
  return (
    "<h1>التعاملات</h1>" +
    (state.orders
      .map((o) => {
        const l = state.listings.find((x) => x.id === o.listing),
          office = l.office === (state.user.officeId ?? state.user.id);
        const cmd = (a, s, extra = "") =>
          panel(a, hidden("offer", o.id) + extra + button(s));
        let actions = "";
        if (!l.closed && ["pending", "counter"].includes(o.status)) {
          const eligible =
            l.mode !== "auction" ||
            (Date.now() >= l.ends * 1000 && o.price === l.high);
          if (office && eligible) {
            if (
              o.status === "pending" &&
              o.qty <= l.stock &&
              (!l.whole || o.qty === l.stock)
            )
              actions += cmd("approve", "تعميد البيع");
            if (l.mode !== "auction") {
              if (!l.whole && o.qty > 1)
                actions += cmd(
                  "counter",
                  "اقتراح كمية بديلة",
                  input(
                    "qty",
                    "عدد العبوات",
                    "number",
                    'min="1" max="' + Math.min(l.stock, o.qty - 1) + '"',
                  ),
                );
              actions += cmd("reject", "رفض الطلب");
            }
          }
          if (!office && o.status === "counter")
            actions +=
              cmd(
                "acceptCounter",
                "الموافقة على " + o.revised + " عبوة وتأكيد الصفقة",
              ) + cmd("declineCounter", "رفض الكمية البديلة");
        }
        if (office && o.stage === "approved")
          actions += cmd("dispatch", "تأكيد تسليم المكتب");
        if (!office && o.stage === "sent")
          actions += cmd("receive", "تأكيد الاستلام");
        if (!office && o.stage === "complete" && !o.rating)
          actions += cmd(
            "rate",
            "تقييم المكتب",
            select(
              "rating",
              "التقييم",
              opts({ 1: "١", 2: "٢", 3: "٣", 4: "٤", 5: "٥" }),
            ),
          );
        const val =
          l.basis === "lot"
            ? o.price
            : Math.round(
                o.price * o.qty * (l.basis === "kg" ? l.grams / 1000 : 1),
              );
        return (
          '<article class="card"><span class="pill">' +
          status[o.stage || o.status] +
          "</span><h2>" +
          title(l) +
          "</h2><p>طلب #" +
          o.id +
          (o.deal ? " · صفقة #" + o.deal : "") +
          " · " +
          modes[l.mode] +
          "</p><p>" +
          o.qty +
          " " +
          esc(l.pack) +
          " · " +
          price(o.price) +
          " / " +
          basis[l.basis] +
          " · الإجمالي " +
          price(o.total ?? val) +
          "</p><p>" +
          esc(l.office_name) +
          " · " +
          esc(l.location) +
          "</p>" +
          (office
            ? "<p>" +
              esc(o.buyer_name) +
              " · " +
              o.trades +
              " صفقات مكتملة، منها " +
              o.shared +
              " مع مكتبك</p>"
            : "") +
          (!l.closed && o.status === "pending" && o.qty > l.stock
            ? "<p>الكمية المطلوبة لم تعد متاحة بالكامل. المتبقي " +
              l.stock +
              " عبوة.</p>"
            : "") +
          (o.status === "counter"
            ? "<p>الكمية المقترحة " + o.revised + " عبوة</p>"
            : "") +
          (o.rating ? "<p>التقييم " + o.rating + "/٥</p>" : "") +
          actions +
          "</article>"
        );
      })
      .join("") || "<p>لا توجد تعاملات حتى الآن.</p>")
  );
}
function admin() {
  return (
    "<h1>إدارة السوق</h1>" +
    state.requests
      .map((r) =>
        panel(
          "resolveProduct",
          hidden("id", r.id) +
            "<p>طلب تكويد من المكتب #" +
            r.office +
            " · " +
            esc(r.details) +
            "</p>" +
            button("إغلاق بعد المراجعة"),
        ),
      )
      .join("") +
    '<div class="grid"><section><h2>دليل الأصناف</h2>' +
    panel(
      "product",
      [
        ["code", "الكود"],
        ["category", "التصنيف"],
        ["crop", "اسم المحصول"],
        ["size", "الحجم"],
        ["pack", "نوع التعبئة"],
      ]
        .map(([k, v]) => input(k, v))
        .join("") +
        input("grams", "صافي وزن العبوة بالجرام", "number", 'min="1"') +
        button("إضافة الصنف"),
    ) +
    state.catalog
      .map(
        (p) =>
          '<div class="entry">' + esc(p.code) + " · " + title(p) + "</div>",
      )
      .join("") +
    "</section><section><h2>اعتماد المكاتب</h2>" +
    state.offices
      .map((o) =>
        panel(
          "verify",
          hidden("id", o.id) +
            hidden("verified", o.verified ? "" : "1") +
            "<b>" +
            esc(o.name) +
            "</b><p>" +
            esc(o.registry) +
            "</p>" +
            button(o.verified ? "إلغاء الاعتماد" : "اعتماد المكتب"),
        ),
      )
      .join("") +
    "</section></div>"
  );
}
async function post(data) {
  if (globalThis.marketPreview) return globalThis.marketPreview.write(data);
  const r = await fetch("/api/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.error);
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.previewRole && globalThis.marketPreview) {
    globalThis.marketPreview.select(b.dataset.previewRole);
    page = "market";
    history.replaceState(null, "", "#market");
    await load();
    return;
  }
  if (b.dataset.page) {
    note("");
    go(b.dataset.page);
  }
  if (b.hasAttribute("data-reset")) {
    phone = "";
    render();
  }
  if (b.hasAttribute("data-logout")) {
    try {
      await post({ action: "logout" });
      phone = "";
      page = "market";
      await load();
    } catch (err) {
      note(err.message);
    }
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "search" || e.target.id === "category") {
    query = $("#search").value;
    category = $("#category").value;
    filterCards();
  }
  const f = e.target.form;
  if (f?.dataset.action === "publish") publishFields();
  if (f?.dataset.action === "login" && e.target.name === "role")
    $("#reg").hidden = e.target.value !== "office";
  if (f?.dataset.action === "offer") {
    const l = state.listings.find((x) => x.id === Number(f.listing.value)),
      q = l.whole ? l.stock : Number(f.qty.value),
      p = l.mode === "fixed" ? l.price : Number(f.price.value) * 100;
    f.querySelector("output").textContent =
      q && p
        ? "إجمالي الطلب " +
          price(
            l.basis === "lot"
              ? p
              : Math.round(p * q * (l.basis === "kg" ? l.grams / 1000 : 1)),
          )
        : "";
  }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  const f = e.target,
    action = f.dataset.action,
    d = Object.fromEntries(new FormData(f));
  d.action = action;
  if (action === "external") {
    const l = state.listings.find((x) => x.id === Number(d.listing));
    d.confirm = confirm(
      "المتبقي بعد البيع " +
        (l.stock - Number(d.qty)) +
        " عبوة." +
        (l.mode === "auction" && l.high
          ? " سيتم إنهاء المزاد وإغلاق السومات الحالية."
          : "") +
        " تأكيد التسجيل؟",
    );
    if (!d.confirm) return;
  }
  if (
    ["close", "approve", "acceptCounter"].includes(action) &&
    !confirm("تأكيد " + f.querySelector("button").textContent + "؟")
  )
    return;
  busy = true;
  const b = f.querySelector("button");
  b.disabled = true;
  try {
    if (action === "publish") {
      d.whole = d.whole === "whole";
      d.ends = d.ends ? Math.floor(new Date(d.ends).getTime() / 1000) : 0;
      const file = d.photo;
      d.photo = "";
      if (file?.size) {
        if (file.size > 1000000) throw Error("اختر صورة أصغر من ميجابايت");
        d.photo = await new Promise((ok, fail) => {
          const reader = new FileReader();
          reader.onload = () => ok(reader.result);
          reader.onerror = fail;
          reader.readAsDataURL(file);
        });
      }
    }
    if (action === "verify") d.verified = Boolean(d.verified);
    const signature = JSON.stringify(d);
    if (f.dataset.signature !== signature) {
      f.dataset.key = crypto.randomUUID();
      f.dataset.signature = signature;
    }
    d.key = f.dataset.key;
    await post(d);
    if (action === "code") {
      phone = d.phone;
      note("تم إرسال الرمز");
      render();
    } else {
      if (action === "login") {
        phone = "";
        page = "market";
      }
      if (action === "publish") page = "listings";
      await load();
      note("تمت العملية");
    }
  } catch (err) {
    note(err.message);
  } finally {
    busy = false;
    b.disabled = false;
  }
});
window.addEventListener("hashchange", () => {
  page = location.hash.slice(1) || "market";
  if (state) render();
});

load().catch((e) => note(e.message));
