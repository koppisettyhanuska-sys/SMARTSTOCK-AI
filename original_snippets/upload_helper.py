import pandas as pd
from flask import request, jsonify
import os

UPLOAD_FOLDER = "uploads"

os.makedirs(UPLOAD_FOLDER, exist_ok=True)

def process_sales_file(file):

    if not file or not file.filename.endswith(".csv"):
        return None, "Please upload a CSV file"

    filepath = os.path.join(UPLOAD_FOLDER, "sales_history.csv")

    file.save(filepath)

    try:
        df = pd.read_csv(filepath)

        required_columns = [
            "date",
            "product",
            "sales"
        ]

        if not all(col in df.columns for col in required_columns):
            return None, "CSV must contain date, product and sales columns"

        df["date"] = pd.to_datetime(df["date"])
        df["sales"] = pd.to_numeric(df["sales"])

        if df.empty or df.isnull().any().any() or (df["sales"] < 0).any():
            return None, "Invalid sales data"

        return df, None

    except Exception as e:
        return None, str(e)