"""Unified Flask backend for Predictive Inventory Intelligence.

Combines all endpoints from the project snippets with bug fixes:
- Shared PRODUCT_MAP between training and inference (no cat.codes mismatch)
- Real multi-constraint optimization (Demand + Storage Capacity + Budget)
- Graceful fallback for custom products not in the trained catalog
- CSV upload (/upload), Seasonality (/seasonality), Overview (/overview)
"""

from __future__ import annotations

import math
from pathlib import Path
from typing import Any, Dict

import joblib
import pandas as pd
from flask import Flask, jsonify, request, send_file, send_from_directory

from data_utils import UPLOAD_CSV_PATH, analyze_seasonality, process_sales_file
from train_model import (
    BASE_DIR,
    DEFAULT_UNIT_COSTS,
    MODEL_PATH,
    PRODUCT_MAP,
    SAMPLE_UPLOAD_PATH,
    train_and_save,
)

app = Flask(__name__)

# Auto-train model if missing so the app runs cleanly on first launch
if not MODEL_PATH.exists():
    print("Model file not found — training Random Forest model now...")
    train_and_save()

_bundle = joblib.load(MODEL_PATH)
if isinstance(_bundle, dict) and "model" in _bundle:
    MODEL = _bundle["model"]
    MODEL_PRODUCTS = _bundle.get("product_map", PRODUCT_MAP)
else:
    # Backward compatibility if an older raw RandomForest pkl exists
    MODEL = _bundle
    MODEL_PRODUCTS = PRODUCT_MAP


# Baseline catalog snapshot for initial dashboard overview table
DEFAULT_STOCK = {
    "Laptop": 15,
    "Mouse": 120,
    "Keyboard": 20,
    "Monitor": 35,
    "Phone": 18,
}

DEFAULT_LEAD_DAYS = {
    "Laptop": 7,
    "Mouse": 4,
    "Keyboard": 5,
    "Monitor": 8,
    "Phone": 6,
}


@app.route("/")
def home():
    return send_from_directory(str(BASE_DIR), "index.html")


@app.route("/sample-csv", methods=["GET"])
def download_sample_csv():
    if not SAMPLE_UPLOAD_PATH.exists():
        train_and_save()
    return send_file(
        str(SAMPLE_UPLOAD_PATH),
        as_attachment=True,
        download_name="sample_sales_history.csv",
        mimetype="text/csv",
    )


@app.route("/overview", methods=["GET"])
def overview():
    """Return dynamic KPI cards and product overview rows."""
    try:
        if UPLOAD_CSV_PATH.exists():
            df = pd.read_csv(UPLOAD_CSV_PATH)
            df.columns = [c.strip().lower() for c in df.columns]
            source = "Uploaded CSV"
        elif (BASE_DIR / "sales_data.csv").exists():
            df = pd.read_csv(BASE_DIR / "sales_data.csv")
            source = "Sample Historical Data"
        else:
            return jsonify({"source": "Default", "kpis": {}, "products": []})

        items = []
        total_predicted_demand = 0
        low_stock_count = 0
        reorder_count = 0

        for product in sorted(df["product"].astype(str).unique()):
            sub = df[df["product"].astype(str) == product]
            avg_daily = float(sub["sales"].mean())
            stock = DEFAULT_STOCK.get(product, int(round(avg_daily * 5)))
            lead = DEFAULT_LEAD_DAYS.get(product, 5)
            pred_30 = int(round(avg_daily * 30))
            lead_demand = avg_daily * lead
            needs_reorder = stock < lead_demand
            total_predicted_demand += pred_30
            if stock < lead_demand * 1.15:
                low_stock_count += 1
            if needs_reorder:
                reorder_count += 1

            items.append(
                {
                    "product": product,
                    "stock": stock,
                    "avg_daily_sales": round(avg_daily, 1),
                    "predicted_30d": pred_30,
                    "lead_time": lead,
                    "unit_cost": DEFAULT_UNIT_COSTS.get(product, 500.0),
                    "status": "Reorder Required" if needs_reorder else "Stock Available",
                }
            )

        return jsonify(
            {
                "source": source,
                "kpis": {
                    "total_products": len(items),
                    "low_stock": low_stock_count,
                    "predicted_demand": total_predicted_demand,
                    "reorder_required": reorder_count,
                },
                "products": items,
                "trained_products": list(MODEL_PRODUCTS.keys()),
                "unit_costs": DEFAULT_UNIT_COSTS,
            }
        )
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


