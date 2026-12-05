from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import pandas as pd
import joblib
import os
import math

try:
    from .database import get_db_connection
except ImportError:
    from database import get_db_connection


# --------------------------------
# 1. PROJECT PATH
# --------------------------------

BASE_DIR = os.path.dirname(
    os.path.dirname(os.path.abspath(__file__))
)


# --------------------------------
# 2. FASTAPI APPLICATION
# --------------------------------

app = FastAPI(
    title="Smart Mobility Demand Forecasting API",
    description="Bicycle demand prediction and capacity allocation",
    version="1.0"
)


# --------------------------------
# 3. STATIC FILES
# --------------------------------

app.mount(
    "/static",
    StaticFiles(
        directory=os.path.join(BASE_DIR, "static")
    ),
    name="static"
)


# --------------------------------
# 4. LOAD SAVED ML MODELS
# --------------------------------

demand_data = joblib.load(
    os.path.join(BASE_DIR, "bike_demand_model.pkl")
)

cluster_data = joblib.load(
    os.path.join(BASE_DIR, "bike_clustering_model.pkl")
)


demand_model = demand_data["model"]
demand_features = demand_data["features"]

scaler = cluster_data["scaler"]
kmeans = cluster_data["kmeans"]
cluster_features = cluster_data["features"]
cluster_mapping = cluster_data["cluster_mapping"]


# --------------------------------
# 5. LOAD ORIGINAL DATASETS
# --------------------------------

hour_data = pd.read_csv(
    os.path.join(BASE_DIR, "dataset", "hour.csv")
)

day_data = pd.read_csv(
    os.path.join(BASE_DIR, "dataset", "day.csv")
)


# --------------------------------
# 6. INPUT MODEL
# --------------------------------

class PredictionInput(BaseModel):

    year: int
    season: int
    month: int
    hour: int
    holiday: int
    weekday: int
    workingday: int
    weathersit: int

    temp: float
    atemp: float
    hum: float
    windspeed: float


class CapacityAllocationInput(BaseModel):
    """Inputs for translating a demand forecast into a fleet action."""

    predicted_demand: int = Field(ge=0, description="Predicted bicycles needed for the selected period")
    total_fleet: int = Field(gt=0, description="Total bicycles owned or managed by the operator")
    available_bikes: int = Field(ge=0, description="Bicycles currently available to deploy")
    safety_buffer_percent: float = Field(default=10, ge=0, le=50, description="Extra reserve above forecast demand")


# --------------------------------
# 7. HOME PAGE
# --------------------------------

@app.get("/", response_class=HTMLResponse)
def home():

    html_path = os.path.join(
        BASE_DIR,
        "templates",
        "index.html"
    )

    with open(html_path, "r", encoding="utf-8") as file:
        return file.read()


# --------------------------------
# 8. PREDICTION API
# --------------------------------

