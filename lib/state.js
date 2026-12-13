export function state(u, all, now) {
  const office = u?.officeId ?? u?.id ?? 0;
  const catalog = all("SELECT * FROM products ORDER BY category,crop,size");
  const listings = all(
    `SELECT l.*,u.name office_name,u.verified,p.category,p.crop,p.size,p.pack,p.grams,p.code,
    (SELECT max(price) FROM offers WHERE listing=l.id AND l.mode='auction') high,
    (SELECT round(avg(d.rating),1) FROM deals d JOIN offers o ON o.id=d.offer JOIN listings x ON x.id=o.listing WHERE x.office=l.office) rating,
    (SELECT count(d.rating) FROM deals d JOIN offers o ON o.id=d.offer JOIN listings x ON x.id=o.listing WHERE x.office=l.office) reviews
    FROM listings l JOIN products p ON p.id=l.product JOIN users u ON u.id=l.office
    WHERE (l.closed=0 AND l.stock>0 AND (l.ends=0 OR l.ends>?)) OR l.office=? OR EXISTS(SELECT 1 FROM offers o WHERE o.listing=l.id AND o.buyer=?) ORDER BY l.id DESC`,
    now,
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
