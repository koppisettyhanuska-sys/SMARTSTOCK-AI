"""SQLite database layer for SMARTSTOCK AI — Intelligent Inventory Management System.

Backward-compatible upgrade preserving all existing data and adding:
- Safe ALTER TABLE migrations for MOQ, shelf life, expiry date, unit volume (m³), and is_demo flag
- `suppliers` table for full Supplier Management CRUD
- `settings` table for default budget & warehouse capacity limits
- `evaluate_predictions()` computing walk-forward MAE, RMSE, WMAPE, and Accuracy %
- `run_multi_constraint_optimization()` solving budget, warehouse capacity, supplier lead time,
  MOQ, and product expiry constraints with actionable recommendations
"""

from __future__ import annotations

import math
import random
import sqlite3
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "smartstock.db"


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def _has_column(conn: sqlite3.Connection, table: str, column: str) -> bool:
    cols = conn.execute(f"PRAGMA table_info({table})").fetchall()
    return any(r["name"] == column for r in cols)


DEFAULT_SETTINGS: Dict[str, str] = {
    "budget_limit": "750000",
    "warehouse_capacity_m3": "18.0",
    "horizon_days": "30",
    "language": "en",
    "enable_low_stock_alerts": "1",
    "enable_out_stock_alerts": "1",
    "enable_expiry_alerts": "1",
    "enable_toast_notifications": "1",
    "remind_30d": "1",
    "remind_15d": "1",
    "remind_7d": "1",
    "remind_1d": "1",
    "remind_expired": "1",
    "show_ai_recommendations": "1",
    "show_demo_banner": "1",
    "compact_tables": "0",
}


