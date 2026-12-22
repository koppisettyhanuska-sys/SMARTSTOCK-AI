"""Train the Random Forest demand forecasting model and generate sample CSVs.

Fixes the original snippet mismatch where `.astype('category').cat.codes` sorted
products alphabetically (Keyboard=0, Laptop=1, ...) while `app.py` used a
different hardcoded mapping. Both scripts now share `PRODUCT_MAP`.
"""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor

BASE_DIR = Path(__file__).resolve().parent
SALES_DATA_PATH = BASE_DIR / "sales_data.csv"
SAMPLE_UPLOAD_PATH = BASE_DIR / "sample_sales_history.csv"
MODEL_PATH = BASE_DIR / "inventory_model.pkl"

PRODUCT_MAP = {
    "Laptop": 0,
    "Mouse": 1,
    "Keyboard": 2,
    "Monitor": 3,
    "Phone": 4,
}

# Default unit procurement costs (₹) used for budget-constraint optimization
DEFAULT_UNIT_COSTS = {
    "Laptop": 42000.0,
    "Mouse": 450.0,
    "Keyboard": 1200.0,
    "Monitor": 11500.0,
    "Phone": 18000.0,
}

DEFAULT_PRODUCT_BASE_SALES = {
    "Laptop": 14.0,
    "Mouse": 42.0,
    "Keyboard": 30.0,
    "Monitor": 18.0,
    "Phone": 26.0,
}


def train_and_save() -> None:
    rng = np.random.default_rng(42)
    rows = []
    upload_rows = []
    start_date = date(2026, 1, 1)

    for product, product_id in PRODUCT_MAP.items():
        base = DEFAULT_PRODUCT_BASE_SALES[product]
        for day in range(1, 366):
            seasonal = base * 0.28 * np.sin(2 * np.pi * day / 365.0)
            promotion = int(rng.choice([0, 1], p=[0.8, 0.2]))
            promo_lift = base * 0.35 if promotion else 0.0
            noise = float(rng.normal(0.0, base * 0.12))
            sales = max(1, round(base + seasonal + promo_lift + noise))

            rows.append([product, product_id, day, promotion, sales])
            upload_rows.append(
                [(start_date + timedelta(days=day - 1)).isoformat(), product, sales]
            )

    df = pd.DataFrame(rows, columns=["product", "product_id", "day", "promotion", "sales"])
    df.to_csv(SALES_DATA_PATH, index=False)

    upload_df = pd.DataFrame(upload_rows, columns=["date", "product", "sales"])
    upload_df.to_csv(SAMPLE_UPLOAD_PATH, index=False)

    X = df[["product_id", "day", "promotion"]]
    y = df["sales"]

    model = RandomForestRegressor(n_estimators=120, random_state=42)
    model.fit(X, y)

    joblib.dump(
        {"model": model, "product_map": PRODUCT_MAP},
        MODEL_PATH,
    )

    print("Model trained successfully!")
    print(f"Saved model: {MODEL_PATH}")
    print(f"Saved training data: {SALES_DATA_PATH}")
    print(f"Saved sample upload CSV: {SAMPLE_UPLOAD_PATH}")


if __name__ == "__main__":
    train_and_save()
