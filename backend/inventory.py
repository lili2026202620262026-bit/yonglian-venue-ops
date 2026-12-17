"""仓管审批、批次成本与先进先出分摊。由调用方包裹在同一数据库事务中。"""

from collections import defaultdict
from datetime import date, timedelta

from common import Problem, amount, field, now, photo, positive


def allocate(db, movement, mid, qty):
    for batch in db.execute("""
        SELECT id, remaining FROM batches WHERE material_id=? AND remaining>0
        ORDER BY created_at, id
    """, (mid,)).fetchall():
        take = min(qty, batch["remaining"])
        db.execute("UPDATE batches SET remaining=remaining-? WHERE id=?", (take, batch["id"]))
        db.execute("INSERT INTO allocations VALUES(?,?,?)", (movement, batch["id"], take))
        qty -= take
        if not qty:
            return
    raise Problem("库存与现存批次数量不符，请核对库存流水", 409)


def book(db, movement, mid, qty, cents, at, photo_id=None):
    return db.execute("""INSERT INTO batches(movement_id,material_id,qty,remaining,price_cents,photo_id,created_at)
                         VALUES(?,?,?,?,?,?,?)""", (movement, mid, qty, qty, cents, photo_id, at)).lastrowid


def create_request(db, uid, body):
    purpose = field(body, "purpose", "领用用途")
    items = body.get("items")
    if not isinstance(items, list) or not items:
        raise Problem("请至少选择一种物资")
    quantities = {}
    for item in items:
        if not isinstance(item, dict):
            raise Problem("物资明细格式错误")
        mid = positive(item.get("material_id"), "物资编号")
        qty = positive(item.get("qty"), "数量", 99999)
        if mid in quantities:
            raise Problem("存在重复物资，请合并数量")
        material = db.execute("SELECT * FROM materials WHERE id=?", (mid,)).fetchone()
        if not material:
            raise Problem("未找到该物资", 404)
        if qty > material["stock"]:
            raise Problem(f"{material['name']}库存不足，当前余量 {material['stock']}{material['unit']}", 409)
        quantities[mid] = qty
    rid = db.execute("INSERT INTO requests(user_id,purpose,created_at) VALUES(?,?,?)",
                     (uid, purpose, now())).lastrowid
    db.executemany("INSERT INTO request_items VALUES(?,?,?)",
                   [(rid, mid, qty) for mid, qty in quantities.items()])
    return rid


def decide(db, uid, body, rid):
    choice = body.get("status")
    if choice not in ("approved", "rejected"):
        raise Problem("审批结果无效")
    comment = field(body, "comment", "驳回理由" if choice == "rejected" else "审批意见",
                    optional=choice == "approved")
    request = db.execute("SELECT * FROM requests WHERE id=?", (rid,)).fetchone()
    if not request:
        raise Problem("未找到该申请", 404)
    if request["status"] != "pending":
        raise Problem("该申请已审批，请刷新查看", 409)
    at = now()
    if choice == "approved":
        # 申请不占库存。审批时重新校验，任一物资不足则整单回滚。
        for mid, qty in db.execute("SELECT material_id,qty FROM request_items WHERE request_id=?", (rid,)):
            changed = db.execute("UPDATE materials SET stock=stock-? WHERE id=? AND stock>=?",
                                 (qty, mid, qty)).rowcount
            if not changed:
                name, stock, unit = db.execute("SELECT name,stock,unit FROM materials WHERE id=?", (mid,)).fetchone()
                raise Problem(f"{name}仅余 {stock}{unit}，无法出库。请补货或驳回申请", 409)
            movement = db.execute("""INSERT INTO movements(material_id,delta,note,user_id,request_id,created_at)
                          VALUES(?,?,?,?,?,?)""", (mid, -qty, request["purpose"], uid, rid, at))
            allocate(db, movement.lastrowid, mid, qty)
    db.execute("UPDATE requests SET status=?,decided_at=?,decided_by=?,comment=? WHERE id=?",
               (choice, at, uid, comment, rid))
    return rid


