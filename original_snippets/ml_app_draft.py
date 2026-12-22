from flask import Flask, request, jsonify, send_from_directory
import pandas as pd
import joblib
import math

app = Flask(__name__)

# Load trained machine learning model
model = joblib.load("inventory_model.pkl")

# Product mapping used during training
products = {
    "Laptop": 0,
    "Mouse": 1,
    "Keyboard": 2,
    "Monitor": 3,
    "Phone": 4
}

@app.route("/")
def home():
    return send_from_directory(".", "index.html")


@app.route("/predict", methods=["POST"])
def predict():

    try:
        data = request.get_json()

        product = data["product"]
        stock = float(data["stock"])
        sales = float(data["sales"])
        lead = float(data["lead"])
        capacity = float(data["capacity"])
        budget = float(data["budget"])

        if product not in products:
            return jsonify({"error": "Unknown product"}), 400

        if min(stock, sales, lead, capacity, budget) < 0 or sales == 0:
            return jsonify({"error": "Invalid input"}), 400

        # Machine learning demand prediction
        product_id = products[product]

        predictions = []

        for day in range(1, 31):
            prediction = model.predict(
                pd.DataFrame([{
                    "product_id": product_id,
                    "day": day,
                    "promotion": 0
                }])
            )[0]

            predictions.append(prediction)

        demand = sum(predictions)

        # Inventory optimization
        lead_demand = sales * lead

        required = max(0, math.ceil(demand - stock))

        available_capacity = max(0, capacity - stock)

        reorder = min(required, available_capacity)

        return jsonify({
            "product": product,
            "demand": round(demand),
            "reorder": round(reorder),
            "status": "Reorder Required"
            if stock < lead_demand else "Stock Available"
        })

    except Exception as e:
        return jsonify({"error": str(e)}), 500


if __name__ == "__main__":
    app.run(debug=True)