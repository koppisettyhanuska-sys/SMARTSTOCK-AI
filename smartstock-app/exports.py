"""Downloadable Excel (.xlsx) and multi-page PDF (.pdf) report generators for SMARTSTOCK AI.

Uses `openpyxl` (Excel) and `matplotlib.backends.backend_pdf.PdfPages` (PDF) —
both pre-installed in the environment with zero extra dependencies required.
"""

from __future__ import annotations

import io
from datetime import date, datetime
from typing import Any, List

import matplotlib
matplotlib.use("Agg")
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib.figure import Figure
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from database import (
    evaluate_predictions,
    get_setting,
    product_status,
    run_multi_constraint_optimization,
)


def _style_sheet(ws, headers: List[str], rows: List[List[Any]]) -> None:
    navy_fill = PatternFill(start_color="0F1E3A", end_color="0F1E3A", fill_type="solid")
    alt_fill = PatternFill(start_color="F4F7FB", end_color="F4F7FB", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True, size=11)
    bold_font = Font(bold=True)

    ws.append(headers)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = navy_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[1].height = 24

    for r_idx, row in enumerate(rows, start=2):
        ws.append(row)
        if r_idx % 2 == 0:
            for col_idx in range(1, len(headers) + 1):
                ws.cell(row=r_idx, column=col_idx).fill = alt_fill

    # Auto-size column widths
    for col_idx, header in enumerate(headers, start=1):
        max_len = len(str(header))
        for row in rows[:200]:
            if col_idx - 1 < len(row):
                max_len = max(max_len, len(str(row[col_idx - 1] or "")))
        ws.column_dimensions[get_column_letter(col_idx)].width = min(42, max(12, max_len + 3))

    ws.freeze_panes = "A2"
    if len(headers) == 2:
        for row_idx in range(2, len(rows) + 2):
            ws.cell(row=row_idx, column=1).font = bold_font


