import pandas as pd

def analyze_seasonality(df):

    df = df.copy()

    df["date"] = pd.to_datetime(df["date"])
    df["month"] = df["date"].dt.month

    monthly = (
        df.groupby(["product", "month"])["sales"]
        .mean()
        .reset_index()
    )

    results = []

    for product in monthly["product"].unique():

        product_data = monthly[
            monthly["product"] == product
        ]

        average = product_data["sales"].mean()

        for _, row in product_data.iterrows():

            demand = row["sales"]

            if demand > average * 1.15:
                season = "High Demand"

            elif demand < average * 0.85:
                season = "Low Demand"

            else:
                season = "Normal Demand"

            results.append({
                "product": product,
                "month": int(row["month"]),
                "average_sales": round(float(demand), 2),
                "season": season
            })

    return results
