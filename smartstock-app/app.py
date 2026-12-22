"""SMARTSTOCK AI — Intelligent Inventory Management System (Flask + SQLite).

Preserves every existing feature and adds:
1. Multi-Constraint Inventory Optimization (budget, warehouse capacity, lead time, MOQ, expiry)
2. AI prediction evaluation using MAE, RMSE, WMAPE, and walk-forward Accuracy %
3. Full Supplier Management CRUD connected to SQLite
4. What-If Simulation for custom budgets, capacities, and demand multipliers
5. Downloadable Excel (.xlsx) and multi-page PDF (.pdf) reports
6. Clear Demo Data vs Real Business Data labeling everywhere
"""

from __future__ import annotations

import csv
import io
import sqlite3
from datetime import date, datetime, timedelta
from typing import Any, Dict

from flask import Flask, Response, jsonify, render_template, request, send_file

from database import (
    analyze_expiry_risks,
    evaluate_predictions,
    get_all_settings,
    get_connection,
    get_setting,
    init_db,
    predict_product_demand,
    product_status,
    reset_settings,
    run_multi_constraint_optimization,
    save_settings,
    set_setting,
    sync_alerts,
    sync_expiry_reminders,
)
from exports import build_excel_report, build_pdf_report

app = Flask(__name__)

# Initialize & safely migrate SQLite database without losing existing data
init_db(seed_if_empty=True)


def _serialize_product(row: sqlite3.Row) -> Dict[str, Any]:
    keys = row.keys()
    qty = int(row["quantity"])
    rop = int(row["reorder_level"])
    price = float(row["price"])
    exp_date = row["expiry_date"] if "expiry_date" in keys else None
    days_to_expiry = None
    if exp_date:
        try:
            days_to_expiry = (date.fromisoformat(exp_date) - date.today()).days
        except ValueError:
            days_to_expiry = None

    return {
        "id": int(row["id"]),
        "sku": row["sku"],
        "name": row["name"],
        "category": row["category"],
        "price": round(price, 2),
        "quantity": qty,
        "reorder_level": rop,
        "lead_time_days": int(row["lead_time_days"]),
        "supplier": row["supplier"],
        "moq": int(row["moq"]) if "moq" in keys else 10,
        "shelf_life_days": int(row["shelf_life_days"]) if "shelf_life_days" in keys else 365,
        "expiry_date": exp_date or "",
        "manufacturing_date": (row["manufacturing_date"] or "") if "manufacturing_date" in keys else "",
        "purchase_date": (row["purchase_date"] or "") if "purchase_date" in keys else "",
        "days_to_expiry": days_to_expiry,
        "volume_m3": round(float(row["volume_m3"]) if "volume_m3" in keys else 0.01, 4),
        "is_demo": bool(row["is_demo"]) if "is_demo" in keys else True,
        "stock_value": round(qty * price, 2),
        "status": product_status(qty, rop),
        "updated_at": row["updated_at"],
    }


def _alert_badge_count() -> int:
    with get_connection() as conn:
        return int(conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0])


@app.context_processor
def inject_app_settings():
    with get_connection() as conn:
        st = get_all_settings(conn)
        unread_exp = int(
            conn.execute("SELECT COUNT(*) FROM expiry_reminders WHERE is_read = 0").fetchone()[0]
        )
    return {
        "app_settings": st,
        "expiry_unread_count": unread_exp if st.get("enable_expiry_alerts", True) else 0,
    }


# ================= HTML PAGE ROUTES =================

@app.route("/")
def page_dashboard():
    return render_template("index.html", active_page="dashboard", alert_count=_alert_badge_count())


@app.route("/products")
def page_products():
    return render_template("products.html", active_page="products", alert_count=_alert_badge_count())


@app.route("/expiry")
def page_expiry():
    return render_template("expiry.html", active_page="expiry", alert_count=_alert_badge_count())


@app.route("/suppliers")
def page_suppliers():
    return render_template("suppliers.html", active_page="suppliers", alert_count=_alert_badge_count())


@app.route("/optimize")
def page_optimize():
    return render_template("optimize.html", active_page="optimize", alert_count=_alert_badge_count())


@app.route("/sales")
def page_sales():
    return render_template("sales.html", active_page="sales", alert_count=_alert_badge_count())


@app.route("/reports")
def page_reports():
    return render_template("reports.html", active_page="reports", alert_count=_alert_badge_count())


@app.route("/settings")
def page_settings():
    return render_template("settings.html", active_page="settings", alert_count=_alert_badge_count())


# ================= JSON API ROUTES =================

