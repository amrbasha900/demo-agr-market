import { test } from "node:test";
import assert from "node:assert/strict";
import { connect, atomic } from "../lib/db.js";
import { transact } from "../lib/market.js";
function setup(mode = "fixed", options = {}) {
  const db = connect(":memory:");
  for (const [id, role] of [
    [1, "office"],
    [2, "buyer"],
    [3, "buyer"],
    [4, "office"],
    [5, "staff"],
    [6, "admin"],
  ])
    db.prepare("INSERT INTO users(id,name,role) VALUES(?,?,?)").run(
      id,
      "test",
      role,
    );
  const act = (id, action, data, t = 100) =>
    atomic(db, () =>
      transact(
        db,
        {
          ...db.prepare("SELECT * FROM users WHERE id=?").get(id),
          officeId: id === 5 ? 1 : null,
        },
        action,
        data,
        t,
      ),
    );
  act(1, "publish", {
    qty: 80,
    mode,
    basis: "pack",
    product: 1,
    price: 30,
    ends: 200,
    location: "الرياض",
    ...options,
  });
  return { db, act, get: (sql) => db.prepare(sql).get() };
}
test("pending orders do not reserve stock; office and staff share inventory", () => {
  const { act, get } = setup();
  act(2, "offer", { listing: 1, qty: 60 });
  act(3, "offer", { listing: 1, qty: 20 });
  act(5, "external", { listing: 1, qty: 30 });
  assert.throws(() => act(1, "approve", { offer: 1 }));
  act(1, "approve", { offer: 2 });
  assert.equal(get("SELECT stock FROM listings").stock, 30);
  assert.equal(get("SELECT total FROM deals").total, 60000);
  assert.equal(
    get("SELECT actor FROM movements WHERE reason='external'").actor,
    5,
  );
  assert.throws(() => act(1, "approve", { offer: 2 }));
});
test("counteroffer requires buyer agreement; completion gates review", () => {
  const { act, get } = setup("offers");
  act(2, "offer", { listing: 1, qty: 60, price: 30 });
  act(1, "external", { listing: 1, qty: 30 });
  act(1, "counter", { offer: 1, qty: 50 });
  assert.throws(() => act(1, "approve", { offer: 1 }));
  assert.throws(() => act(3, "acceptCounter", { offer: 1 }));
  act(2, "acceptCounter", { offer: 1 });
  assert.equal(get("SELECT total FROM deals").total, 150000);
  assert.throws(() => act(2, "rate", { offer: 1, rating: 5 }));
  act(5, "dispatch", { offer: 1 });
  act(2, "receive", { offer: 1 });
  act(2, "rate", { offer: 1, rating: 5 });
  assert.throws(() => act(2, "rate", { offer: 1, rating: 1 }));
});
test("auction expires without automatic award and only highest qualifies", () => {
  const { act, get } = setup("auction");
  act(2, "offer", { listing: 1, price: 30 });
  act(3, "offer", { listing: 1, price: 31 });
  assert.throws(() => act(1, "approve", { offer: 2 }));
  assert.throws(() => act(2, "offer", { listing: 1, price: 32 }, 201));
  assert.throws(() => act(1, "approve", { offer: 1 }, 201));
  assert.equal(get("SELECT count(*) n FROM deals").n, 0);
  act(1, "approve", { offer: 2 }, 201);
  assert.equal(get("SELECT total FROM deals").total, 248000);
});
test("outside sale after bidding requires confirmation and closes old bids", () => {
  const { act, get } = setup("auction");
  act(2, "offer", { listing: 1, price: 35 });
  assert.throws(() => act(1, "external", { listing: 1, qty: 30 }));
  act(1, "external", { listing: 1, qty: 30, confirm: true });
  assert.deepEqual(
    { ...get("SELECT closed,stock FROM listings") },
    { closed: 1, stock: 50 },
  );
  assert.equal(get("SELECT status FROM offers").status, "closed");
});
test("per kilogram and lot prices calculate in integer halalas", () => {
  for (const [basis, qty, expected] of [
    ["kg", 2, 30000],
    ["lot", 80, 3000],
  ]) {
    const { act, get } = setup("fixed", { basis });
    act(2, "offer", { listing: 1, qty });
    act(1, "approve", { offer: 1 });
    assert.equal(get("SELECT total FROM deals").total, expected);
  }
});
test("ownership, catalogue uniqueness, verification and no-sale closing", () => {
  const { act, get } = setup();
  assert.throws(() => act(4, "external", { listing: 1, qty: 1 }));
  assert.throws(() => act(2, "verify", { id: 1, verified: true }));
  act(6, "verify", { id: 1, verified: true });
  assert.throws(() =>
    act(6, "product", {
      code: "ANOTHER",
      category: "خضروات",
      crop: "طماطم",
      size: "كبير",
      pack: "فلين",
      grams: 5000,
    }),
  );
  act(2, "offer", { listing: 1, qty: 1 });
  act(1, "close", { listing: 1 });
  assert.equal(get("SELECT count(*) n FROM deals").n, 0);
});
