"""CSV upload validation and seasonality analysis helpers."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Tuple

import pandas as pd

BASE_DIR = Path(__file__).resolve().parent
UPLOAD_FOLDER = path("/tmp/smartstock_uploads")
UPLOAD_CSV_PATH = UPLOAD_FOLDER / "sales_history.csv"

UPLOAD_FOLDER.mkdir(parents=True, exist_ok=True)


def process_sales_file(file) -> Tuple[pd.DataFrame | None, str | None]:
    """Validate and store an uploaded CSV containing `date, product, sales`."""
    if not file or not file.filename or not file.filename.lower().endswith(".csv"):
        return None, "Please upload a valid .csv file."

    UPLOAD_FOLDER.mkdir(parents=True, exist_ok=True)
    file.save(UPLOAD_CSV_PATH)

    try:
        df = pd.read_csv(UPLOAD_CSV_PATH)
        # Normalize header casing and whitespace
        df.columns = [c.strip().lower() for c in df.columns]

        required_columns = ["date", "product", "sales"]
        if not all(col in df.columns for col in required_columns):
            return None, "CSV must contain 'date', 'product', and 'sales' columns."

        df["date"] = pd.to_datetime(df["date"], errors="raise")
        df["sales"] = pd.to_numeric(df["sales"], errors="raise")
        df["product"] = df["product"].astype(str).str.strip()

        if df.empty or df[required_columns].isnull().any().any() or (df["sales"] < 0).any():
            return None, "Invalid sales data: empty rows, missing values, or negative sales found."

        df.to_csv(UPLOAD_CSV_PATH, index=False)
        return df, None

    except Exception as exc:
        return None, f"Failed to parse CSV: {exc}"


def analyze_seasonality(df: pd.DataFrame) -> List[Dict[str, Any]]:
    """Classify each product-month as High, Normal, or Low Demand."""
    work = df.copy()
    work.columns = [c.strip().lower() for c in work.columns]
    work["date"] = pd.to_datetime(work["date"])
    work["month"] = work["date"].dt.month

    monthly = work.groupby(["product", "month"], as_index=False)["sales"].mean()
    month_names = {
        1: "Jan", 2: "Feb", 3: "Mar", 4: "Apr", 5: "May", 6: "Jun",
        7: "Jul", 8: "Aug", 9: "Sep", 10: "Oct", 11: "Nov", 12: "Dec",
    }

    results: List[Dict[str, Any]] = []
    for product in sorted(monthly["product"].unique()):
        product_data = monthly[monthly["product"] == product]
        average = float(product_data["sales"].mean()) or 1.0

        for _, row in product_data.sort_values("month").iterrows():
            demand = float(row["sales"])
            month_num = int(row["month"])

            if demand > average * 1.15:
                season = "High Demand"
            elif demand < average * 0.85:
                season = "Low Demand"
            else:
                season = "Normal Demand"

            results.append(
                {
                    "product": str(product),
                    "month": month_num,
                    "month_name": month_names.get(month_num, str(month_num)),
                    "average_sales": round(demand, 2),
                    "product_avg": round(average, 2),
                    "season": season,
                }
            )

    return results
