FROM python:3.12-slim

WORKDIR /app

# libgomp1 is required by XGBoost (OpenMP) on Debian/Linux slim images
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

# Build context is expected to be the repository root (Render default when Dockerfile Path = backend/Dockerfile)
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/app ./app
COPY backend/data/historical_market_sample.csv ./data/historical_market_sample.csv
COPY backend/data/maharashtra_runtime_2022_2025.parquet ./data/maharashtra_runtime_2022_2025.parquet
COPY backend/artifacts/soybean/runtime_metadata.json ./artifacts/soybean/runtime_metadata.json
COPY models/soybean/xgboost_model.json ./artifacts/soybean/xgboost_model.json
COPY models/soybean/model_metrics.json ./artifacts/soybean/model_metrics.json

ENV PYTHONUNBUFFERED=1 \
    OMP_NUM_THREADS=1 \
    MALLOC_ARENA_MAX=2
EXPOSE 8000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
