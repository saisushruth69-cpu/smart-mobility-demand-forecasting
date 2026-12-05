# RideFlow – Capacity Allocation Upgrade (Step 1)

This update preserves the existing demand prediction model, clustering model, analytics API, dataset, and page design. It adds a live fleet-capacity planning workflow.

## What changed

- Added `POST /api/capacity-allocation` to calculate a buffered target, bicycles to deploy, surplus, remaining shortage, fleet-capacity gap, and target fleet utilization.
- Added a capacity planner to the existing Forecast page. It becomes available after a successful `/predict` request and uses that forecast automatically.
- Added input validation: available bicycles cannot exceed total fleet size; safety buffer must be between 0% and 50%.

## Run locally

From the project root, install dependencies and start FastAPI:

```bash
pip install -r requirements.txt
uvicorn backend.app:app --reload
```

Open `http://127.0.0.1:8000` for the website and `http://127.0.0.1:8000/docs` for Swagger.

## Test the capacity endpoint

Example request to `POST /api/capacity-allocation`:

```json
{
  "predicted_demand": 380,
  "total_fleet": 500,
  "available_bikes": 300,
  "safety_buffer_percent": 10
}
```

Expected calculation: target = 418 bicycles; deploy = 118; remaining shortage = 0; target utilization = 83.6%.

The endpoint uses the predicted demand passed from the current ML forecast. It does not claim station-level allocation because the supplied dataset has no station/location identifiers.