@app.route("/api/dashboard", methods=["GET"])
def api_dashboard():
    horizon = max(7, min(90, int(request.args.get("horizon", 30))))
    today = date.today()
    start_14 = (today - timedelta(days=13)).isoformat()

    with get_connection() as conn:
        products = conn.execute("SELECT * FROM products ORDER BY name ASC").fetchall()
        serialized = [_serialize_product(r) for r in products]

        total_products = len(serialized)
        available_stock = sum(p["quantity"] for p in serialized)
        low_stock_count = sum(1 for p in serialized if p["status"] == "Low Stock")
        out_of_stock_count = sum(1 for p in serialized if p["status"] == "Out of Stock")
        inventory_value = round(sum(p["stock_value"] for p in serialized), 2)
        demo_products = sum(1 for p in serialized if p["is_demo"])
        real_products = total_products - demo_products

        sales_rows = conn.execute(
            """
            SELECT sale_date, SUM(quantity) AS units, SUM(total_amount) AS revenue
            FROM sales
            WHERE sale_date >= ?
            GROUP BY sale_date
            ORDER BY sale_date ASC
            """,
            (start_14,),
        ).fetchall()
        sales_map = {r["sale_date"]: (int(r["units"]), float(r["revenue"])) for r in sales_rows}

        sales_labels = []
        sales_units = []
        sales_revenue = []
        for i in range(13, -1, -1):
            d = today - timedelta(days=i)
            key = d.isoformat()
            u, rev = sales_map.get(key, (0, 0.0))
            sales_labels.append(d.strftime("%b %d"))
            sales_units.append(u)
            sales_revenue.append(round(rev, 2))

        cat_map: Dict[str, float] = {}
        cat_units: Dict[str, int] = {}
        for p in serialized:
            cat_map[p["category"]] = cat_map.get(p["category"], 0.0) + p["stock_value"]
            cat_units[p["category"]] = cat_units.get(p["category"], 0) + p["quantity"]

        alerts = [
            dict(r)
            for r in conn.execute(
                "SELECT a.id, a.product_id, a.level, a.message, a.created_at, p.sku, p.name, p.quantity "
                "FROM alerts a LEFT JOIN products p ON a.product_id = p.id "
                "ORDER BY CASE WHEN a.level = 'critical' THEN 0 ELSE 1 END, p.quantity ASC"
            ).fetchall()
        ]

        predictions = [predict_product_demand(conn, r, horizon_days=horizon) for r in products]
        urgency_rank = {"Immediate": 0, "Urgent": 1, "Soon": 2, "Healthy": 3}
        predictions.sort(key=lambda x: (urgency_rank.get(x["urgency"], 4), -x["recommended_restock"]))

        recent_sales = [
            dict(r)
            for r in conn.execute(
                """
                SELECT s.id, s.sale_date, s.quantity, s.unit_price, s.total_amount, s.note, s.is_demo,
                       p.sku, p.name, p.category
                FROM sales s
                JOIN products p ON s.product_id = p.id
                ORDER BY s.sale_date DESC, s.id DESC
                LIMIT 6
                """
            ).fetchall()
        ]

        today_row = conn.execute(
            "SELECT COALESCE(SUM(quantity), 0) AS units, COALESCE(SUM(total_amount), 0) AS revenue "
            "FROM sales WHERE sale_date = ?",
            (today.isoformat(),),
        ).fetchone()

        sales_counts = conn.execute(
            "SELECT SUM(CASE WHEN is_demo = 1 THEN 1 ELSE 0 END) AS demo_s, "
            "SUM(CASE WHEN is_demo = 0 THEN 1 ELSE 0 END) AS real_s FROM sales"
        ).fetchone()

        ai_eval = evaluate_predictions(conn, test_days=14)
        st = get_all_settings(conn)
        budget_limit = float(st.get("budget_limit", 750000.0))
        wh_cap = float(st.get("warehouse_capacity_m3", 18.0))
        opt = run_multi_constraint_optimization(
            conn, budget=budget_limit, warehouse_capacity_m3=wh_cap, horizon_days=horizon
        )
        expiry_data = analyze_expiry_risks(conn)
        expiry_reminders = sync_expiry_reminders(conn)
        conn.commit()

    return jsonify(
        {
            "kpis": {
                "total_products": total_products,
                "available_stock": available_stock,
                "low_stock_products": low_stock_count,
                "out_of_stock_products": out_of_stock_count,
                "inventory_value": inventory_value,
                "today_units": int(today_row["units"]),
                "today_revenue": round(float(today_row["revenue"]), 2),
                "total_predicted_demand": sum(x["predicted_demand"] for x in predictions),
                "alert_count": len(alerts),
            },
            "expiry_summary": expiry_data["summary"],
            "expiry_items": expiry_data["items"][:6],
            "expiry_reminders": expiry_reminders[:8],
            "settings": st,
            "demo_stats": {
                "demo_products": demo_products,
                "real_products": real_products,
                "demo_sales": int(sales_counts["demo_s"] or 0),
                "real_sales": int(sales_counts["real_s"] or 0),
            },
            "ai_eval": ai_eval["overall"],
            "eval_series": ai_eval["series"],
            "optimization_summary": opt["summary"],
            "actions": opt["actions"],
            "sales_chart": {
                "labels": sales_labels,
                "units": sales_units,
                "revenue": sales_revenue,
            },
            "category_chart": {
                "labels": list(cat_map.keys()),
                "values": [round(v, 2) for v in cat_map.values()],
                "units": list(cat_units.values()),
            },
            "alerts": alerts,
            "predictions": predictions,
            "recent_sales": recent_sales,
            "products": serialized,
            "prediction_algorithm": "Weighted Moving Average + Linear Trend (Baseline AI)",
            "horizon_days": horizon,
        }
    )