def receive(db, uid, body):
    qty = positive(body.get("qty"), "数量", 99999)
    note = field(body, "note", "入库说明", optional=True) or "采购入库"
    price = amount(body.get("unit_price"))
    photo_id = photo(db, body)
    if body.get("material_id") is None:
        name = field(body, "name", "物资名称", 80)
        category = field(body, "category", "物资分类", 40)
        unit = field(body, "unit", "计量单位", 12)
        threshold = body.get("threshold")
        if type(threshold) is not int or not 0 <= threshold <= 99999:
            raise Problem("预警数量应为 0 至 99999 的整数")
        if db.execute("SELECT 1 FROM materials WHERE name=?", (name,)).fetchone():
            raise Problem("物资名称已存在，请选择已有物资入库", 409)
        mid = db.execute("INSERT INTO materials(name,category,unit,stock,threshold) VALUES(?,?,?,0,?)",
                         (name, category, unit, threshold)).lastrowid
    else:
        mid = positive(body["material_id"], "物资编号")
    if not db.execute("UPDATE materials SET stock=stock+? WHERE id=?", (qty, mid)).rowcount:
        raise Problem("未找到该物资", 404)
    at = now()
    movement = db.execute("""INSERT INTO movements(material_id,delta,note,user_id,created_at)
                             VALUES(?,?,?,?,?)""", (mid, qty, note, uid, at)).lastrowid
    book(db, movement, mid, qty, price, at, photo_id)
    return movement


def inventory(db):
    today = date.today()
    materials = {m["id"]: dict(m, unit_price=0, stock_value=0, oldest_days=0,
                               last_out_at=None, stale_qty=0)
                 for m in db.execute("SELECT * FROM materials ORDER BY id")}
    batches, incoming = [], {}
    for row in db.execute("""
        SELECT b.*, m.note, u.name user_name FROM batches b
        JOIN movements m ON m.id=b.movement_id JOIN users u ON u.id=m.user_id
        ORDER BY b.created_at, b.id
    """):
        b = dict(row)
        price = b.pop("price_cents")
        b["unit_price"] = price / 100
        b["total"] = b["qty"] * price / 100
        b["age_days"] = max(0, (today - date.fromisoformat(b["created_at"][:10])).days)
        m = materials[b["material_id"]]
        m["unit_price"] = b["unit_price"]
        m["stock_value"] += price * b["remaining"]
        if b["remaining"]:
            m["oldest_days"] = max(m["oldest_days"], b["age_days"])
            if b["age_days"] >= 90:
                m["stale_qty"] += b["remaining"]
        incoming[b.pop("movement_id")] = b
        batches.append(b)
    for m in materials.values():
        m["stock_value"] /= 100

    splits = defaultdict(list)
    costs = defaultdict(int)
    for row in db.execute("""
        SELECT a.movement_id,a.batch_id,a.qty,b.price_cents FROM allocations a
        JOIN batches b ON b.id=a.batch_id ORDER BY b.created_at,b.id
    """):
        splits[row["movement_id"]].append({"batch_id": row["batch_id"], "qty": row["qty"]})
        costs[row["movement_id"]] += row["price_cents"] * row["qty"]
    movements = []
    # 只计入含今天的最近 30 个自然日内实际出库的数量，合并同一天的多次领用。
    first, last = (today - timedelta(days=29)).isoformat(), today.isoformat()
    usage, days = defaultdict(int), defaultdict(set)
    for row in db.execute("""
        SELECT m.id,material_id,delta,note,u.name user_name,request_id,created_at
        FROM movements m JOIN users u ON u.id=m.user_id ORDER BY m.created_at DESC,m.id DESC
    """):
        key = row["id"]
        batch = incoming.get(key)
        entry = dict(row, batch_id=batch["id"] if batch else None,
                     allocations=splits[key], amount=batch["total"] if batch else costs[key] / 100)
        if not batch:
            m = materials[row["material_id"]]
            m["last_out_at"] = m["last_out_at"] or row["created_at"]
            day = row["created_at"][:10]
            if first <= day <= last and row["delta"] < 0:
                usage[m["id"]] -= row["delta"]
                days[m["id"]].add(day)
        movements.append(entry)
    for mid, m in materials.items():
        used = usage[mid]
        m["forecast"] = {
            "used_30": used,
            "active_days": len(days[mid]),
            "days_left": m["stock"] * 30 // used if used else None,
            "suggested_qty": max(0, (14 * used + 29) // 30 + m["threshold"] - m["stock"]),
        }
    return {"materials": list(materials.values()), "batches": batches[::-1], "movements": movements}