def build_excel_report(conn) -> io.BytesIO:
    """Create a styled multi-sheet Excel (.xlsx) report from live SQLite data."""
    wb = Workbook()

    products = conn.execute("SELECT * FROM products ORDER BY category, name").fetchall()
    sales = conn.execute(
        """
        SELECT s.sale_date, p.sku, p.name, p.category, s.quantity, s.unit_price, s.total_amount, s.is_demo, s.note
        FROM sales s JOIN products p ON s.product_id = p.id
        ORDER BY s.sale_date DESC, s.id DESC
        """
    ).fetchall()
    suppliers = conn.execute("SELECT * FROM suppliers ORDER BY name ASC").fetchall()
    eval_data = evaluate_predictions(conn, test_days=14)
    budget = float(get_setting(conn, "budget_limit", "750000"))
    wh_cap = float(get_setting(conn, "warehouse_capacity_m3", "18.0"))
    opt = run_multi_constraint_optimization(conn, budget=budget, warehouse_capacity_m3=wh_cap)

    # Sheet 1: Executive Summary
    ws_sum = wb.active
    ws_sum.title = "Executive Summary"
    demo_prod_cnt = sum(1 for p in products if p["is_demo"])
    real_prod_cnt = len(products) - demo_prod_cnt
    summary_rows = [
        ["Report Generated", datetime.now().strftime("%Y-%m-%d %H:%M:%S")],
        ["System", "SMARTSTOCK AI — Multi-Constraint Inventory Intelligence"],
        ["Total Products (SKUs)", len(products)],
        ["Demo vs Real Products", f"{demo_prod_cnt} Demo / {real_prod_cnt} Real"],
        ["Available Stock (Units)", sum(int(p["quantity"]) for p in products)],
        ["Total Inventory Value (INR)", round(sum(int(p["quantity"]) * float(p["price"]) for p in products), 2)],
        ["Out-of-Stock Products", sum(1 for p in products if int(p["quantity"]) == 0)],
        ["Low-Stock Products", sum(1 for p in products if 0 < int(p["quantity"]) <= int(p["reorder_level"]))],
        ["AI Model Algorithm", eval_data["algorithm"]],
        ["AI Evaluation MAE (units/day)", eval_data["overall"]["mae"]],
        ["AI Evaluation RMSE (units/day)", eval_data["overall"]["rmse"]],
        ["AI Forecast Accuracy (%)", eval_data["overall"]["accuracy_pct"]],
        ["Optimizer Budget Cap (INR)", opt["constraints"]["budget"]],
        ["Optimizer Warehouse Cap (m3)", opt["constraints"]["warehouse_capacity_m3"]],
        ["Recommended PO Spend (INR)", opt["summary"]["total_allocated_cost"]],
        ["Expected Fill Rate After PO (%)", opt["summary"]["fill_rate_after_pct"]],
        ["Gross Margin Protected (INR)", opt["summary"]["profit_protected"]],
    ]
    _style_sheet(ws_sum, ["Metric", "Value"], summary_rows)

    # Sheet 2: Inventory
    ws_inv = wb.create_sheet("Inventory")
    inv_rows = [
        [
            p["sku"], p["name"], p["category"], p["supplier"],
            round(float(p["price"]), 2), int(p["quantity"]), int(p["reorder_level"]),
            int(p["moq"] or 1), int(p["lead_time_days"]), round(float(p["volume_m3"] or 0.01), 4),
            p["expiry_date"] or "N/A",
            round(int(p["quantity"]) * float(p["price"]), 2),
            product_status(int(p["quantity"]), int(p["reorder_level"])),
            "DEMO" if p["is_demo"] else "REAL",
        ]
        for p in products
    ]
    _style_sheet(
        ws_inv,
        ["SKU", "Product Name", "Category", "Supplier", "Unit Price", "Qty", "ROP", "MOQ", "Lead (d)", "Vol (m3)", "Expiry", "Stock Value", "Status", "Data Type"],
        inv_rows,
    )

    # Sheet 3: Multi-Constraint Optimization
    ws_opt = wb.create_sheet("Optimization Plan")
    opt_rows = [
        [
            it["sku"], it["name"], it["current_stock"], it["predicted_demand"],
            it["safety_stock"], it["moq"], it["unconstrained_qty"],
            it["recommended_qty"], it["order_cost"], it["order_volume_m3"],
            it["expiry_date"], it["reason"],
        ]
        for it in opt["items"]
    ]
    _style_sheet(
        ws_opt,
        ["SKU", "Product", "On Hand", "30d Demand", "Safety Stock", "MOQ", "Unconst. Qty", "Optimized Qty", "Est. Cost", "Vol (m3)", "Expiry", "Constraint Decision"],
        opt_rows,
    )

    # Sheet 4: AI Evaluation (MAE / RMSE)
    ws_eval = wb.create_sheet("AI Evaluation")
    eval_rows = [
        [r["sku"], r["name"], r["category"], r["avg_actual"], r["mae"], r["rmse"], r["wmape"], r["accuracy_pct"]]
        for r in eval_data["per_product"]
    ]
    _style_sheet(
        ws_eval,
        ["SKU", "Product", "Category", "Avg Actual/d", "MAE", "RMSE", "WMAPE (%)", "Accuracy (%)"],
        eval_rows,
    )

    # Sheet 5: Suppliers
    ws_sup = wb.create_sheet("Suppliers")
    sup_rows = [
        [
            s["name"], s["category"], s["contact_person"], s["email"], s["phone"],
            int(s["lead_time_days"]), float(s["reliability_pct"]), int(s["moq_default"]),
            s["status"], "DEMO" if s["is_demo"] else "REAL",
        ]
        for s in suppliers
    ]
    _style_sheet(
        ws_sup,
        ["Supplier", "Category", "Contact", "Email", "Phone", "Lead (d)", "Reliability %", "Default MOQ", "Status", "Data Type"],
        sup_rows,
    )

    # Sheet 6: Sales History
    ws_sal = wb.create_sheet("Sales History")
    sal_rows = [
        [
            s["sale_date"], s["sku"], s["name"], s["category"],
            int(s["quantity"]), round(float(s["unit_price"]), 2),
            round(float(s["total_amount"]), 2),
            "DEMO" if s["is_demo"] else "REAL", s["note"],
        ]
        for s in sales
    ]
    _style_sheet(
        ws_sal,
        ["Date", "SKU", "Product", "Category", "Qty", "Unit Price", "Total", "Data Type", "Note"],
        sal_rows,
    )

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


