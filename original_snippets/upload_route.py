@app.route("/upload", methods=["POST"])
def upload_sales():

    if "file" not in request.files:
        return jsonify({"error": "No file selected"}), 400

    df, error = process_sales_file(request.files["file"])

    if error:
        return jsonify({"error": error}), 400

    return jsonify({
        "message": "Dataset uploaded successfully",
        "total_records": len(df),
        "products": df["product"].nunique()
    })