# ================= PRODUCTS CRUD =================

@app.route("/api/products", methods=["GET"])
def api_list_products():
    q = request.args.get("q", "").strip().lower()
    category = request.args.get("category", "").strip()
    status = request.args.get("status", "").strip()

    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM products ORDER BY id DESC").fetchall()
        cats = [r[0] for r in conn.execute("SELECT DISTINCT category FROM products ORDER BY category").fetchall()]
        suppliers = [r[0] for r in conn.execute("SELECT name FROM suppliers ORDER BY name").fetchall()]

    items = [_serialize_product(r) for r in rows]
    if q:
        items = [p for p in items if q in p["name"].lower() or q in p["sku"].lower() or q in p["supplier"].lower()]
    if category:
        items = [p for p in items if p["category"] == category]
    if status:
        items = [p for p in items if p["status"] == status]

    return jsonify({"products": items, "categories": cats, "suppliers": suppliers, "alert_count": _alert_badge_count()})


@app.route("/api/products", methods=["POST"])
def api_create_product():
    data = request.get_json(silent=True) or {}
    sku = str(data.get("sku", "")).strip().upper()
    name = str(data.get("name", "")).strip()
    category = str(data.get("category", "")).strip() or "General"
    supplier = str(data.get("supplier", "")).strip() or "Default Supplier"
    expiry_date = str(data.get("expiry_date", "")).strip() or None
    manufacturing_date = str(data.get("manufacturing_date", "")).strip() or None
    purchase_date = str(data.get("purchase_date", "")).strip() or None

    if not sku or not name:
        return jsonify({"error": "Product SKU/ID and Name are required."}), 400

    try:
        price = float(data.get("price", -1))
        quantity = int(data.get("quantity", -1))
        reorder_level = int(data.get("reorder_level", 15))
        lead_time_days = int(data.get("lead_time_days", 5))
        moq = max(1, int(data.get("moq", 10) or 10))
        shelf_life_days = max(1, int(data.get("shelf_life_days", 365) or 365))
        volume_m3 = max(0.0005, float(data.get("volume_m3", 0.01) or 0.01))
    except (TypeError, ValueError):
        return jsonify({"error": "Numeric fields must be valid numbers."}), 400

    if price < 0 or quantity < 0 or reorder_level < 0 or lead_time_days < 1:
        return jsonify({"error": "Values must be non-negative (lead time >= 1 day)."}), 400

    now_iso = datetime.now().isoformat(timespec="seconds")
    try:
        with get_connection() as conn:
            cur = conn.execute(
                """
                INSERT INTO products
                  (sku, name, category, price, quantity, reorder_level, lead_time_days, supplier,
                   moq, shelf_life_days, expiry_date, manufacturing_date, purchase_date, volume_m3, is_demo, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
                """,
                (sku, name, category, price, quantity, reorder_level, lead_time_days, supplier,
                 moq, shelf_life_days, expiry_date, manufacturing_date, purchase_date, volume_m3, now_iso),
            )
            sync_alerts(conn)
            analyze_expiry_risks(conn)
            sync_expiry_reminders(conn)
            conn.commit()
            row = conn.execute("SELECT * FROM products WHERE id = ?", (cur.lastrowid,)).fetchone()
    except sqlite3.IntegrityError:
        return jsonify({"error": f"SKU '{sku}' already exists. Please use a unique Product ID."}), 409

    return jsonify({"message": "Real product created successfully.", "product": _serialize_product(row)}), 201


