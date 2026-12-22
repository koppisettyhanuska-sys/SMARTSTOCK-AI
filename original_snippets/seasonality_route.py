
@app.route("/seasonality", methods=["GET"])
def seasonality():

    try:
        df = pd.read_csv("uploads/sales_history.csv")

        results = analyze_seasonality(df)

        return jsonify({
            "seasonality": results
        })

    except FileNotFoundError:
        return jsonify({
            "error": "Upload historical sales data first"
        }), 400

    except Exception as e:
        return jsonify({
            "error": str(e)
        }), 500