def build_pdf_report(conn) -> io.BytesIO:
    """Create a polished multi-page PDF inventory & AI optimization report using PdfPages."""
    products = conn.execute("SELECT * FROM products ORDER BY category, name").fetchall()
    monthly = conn.execute(
        """
        SELECT substr(sale_date, 1, 7) AS month, SUM(quantity) AS units, ROUND(SUM(total_amount), 2) AS revenue
        FROM sales GROUP BY substr(sale_date, 1, 7) ORDER BY month ASC
        """
    ).fetchall()
    eval_data = evaluate_predictions(conn, test_days=14)
    budget = float(get_setting(conn, "budget_limit", "750000"))
    wh_cap = float(get_setting(conn, "warehouse_capacity_m3", "18.0"))
    opt = run_multi_constraint_optimization(conn, budget=budget, warehouse_capacity_m3=wh_cap)

    total_val = sum(int(p["quantity"]) * float(p["price"]) for p in products)
    total_qty = sum(int(p["quantity"]) for p in products)
    low_cnt = sum(1 for p in products if 0 < int(p["quantity"]) <= int(p["reorder_level"]))
    out_cnt = sum(1 for p in products if int(p["quantity"]) == 0)
    demo_cnt = sum(1 for p in products if p["is_demo"])
    real_cnt = len(products) - demo_cnt

    buf = io.BytesIO()
    with PdfPages(buf) as pdf:
        # PAGE 1: Executive Summary + Visual Charts
        fig1 = Figure(figsize=(8.27, 11.69), facecolor="white")  # A4 Portrait
        fig1.text(0.06, 0.945, "SMARTSTOCK AI — Executive Inventory Report", fontsize=17, fontweight="bold", color="#0f1e3a")
        fig1.text(
            0.06, 0.922,
            f"Generated: {date.today().isoformat()}   |   Data Source: {demo_cnt} Demo SKUs, {real_cnt} Real SKUs   |   SQLite Live Snapshot",
            fontsize=8.5, color="#64748b",
        )

        # KPI Cards
        kpis = [
            ("Total SKUs", f"{len(products)}", "#2563eb"),
            ("Available Stock", f"{total_qty:,} u", "#059669"),
            ("Inventory Value", f"INR {total_val:,.0f}", "#6d28d9"),
            ("Low / Out Stock", f"{low_cnt} / {out_cnt}", "#dc2626"),
            ("AI MAE / RMSE", f"{eval_data['overall']['mae']} / {eval_data['overall']['rmse']}", "#0f1e3a"),
            ("AI Accuracy", f"{eval_data['overall']['accuracy_pct']}%", "#059669"),
        ]
        for idx, (lbl, val, col) in enumerate(kpis):
            r, c = divmod(idx, 3)
            x0 = 0.06 + c * 0.305
            y0 = 0.80 - r * 0.088
            ax_k = fig1.add_axes([x0, y0, 0.275, 0.072])
            ax_k.set_facecolor("#f4f7fb")
            for sp in ax_k.spines.values():
                sp.set_edgecolor("#cbd5e1")
                sp.set_linewidth(0.8)
            ax_k.set_xticks([])
            ax_k.set_yticks([])
            ax_k.text(0.06, 0.66, lbl.upper(), fontsize=7, fontweight="bold", color="#64748b")
            ax_k.text(0.06, 0.22, val, fontsize=12, fontweight="bold", color=col)

        # Chart 1: Inventory Value by Category
        cat_vals = {}
        for p in products:
            cat_vals[p["category"]] = cat_vals.get(p["category"], 0.0) + int(p["quantity"]) * float(p["price"])
        ax1 = fig1.add_axes([0.08, 0.44, 0.40, 0.21])
        ax1.bar(list(cat_vals.keys()), list(cat_vals.values()), color="#2563eb", width=0.55)
        ax1.set_title("Inventory Value by Category (INR)", fontsize=9.5, fontweight="bold", color="#0f1e3a", pad=8)
        ax1.tick_params(axis="x", labelsize=7.5, rotation=15)
        ax1.tick_params(axis="y", labelsize=7.5)
        ax1.grid(axis="y", linestyle="--", alpha=0.35)

        # Chart 2: Monthly Sales Revenue
        ax2 = fig1.add_axes([0.55, 0.44, 0.39, 0.21])
        ax2.bar([m["month"] for m in monthly], [float(m["revenue"]) for m in monthly], color="#6d28d9", width=0.5)
        ax2.set_title("Monthly Sales Revenue (INR)", fontsize=9.5, fontweight="bold", color="#0f1e3a", pad=8)
        ax2.tick_params(axis="x", labelsize=7.5)
        ax2.tick_params(axis="y", labelsize=7.5)
        ax2.grid(axis="y", linestyle="--", alpha=0.35)

        # Chart 3: Walk-Forward Actual vs Predicted (AI Evaluation)
        ax3 = fig1.add_axes([0.08, 0.16, 0.86, 0.20])
        xs = range(len(eval_data["series"]["labels"]))
        ax3.plot(xs, eval_data["series"]["actual"], color="#0f1e3a", marker="o", markersize=3, linewidth=1.8, label="Actual Demand")
        ax3.plot(xs, eval_data["series"]["predicted"], color="#2563eb", linestyle="--", marker="s", markersize=3, linewidth=1.8, label="AI Predicted")
        ax3.set_xticks(list(xs))
        ax3.set_xticklabels(eval_data["series"]["labels"], fontsize=7, rotation=25)
        ax3.set_title(
            f"14-Day Walk-Forward AI Evaluation  (MAE: {eval_data['overall']['mae']} | RMSE: {eval_data['overall']['rmse']} | Acc: {eval_data['overall']['accuracy_pct']}%)",
            fontsize=9.5, fontweight="bold", color="#0f1e3a", pad=8,
        )
        ax3.legend(fontsize=7.5, loc="upper left")
        ax3.grid(axis="y", linestyle="--", alpha=0.35)

        # Actionable Recommendations Footer
        fig1.text(0.06, 0.105, "Actionable Optimization Recommendations:", fontsize=9.5, fontweight="bold", color="#0f1e3a")
        y_act = 0.083
        for rec in opt["actions"][:4]:
            fig1.text(0.07, y_act, f"• {rec}", fontsize=7.8, color="#334155")
            y_act -= 0.019

        pdf.savefig(fig1)

        # PAGE 2: Inventory & Multi-Constraint Optimization Table
        fig2 = Figure(figsize=(8.27, 11.69), facecolor="white")
        fig2.text(0.05, 0.95, "Inventory Snapshot & Multi-Constraint Optimization Plan", fontsize=14, fontweight="bold", color="#0f1e3a")
        fig2.text(
            0.05, 0.928,
            f"Budget Cap: INR {opt['constraints']['budget']:,.0f} ({opt['summary']['budget_util_pct']}% used)  |  "
            f"Warehouse Cap: {opt['constraints']['warehouse_capacity_m3']} m3 ({opt['summary']['wh_util_pct']}% used)  |  "
            f"Fill Rate: {opt['summary']['fill_rate_before_pct']}% -> {opt['summary']['fill_rate_after_pct']}%",
            fontsize=8, color="#475569",
        )

        ax_t = fig2.add_axes([0.04, 0.08, 0.92, 0.82])
        ax_t.axis("off")
        headers = ["SKU", "Product", "On Hand", "30d Dmd", "MOQ", "Rec. Qty", "Est. Cost", "Decision", "Type"]
        cell_text = [
            [
                it["sku"],
                it["name"][:22],
                str(it["current_stock"]),
                str(it["predicted_demand"]),
                str(it["moq"]),
                str(it["recommended_qty"]),
                f"INR {it['order_cost']:,.0f}",
                it["reason"],
                "DEMO" if it["is_demo"] else "REAL",
            ]
            for it in opt["items"][:28]
        ]
        table = ax_t.table(cellText=cell_text, colLabels=headers, loc="upper center", cellLoc="left")
        table.auto_set_font_size(False)
        table.set_fontsize(7.2)
        table.scale(1, 1.55)
        for (r, c), cell in table.get_celld().items():
            if r == 0:
                cell.set_facecolor("#0f1e3a")
                cell.set_text_props(color="white", weight="bold")
            elif r % 2 == 0:
                cell.set_facecolor("#f4f7fb")
            cell.set_edgecolor("#e2e8f0")

        fig2.text(0.05, 0.035, "Note: DEMO rows come from sample seed data; REAL rows represent user-entered business records.", fontsize=7.5, color="#64748b")
        pdf.savefig(fig2)

    buf.seek(0)
    return buf