@app.route("/api/products/<int:pid>", methods=["PUT"])
def api_update_product(pid: int):
    data = request.get_json(silent=True) or {}
    sku = str(data.get("sku", "")).strip().upper()
    name = str(data.get("name", "")).strip()
    category = str(data.get("category", "")).strip() or "General"
    supplier = str(data.get("supplier", "")).strip() or "Default Supplier"
    expiry_date = str(data.get("expiry_date", "")).strip() or None
    manufacturing_date = str(data.get("manufacturing_date", "")).strip() or None
    purchase_date = str(data.get("purchase_date", "")).strip() or None

    if not sku or not name:
        return jsonify({"error": "Product SKU/ID and Name are required."}), 400

    try:
        price = float(data.get("price", -1))
        quantity = int(data.get("quantity", -1))
        reorder_level = int(data.get("reorder_level", 15))
        lead_time_days = int(data.get("lead_time_days", 5))
        moq = max(1, int(data.get("moq", 10) or 10))
        shelf_life_days = max(1, int(data.get("shelf_life_days", 365) or 365))
        volume_m3 = max(0.0005, float(data.get("volume_m3", 0.01) or 0.01))
    except (TypeError, ValueError):
        return jsonify({"error": "Numeric fields must be valid numbers."}), 400

    if price < 0 or quantity < 0 or reorder_level < 0 or lead_time_days < 1:
        return jsonify({"error": "Values must be non-negative (lead time >= 1)."}), 400

    now_iso = datetime.now().isoformat(timespec="seconds")
    try:
        with get_connection() as conn:
            exists = conn.execute("SELECT id FROM products WHERE id = ?", (pid,)).fetchone()
            if not exists:
                return jsonify({"error": "Product not found."}), 404
            conn.execute(
                """
                UPDATE products
                SET sku=?, name=?, category=?, price=?, quantity=?, reorder_level=?, lead_time_days=?,
                    supplier=?, moq=?, shelf_life_days=?, expiry_date=?, manufacturing_date=?, purchase_date=?,
                    volume_m3=?, is_demo=0, updated_at=?
                WHERE id=?
                """,
                (sku, name, category, price, quantity, reorder_level, lead_time_days, supplier,
                 moq, shelf_life_days, expiry_date, manufacturing_date, purchase_date, volume_m3, now_iso, pid),
            )
            sync_alerts(conn)
            analyze_expiry_risks(conn)
            sync_expiry_reminders(conn)
            conn.commit()
            row = conn.execute("SELECT * FROM products WHERE id = ?", (pid,)).fetchone()
    except sqlite3.IntegrityError:
        return jsonify({"error": f"SKU '{sku}' is already used by another product."}), 409

    return jsonify({"message": "Product updated successfully.", "product": _serialize_product(row)})


@app.route("/api/products/<int:pid>/restock", methods=["POST"])
def api_restock_product(pid: int):
    data = request.get_json(silent=True) or {}
    try:
        add_qty = int(data.get("quantity", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "Restock quantity must be an integer."}), 400
    if add_qty <= 0:
        return jsonify({"error": "Restock quantity must be greater than 0."}), 400

    now_iso = datetime.now().isoformat(timespec="seconds")
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM products WHERE id = ?", (pid,)).fetchone()
        if not row:
            return jsonify({"error": "Product not found."}), 404
        conn.execute(
            "UPDATE products SET quantity = quantity + ?, updated_at = ? WHERE id = ?",
            (add_qty, now_iso, pid),
        )
        sync_alerts(conn)
        analyze_expiry_risks(conn)
        sync_expiry_reminders(conn)
        conn.commit()
        updated = conn.execute("SELECT * FROM products WHERE id = ?", (pid,)).fetchone()

    return jsonify(
        {
            "message": f"Added +{add_qty} units to {updated['name']}.",
            "product": _serialize_product(updated),
        }
    )


@app.route("/api/products/<int:pid>", methods=["DELETE"])
def api_delete_product(pid: int):
    with get_connection() as conn:
        row = conn.execute("SELECT name FROM products WHERE id = ?", (pid,)).fetchone()
        if not row:
            return jsonify({"error": "Product not found."}), 404
        conn.execute("DELETE FROM products WHERE id = ?", (pid,))
        sync_alerts(conn)
        conn.commit()
    return jsonify({"message": f"Deleted '{row['name']}'."})


# ================= SUPPLIERS CRUD =================

@app.route("/api/suppliers", methods=["GET"])
def api_list_suppliers():
    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM suppliers ORDER BY status DESC, name ASC").fetchall()
        counts = dict(
            conn.execute("SELECT supplier, COUNT(*) FROM products GROUP BY supplier").fetchall()
        )
    items = []
    for r in rows:
        d = dict(r)
        d["is_demo"] = bool(d["is_demo"])
        d["sku_count"] = int(counts.get(d["name"], 0))
        items.append(d)
    return jsonify({"suppliers": items})