@app.route("/predict", methods=["POST"])
def predict():
    """Predict 30-day demand (ML model) & compute multi-constraint reorder qty."""
    try:
        data = request.get_json(silent=True) or {}

        product = str(data.get("product", "")).strip()
        stock = float(data.get("stock", -1))
        sales = float(data.get("sales", -1))
        lead = float(data.get("lead", -1))
        capacity = float(data.get("capacity", -1))
        budget = float(data.get("budget", -1))
        promotion = 1 if data.get("promotion") in (True, 1, "1", "true", "on") else 0

        if not product:
            return jsonify({"error": "Please enter a product name."}), 400
        if min(stock, sales, lead, capacity, budget) < 0 or sales <= 0:
            return jsonify({"error": "Invalid input: values must be non-negative and daily sales > 0."}), 400

        raw_unit_cost = data.get("unit_cost")
        if raw_unit_cost in (None, "", 0, "0"):
            unit_cost = DEFAULT_UNIT_COSTS.get(product, 500.0)
        else:
            unit_cost = max(0.01, float(raw_unit_cost))

        # Use trained ML model for known products; fall back cleanly for custom SKUs
        matched_key = next((k for k in MODEL_PRODUCTS if k.lower() == product.lower()), None)
        if matched_key is not None:
            product_id = MODEL_PRODUCTS[matched_key]
            day_frame = pd.DataFrame(
                [{"product_id": product_id, "day": d, "promotion": promotion} for d in range(1, 31)]
            )
            preds = MODEL.predict(day_frame)
            ml_demand = float(preds.sum())
            # Blend slightly with user's entered recent daily sales if they differ sharply
            demand = 0.7 * ml_demand + 0.3 * (sales * 30.0)
            model_used = f"Random Forest ML ({matched_key})"
        else:
            promo_mult = 1.25 if promotion else 1.0
            demand = sales * 30.0 * promo_mult
            model_used = "Baseline Daily-Sales Formula (custom product)"

        # Multi-constraint optimization: Demand, Storage Capacity, and Budget
        lead_demand = sales * lead
        safety_stock = sales * max(1.0, lead * 0.25)
        required = max(0, math.ceil(demand + safety_stock - stock))
        available_capacity = max(0, int(math.floor(capacity - stock)))
        budget_max_units = int(math.floor(budget / unit_cost))

        reorder = min(required, available_capacity, budget_max_units)
        estimated_cost = round(reorder * unit_cost, 2)

        limiting_factors = []
        if reorder < required:
            if available_capacity <= budget_max_units and available_capacity < required:
                limiting_factors.append("Storage Capacity")
            if budget_max_units <= available_capacity and budget_max_units < required:
                limiting_factors.append("Budget Limit")
        constraint_note = (
            "Limited by " + " & ".join(limiting_factors)
            if limiting_factors
            else ("No reorder needed" if reorder == 0 else "Optimal target met")
        )

        return jsonify(
            {
                "product": product,
                "model_used": model_used,
                "demand": round(demand),
                "lead_demand": round(lead_demand),
                "safety_stock": round(safety_stock),
                "required_unconstrained": required,
                "available_capacity": available_capacity,
                "budget_max_units": budget_max_units,
                "unit_cost": round(unit_cost, 2),
                "reorder": int(reorder),
                "estimated_cost": estimated_cost,
                "constraint_note": constraint_note,
                "status": "Reorder Required" if stock < lead_demand else "Stock Available",
            }
        )

    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


@app.route("/upload", methods=["POST"])
def upload_sales():
    if "file" not in request.files:
        return jsonify({"error": "No file selected."}), 400

    df, error = process_sales_file(request.files["file"])
    if error:
        return jsonify({"error": error}), 400

    return jsonify(
        {
            "message": "Dataset uploaded successfully!",
            "total_records": int(len(df)),
            "products": int(df["product"].nunique()),
        }
    )


@app.route("/seasonality", methods=["GET"])
def seasonality():
    try:
        if not UPLOAD_CSV_PATH.exists():
            return jsonify({"error": "Upload a historical sales CSV first (or download the sample CSV above)."}), 400

        df = pd.read_csv(UPLOAD_CSV_PATH)
        results = analyze_seasonality(df)
        return jsonify({"seasonality": results})

    except Exception as exc:
        return jsonify({"error": str(exc)}), 500


if __name__ == "__main__":
    print("Starting Predictive Inventory Intelligence server...")
    print("Open http://127.0.0.1:5000 in your browser")
    app.run(debug=True, host="127.0.0.1", port=5000)
