# Predictive Inventory Intelligence

A Flask-based inventory forecasting and reorder optimization dashboard powered by a Random Forest demand model.

## Project Structure

- `app.py` — Flask server and API endpoints (auto-trains the model on first launch if missing).
- `train_model.py` — Generates synthetic historical sales data, trains the `RandomForestRegressor` model (`inventory_model.pkl`), and saves `sales_data.csv` and `sample_sales_history.csv`.
- `data_utils.py` — Validates uploaded sales CSV files (`date`, `product`, `sales`) and computes monthly seasonality classifications.
- `index.html` — Web dashboard UI served at `/`.
- `requirements.txt` — Python dependencies.
- `original_snippets/`, `smartstock-ai/`, `smartstock-app/` — Additional project subdirectories.

## Setup & Usage

1. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```
2. (Optional) Train the model and generate sample CSVs manually:
   ```bash
   python train_model.py
   ```
3. Start the server:
   ```bash
   python app.py
   ```
4. Open `http://127.0.0.1:5000` in your browser.

## API Endpoints

- `GET /` — Serves the dashboard (`index.html`).
- `GET /sample-csv` — Downloads `sample_sales_history.csv`.
- `GET /overview` — Returns KPI metrics and product inventory overview rows.
- `POST /predict` — Predicts 30-day demand and computes a reorder quantity constrained by demand, storage capacity, and budget.
- `POST /upload` — Uploads and validates a historical sales CSV (`date`, `product`, `sales`).
- `GET /seasonality` — Returns monthly demand classifications (`High Demand`, `Normal Demand`, `Low Demand`) for the uploaded dataset.