@app.route("/api/suppliers", methods=["POST"])
def api_create_supplier():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    if not name:
        return jsonify({"error": "Supplier name is required."}), 400
    category = str(data.get("category", "General")).strip() or "General"
    contact = str(data.get("contact_person", "Account Manager")).strip() or "Account Manager"
    email = str(data.get("email", "")).strip()
    phone = str(data.get("phone", "")).strip()
    status = str(data.get("status", "Active")).strip() or "Active"
    try:
        lead_time = max(1, int(data.get("lead_time_days", 5)))
        reliability = max(1.0, min(100.0, float(data.get("reliability_pct", 95.0))))
        moq_default = max(1, int(data.get("moq_default", 10)))
    except (TypeError, ValueError):
        return jsonify({"error": "Lead time, reliability, and MOQ must be numbers."}), 400

    now_iso = datetime.now().isoformat(timespec="seconds")
    try:
        with get_connection() as conn:
            cur = conn.execute(
                """
                INSERT INTO suppliers
                  (name, category, contact_person, email, phone, lead_time_days, reliability_pct, moq_default, status, is_demo, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
                """,
                (name, category, contact, email, phone, lead_time, reliability, moq_default, status, now_iso),
            )
            conn.commit()
            row = conn.execute("SELECT * FROM suppliers WHERE id = ?", (cur.lastrowid,)).fetchone()
    except sqlite3.IntegrityError:
        return jsonify({"error": f"Supplier '{name}' already exists."}), 409

    out = dict(row)
    out["is_demo"] = bool(out["is_demo"])
    out["sku_count"] = 0
    return jsonify({"message": "Supplier added successfully.", "supplier": out}), 201


@app.route("/api/suppliers/<int:sid>", methods=["PUT"])
def api_update_supplier(sid: int):
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    if not name:
        return jsonify({"error": "Supplier name is required."}), 400
    category = str(data.get("category", "General")).strip() or "General"
    contact = str(data.get("contact_person", "Account Manager")).strip() or "Account Manager"
    email = str(data.get("email", "")).strip()
    phone = str(data.get("phone", "")).strip()
    status = str(data.get("status", "Active")).strip() or "Active"
    try:
        lead_time = max(1, int(data.get("lead_time_days", 5)))
        reliability = max(1.0, min(100.0, float(data.get("reliability_pct", 95.0))))
        moq_default = max(1, int(data.get("moq_default", 10)))
    except (TypeError, ValueError):
        return jsonify({"error": "Numeric fields must be valid."}), 400

    try:
        with get_connection() as conn:
            old = conn.execute("SELECT name FROM suppliers WHERE id = ?", (sid,)).fetchone()
            if not old:
                return jsonify({"error": "Supplier not found."}), 404
            conn.execute(
                """
                UPDATE suppliers
                SET name=?, category=?, contact_person=?, email=?, phone=?, lead_time_days=?,
                    reliability_pct=?, moq_default=?, status=?, is_demo=0
                WHERE id=?
                """,
                (name, category, contact, email, phone, lead_time, reliability, moq_default, status, sid),
            )
            # Keep linked products' supplier name synced if renamed
            if old["name"] != name:
                conn.execute("UPDATE products SET supplier = ? WHERE supplier = ?", (name, old["name"]))
            conn.commit()
            row = conn.execute("SELECT * FROM suppliers WHERE id = ?", (sid,)).fetchone()
    except sqlite3.IntegrityError:
        return jsonify({"error": f"Supplier name '{name}' is already taken."}), 409

    out = dict(row)
    out["is_demo"] = bool(out["is_demo"])
    return jsonify({"message": "Supplier updated successfully.", "supplier": out})


@app.route("/api/suppliers/<int:sid>", methods=["DELETE"])
def api_delete_supplier(sid: int):
    with get_connection() as conn:
        row = conn.execute("SELECT name FROM suppliers WHERE id = ?", (sid,)).fetchone()
        if not row:
            return jsonify({"error": "Supplier not found."}), 404
        conn.execute("DELETE FROM suppliers WHERE id = ?", (sid,))
        conn.commit()
    return jsonify({"message": f"Deleted supplier '{row['name']}'."})


# ================= OPTIMIZATION & WHAT-IF SIMULATION =================

@app.route("/api/optimize", methods=["GET", "POST"])
def api_optimize():
    payload = (request.get_json(silent=True) or {}) if request.method == "POST" else request.args.to_dict()
    with get_connection() as conn:
        budget = float(payload.get("budget") or get_setting(conn, "budget_limit", "750000"))
        capacity = float(payload.get("warehouse_capacity_m3") or get_setting(conn, "warehouse_capacity_m3", "18.0"))
        horizon = int(payload.get("horizon_days") or get_setting(conn, "horizon_days", "30"))
        demand_mult = float(payload.get("demand_multiplier") or 1.0)
        enforce_moq = str(payload.get("enforce_moq", "true")).lower() in ("true", "1", "yes", "on")
        enforce_expiry = str(payload.get("enforce_expiry", "true")).lower() in ("true", "1", "yes", "on")

        if payload.get("save_defaults"):
            set_setting(conn, "budget_limit", str(budget))
            set_setting(conn, "warehouse_capacity_m3", str(capacity))
            set_setting(conn, "horizon_days", str(horizon))
            conn.commit()

        result = run_multi_constraint_optimization(
            conn,
            budget=budget,
            warehouse_capacity_m3=capacity,
            horizon_days=horizon,
            demand_multiplier=demand_mult,
            enforce_moq=enforce_moq,
            enforce_expiry=enforce_expiry,
        )
    return jsonify(result)


