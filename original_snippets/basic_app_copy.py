from flask import Flask, request, jsonify, send_from_directory

app = Flask(__name__)

@app.route("/")
def home():
    return send_from_directory(".", "index.html")

@app.route("/predict", methods=["POST"])
def predict():

    data = request.json

    stock = float(data["stock"])
    sales = float(data["sales"])
    lead = float(data["lead"])
    capacity = float(data["capacity"])

    demand = sales * 30

    required = max(0, sales * lead - stock)

    reorder = min(required, max(0, capacity - stock))

    return jsonify({
        "demand": round(demand),
        "reorder": round(reorder),
        "status": "Reorder Required" if stock < sales * lead else "Stock Available"
    })

if __name__ == "__main__":
    app.run(debug=True)