def _safe_migrations(conn: sqlite3.Connection) -> None:
    """Safely upgrade existing tables without dropping or losing any rows."""
    product_cols = [
        ("moq", "INTEGER NOT NULL DEFAULT 10"),
        ("shelf_life_days", "INTEGER NOT NULL DEFAULT 365"),
        ("expiry_date", "TEXT DEFAULT NULL"),
        ("manufacturing_date", "TEXT DEFAULT NULL"),
        ("purchase_date", "TEXT DEFAULT NULL"),
        ("volume_m3", "REAL NOT NULL DEFAULT 0.01"),
        ("is_demo", "INTEGER NOT NULL DEFAULT 1"),
    ]
    for col_name, col_def in product_cols:
        if not _has_column(conn, "products", col_name):
            conn.execute(f"ALTER TABLE products ADD COLUMN {col_name} {col_def}")

    if not _has_column(conn, "sales", "is_demo"):
        conn.execute("ALTER TABLE sales ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 1")
        conn.execute("UPDATE sales SET is_demo = 0 WHERE note != 'Historical seed sale'")

    # Backfill realistic manufacturing/purchase dates ONLY on DEMO rows that already have an expiry_date
    today = date.today()
    demo_rows = conn.execute(
        "SELECT id, expiry_date, shelf_life_days, manufacturing_date, purchase_date FROM products WHERE is_demo = 1 AND expiry_date IS NOT NULL"
    ).fetchall()
    for r in demo_rows:
        try:
            exp_dt = date.fromisoformat(r["expiry_date"])
        except (TypeError, ValueError):
            continue
        sl = max(7, int(r["shelf_life_days"] or 30))
        mfg_dt = exp_dt - timedelta(days=sl)
        purch_dt = min(today, mfg_dt + timedelta(days=max(1, min(3, sl // 6))))
        if not r["manufacturing_date"]:
            conn.execute("UPDATE products SET manufacturing_date = ? WHERE id = ?", (mfg_dt.isoformat(), r["id"]))
        if not r["purchase_date"]:
            conn.execute("UPDATE products SET purchase_date = ? WHERE id = ?", (purch_dt.isoformat(), r["id"]))

    # Backfill realistic constraint attributes on existing demo SKUs if still at defaults
    sku_defaults = {
        "SKU-1001": (5, 730, None, 0.018),
        "SKU-1002": (20, 730, None, 0.002),
        "SKU-1003": (10, 730, None, 0.006),
        "SKU-1004": (4, 730, None, 0.042),
        "SKU-1005": (15, 540, None, 0.0018),
        "SKU-2001": (24, 18, (today + timedelta(days=10)).isoformat(), 0.0022),
        "SKU-2002": (12, 180, (today + timedelta(days=145)).isoformat(), 0.003),
        "SKU-2003": (24, 24, (today + timedelta(days=16)).isoformat(), 0.0026),
        "SKU-3001": (10, 365, None, 0.0085),
        "SKU-3002": (20, 540, None, 0.0036),
        "SKU-4001": (12, 730, None, 0.015),
        "SKU-4002": (16, 365, (today + timedelta(days=280)).isoformat(), 0.0095),
    }
    for sku, (moq, shelf_life, exp_date, vol) in sku_defaults.items():
        row = conn.execute(
            "SELECT id, moq, volume_m3, expiry_date FROM products WHERE sku = ? AND is_demo = 1",
            (sku,),
        ).fetchone()
        if row and (row["moq"] == 10 and abs(float(row["volume_m3"]) - 0.01) < 1e-6):
            conn.execute(
                """
                UPDATE products
                SET moq = ?, shelf_life_days = ?, expiry_date = COALESCE(expiry_date, ?), volume_m3 = ?
                WHERE id = ?
                """,
                (moq, shelf_life, exp_date, vol, row["id"]),
            )


def init_db(seed_if_empty: bool = True) -> None:
    """Create tables if missing, run safe migrations, and seed sample demo data."""
    with get_connection() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS products (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sku TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                category TEXT NOT NULL,
                price REAL NOT NULL CHECK (price >= 0),
                quantity INTEGER NOT NULL CHECK (quantity >= 0),
                reorder_level INTEGER NOT NULL DEFAULT 15 CHECK (reorder_level >= 0),
                lead_time_days INTEGER NOT NULL DEFAULT 5 CHECK (lead_time_days >= 1),
                supplier TEXT NOT NULL DEFAULT 'Default Supplier',
                moq INTEGER NOT NULL DEFAULT 10,
                shelf_life_days INTEGER NOT NULL DEFAULT 365,
                expiry_date TEXT DEFAULT NULL,
                volume_m3 REAL NOT NULL DEFAULT 0.01,
                is_demo INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sales (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                product_id INTEGER NOT NULL,
                quantity INTEGER NOT NULL CHECK (quantity > 0),
                unit_price REAL NOT NULL CHECK (unit_price >= 0),
                total_amount REAL NOT NULL CHECK (total_amount >= 0),
                sale_date TEXT NOT NULL,
                note TEXT DEFAULT '',
                is_demo INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS alerts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                product_id INTEGER,
                level TEXT NOT NULL,
                message TEXT NOT NULL,
                is_read INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS suppliers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                category TEXT NOT NULL DEFAULT 'General',
                contact_person TEXT NOT NULL DEFAULT 'Account Manager',
                email TEXT NOT NULL DEFAULT '',
                phone TEXT NOT NULL DEFAULT '',
                lead_time_days INTEGER NOT NULL DEFAULT 5 CHECK (lead_time_days >= 1),
                reliability_pct REAL NOT NULL DEFAULT 94.0,
                moq_default INTEGER NOT NULL DEFAULT 10 CHECK (moq_default >= 1),
                status TEXT NOT NULL DEFAULT 'Active',
                is_demo INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS expiry_predictions (
                product_id INTEGER PRIMARY KEY,
                actual_expiry_date TEXT,
                predicted_expiry_date TEXT,
                days_remaining INTEGER,
                risk_level TEXT NOT NULL,
                method_label TEXT NOT NULL,
                avg_daily_sales REAL NOT NULL DEFAULT 0,
                days_to_sell_out REAL,
                stock_at_risk INTEGER NOT NULL DEFAULT 0,
                confidence_note TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS expiry_reminders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                product_id INTEGER NOT NULL,
                reminder_period TEXT NOT NULL,
                target_expiry_date TEXT NOT NULL,
                days_remaining INTEGER NOT NULL,
                level TEXT NOT NULL,
                message TEXT NOT NULL,
                is_read INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                UNIQUE(product_id, reminder_period, target_expiry_date),
                FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
            );
            """
        )

        _safe_migrations(conn)

        if seed_if_empty:
            existing = conn.execute("SELECT COUNT(*) FROM products").fetchone()[0]
            if existing == 0:
                _seed_sample_data(conn)

            existing_sup = conn.execute("SELECT COUNT(*) FROM suppliers").fetchone()[0]
            if existing_sup == 0:
                _seed_suppliers(conn)

        # Ensure all default settings keys exist without overwriting user preferences
        for k, v in DEFAULT_SETTINGS.items():
            conn.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, v))

        sync_alerts(conn)
        analyze_expiry_risks(conn)
        sync_expiry_reminders(conn)
        conn.commit()


def _seed_suppliers(conn: sqlite3.Connection) -> None:
    now_iso = datetime.now().isoformat(timespec="seconds")
    suppliers = [
        ("Apex Tech Distributors", "Electronics", "Vikram Mehta", "orders@apextech.in", "+91-98200-11223", 7, 96.0, 5, "Preferred"),
        ("NovaGadget Supply", "Electronics", "Riya Sharma", "b2b@novagadget.in", "+91-98111-44556", 5, 92.5, 10, "Active"),
        ("FreshChain Organics", "Groceries", "Karan Nair", "logistics@freshchain.in", "+91-98450-77889", 2, 98.2, 24, "Preferred"),
        ("LoomCraft Apparel", "Apparel", "Sneha Verma", "dispatch@loomcraft.in", "+91-98330-22110", 8, 88.5, 10, "Watchlist"),
        ("GreenHome Essentials", "Home & Care", "Aditya Rao", "supply@greenhome.in", "+91-98670-33445", 5, 94.8, 12, "Active"),
    ]
    for s in suppliers:
        conn.execute(
            """
            INSERT OR IGNORE INTO suppliers
              (name, category, contact_person, email, phone, lead_time_days, reliability_pct, moq_default, status, is_demo, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
            """,
            (*s, now_iso),
        )


def _seed_sample_data(conn: sqlite3.Connection) -> None:
    now_iso = datetime.now().isoformat(timespec="seconds")
    today = date.today()
    sample_products = [
        ("SKU-1001", "Dell Latitude 14 Laptop", "Electronics", 62500.0, 8, 15, 7, "Apex Tech Distributors", 2.2, 5, 730, None, 0.018),
        ("SKU-1002", "Logitech Wireless Mouse", "Electronics", 1199.0, 142, 35, 4, "Apex Tech Distributors", 7.8, 20, 730, None, 0.002),
        ("SKU-1003", "Mechanical Keyboard K8", "Electronics", 3499.0, 12, 22, 6, "NovaGadget Supply", 4.1, 10, 730, None, 0.006),
        ("SKU-1004", "Samsung 27\" 4K Monitor", "Electronics", 22990.0, 0, 10, 9, "Apex Tech Distributors", 1.9, 4, 730, None, 0.042),
        ("SKU-1005", "ANC Bluetooth Earbuds", "Electronics", 2799.0, 68, 28, 5, "NovaGadget Supply", 6.2, 15, 540, None, 0.0018),
        ("SKU-2001", "Greek Yogurt Tub 400g", "Groceries", 165.0, 22, 45, 2, "FreshChain Organics", 16.5, 24, 18, (today + timedelta(days=10)).isoformat(), 0.0022),
        ("SKU-2002", "Cold-Pressed Olive Oil 1L", "Groceries", 890.0, 54, 20, 4, "FreshChain Organics", 4.8, 12, 180, (today + timedelta(days=145)).isoformat(), 0.003),
        ("SKU-2003", "Organic Almond Milk 1L", "Groceries", 240.0, 0, 30, 3, "FreshChain Organics", 10.4, 24, 24, (today + timedelta(days=16)).isoformat(), 0.0026),
        ("SKU-3001", "Merino Crew Sweater", "Apparel", 1999.0, 14, 25, 10, "LoomCraft Apparel", 3.8, 10, 365, None, 0.0085),
        ("SKU-3002", "Dry-Fit Running Tee", "Apparel", 699.0, 118, 30, 7, "LoomCraft Apparel", 6.5, 20, 540, None, 0.0036),
        ("SKU-4001", "HEPA Air Purifier Filter", "Home & Care", 1299.0, 11, 20, 6, "GreenHome Essentials", 3.9, 12, 730, None, 0.015),
        ("SKU-4002", "Eco Laundry Liquid 2L", "Home & Care", 420.0, 86, 25, 5, "GreenHome Essentials", 5.7, 16, 365, (today + timedelta(days=280)).isoformat(), 0.0095),
    ]

    inserted_ids: List[tuple[int, float, float]] = []
    for sku, name, cat, price, qty, reorder, lead, supplier, base_daily, moq, shelf_life, exp_date, vol in sample_products:
        cur = conn.execute(
            """
            INSERT INTO products
              (sku, name, category, price, quantity, reorder_level, lead_time_days, supplier, moq, shelf_life_days, expiry_date, volume_m3, is_demo, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
            """,
            (sku, name, cat, price, qty, reorder, lead, supplier, moq, shelf_life, exp_date, vol, now_iso),
        )
        inserted_ids.append((int(cur.lastrowid), price, base_daily))

    rng = random.Random(42)
    sales_rows = []
    for days_ago in range(59, -1, -1):
        d = today - timedelta(days=days_ago)
        d_str = d.isoformat()
        weekend_boost = 1.28 if d.weekday() >= 5 else 1.0
        trend_boost = 1.0 + (60 - days_ago) * 0.003

        for pid, price, base_daily in inserted_ids:
            lam = base_daily * weekend_boost * trend_boost
            if base_daily < 2.5 and rng.random() < 0.35:
                continue
            sold = max(1, int(round(rng.gauss(lam, max(0.7, lam * 0.25)))))
            total = round(sold * price, 2)
            sales_rows.append((pid, sold, price, total, d_str, "Historical seed sale", 1, now_iso))

    conn.executemany(
        """
        INSERT INTO sales (product_id, quantity, unit_price, total_amount, sale_date, note, is_demo, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        sales_rows,
    )

    sync_alerts(conn)


def sync_alerts(conn: sqlite3.Connection) -> None:
    """Keep active out-of-stock, low-stock, and near-expiry alerts synced with SQLite."""
    now_iso = datetime.now().isoformat(timespec="seconds")
    today = date.today()
    conn.execute("DELETE FROM alerts")
    rows = conn.execute(
        "SELECT id, sku, name, quantity, reorder_level, expiry_date FROM products ORDER BY quantity ASC"
    ).fetchall()
    for r in rows:
        if r["quantity"] == 0:
            conn.execute(
                "INSERT INTO alerts (product_id, level, message, is_read, created_at) VALUES (?, ?, ?, 0, ?)",
                (r["id"], "critical", f"OUT OF STOCK: {r['name']} ({r['sku']}) has 0 units remaining.", now_iso),
            )
        elif r["quantity"] <= r["reorder_level"]:
            conn.execute(
                "INSERT INTO alerts (product_id, level, message, is_read, created_at) VALUES (?, ?, ?, 0, ?)",
                (
                    r["id"],
                    "warning",
                    f"LOW STOCK: {r['name']} ({r['sku']}) has {r['quantity']} units (threshold: {r['reorder_level']}).",
                    now_iso,
                ),
            )
        if r["expiry_date"] and int(r["quantity"]) > 0:
            try:
                days_left = (date.fromisoformat(r["expiry_date"]) - today).days
                if days_left <= 14:
                    lvl = "critical" if days_left <= 5 else "warning"
                    conn.execute(
                        "INSERT INTO alerts (product_id, level, message, is_read, created_at) VALUES (?, ?, ?, 0, ?)",
                        (
                            r["id"],
                            lvl,
                            f"EXPIRY SOON: {r['name']} ({r['sku']}) expires in {max(0, days_left)}d ({r['expiry_date']}).",
                            now_iso,
                        ),
                    )
            except ValueError:
                pass


def product_status(quantity: int, reorder_level: int) -> str:
    if quantity <= 0:
        return "Out of Stock"
    if quantity <= reorder_level:
        return "Low Stock"
    return "In Stock"


def _get_daily_series(conn: sqlite3.Connection, pid: int, days: int = 45) -> List[float]:
    today = date.today()
    start_d = (today - timedelta(days=days - 1)).isoformat()
    rows = conn.execute(
        """
        SELECT sale_date, SUM(quantity) AS qty
        FROM sales
        WHERE product_id = ? AND sale_date >= ?
        GROUP BY sale_date
        ORDER BY sale_date ASC
        """,
        (pid, start_d),
    ).fetchall()
    by_date = {r["sale_date"]: float(r["qty"]) for r in rows}
    return [by_date.get((today - timedelta(days=i)).isoformat(), 0.0) for i in range(days - 1, -1, -1)]


def _forecast_from_series(series: List[float], horizon_days: int = 1) -> tuple[float, float]:
    """Return (predicted_daily, ols_slope) using Weighted Moving Average + dampened Linear Trend."""
    if not series:
        return 0.0, 0.0
    s7 = series[-7:] if len(series) >= 7 else series
    s14 = series[-14:] if len(series) >= 14 else series
    s30 = series[-30:] if len(series) >= 30 else series

    avg_7 = sum(s7) / len(s7)
    avg_14 = sum(s14) / len(s14)
    avg_30 = sum(s30) / len(s30)
    wma_daily = 0.50 * avg_7 + 0.30 * avg_14 + 0.20 * avg_30

    n = len(s30)
    if n < 3:
        return max(0.0, wma_daily), 0.0
    x_mean = (n - 1) / 2.0
    y_mean = avg_30
    num = sum((i - x_mean) * (s30[i] - y_mean) for i in range(n))
    den = sum((i - x_mean) ** 2 for i in range(n)) or 1.0
    slope = num / den
    damped_daily = max(0.2, wma_daily + slope * (horizon_days * 0.25))
    return damped_daily, slope


def evaluate_predictions(conn: sqlite3.Connection, test_days: int = 14) -> Dict[str, Any]:
    """Leak-free walk-forward backtest computing MAE, RMSE, WMAPE, and Accuracy %."""
    today = date.today()
    products = conn.execute("SELECT id, sku, name, category FROM products ORDER BY name ASC").fetchall()
    test_days = max(7, min(21, int(test_days)))

    all_abs_err: List[float] = []
    all_sq_err: List[float] = []
    all_actual: List[float] = []
    per_product: List[Dict[str, Any]] = []

    daily_actual_totals = [0.0] * test_days
    daily_pred_totals = [0.0] * test_days
    labels = [(today - timedelta(days=test_days - 1 - i)).strftime("%b %d") for i in range(test_days)]

    for p in products:
        full_series = _get_daily_series(conn, p["id"], days=30 + test_days)
        p_abs: List[float] = []
        p_sq: List[float] = []
        p_act: List[float] = []

        for t in range(test_days):
            idx = len(full_series) - test_days + t
            train_slice = full_series[:idx]
            actual_val = full_series[idx]
            pred_val, _ = _forecast_from_series(train_slice, horizon_days=1)

            err = actual_val - pred_val
            p_abs.append(abs(err))
            p_sq.append(err * err)
            p_act.append(actual_val)

            all_abs_err.append(abs(err))
            all_sq_err.append(err * err)
            all_actual.append(actual_val)

            daily_actual_totals[t] += actual_val
            daily_pred_totals[t] += pred_val

        p_mae = sum(p_abs) / len(p_abs) if p_abs else 0.0
        p_rmse = math.sqrt(sum(p_sq) / len(p_sq)) if p_sq else 0.0
        p_sum_act = sum(p_act)
        p_wmape = (sum(p_abs) / p_sum_act * 100.0) if p_sum_act > 0 else 0.0

        per_product.append(
            {
                "product_id": int(p["id"]),
                "sku": p["sku"],
                "name": p["name"],
                "category": p["category"],
                "mae": round(p_mae, 2),
                "rmse": round(p_rmse, 2),
                "wmape": round(p_wmape, 1),
                "accuracy_pct": round(max(0.0, 100.0 - p_wmape), 1),
                "avg_actual": round(p_sum_act / max(1, test_days), 1),
            }
        )

    overall_mae = sum(all_abs_err) / len(all_abs_err) if all_abs_err else 0.0
    overall_rmse = math.sqrt(sum(all_sq_err) / len(all_sq_err)) if all_sq_err else 0.0
    sum_act = sum(all_actual)
    overall_wmape = (sum(all_abs_err) / sum_act * 100.0) if sum_act > 0 else 0.0
    accuracy_pct = max(0.0, 100.0 - overall_wmape)

    per_product.sort(key=lambda r: r["wmape"])

    return {
        "algorithm": "Weighted Moving Average + Linear Trend (Baseline AI)",
        "test_days": test_days,
        "overall": {
            "mae": round(overall_mae, 2),
            "rmse": round(overall_rmse, 2),
            "wmape": round(overall_wmape, 1),
            "accuracy_pct": round(accuracy_pct, 1),
            "samples": len(all_actual),
        },
        "series": {
            "labels": labels,
            "actual": [round(v, 1) for v in daily_actual_totals],
            "predicted": [round(v, 1) for v in daily_pred_totals],
        },
        "per_product": per_product,
    }


def predict_product_demand(conn: sqlite3.Connection, product_row: sqlite3.Row, horizon_days: int = 30) -> Dict[str, Any]:
    """Predict future demand and restock quantity for a single product."""
    pid = product_row["id"]
    series = _get_daily_series(conn, pid, days=30)

    avg_7 = sum(series[-7:]) / 7.0
    avg_30 = sum(series) / 30.0
    wma_daily = 0.50 * avg_7 + 0.30 * (sum(series[-14:]) / 14.0) + 0.20 * avg_30
    damped_daily, slope = _forecast_from_series(series, horizon_days=horizon_days)
    predicted_demand = int(round(damped_daily * horizon_days))

    variance = sum((v - avg_30) ** 2 for v in series) / max(1, len(series) - 1)
    std_day = variance ** 0.5
    lead_days = max(1, int(product_row["lead_time_days"]))
    safety_stock = int(round(1.65 * std_day * (lead_days ** 0.5)))

    current_qty = int(product_row["quantity"])
    target_stock = predicted_demand + safety_stock
    recommended_restock = max(0, target_stock - current_qty)

    days_until_stockout = (current_qty / wma_daily) if wma_daily > 0.05 else 999.0
    trend_pct = (slope * 30.0 / max(0.1, avg_30)) * 100.0 if avg_30 > 0 else 0.0

    if current_qty == 0:
        urgency = "Immediate"
        restock_note = "Out of stock — order immediately"
    elif days_until_stockout <= lead_days:
        urgency = "Urgent"
        restock_note = f"Will stock out in ~{days_until_stockout:.1f}d (< {lead_days}d lead time)"
    elif recommended_restock > 0 and current_qty <= product_row["reorder_level"] * 1.3:
        urgency = "Soon"
        restock_note = f"Reorder within {max(1, int(days_until_stockout - lead_days))} days"
    else:
        urgency = "Healthy"
        restock_note = "Stock covers predicted demand"

    return {
        "product_id": pid,
        "sku": product_row["sku"],
        "name": product_row["name"],
        "category": product_row["category"],
        "current_stock": current_qty,
        "reorder_level": int(product_row["reorder_level"]),
        "lead_time_days": lead_days,
        "avg_daily_7d": round(avg_7, 1),
        "avg_daily_30d": round(avg_30, 1),
        "predicted_daily": round(damped_daily, 1),
        "predicted_demand": predicted_demand,
        "safety_stock": safety_stock,
        "recommended_restock": recommended_restock,
        "days_until_stockout": round(min(days_until_stockout, 365.0), 1),
        "trend_pct": round(max(-60.0, min(80.0, trend_pct)), 1),
        "urgency": urgency,
        "restock_note": restock_note,
        "est_restock_cost": round(recommended_restock * float(product_row["price"]), 2),
        "is_demo": bool(product_row["is_demo"]) if "is_demo" in product_row.keys() else True,
        "algorithm": "Weighted Moving Average + Linear Trend (Baseline AI)",
    }


def run_multi_constraint_optimization(
    conn: sqlite3.Connection,
    budget: float = 750000.0,
    warehouse_capacity_m3: float = 18.0,
    horizon_days: int = 30,
    demand_multiplier: float = 1.0,
    enforce_moq: bool = True,
    enforce_expiry: bool = True,
) -> Dict[str, Any]:
    """Multi-constraint replenishment solver considering:
    - Procurement Budget (₹)
    - Warehouse Storage Capacity (m³)
    - Supplier Lead Time (safety stock & urgency)
    - Minimum Order Quantity (MOQ)
    - Product Expiry / Shelf-Life cap
    """
    budget = max(0.0, float(budget))
    warehouse_capacity_m3 = max(1.0, float(warehouse_capacity_m3))
    horizon_days = max(7, min(90, int(horizon_days)))
    demand_multiplier = max(0.4, min(2.5, float(demand_multiplier)))

    products = conn.execute("SELECT * FROM products ORDER BY name ASC").fetchall()
    today = date.today()

    current_wh_used_m3 = sum(int(p["quantity"]) * float(p["volume_m3"] or 0.01) for p in products)
    avail_wh_add_m3 = max(0.0, warehouse_capacity_m3 - current_wh_used_m3)

    candidates = []
    for p in products:
        base_pred = predict_product_demand(conn, p, horizon_days=horizon_days)
        adj_daily = max(0.1, base_pred["predicted_daily"] * demand_multiplier)
        adj_demand = int(round(adj_daily * horizon_days))
        safety_stock = int(round(base_pred["safety_stock"] * (demand_multiplier ** 0.7)))
        target_level = adj_demand + safety_stock
        cur_qty = int(p["quantity"])
        unit_price = float(p["price"])
        # Estimate procurement cost at 72% of retail price so margins remain realistic
        unit_cost = round(unit_price * 0.72, 2)
        vol_unit = max(0.0005, float(p["volume_m3"] or 0.01))
        moq = max(1, int(p["moq"] or 1)) if enforce_moq else 1
        shelf_life = max(1, int(p["shelf_life_days"] or 365))
        exp_str = p["expiry_date"]
        days_to_expiry = None
        if exp_str:
            try:
                days_to_expiry = (date.fromisoformat(exp_str) - today).days
            except ValueError:
                days_to_expiry = None

        # Expiry / shelf-life protection cap: don't hold more units than can sell before expiry
        if enforce_expiry:
            max_sellable_stock = int(math.floor(adj_daily * shelf_life * 0.92))
            expiry_cap = max(0, max_sellable_stock - cur_qty)
        else:
            expiry_cap = 10**6

        raw_need = max(0, target_level - cur_qty)
        unconstrained_qty = raw_need
        if enforce_moq and raw_need > 0 and raw_need < moq:
            unconstrained_qty = moq if raw_need >= moq * 0.4 else 0

        lead_days = int(p["lead_time_days"])
        dos_now = (cur_qty / adj_daily) if adj_daily > 0 else 999.0
        urgency_weight = 3.2 if cur_qty == 0 else (2.1 if dos_now <= lead_days else (1.35 if cur_qty <= p["reorder_level"] else 0.7))
        # High-priority score: urgency * velocity * margin-per-resource
        margin_per_rupee = (unit_price - unit_cost) / max(1.0, unit_cost)
        priority_score = urgency_weight * math.sqrt(adj_daily) * (1.0 + margin_per_rupee)

        candidates.append(
            {
                "product_id": int(p["id"]),
                "sku": p["sku"],
                "name": p["name"],
                "category": p["category"],
                "supplier": p["supplier"],
                "is_demo": bool(p["is_demo"]) if "is_demo" in p.keys() else True,
                "current_stock": cur_qty,
                "reorder_level": int(p["reorder_level"]),
                "lead_time_days": lead_days,
                "moq": int(p["moq"] or 1),
                "shelf_life_days": shelf_life,
                "expiry_date": exp_str or "N/A",
                "days_to_expiry": days_to_expiry,
                "volume_m3": vol_unit,
                "unit_price": unit_price,
                "unit_cost": unit_cost,
                "adj_daily": round(adj_daily, 1),
                "predicted_demand": adj_demand,
                "safety_stock": safety_stock,
                "unconstrained_qty": unconstrained_qty,
                "unconstrained_cost": round(unconstrained_qty * unit_cost, 2),
                "expiry_cap": expiry_cap if enforce_expiry else None,
                "priority_score": round(priority_score, 2),
                "dos_current": round(min(dos_now, 365.0), 1),
                "status": product_status(cur_qty, int(p["reorder_level"])),
                "recommended_qty": 0,
                "order_cost": 0.0,
                "order_volume_m3": 0.0,
                "reason": "Sufficient Stock",
            }
        )

    # Sort descending by priority score for fair constrained allocation
    candidates.sort(key=lambda c: c["priority_score"], reverse=True)

    rem_budget = budget
    rem_space = avail_wh_add_m3

    for c in candidates:
        need = c["unconstrained_qty"]
        if need <= 0:
            c["reason"] = "Sufficient Stock"
            continue

        cap_exp = c["expiry_cap"] if enforce_expiry else 10**6
        max_by_budget = int(math.floor(rem_budget / max(0.01, c["unit_cost"])))
        max_by_space = int(math.floor(rem_space / max(0.0001, c["volume_m3"])))

        alloc = min(need, cap_exp, max_by_budget, max_by_space)
        moq = c["moq"] if enforce_moq else 1

        if alloc > 0 and alloc < moq:
            # Cannot meet supplier MOQ under binding constraints
            if max_by_budget < moq:
                c["reason"] = "Budget Capped (MOQ)"
            elif max_by_space < moq:
                c["reason"] = "Warehouse Capped (MOQ)"
            else:
                c["reason"] = "Expiry Capped (MOQ)"
            alloc = 0
        elif alloc < need:
            if max_by_budget <= max_by_space and max_by_budget <= cap_exp:
                c["reason"] = "Budget Capped"
            elif max_by_space <= max_by_budget and max_by_space <= cap_exp:
                c["reason"] = "Warehouse Capped"
            else:
                c["reason"] = "Expiry Capped"
        else:
            c["reason"] = "Optimal Target"

        if alloc > 0:
            cost = round(alloc * c["unit_cost"], 2)
            vol = round(alloc * c["volume_m3"], 3)
            c["recommended_qty"] = alloc
            c["order_cost"] = cost
            c["order_volume_m3"] = vol
            rem_budget = max(0.0, rem_budget - cost)
            rem_space = max(0.0, rem_space - vol)

    # Calculate portfolio summary KPIs
    total_unconstrained_cost = sum(c["unconstrained_cost"] for c in candidates)
    total_allocated_cost = sum(c["order_cost"] for c in candidates)
    total_added_vol = sum(c["order_volume_m3"] for c in candidates)
    total_units_rec = sum(c["recommended_qty"] for c in candidates)
    final_wh_used = current_wh_used_m3 + total_added_vol

    total_demand = sum(c["predicted_demand"] for c in candidates) or 1
    covered_before = sum(min(c["predicted_demand"], c["current_stock"]) for c in candidates)
    covered_after = sum(min(c["predicted_demand"], c["current_stock"] + c["recommended_qty"]) for c in candidates)
    fill_before = (covered_before / total_demand) * 100.0
    fill_after = (covered_after / total_demand) * 100.0
    profit_protected = sum(
        max(0, min(c["recommended_qty"], c["predicted_demand"] - c["current_stock"]))
        * (c["unit_price"] - c["unit_cost"])
        for c in candidates
    )

    actions = []
    out_items = [c for c in candidates if c["current_stock"] == 0]
    if out_items:
        actions.append(
            f"Prioritize {len(out_items)} out-of-stock SKU(s): {', '.join(x['sku'] for x in out_items[:3])}."
        )
    exp_items = [c for c in candidates if c["days_to_expiry"] is not None and c["days_to_expiry"] <= 14]
    if exp_items:
        actions.append(
            f"Run clearance/promo on {len(exp_items)} near-expiry item(s) within 14 days to avoid spoilage."
        )
    budget_capped = sum(1 for c in candidates if "Budget Capped" in c["reason"])
    if budget_capped:
        actions.append(
            f"{budget_capped} SKU(s) were trimmed by the ₹{budget:,.0f} budget cap — test a higher budget in What-If Simulation."
        )
    space_capped = sum(1 for c in candidates if "Warehouse Capped" in c["reason"])
    if space_capped:
        actions.append(
            f"{space_capped} SKU(s) hit the {warehouse_capacity_m3:.1f} m³ warehouse limit — consider expanding storage or clearing slow stock."
        )
    if not actions:
        actions.append("Inventory plan is balanced within budget, warehouse space, MOQ, and expiry limits.")

    return {
        "constraints": {
            "budget": round(budget, 2),
            "warehouse_capacity_m3": round(warehouse_capacity_m3, 2),
            "horizon_days": horizon_days,
            "demand_multiplier": round(demand_multiplier, 2),
            "enforce_moq": enforce_moq,
            "enforce_expiry": enforce_expiry,
        },
        "summary": {
            "total_unconstrained_cost": round(total_unconstrained_cost, 2),
            "total_allocated_cost": round(total_allocated_cost, 2),
            "remaining_budget": round(rem_budget, 2),
            "budget_util_pct": round((total_allocated_cost / budget * 100.0) if budget > 0 else 0.0, 1),
            "current_wh_used_m3": round(current_wh_used_m3, 2),
            "added_wh_m3": round(total_added_vol, 2),
            "final_wh_used_m3": round(final_wh_used, 2),
            "wh_util_pct": round((final_wh_used / warehouse_capacity_m3 * 100.0) if warehouse_capacity_m3 > 0 else 0.0, 1),
            "total_recommended_units": total_units_rec,
            "skus_to_order": sum(1 for c in candidates if c["recommended_qty"] > 0),
            "fill_rate_before_pct": round(fill_before, 1),
            "fill_rate_after_pct": round(fill_after, 1),
            "profit_protected": round(profit_protected, 2),
            "capped_budget_count": budget_capped,
            "capped_space_count": space_capped,
            "capped_expiry_count": sum(1 for c in candidates if "Expiry Capped" in c["reason"]),
        },
        "actions": actions,
        "items": candidates,
    }


def get_setting(conn: sqlite3.Connection, key: str, default: str) -> str:
    row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else default


def set_setting(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, str(value)),
    )


def get_all_settings(conn: sqlite3.Connection) -> Dict[str, Any]:
    rows = conn.execute("SELECT key, value FROM settings").fetchall()
    merged = dict(DEFAULT_SETTINGS)
    for r in rows:
        merged[r["key"]] = r["value"]

    bool_keys = {
        "enable_low_stock_alerts",
        "enable_out_stock_alerts",
        "enable_expiry_alerts",
        "enable_toast_notifications",
        "remind_30d",
        "remind_15d",
        "remind_7d",
        "remind_1d",
        "remind_expired",
        "show_ai_recommendations",
        "show_demo_banner",
        "compact_tables",
    }
    typed: Dict[str, Any] = {}
    for k, v in merged.items():
        if k in bool_keys:
            typed[k] = str(v).lower() in ("1", "true", "yes", "on")
        elif k in ("budget_limit", "warehouse_capacity_m3"):
            typed[k] = float(v)
        elif k == "horizon_days":
            typed[k] = int(v)
        else:
            typed[k] = v
    if typed.get("language") not in ("en", "te", "hi"):
        typed["language"] = "en"
    return typed


def save_settings(conn: sqlite3.Connection, data: Dict[str, Any]) -> Dict[str, Any]:
    bool_keys = {
        "enable_low_stock_alerts",
        "enable_out_stock_alerts",
        "enable_expiry_alerts",
        "enable_toast_notifications",
        "remind_30d",
        "remind_15d",
        "remind_7d",
        "remind_1d",
        "remind_expired",
        "show_ai_recommendations",
        "show_demo_banner",
        "compact_tables",
    }
    for k in DEFAULT_SETTINGS:
        if k not in data:
            continue
        val = data[k]
        if k in bool_keys:
            set_setting(conn, k, "1" if str(val).lower() in ("1", "true", "yes", "on") else "0")
        elif k == "language":
            lang = str(val).strip().lower()
            set_setting(conn, k, lang if lang in ("en", "te", "hi") else "en")
        elif k == "budget_limit":
            set_setting(conn, k, str(max(10000.0, float(val))))
        elif k == "warehouse_capacity_m3":
            set_setting(conn, k, str(max(1.0, float(val))))
        elif k == "horizon_days":
            set_setting(conn, k, str(max(7, min(90, int(val)))))
        else:
            set_setting(conn, k, str(val))
    sync_expiry_reminders(conn)
    return get_all_settings(conn)


def reset_settings(conn: sqlite3.Connection) -> Dict[str, Any]:
    for k, v in DEFAULT_SETTINGS.items():
        set_setting(conn, k, v)
    sync_expiry_reminders(conn)
    return get_all_settings(conn)


def analyze_expiry_risks(conn: sqlite3.Connection) -> Dict[str, Any]:
    """Intelligent, honest expiry risk prediction saved into `expiry_predictions`.

    - NEVER invents fake expiry dates for products missing an actual expiry date.
    - When historical sales records (>= 10 active days) and manufacturing + expiry dates exist,
      computes AI sell-through risk and adjusts predicted effective expiry-loss window.
    - Otherwise falls back clearly to the actual expiry date labeled as a
      'Rule-Based Estimate (Actual Expiry Date)'.
    """
    today = date.today()
    now_iso = datetime.now().isoformat(timespec="seconds")
    start_60 = (today - timedelta(days=59)).isoformat()

    products = conn.execute("SELECT * FROM products ORDER BY name ASC").fetchall()
    items: List[Dict[str, Any]] = []

    expiring_soon = 0
    expired_count = 0
    high_risk = 0
    medium_risk = 0
    low_risk = 0
    no_expiry = 0
    total_stock_at_risk = 0
    total_value_at_risk = 0.0

    for p in products:
        pid = int(p["id"])
        qty = int(p["quantity"])
        price = float(p["price"])
        keys = p.keys()
        exp_str = p["expiry_date"] if "expiry_date" in keys else None
        mfg_str = p["manufacturing_date"] if "manufacturing_date" in keys else None
        purch_str = p["purchase_date"] if "purchase_date" in keys else None
        is_demo = bool(p["is_demo"]) if "is_demo" in keys else True

        sales_stat = conn.execute(
            """
            SELECT COUNT(DISTINCT sale_date) AS active_days,
                   COALESCE(SUM(quantity), 0) AS total_sold
            FROM sales
            WHERE product_id = ? AND sale_date >= ?
            """,
            (pid, start_60),
        ).fetchone()
        active_days = int(sales_stat["active_days"] or 0)
        total_sold_60 = float(sales_stat["total_sold"] or 0.0)
        avg_daily = total_sold_60 / 60.0 if total_sold_60 > 0 else 0.0

        days_to_sell_out = (qty / avg_daily) if (avg_daily > 0.05 and qty > 0) else (0.0 if qty == 0 else None)

        actual_exp_dt = None
        if exp_str:
            try:
                actual_exp_dt = date.fromisoformat(exp_str)
            except ValueError:
                actual_exp_dt = None

        if actual_exp_dt is None:
            no_expiry += 1
            low_risk += 1
            rec = {
                "product_id": pid,
                "sku": p["sku"],
                "name": p["name"],
                "category": p["category"],
                "quantity": qty,
                "price": price,
                "manufacturing_date": mfg_str or "",
                "purchase_date": purch_str or "",
                "actual_expiry_date": None,
                "predicted_expiry_date": None,
                "days_remaining": None,
                "risk_level": "Low Risk",
                "method_label": "No Expiry Date Recorded",
                "is_ai_model": False,
                "active_sales_days": active_days,
                "avg_daily_sales": round(avg_daily, 2),
                "days_to_sell_out": round(days_to_sell_out, 1) if days_to_sell_out is not None else None,
                "stock_at_risk": 0,
                "value_at_risk": 0.0,
                "confidence_note": "No expiry date entered — add actual expiry date for perishable tracking.",
                "is_demo": is_demo,
            }
        else:
            days_remaining = (actual_exp_dt - today).days
            if days_remaining <= 0:
                expired_count += 1
            elif days_remaining <= 30:
                expiring_soon += 1

            # Determine if sufficient historical data exists for AI sell-through evaluation
            has_enough_history = active_days >= 10 and avg_daily > 0.05
            if days_remaining <= 0:
                stock_at_risk = qty
            elif has_enough_history:
                expected_sold = avg_daily * days_remaining
                stock_at_risk = max(0, int(round(qty - expected_sold)))
            else:
                stock_at_risk = qty if days_remaining <= 15 else 0

            value_at_risk = round(stock_at_risk * price, 2)
            total_stock_at_risk += stock_at_risk
            total_value_at_risk += value_at_risk

            # Honest predicted expiry date rule: NEVER invent fake dates.
            # If we have manufacturing date + expiry date + >=10 sales days, evaluate effective
            # shelf-life buffer (still bounded by actual expiry date); otherwise use actual date.
            if has_enough_history and mfg_str:
                try:
                    mfg_dt = date.fromisoformat(mfg_str)
                    total_shelf = max(1, (actual_exp_dt - mfg_dt).days)
                    # Conservative AI risk buffer (only flags earlier inspection date when stock risk is high)
                    if stock_at_risk > 0 and days_remaining > 2:
                        buffer_days = max(1, min(5, int(round(total_shelf * 0.08))))
                        pred_exp_dt = actual_exp_dt - timedelta(days=buffer_days)
                        conf_note = (
                            f"Based on {active_days} sales days ({avg_daily:.1f}/d). "
                            f"~{stock_at_risk} units may remain unsold before {actual_exp_dt.isoformat()}; "
                            f"target clearance by {pred_exp_dt.isoformat()}."
                        )
                    else:
                        pred_exp_dt = actual_exp_dt
                        conf_note = (
                            f"Based on {active_days} sales days ({avg_daily:.1f}/d). "
                            f"Current stock expected to sell through before expiry."
                        )
                    predicted_exp_str = pred_exp_dt.isoformat()
                    method_label = "AI Sell-Through & Risk Model"
                    is_ai_model = True
                except ValueError:
                    predicted_exp_str = actual_exp_dt.isoformat()
                    method_label = "Rule-Based Estimate (Actual Expiry Date)"
                    is_ai_model = False
                    conf_note = "Insufficient manufacturing date history — using actual expiry date."
            else:
                predicted_exp_str = actual_exp_dt.isoformat()
                method_label = "Rule-Based Estimate (Actual Expiry Date)"
                is_ai_model = False
                conf_note = (
                    f"Only {active_days} sales day(s) recorded — using actual expiry date (no fake prediction)."
                )

            # Classify expiry risk level
            if days_remaining <= 0:
                risk_level = "High Risk" if qty > 0 else "Medium Risk"
            elif days_remaining <= 7 or (days_remaining <= 15 and stock_at_risk > 0):
                risk_level = "High Risk"
            elif days_remaining <= 30 or (qty > 0 and days_to_sell_out is not None and days_to_sell_out > days_remaining):
                risk_level = "Medium Risk"
            else:
                risk_level = "Low Risk"

            if risk_level == "High Risk":
                high_risk += 1
            elif risk_level == "Medium Risk":
                medium_risk += 1
            else:
                low_risk += 1

            rec = {
                "product_id": pid,
                "sku": p["sku"],
                "name": p["name"],
                "category": p["category"],
                "quantity": qty,
                "price": price,
                "manufacturing_date": mfg_str or "",
                "purchase_date": purch_str or "",
                "actual_expiry_date": actual_exp_dt.isoformat(),
                "predicted_expiry_date": predicted_exp_str,
                "days_remaining": days_remaining,
                "risk_level": risk_level,
                "method_label": method_label,
                "is_ai_model": is_ai_model,
                "active_sales_days": active_days,
                "avg_daily_sales": round(avg_daily, 2),
                "days_to_sell_out": round(days_to_sell_out, 1) if days_to_sell_out is not None else None,
                "stock_at_risk": stock_at_risk,
                "value_at_risk": value_at_risk,
                "confidence_note": conf_note,
                "is_demo": is_demo,
            }

        conn.execute(
            """
            INSERT INTO expiry_predictions
              (product_id, actual_expiry_date, predicted_expiry_date, days_remaining, risk_level,
               method_label, avg_daily_sales, days_to_sell_out, stock_at_risk, confidence_note, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(product_id) DO UPDATE SET
              actual_expiry_date=excluded.actual_expiry_date,
              predicted_expiry_date=excluded.predicted_expiry_date,
              days_remaining=excluded.days_remaining,
              risk_level=excluded.risk_level,
              method_label=excluded.method_label,
              avg_daily_sales=excluded.avg_daily_sales,
              days_to_sell_out=excluded.days_to_sell_out,
              stock_at_risk=excluded.stock_at_risk,
              confidence_note=excluded.confidence_note,
              updated_at=excluded.updated_at
            """,
            (
                pid,
                rec["actual_expiry_date"],
                rec["predicted_expiry_date"],
                rec["days_remaining"],
                rec["risk_level"],
                rec["method_label"],
                rec["avg_daily_sales"],
                rec["days_to_sell_out"],
                rec["stock_at_risk"],
                rec["confidence_note"],
                now_iso,
            ),
        )
        items.append(rec)

    # Sort: expired/closest expiry first, then High -> Medium -> Low -> No Expiry
    risk_rank = {"High Risk": 0, "Medium Risk": 1, "Low Risk": 2}
    items.sort(
        key=lambda x: (
            0 if x["actual_expiry_date"] else 1,
            risk_rank.get(x["risk_level"], 3),
            x["days_remaining"] if x["days_remaining"] is not None else 9999,
        )
    )

    return {
        "summary": {
            "total_products": len(items),
            "tracked_products": len(items) - no_expiry,
            "expiring_soon": expiring_soon,
            "expired": expired_count,
            "high_risk": high_risk,
            "medium_risk": medium_risk,
            "low_risk": low_risk,
            "no_expiry": no_expiry,
            "total_stock_at_risk": total_stock_at_risk,
            "total_value_at_risk": round(total_value_at_risk, 2),
        },
        "items": items,
    }


def sync_expiry_reminders(conn: sqlite3.Connection) -> List[Dict[str, Any]]:
    """Create deduplicated expiry reminders for 30d, 15d, 7d, 1d, and expired thresholds.

    Enforced by UNIQUE(product_id, reminder_period, target_expiry_date) in SQLite.
    """
    settings = get_all_settings(conn)
    if not settings.get("enable_expiry_alerts", True):
        return []

    today = date.today()
    now_iso = datetime.now().isoformat(timespec="seconds")

    rows = conn.execute(
        "SELECT id, sku, name, quantity, expiry_date FROM products WHERE expiry_date IS NOT NULL AND expiry_date != ''"
    ).fetchall()

    for r in rows:
        try:
            exp_dt = date.fromisoformat(r["expiry_date"])
        except ValueError:
            continue
        qty = int(r["quantity"])
        days_left = (exp_dt - today).days

        period = None
        level = "info"
        msg = ""

        if days_left <= 0:
            if not settings.get("remind_expired", True):
                continue
            period = "expired"
            level = "critical"
            msg = f"EXPIRED: {r['name']} ({r['sku']}) expired on {r['expiry_date']} ({qty} units on hand)."
        elif days_left <= 1 and settings.get("remind_1d", True):
            period = "1d"
            level = "critical"
            msg = f"EXPIRES TOMORROW (1d): {r['name']} ({r['sku']}) expires on {r['expiry_date']} ({qty} units)."
        elif days_left <= 7 and settings.get("remind_7d", True):
            period = "7d"
            level = "critical"
            msg = f"7-DAY REMINDER: {r['name']} ({r['sku']}) expires in {days_left} days ({r['expiry_date']}, {qty} units)."
        elif days_left <= 15 and settings.get("remind_15d", True):
            period = "15d"
            level = "warning"
            msg = f"15-DAY REMINDER: {r['name']} ({r['sku']}) expires in {days_left} days ({r['expiry_date']}, {qty} units)."
        elif days_left <= 30 and settings.get("remind_30d", True):
            period = "30d"
            level = "info"
            msg = f"30-DAY REMINDER: {r['name']} ({r['sku']}) expires in {days_left} days ({r['expiry_date']}, {qty} units)."

        if period:
            conn.execute(
                """
                INSERT OR IGNORE INTO expiry_reminders
                  (product_id, reminder_period, target_expiry_date, days_remaining, level, message, is_read, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 0, ?)
                """,
                (r["id"], period, r["expiry_date"], days_left, level, msg, now_iso),
            )

    reminders = [
        dict(row)
        for row in conn.execute(
            """
            SELECT er.*, p.sku, p.name, p.category, p.quantity, p.is_demo
            FROM expiry_reminders er
            JOIN products p ON er.product_id = p.id
            ORDER BY er.is_read ASC, er.days_remaining ASC, er.id DESC
            """
        ).fetchall()
    ]
    return reminders