@app.route("/api/optimize/apply", methods=["POST"])
def api_optimize_apply():
    """Apply the recommended replenishment plan directly into SQLite stock quantities."""
    payload = request.get_json(silent=True) or {}
    items = payload.get("items") or []
    if not items:
        return jsonify({"error": "No order items provided."}), 400
    now_iso = datetime.now().isoformat(timespec="seconds")
    updated_count = 0
    total_units = 0
    with get_connection() as conn:
        for it in items:
            pid = int(it.get("product_id", 0))
            qty = int(it.get("quantity", 0))
            if pid > 0 and qty > 0:
                conn.execute(
                    "UPDATE products SET quantity = quantity + ?, updated_at = ? WHERE id = ?",
                    (qty, now_iso, pid),
                )
                updated_count += 1
                total_units += qty
        sync_alerts(conn)
        conn.commit()
    return jsonify({"message": f"Applied PO plan: restocked {updated_count} products (+{total_units} units)."})


@app.route("/api/evaluation", methods=["GET"])
def api_evaluation():
    test_days = int(request.args.get("test_days", 14))
    with get_connection() as conn:
        ev = evaluate_predictions(conn, test_days=test_days)
    return jsonify(ev)


# ================= SALES CRUD =================

@app.route("/api/sales", methods=["GET"])
def api_list_sales():
    product_id = request.args.get("product_id", "").strip()
    start_date = request.args.get("start", "").strip()
    end_date = request.args.get("end", "").strip()

    query = """
        SELECT s.id, s.product_id, s.quantity, s.unit_price, s.total_amount, s.sale_date, s.note, s.is_demo, s.created_at,
               p.sku, p.name, p.category
        FROM sales s
        JOIN products p ON s.product_id = p.id
        WHERE 1=1
    """
    params = []
    if product_id:
        query += " AND s.product_id = ?"
        params.append(int(product_id))
    if start_date:
        query += " AND s.sale_date >= ?"
        params.append(start_date)
    if end_date:
        query += " AND s.sale_date <= ?"
        params.append(end_date)
    query += " ORDER BY s.sale_date DESC, s.id DESC LIMIT 200"

    with get_connection() as conn:
        rows = [dict(r) for r in conn.execute(query, params).fetchall()]
        products = [_serialize_product(r) for r in conn.execute("SELECT * FROM products ORDER BY name ASC").fetchall()]
        totals = conn.execute(
            "SELECT COUNT(*) AS transactions, COALESCE(SUM(quantity), 0) AS total_units, COALESCE(SUM(total_amount), 0) AS total_rev FROM sales"
        ).fetchone()

    return jsonify(
        {
            "sales": rows,
            "products": products,
            "totals": {
                "total_units": int(totals["total_units"]),
                "total_revenue": round(float(totals["total_rev"]), 2),
                "transactions": int(totals["transactions"]),
                "showing": len(rows),
            },
        }
    )


@app.route("/api/sales", methods=["POST"])
def api_record_sale():
    data = request.get_json(silent=True) or {}
    try:
        product_id = int(data.get("product_id", 0))
        quantity = int(data.get("quantity", 0))
    except (TypeError, ValueError):
        return jsonify({"error": "Select a valid product and integer quantity."}), 400

    sale_date = str(data.get("sale_date") or date.today().isoformat()).strip()
    note = str(data.get("note", "")).strip()

    if product_id <= 0 or quantity <= 0:
        return jsonify({"error": "Quantity must be greater than 0."}), 400

    now_iso = datetime.now().isoformat(timespec="seconds")
    with get_connection() as conn:
        prod = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()
        if not prod:
            return jsonify({"error": "Selected product does not exist."}), 404
        if int(prod["quantity"]) < quantity:
            return jsonify(
                {
                    "error": f"Insufficient stock for {prod['name']}. Available: {prod['quantity']}, Requested: {quantity}."
                }
            ), 400

        unit_price = float(prod["price"])
        total_amount = round(unit_price * quantity, 2)

        cur = conn.execute(
            """
            INSERT INTO sales (product_id, quantity, unit_price, total_amount, sale_date, note, is_demo, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?)
            """,
            (product_id, quantity, unit_price, total_amount, sale_date, note or "Recorded sale", now_iso),
        )
        conn.execute(
            "UPDATE products SET quantity = quantity - ?, updated_at = ? WHERE id = ?",
            (quantity, now_iso, product_id),
        )
        sync_alerts(conn)
        analyze_expiry_risks(conn)
        sync_expiry_reminders(conn)
        conn.commit()
        updated = conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()

    return jsonify(
        {
            "message": f"Real sale recorded! Stock for {updated['name']} updated to {updated['quantity']} units.",
            "sale_id": int(cur.lastrowid),
            "remaining_stock": int(updated["quantity"]),
            "total_amount": total_amount,
            "status": product_status(int(updated["quantity"]), int(updated["reorder_level"])),
        }
    ), 201