@app.post("/predict")
def predict(data: PredictionInput):

    try:

        # --------------------------------
        # Convert year
        # --------------------------------

        if data.year == 2011:
            yr = 0

        elif data.year == 2012:
            yr = 1

        elif data.year in [0, 1]:
            yr = data.year

        else:
            raise ValueError(
                "Year must be 2011 or 2012"
            )


        # --------------------------------
        # Validate input
        # --------------------------------

        if data.season not in [1, 2, 3, 4]:
            raise ValueError(
                "Season must be between 1 and 4"
            )

        if data.month not in range(1, 13):
            raise ValueError(
                "Month must be between 1 and 12"
            )

        if data.hour not in range(0, 24):
            raise ValueError(
                "Hour must be between 0 and 23"
            )

        if data.weekday not in range(0, 7):
            raise ValueError(
                "Weekday must be between 0 and 6"
            )

        if data.weathersit not in range(1, 5):
            raise ValueError(
                "Weather situation must be between 1 and 4"
            )

        if data.holiday not in [0, 1]:
            raise ValueError(
                "Holiday must be 0 or 1"
            )

        if data.workingday not in [0, 1]:
            raise ValueError(
                "Workingday must be 0 or 1"
            )


        # --------------------------------
        # Validate weather values
        # --------------------------------

        for value in [
            data.temp,
            data.atemp,
            data.hum,
            data.windspeed
        ]:

            if not 0 <= value <= 1:

                raise ValueError(
                    "Weather values must be between 0 and 1"
                )


        # --------------------------------
        # Prepare demand model input
        # --------------------------------

        demand_input = pd.DataFrame(
            0,
            index=[0],
            columns=demand_features,
            dtype=float
        )

        demand_input["yr"] = yr
        demand_input["temp"] = data.temp
        demand_input["atemp"] = data.atemp
        demand_input["hum"] = data.hum
        demand_input["windspeed"] = data.windspeed


        # --------------------------------
        # One-hot encoding
        # --------------------------------

        def set_dummy(column, value):

            if column in demand_input.columns:

                demand_input.loc[0, column] = value


        set_dummy(
            "season_" + str(data.season),
            1
        )

        set_dummy(
            "mnth_" + str(data.month),
            1
        )

        set_dummy(
            "hr_" + str(data.hour),
            1
        )

        set_dummy(
            "holiday_" + str(data.holiday),
            1
        )

        set_dummy(
            "weekday_" + str(data.weekday),
            1
        )

        set_dummy(
            "workingday_" + str(data.workingday),
            1
        )

        set_dummy(
            "weathersit_" + str(data.weathersit),
            1
        )


        # --------------------------------
        # Predict bicycle demand
        # --------------------------------

        prediction = demand_model.predict(
            demand_input
        )[0]

        prediction = max(
            0,
            round(float(prediction))
        )


        # --------------------------------
        # Prepare clustering input
        # --------------------------------

        cluster_input = pd.DataFrame(
            [[
                data.season,
                data.hour,
                data.workingday,
                data.weathersit,
                data.temp,
                data.atemp,
                data.hum,
                data.windspeed
            ]],
            columns=cluster_features
        )


        # --------------------------------
        # Scale clustering input
        # --------------------------------

        scaled_input = scaler.transform(
            cluster_input
        )


        # --------------------------------
        # Predict demand cluster
        # --------------------------------

        cluster_number = int(
            kmeans.predict(
                scaled_input
            )[0]
        )

        demand_profile = cluster_mapping[
            cluster_number
        ]


        # --------------------------------
        # Capacity recommendation
        # --------------------------------

        if demand_profile == "High Demand":

            recommendation = (
                "Increase Bicycle Availability"
            )

        elif demand_profile == "Low Demand":

            recommendation = (
                "Reduce Bicycle Availability"
            )

        else:

            recommendation = (
                "Maintain Bicycle Availability"
            )


        # --------------------------------
        # Save prediction to MySQL
        # --------------------------------

        db = get_db_connection()
        try:
            cursor = db.cursor()
            cursor.execute(
                """
                INSERT INTO prediction_history
                (year, season, month, hour, temperature, humidity,
                 windspeed, predicted_demand, demand_profile)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    data.year, data.season, data.month, data.hour,
                    data.temp, data.hum, data.windspeed,
                    prediction, str(demand_profile)
                )
            )
            db.commit()
            prediction_record_id = cursor.lastrowid
            cursor.close()
        finally:
            db.close()

        # --------------------------------
        # Return result
        # --------------------------------

        return {
            "prediction_id": prediction_record_id,
            "predicted_demand": prediction,
            "cluster_number": cluster_number,
            "demand_profile": demand_profile,
            "recommendation": recommendation,
            "status": "Success"
        }


    except ValueError as e:

        raise HTTPException(
            status_code=400,
            detail=str(e)
        )

    except Exception as e:

        raise HTTPException(
            status_code=500,
            detail=str(e)
        )


# --------------------------------
# 9. DYNAMIC CAPACITY ALLOCATION API
# --------------------------------

@app.post("/api/capacity-allocation")
def capacity_allocation(data: CapacityAllocationInput):
    """Calculate deployable bikes, surplus, shortage and fleet utilization."""

    if data.available_bikes > data.total_fleet:
        raise HTTPException(
            status_code=400,
            detail="Available bicycles cannot exceed the total fleet size."
        )

    # Keep a configurable reserve above the model's predicted demand.
    buffered_demand = data.predicted_demand * (1 + data.safety_buffer_percent / 100)
    # Subtract a tiny tolerance so values such as 380 * 1.10 do not
    # become 419 due to floating-point representation (the target is 418).
    target_bikes = int(math.ceil(buffered_demand - 1e-9))

    deployable_bikes = data.total_fleet - data.available_bikes
    additional_needed = max(target_bikes - data.available_bikes, 0)
    bikes_to_deploy = min(additional_needed, deployable_bikes)
    surplus_bikes = max(data.available_bikes - target_bikes, 0)
    remaining_shortage = max(target_bikes - (data.available_bikes + bikes_to_deploy), 0)
    fleet_capacity_gap = max(target_bikes - data.total_fleet, 0)
    utilization = round((target_bikes / data.total_fleet) * 100, 2)

    if remaining_shortage > 0:
        recommendation = (
            f"Deploy {bikes_to_deploy} additional bicycles; "
            f"the fleet will still be short by {remaining_shortage}. "
            "Consider adding temporary capacity or managing demand."
        )
        status = "Fleet capacity insufficient"
    elif bikes_to_deploy > 0:
        recommendation = f"Deploy {bikes_to_deploy} bicycles to meet the buffered demand target."
        status = "Additional deployment required"
    elif surplus_bikes > 0:
        recommendation = f"Current availability exceeds the target by {surplus_bikes} bicycles. Hold or redistribute the surplus."
        status = "Surplus availability"
    else:
        recommendation = "Current bicycle availability meets the buffered demand target. Maintain the current allocation."
        status = "Capacity sufficient"

    # --------------------------------
    # Save capacity allocation to MySQL
    # --------------------------------

    db = get_db_connection()
    try:
        cursor = db.cursor()
        cursor.execute(
            """
            INSERT INTO capacity_allocation
            (predicted_demand, total_fleet, available_bikes,
             bikes_to_deploy, surplus, recommendation)
            VALUES (%s, %s, %s, %s, %s, %s)
            """,
            (
                data.predicted_demand, data.total_fleet,
                data.available_bikes, bikes_to_deploy,
                surplus_bikes, recommendation
            )
        )
        db.commit()
        allocation_record_id = cursor.lastrowid
        cursor.close()
    finally:
        db.close()

    return {
        "allocation_id": allocation_record_id,
        "predicted_demand": data.predicted_demand,
        "safety_buffer_percent": data.safety_buffer_percent,
        "target_bikes": target_bikes,
        "total_fleet": data.total_fleet,
        "available_bikes": data.available_bikes,
        "deployable_bikes": deployable_bikes,
        "bikes_to_deploy": bikes_to_deploy,
        "surplus_bikes": surplus_bikes,
        "remaining_shortage": remaining_shortage,
        "fleet_capacity_gap": fleet_capacity_gap,
        "fleet_utilization_percent": utilization,
        "status": status,
        "recommendation": recommendation
    }


# --------------------------------
# 10. DATABASE HISTORY API
# --------------------------------

@app.get("/api/history")
def get_history():
    """Return the latest saved predictions and capacity allocations."""

    db = get_db_connection()
    try:
        cursor = db.cursor(dictionary=True)

        cursor.execute(
            """
            SELECT id, year, season, month, hour, temperature, humidity,
                   windspeed, predicted_demand, demand_profile, created_at
            FROM prediction_history
            ORDER BY id DESC
            LIMIT 100
            """
        )
        predictions = cursor.fetchall()

        cursor.execute(
            """
            SELECT id, predicted_demand, total_fleet, available_bikes,
                   bikes_to_deploy, surplus, recommendation, created_at
            FROM capacity_allocation
            ORDER BY id DESC
            LIMIT 100
            """
        )
        allocations = cursor.fetchall()

        cursor.close()
        return {
            "prediction_history": predictions,
            "capacity_history": allocations
        }
    finally:
        db.close()


# --------------------------------
# 10. MODEL EVALUATION API
# --------------------------------

@app.get("/api/model-evaluation")
def model_evaluation():
    """Compare the saved Random Forest with an hourly-mean baseline on the later 20% of the chronologically sorted dataset."""

    try:
        evaluation_data = hour_data.copy()
        evaluation_data = evaluation_data.sort_values(
            by=["dteday", "hr"]
        ).reset_index(drop=True)

        # Recreate the exact one-hot encoded model inputs used by training.
        base_columns = [
            "yr", "temp", "atemp", "hum", "windspeed",
            "season", "mnth", "hr", "holiday", "weekday",
            "workingday", "weathersit"
        ]
        categorical_columns = [
            "season", "mnth", "hr", "holiday",
            "weekday", "workingday", "weathersit"
        ]

        model_input = pd.get_dummies(
            evaluation_data[base_columns],
            columns=categorical_columns,
            drop_first=True,
            dtype=int
        )
        model_input = model_input.reindex(
            columns=demand_features,
            fill_value=0
        )

        # Match the chronological 80/20 split used in the training notebook.
        split_index = int(len(evaluation_data) * 0.8)
        train_x = model_input.iloc[:split_index]
        test_x = model_input.iloc[split_index:]
        train_y = evaluation_data["cnt"].iloc[:split_index]
        test_y = evaluation_data["cnt"].iloc[split_index:]

        if len(test_y) == 0:
            raise ValueError("Not enough dataset rows for evaluation.")

        # Random Forest predictions on the later test records.
        rf_predictions = demand_model.predict(test_x)

        # Simple baseline: average training demand for each hour of the day.
        hourly_average = (
            pd.DataFrame({
                "hour": evaluation_data["hr"].iloc[:split_index],
                "actual": train_y
            })
            .groupby("hour")["actual"]
            .mean()
        )
        baseline_predictions = (
            evaluation_data["hr"].iloc[split_index:]
            .map(hourly_average)
            .to_numpy()
        )

        actual_values = test_y.to_numpy(dtype=float)
        rf_values = [float(value) for value in rf_predictions]
        baseline_values = [float(value) for value in baseline_predictions]

        def calculate_metrics(actual, predicted):
            errors = [
                float(a) - float(p)
                for a, p in zip(actual, predicted)
            ]
            mae = sum(abs(error) for error in errors) / len(errors)
            rmse = math.sqrt(
                sum(error ** 2 for error in errors) / len(errors)
            )
            return {
                "mae": round(mae, 2),
                "rmse": round(rmse, 2)
            }

        rf_metrics = calculate_metrics(actual_values, rf_values)
        baseline_metrics = calculate_metrics(
            actual_values,
            baseline_values
        )

        # A small sample supports an actual-vs-predicted frontend chart.
        sample_size = min(48, len(test_y))
        sample = []
        test_rows = evaluation_data.iloc[split_index:split_index + sample_size]

        for index, (_, row) in enumerate(test_rows.iterrows()):
            sample.append({
                "date": str(row["dteday"]),
                "hour": int(row["hr"]),
                "actual": round(float(actual_values[index]), 2),
                "random_forest": round(rf_values[index], 2),
                "baseline": round(baseline_values[index], 2)
            })

        return {
            "status": "Success",
            "method": "Chronological 80/20 split",
            "baseline_description": "Average historical demand for the same hour, calculated from the training portion only",
            "training_records": int(split_index),
            "testing_records": int(len(test_y)),
            "training_end_date": str(evaluation_data.iloc[split_index - 1]["dteday"]),
            "testing_start_date": str(evaluation_data.iloc[split_index]["dteday"]),
            "testing_end_date": str(evaluation_data.iloc[-1]["dteday"]),
            "random_forest": rf_metrics,
            "baseline": baseline_metrics,
            "sample": sample
        }

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=str(e)
        )


# --------------------------------
# 11. DEMAND ANALYTICS API
# --------------------------------

@app.get("/api/analytics")
def analytics():

    try:

        # 1. Hourly average demand
        hourly = (
            hour_data
            .groupby("hr")["cnt"]
            .mean()
            .round(2)
            .reset_index()
        )

        # 2. Monthly average demand
        monthly = (
            day_data
            .groupby("mnth")["cnt"]
            .mean()
            .round(2)
            .reset_index()
        )

        # 3. Weekday average demand
        weekday = (
            day_data
            .groupby("weekday")["cnt"]
            .mean()
            .round(2)
            .reset_index()
        )

        # 4. Weather-wise average demand
        weather = (
            day_data
            .groupby("weathersit")["cnt"]
            .mean()
            .round(2)
            .reset_index()
        )

        # 5. Demand profile distribution using the existing K-Means model
        clustering_data = hour_data[cluster_features].copy()
        clustering_data = clustering_data.dropna()

        scaled_data = scaler.transform(clustering_data)
        cluster_predictions = kmeans.predict(scaled_data)

        profile_names = [
            cluster_mapping[int(cluster)]
            for cluster in cluster_predictions
        ]

        profile_counts = pd.Series(profile_names).value_counts()
        total_observations = len(profile_names)

        demand_distribution = []

        for profile, count in profile_counts.items():
            demand_distribution.append({
                "profile": str(profile),
                "count": int(count),
                "percentage": round(
                    (int(count) / total_observations) * 100, 2
                ) if total_observations else 0
            })

        # 6. Return all analytics
        return {
            "hourly_demand": hourly.to_dict(orient="records"),
            "monthly_demand": monthly.to_dict(orient="records"),
            "weekday_demand": weekday.to_dict(orient="records"),
            "weather_demand": weather.to_dict(orient="records"),
            "demand_profile_distribution": demand_distribution
        }

    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=str(e)
        )
