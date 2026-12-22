import pandas as pd
import numpy as np
from sklearn.ensemble import RandomForestRegressor
import joblib

np.random.seed(42)

data = []

for product in ["Laptop", "Mouse", "Keyboard", "Monitor", "Phone"]:
    for day in range(1, 366):
        seasonal = 10 * np.sin(2 * np.pi * day / 365)
        promotion = np.random.choice([0, 1], p=[0.8, 0.2])
        sales = max(
            1,
            30 + seasonal + promotion * 12 + np.random.normal(0, 4)
        )

        data.append([product, day, promotion, sales])

df = pd.DataFrame(
    data,
    columns=["product", "day", "promotion", "sales"]
)

df.to_csv("sales_data.csv", index=False)

df["product_id"] = df["product"].astype("category").cat.codes

X = df[["product_id", "day", "promotion"]]
y = df["sales"]

model = RandomForestRegressor(
    n_estimators=100,
    random_state=42
)

model.fit(X, y)

joblib.dump(model, "inventory_model.pkl")

print("Model trained successfully!")
print("Historical dataset created!")