@app.route("/api/sales/<int:sid>", methods=["DELETE"])
def api_delete_sale(sid: int):
    now_iso = datetime.now().isoformat(timespec="seconds")
    with get_connection() as conn:
        sale = conn.execute("SELECT * FROM sales WHERE id = ?", (sid,)).fetchone()
        if not sale:
            return jsonify({"error": "Sale record not found."}), 404
        conn.execute(
            "UPDATE products SET quantity = quantity + ?, updated_at = ? WHERE id = ?",
            (int(sale["quantity"]), now_iso, int(sale["product_id"])),
        )
        conn.execute("DELETE FROM sales WHERE id = ?", (sid,))
        sync_alerts(conn)
        analyze_expiry_risks(conn)
        sync_expiry_reminders(conn)
        conn.commit()
    return jsonify({"message": "Sale deleted and stock restored."})


@app.route("/api/predictions", methods=["GET"])
def api_predictions():
    horizon = max(7, min(90, int(request.args.get("horizon", 30))))
    with get_connection() as conn:
        products = conn.execute("SELECT * FROM products ORDER BY name ASC").fetchall()
        preds = [predict_product_demand(conn, r, horizon_days=horizon) for r in products]
        ev = evaluate_predictions(conn, test_days=14)
    urgency_rank = {"Immediate": 0, "Urgent": 1, "Soon": 2, "Healthy": 3}
    preds.sort(key=lambda x: (urgency_rank.get(x["urgency"], 4), -x["recommended_restock"]))
    return jsonify(
        {
            "horizon_days": horizon,
            "algorithm": "Weighted Moving Average + Linear Trend (Baseline AI)",
            "evaluation": ev["overall"],
            "predictions": preds,
        }
    )


@app.route("/api/alerts", methods=["GET"])
def api_alerts():
    with get_connection() as conn:
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT a.*, p.sku, p.name, p.quantity, p.reorder_level "
                "FROM alerts a LEFT JOIN products p ON a.product_id = p.id "
                "ORDER BY CASE WHEN a.level = 'critical' THEN 0 ELSE 1 END, p.quantity ASC"
            ).fetchall()
        ]
    return jsonify({"alerts": rows, "count": len(rows)})


@app.route("/api/reports", methods=["GET"])
def api_reports():
    today = date.today()
    start_14 = (today - timedelta(days=13)).isoformat()

    with get_connection() as conn:
        daily = [
            dict(r)
            for r in conn.execute(
                """
                SELECT sale_date, COUNT(*) AS transactions, SUM(quantity) AS units, ROUND(SUM(total_amount), 2) AS revenue
                FROM sales WHERE sale_date >= ? GROUP BY sale_date ORDER BY sale_date DESC
                """,
                (start_14,),
            ).fetchall()
        ]
        monthly = [
            dict(r)
            for r in conn.execute(
                """
                SELECT substr(sale_date, 1, 7) AS month, COUNT(*) AS transactions, SUM(quantity) AS units, ROUND(SUM(total_amount), 2) AS revenue
                FROM sales GROUP BY substr(sale_date, 1, 7) ORDER BY month ASC
                """
            ).fetchall()
        ]
        category_summary = [
            dict(r)
            for r in conn.execute(
                """
                SELECT category, COUNT(*) AS sku_count, SUM(quantity) AS total_units, ROUND(SUM(quantity * price), 2) AS total_value,
                       SUM(CASE WHEN quantity = 0 THEN 1 ELSE 0 END) AS out_of_stock,
                       SUM(CASE WHEN quantity > 0 AND quantity <= reorder_level THEN 1 ELSE 0 END) AS low_stock
                FROM products GROUP BY category ORDER BY total_value DESC
                """
            ).fetchall()
        ]
        top_products = [
            dict(r)
            for r in conn.execute(
                """
                SELECT p.sku, p.name, p.category, SUM(s.quantity) AS units_sold, ROUND(SUM(s.total_amount), 2) AS revenue
                FROM sales s JOIN products p ON s.product_id = p.id
                GROUP BY p.id ORDER BY revenue DESC LIMIT 8
                """
            ).fetchall()
        ]
        overall = conn.execute(
            "SELECT COUNT(*) AS transactions, COALESCE(SUM(quantity), 0) AS units, COALESCE(ROUND(SUM(total_amount), 2), 0) AS revenue FROM sales"
        ).fetchone()
        ai_eval = evaluate_predictions(conn, test_days=14)

    return jsonify(
        {
            "daily": daily,
            "monthly": monthly,
            "category_summary": category_summary,
            "top_products": top_products,
            "overall": dict(overall),
            "ai_eval": ai_eval["overall"],
        }
    )


# ================= SETTINGS & MULTI-LANGUAGE API =================

@app.route("/api/settings", methods=["GET"])
def api_get_settings():
    with get_connection() as conn:
        return jsonify({"settings": get_all_settings(conn)})


@app.route("/api/settings", methods=["PUT", "POST"])
def api_save_settings():
    data = request.get_json(silent=True) or {}
    with get_connection() as conn:
        updated = save_settings(conn, data)
        conn.commit()
    return jsonify({"message": "Settings saved successfully.", "settings": updated})


@app.route("/api/settings/reset", methods=["POST"])
def api_reset_settings():
    with get_connection() as conn:
        updated = reset_settings(conn)
        conn.commit()
    return jsonify({"message": "Settings reset to defaults.", "settings": updated})


# ================= AI EXPIRY PREDICTION & REMINDERS API =================

@app.route("/api/expiry", methods=["GET"])
def api_expiry():
    with get_connection() as conn:
        data = analyze_expiry_risks(conn)
        reminders = sync_expiry_reminders(conn)
        settings = get_all_settings(conn)
        conn.commit()
    return jsonify({
        "summary": data["summary"],
        "items": data["items"],
        "reminders": reminders,
        "unread_reminders": sum(1 for r in reminders if not r["is_read"]),
        "settings": settings,
    })


@app.route("/api/expiry/reminders/<int:rid>/read", methods=["POST"])
def api_read_reminder(rid: int):
    with get_connection() as conn:
        conn.execute("UPDATE expiry_reminders SET is_read = 1 WHERE id = ?", (rid,))
        conn.commit()
        unread = int(conn.execute("SELECT COUNT(*) FROM expiry_reminders WHERE is_read = 0").fetchone()[0])
    return jsonify({"ok": True, "unread": unread})


@app.route("/api/expiry/reminders/read-all", methods=["POST"])
def api_read_all_reminders():
    with get_connection() as conn:
        conn.execute("UPDATE expiry_reminders SET is_read = 1")
        conn.commit()
    return jsonify({"ok": True, "unread": 0})


# ================= EXPORTS: CSV, EXCEL (.xlsx), PDF (.pdf) =================

@app.route("/api/export/inventory", methods=["GET"])
def api_export_inventory():
    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM products ORDER BY category, name").fetchall()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["SKU", "Name", "Category", "Price", "Quantity", "Reorder Level", "MOQ", "Lead Time", "Volume m3", "Expiry", "Supplier", "Stock Value", "Status", "Data Type"])
    for r in rows:
        p = _serialize_product(r)
        writer.writerow([p["sku"], p["name"], p["category"], p["price"], p["quantity"], p["reorder_level"], p["moq"], p["lead_time_days"], p["volume_m3"], p["expiry_date"] or "N/A", p["supplier"], p["stock_value"], p["status"], "DEMO" if p["is_demo"] else "REAL"])
    return Response(
        buf.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": "attachment; filename=smartstock_inventory.csv"},
    )


@app.route("/api/export/sales", methods=["GET"])
def api_export_sales():
    with get_connection() as conn:
        rows = conn.execute(
            """
            SELECT s.sale_date, p.sku, p.name, p.category, s.quantity, s.unit_price, s.total_amount, s.note,
                   CASE WHEN s.is_demo = 1 THEN 'DEMO' ELSE 'REAL' END
            FROM sales s JOIN products p ON s.product_id = p.id
            ORDER BY s.sale_date DESC, s.id DESC
            """
        ).fetchall()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Sale Date", "SKU", "Product", "Category", "Quantity", "Unit Price", "Total Amount", "Note", "Data Type"])
    for r in rows:
        writer.writerow(list(r))
    return Response(
        buf.getvalue(),
        mimetype="text/csv",
        headers={"Content-Disposition": "attachment; filename=smartstock_sales_history.csv"},
    )


@app.route("/api/export/excel", methods=["GET"])
def api_export_excel():
    with get_connection() as conn:
        buf = build_excel_report(conn)
    return send_file(
        buf,
        as_attachment=True,
        download_name=f"smartstock_ai_report_{date.today().isoformat()}.xlsx",
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )


@app.route("/api/export/pdf", methods=["GET"])
def api_export_pdf():
    with get_connection() as conn:
        buf = build_pdf_report(conn)
    return send_file(
        buf,
        as_attachment=True,
        download_name=f"smartstock_ai_report_{date.today().isoformat()}.pdf",
        mimetype="application/pdf",
    )


@app.errorhandler(404)
def handle_404(_e):
    if request.path.startswith("/api/"):
        return jsonify({"error": "API endpoint not found."}), 404
    return render_template("index.html", active_page="dashboard", alert_count=_alert_badge_count()), 404


@app.errorhandler(500)
def handle_500(_e):
    if request.path.startswith("/api/"):
        return jsonify({"error": "Internal server error."}), 500
    return "Internal Server Error", 500


if __name__ == "__main__":
    init_db(seed_if_empty=True)
    print("SMARTSTOCK AI running at http://127.0.0.1:5000")
    app.run(debug=False, host="127.0.0.1", port=5000)
