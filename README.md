# KrishiNirnay AI

**Evidence-grounded agricultural market intelligence, mandi net-realization comparison, leakage-free price forecasting, and farmer-first decision support for Maharashtra crop markets.**

---

## 1. Problem Statement

Agricultural producers, aggregators, and procurement agencies in India face fragmented mandi (APMC) price discovery across districts, varieties, and grades. Comparing raw modal prices without accounting for transport, APMC fees, handling charges, storage carrying costs, and statutory Minimum Support Price (MSP) frequently leads to suboptimal sell-versus-hold decisions—while ungrounded "black-box" price claims erode user trust.

## 2. Proposed Solution

**KrishiNirnay AI** connects verified Maharashtra AGMARKNET historical spot records (`2015–2025`, `1,011,493` cleaned rows), transparent cost-adjusted mandi realization math, a leakage-free Soybean XGBoost model (`models/soybean`), and a deterministic/Gemini-assisted **AI Market Advisor** inside a single Cool Slate + Emerald web workspace built for **Farmers**, **Traders**, and **Procurement Agencies**.

---

## 3. Key Features

- **Market Overview (`/`)**: Displays the latest recorded modal price, observation date, statutory MSP comparison, 7D/30D/90D/1Y price trend with dashed MSP threshold, highest recent mandi quotes, Soybean next-observation ML estimate (when applicable), and an actionable Decision Brief in **English**, **हिन्दी**, and **मराठी**.
- **Mandi Explorer (`/mandis`)**: Searchable directory across Maharashtra APMC markets with district and crop/variety filtering, interactive expense calculator (`Net Realization = Quantity × Modal Price − Transport − APMC Market Charges − Handling`), and variety-specific lot tables.
- **Price Trends (`/trends`)**: Interactive 7D, 30D, 90D, and 1Y historical modal and intraday min–max band charts, period volatility metrics, Maharashtra district benchmarks, 12-month seasonal price index (`2015–2025`), and CSV export.
- **AI Forecast (`/forecast`)**: Dedicated next-observation forecasting for **Soybean** (`134` eligible Tier-1/Tier-2 Maharashtra mandis, `144` market-variety-grade series) showing 2024–2025 out-of-sample backtest performance vs. persistence baseline, alongside explicit unavailable states for unsupported markets and crops.
- **AI Market Advisor (`/advisor`)**: Role-aware conversational decision-support workspace (`Farmer`, `Trader`, `Procurement Agency`) supporting English and Hindi (`हिन्दी`). All market figures and payout arithmetic are retrieved and computed deterministically by FastAPI before calling Google Gemini (`gemini-2.5-flash`), with deterministic evidence-grounded fallback when `GEMINI_API_KEY` is unconfigured.
- **Decision Simulator (`/simulator`)**: Interactive 3-scenario calculator comparing **1. Sell Immediately**, **2. Store & Sell Later**, and **3. Partial Sell + Store**, with duration sensitivity (`0–120` days), cash urgency modeling, financial ledger, and CSV export.
- **About Data & Trust (`/trust`)**: Full disclosure of record counts, commodity date spans, missing-arrival NULL policy, forecasting scope, CEDA/CSV ingestion status, and downloadable JSON quality audit report.

---

## 4. Target Users

1. **Farmers (Producers)** — Evaluating immediate mandi sale vs. holding in storage and comparing net take-home across nearby APMCs after transport and weighing fees.
2. **Traders / Aggregators** — Tracking cross-district spatial spreads, intraday min–max volatility, and short-horizon (`1–7` day next-observation) Soybean expectations.
3. **Procurement Agencies** — Monitoring spot prices relative to statutory MSP benchmarks (`KMS` / `RMS 2026-27 MSP`) across Vidarbha and Maharashtra districts.

---

## 5. Supported Crops

| Crop | Retained Genuine Records | Date Span | Statutory MSP (`₹/qtl`) | Analytics Support | ML Forecast Status |
| --- | ---: | --- | ---: | --- | --- |
| **Soybean** | 210,219 | `2015-01-01` → `2025-12-31` | ₹4,892 | Full Historical + Mandi + Advisor | **XGBoost Trained** (`134` Tier-1/2 mandis, `1–7d` next-obs) |
| **Wheat** | 229,862 | `2015-01-01` → `2025-12-31` | ₹2,425 | Full Historical + Mandi + Advisor | Unavailable (Historical analytics only) |
| **Cotton** | 58,391 | `2015-01-01` → `2025-12-31` | ₹7,121 | Full Historical + Mandi + Advisor | Unavailable (Historical analytics only) |
| **Maize** | 113,062 | `2015-01-01` → `2025-12-31` | ₹2,225 | Full Historical + Mandi + Advisor | Unavailable (Historical analytics only) |
| **Tur** | 178,389 | `2015-01-01` → `2025-12-31` | ₹7,550 | Full Historical + Mandi + Advisor | Unavailable (Historical analytics only) |
| **Chana** | 221,570 | `2015-01-01` → `2025-12-31` | ₹5,650 | Full Historical + Mandi + Advisor | Unavailable (Historical analytics only) |

---

## 6. Technology Stack

- **Frontend**: React `19.3.1`, TypeScript, Vite `8.4`, Tailwind CSS v4 (`@tailwindcss/vite`), Radix UI primitives, Recharts `3.11`, React Router `7.18`, Lucide React
- **Backend**: Python `3.12+` (verified locally on `3.14`), FastAPI, Uvicorn, Pydantic v2 / Pydantic Settings, SQLAlchemy `2.0`, `psycopg[binary]`
- **Data & ML**: PyArrow, Pandas, NumPy, Scikit-learn, XGBoost (`XGBRegressor`)
- **AI Advisor Integration**: `google-genai` (server-side Gemini API with deterministic grounded fallback)
- **Database**: Supabase PostgreSQL (optional production persistence for CSV/CEDA logs & supplemental records) with automatic local SQLite fallback (`backend/krishinirnay_dev.db`)

---

## 7. System Architecture

```text
┌──────────────────────────────────────────────────────────────────────────┐
│                     React + Vite Frontend (Vercel)                       │
│  Overview · Mandi Explorer · Price Trends · AI Forecast · AI Advisor ·   │
│  Decision Simulator · About Data  |  EN / हिन्दी / मराठी · Recharts      │
└────────────────────────────────────┬─────────────────────────────────────┘
                                     │ HTTPS REST (/api/v1/*)
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                   FastAPI Backend (backend/app/main.py)                  │
│  Routers: health · commodities · mandis · prices · comparisons ·         │
│           intelligence · advisor · ingestion                             │
├────────────────────────────────────┬─────────────────────────────────────┤
│   Genuine Parquet Store            │   Soybean Inference Engine          │
│   dataset/processed/               │   models/soybean/xgboost_model.json │
│   maharashtra_target_commodities   │   144 series · causal lag/rolling   │
│   (1,011,493 rows, NULL arrivals)  │   (District, Market, Variety, Grade)│
├────────────────────────────────────┴─────────────────────────────────────┤
│   SQLAlchemy ORM (Supabase PostgreSQL / SQLite) + Optional Gemini / CEDA │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 8. Dataset Source, Coverage & Limitations

- **Source**: Cleaned historical AGMARKNET Maharashtra dataset stored in [`dataset/processed/maharashtra_target_commodities.parquet`](dataset/processed/maharashtra_target_commodities.parquet) generated reproducibly via [`dataset/preprocess_market_data.py`](dataset/preprocess_market_data.py) from `11` yearly raw Parquet files (`47,626,130` raw All-India rows scanned read-only).
- **Cleaned Coverage**: `1,011,493` retained Maharashtra records (`66` corrupt extremes excluded; `2,641` anomaly rows documented in `price_anomalies.parquet`) across `32` standardized districts and `338` standardized `(District, Market)` entities from `2015-01-01` to `2025-12-31`.
- **Vidarbha Focus Districts**: Akola (`32,411`), Amravati (`54,063`), Nagpur (`51,027`), Washim (`43,098`), Yavatmal (`45,918`).
- **Key Limitations**:
  - **Historical, not live ticks**: Latest observation date in the dataset is `2025-12-31`; the UI explicitly marks rates as historical observations. Live CEDA API (`https://api.ceda.ashoka.edu.in/v1`) requires a registered `CEDA_API_TOKEN` and remains `credentials_missing` unless supplied.
  - **No arrival tonnage**: Source files lack arrival quantities; `arrival_tonnes` is strictly preserved as `NULL` and arrival-volume / supply-demand charts are omitted.
  - **Preserved reporting blackout**: The 28-day AGMARKNET reporting gap (`2025-11-05` to `2025-12-02`) is preserved uninterpolated; `148` post-Nov-2025 `' APMC'` market suffix renames are documented in [`dataset/processed/market_name_mapping.csv`](dataset/processed/market_name_mapping.csv).
  - **Demo separation**: Synthetic sample data (`backend/data/historical_market_sample.csv`) is strictly tagged `synthetic_demo`, isolated from all default genuine queries, and never used for ML training.

---

## 9. Soybean XGBoost Model Methodology, Evaluation & Limitations

- **Training Script**: [`train_soybean_model.py`](train_soybean_model.py)
- **Saved Artifacts**: [`models/soybean/xgboost_model.json`](models/soybean/xgboost_model.json), [`models/soybean/model_metrics.json`](models/soybean/model_metrics.json), [`models/soybean/training_report.md`](models/soybean/training_report.md)
- **Granularity & Target**: `(District, Market, Variety, Grade)` series without averaging varieties/grades. Predicts price change (`target_delta = future_modal_price - origin_modal_price`) for the **next available market observation within `1–7` calendar days** (reconstructed as `last_observed_modal_price + predicted_delta`). `Horizon_Days` is recorded for evaluation buckets and **never** passed as an input feature.
- **Chronological Split** (`134` Tier-1/2 markets, `144` series, `208` sparse series excluded):
  - Train (`<= 2022-12-31`): `120,965` pairs
  - Validation (`2023`): `19,996` pairs
  - Unseen Test (`2024–2025`): `19,804` pairs

| Model (Unseen Test 2024–2025) | MAE (`₹/qtl`) | RMSE (`₹/qtl`) | Guarded MAPE | R² (Level) |
| --- | ---: | ---: | ---: | ---: |
| **Last Observed Price Baseline** | ₹79.01 | ₹185.26 | 1.92% | 0.520 |
| **Rolling 7-Observation Average Baseline** | ₹86.35 | ₹160.28 | 2.09% | 0.640 |
| **Pooled XGBoost Regressor** | **₹73.89** | **₹158.43** | **1.80%** | **0.649** |

- **Forecast Limitations**:
  - Trained exclusively on Maharashtra **Soybean**; Wheat, Cotton, Maize, Tur, and Chana show historical analytics only.
  - Evaluates temporal generalization across known Tier-1/2 markets (`98/134` markets beat persistence MAE), not zero-shot unseen markets.
  - Predicts **next available observation within 1–7 calendar days** (not a guaranteed fixed 7th-day price).
  - Never guarantees profits or future price rises.

---

## 10. AI Advisor Functionality

- Implemented in [`backend/app/services/advisor.py`](backend/app/services/advisor.py) and [`src/pages/AIMarketAdvisorPage.tsx`](src/pages/AIMarketAdvisorPage.tsx).
- **Grounded Evidence Pipeline**: Computes spot price, MSP gap, 7D/30D price changes, daily return volatility, net realization after transport/handling/APMC fees, and eligible Soybean XGBoost prediction before drafting the response.
- **Decision Labels**: Uses neutral informational chips (`Sell at Spot`, `Consider Storing`, `Partial Selling`, `Wait for More Information`) — never assigning green/red directional bias to selling vs. holding.
- **Bilingual Support**: English and Hindi (`हिन्दी`) explanations, missing-input detection (`missing_inputs`), and safe fallback if `GEMINI_API_KEY` is omitted or upstream Gemini fails.

---

## 11. Project Folder Structure

```text
├── backend/
│   ├── app/
│   │   ├── routers/          # advisor, commodities, comparisons, health, ingestion, intelligence, mandis, prices
│   │   ├── services/         # advisor, agmarknet_client, analytics, ceda_client, data_quality,
│   │   │                     # forecasting, genuine_parquet, ingestion, price_intelligence, soybean_forecaster
│   │   ├── config.py         # Portable artifact path resolution & environment configuration
│   │   ├── database.py       # SQLAlchemy engine & schema initialization
│   │   ├── main.py           # FastAPI application, CORS & exception handlers
│   │   ├── models.py         # ORM models (Commodity, Mandi, MarketPrice, MarketArrival, Forecast, IngestionLog)
│   │   ├── schemas.py        # Pydantic v2 response/request contracts
│   │   └── seed.py           # Explicit demo CSV seed script
│   ├── data/                 # historical_market_sample.csv (synthetic demo only)
│   ├── sql/                  # supabase_schema.sql
│   ├── tests/                # test_api.py (16 pytest integration & parity tests)
│   ├── Dockerfile            # Production Docker build (repo root context)
│   ├── Procfile
│   └── requirements.txt
├── dataset/
│   ├── preprocess_market_data.py
│   ├── processed/            # maharashtra_target_commodities.parquet + mappings & preprocessing_report.md
│   └── reports/              # model_readiness_audit.md, KRISHINIRNAY_PRE_SUBMISSION_AUDIT.md
├── design-review/
│   ├── final/                # Desktop (1440px), Tablet (768px), Mobile (390px) screenshots
│   └── FINAL_PRE_DEPLOYMENT_REPORT.md
├── models/
│   └── soybean/              # xgboost_model.json, model_metrics.json, training_report.md, plots
├── src/
│   ├── components/           # layout (Sidebar, Header, AppLayout), shared, ui
│   ├── context/              # MarketContext.tsx, useMarket.ts
│   ├── data/                 # commodity metadata & demo fixtures
│   ├── i18n/                 # translations.ts (EN / हिन्दी / मराठी)
│   ├── lib/                  # api.ts, marketCalculations.ts, marketCalculations.test.ts, utils.ts
│   └── pages/                # OverviewPage, MandiExplorerPage, PriceTrendsPage,
│                             # AIForecastPage, AIMarketAdvisorPage, DecisionSimulatorPage, AboutDataPage
├── .dockerignore
├── .env.example
├── index.html
├── package.json
├── train_soybean_model.py
├── vercel.json
└── vite.config.ts
```

---

## 12. Local Setup & Installation (Windows PowerShell)

### Prerequisites
- **Node.js** `20+` (verified on `v24.x`)
- **Python** `3.12+` (verified locally on `3.14.0`; Docker image targets `python:3.12-slim`)

### 1. Clone & Configure Environment Templates
```powershell
git clone <your-repo-url> krishinirnay-ai
cd krishinirnay-ai
Copy-Item .env.example .env.local
Copy-Item backend\.env.example backend\.env
```
*(Both `.env.local` and `backend/.env` are optional for local development: Vite proxies `/api` to `127.0.0.1:8000` and the backend uses SQLite + Parquet by default.)*

### 2. Backend Setup (FastAPI + Genuine Parquet + Soybean XGBoost)
```powershell
python -m pip install -r backend\requirements.txt
Set-Location backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
- FastAPI interactive docs: `http://127.0.0.1:8000/docs`
- Optional synthetic demo seeding (for `synthetic_demo` UI toggle only):
  ```powershell
  Set-Location backend
  python -m app.seed
  ```

### 3. Frontend Setup (React + Vite)
In a new terminal at the repository root:
```powershell
npm install
npm run dev
```
Open `http://127.0.0.1:5173/`.

---

## 13. Environment Variables

### Public Frontend (Vercel / `.env.example`)
| Variable | Scope | Required | Description |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | Public (Browser) | Production only | Hosted FastAPI base URL without trailing slash (e.g., `https://krishinirnay-api.onrender.com`). Leave empty locally to use Vite's `/api` proxy. Never put private secrets in `VITE_*` variables. |

### Backend Server (`backend/.env.example`)
| Variable | Category | Required | Description |
| --- | --- | --- | --- |
| `CORS_ORIGINS` | Core / Security | Production | Comma-separated allowed frontend origins (e.g., `https://your-app.vercel.app`). |
| `CORS_ORIGIN_REGEX` | Core / Security | Optional | Optional regex for preview origins (e.g., `https://.*\.vercel\.app`). |
| `USE_GENUINE_PARQUET` | Core Data | Optional (`true`) | Enables loading `maharashtra_target_commodities.parquet`. |
| `GENUINE_PARQUET_PATH` | Core Data | Optional | Overrides default Parquet path (`backend/data/...` or `dataset/processed/...`). |
| `SOYBEAN_MODEL_DIR` | Core ML | Optional | Overrides default model dir (`backend/artifacts/soybean` or `models/soybean`). |
| `GEMINI_API_KEY` | Gemini AI only | Optional | Server-side Google Gemini API key. Without it, `/api/v1/advisor/recommend` falls back cleanly to the deterministic grounded engine. |
| `GEMINI_MODEL` | Gemini AI only | Optional | Default `gemini-2.5-flash`. |
| `DATABASE_URL` | Supabase only | Optional | Supabase PostgreSQL pooler/direct URI (`postgresql+psycopg://...`). Without it, backend uses local SQLite (`backend/krishinirnay_dev.db`). |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | Supabase only | Optional | Optional Supabase metadata if integrating Supabase client auth/storage later. |
| `CEDA_API_TOKEN` / `DATA_GOV_API_KEY` | External Live Sync | Optional | Registered tokens for live CEDA or data.gov.in ingestion; core historical analytics work offline without them. |

---

## 14. Key API Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/health` | Health status, DB engine, Parquet & Soybean model readiness, CEDA status |
| `GET` | `/api/v1/commodities` | List all 6 supported commodities with MSP & latest benchmark prices |
| `GET` | `/api/v1/mandis` | List APMC mandis with district/state/search filters |
| `GET` | `/api/v1/prices` | Paginated historical market prices (`NULL` arrivals preserved) |
| `GET` | `/api/v1/comparisons/commodities` | Commodity-wise latest benchmark, MSP spread, and observation counts |
| `GET` | `/api/v1/comparisons/mandis` | Cross-mandi spot price comparison for a selected commodity |
| `GET` | `/api/v1/intelligence/prices` | 7D/30D/90D/1Y historical trends, volatility metrics, district & seasonal indices |
| `GET` | `/api/v1/intelligence/forecast` | Soybean XGBoost next-obs (`1–7d`) prediction + OOS backtest (explicit unavailable state for other crops) |
| `POST` | `/api/v1/advisor/recommend` | Grounded AI Market Advisor brief (EN / HI) combining DB quotes, payout math, and forecast context |
| `GET` | `/api/v1/ingestion/quality-report` | Genuine vs. synthetic coverage, date ranges, and missing-value audit JSON |
| `POST` | `/api/v1/ingestion/csv` | Idempotent genuine AGMARKNET/CEDA CSV import with row-level validation |
| `GET` / `POST` | `/api/v1/ingestion/ceda/status`, `/ceda/sync` | CEDA API credential health & optional authenticated sync |

---

## 15. Testing Instructions

```powershell
# Backend API, genuine Parquet, XGBoost parity, advisor & error handling tests (16 tests)
Set-Location backend
python -m pytest -v

# Frontend calculation tests (Mandi net realization & Decision Simulator)
Set-Location ..
npm test

# Static lint & production Vite + TypeScript build
npm run lint
npm run build
```

---

## 16. Deployment Instructions (Vercel + Docker / Render)

### Frontend (Vercel)
`vercel.json` is already configured with `npm run build`, output directory `dist`, and React Router SPA fallback rewrites.
1. Import repository in Vercel (Root Directory `.`).
2. Add environment variable `VITE_API_BASE_URL=https://<your-backend-url>` (no trailing slash).
3. Deploy and add the resulting `https://<your-app>.vercel.app` domain to backend `CORS_ORIGINS`.

### Backend (Docker / Render)
`backend/Dockerfile` is configured for **repository root `.` as the Docker build context** (Render's default when Root Directory is blank and Dockerfile Path is `backend/Dockerfile`), accompanied by root `.dockerignore` to exclude `dataset/raw/`, `node_modules/`, and dev artifacts:

```powershell
# Local Docker build & run (repository root context)
docker build -f backend/Dockerfile -t krishinirnay-backend .
docker run -p 8000:8000 -e PORT=8000 -e CORS_ORIGINS="https://your-app.vercel.app" krishinirnay-backend
```

> **Render Free Tier Note (512 MB RAM)**: Measured Python process memory settles at **~450 MB RSS** after loading `1,011,493` Parquet rows + Soybean XGBoost artifacts, with a **~618 MB transient peak** during initial PyArrow-to-Pandas conversion. See [`design-review/FINAL_PRE_DEPLOYMENT_REPORT.md`](design-review/FINAL_PRE_DEPLOYMENT_REPORT.md) for memory measurements and Render Free tier considerations before deploying.

---

## 17. Screenshots

Verified desktop (`1440px`), tablet (`768px`), and mobile (`390px`) captures are stored under `design-review/final/`:

- Overview (`1440px` / `390px`): [`design-review/final/desktop_overview.png`](design-review/final/desktop_overview.png) · [`design-review/final/mobile_overview.png`](design-review/final/mobile_overview.png)
- Mandi Explorer & Calculator: [`design-review/final/desktop_mandis.png`](design-review/final/desktop_mandis.png) · [`design-review/final/desktop_mandis_calculator.png`](design-review/final/desktop_mandis_calculator.png)
- Price Trends: [`design-review/final/desktop_trends.png`](design-review/final/desktop_trends.png) · [`design-review/final/mobile_trends.png`](design-review/final/mobile_trends.png)
- Soybean XGBoost Forecast & Unsupported Crop State: [`design-review/final/desktop_forecast.png`](design-review/final/desktop_forecast.png) · [`design-review/final/desktop_forecast_wheat_unsupported.png`](design-review/final/desktop_forecast_wheat_unsupported.png)
- AI Market Advisor & Reply Card: [`design-review/final/desktop_advisor.png`](design-review/final/desktop_advisor.png) · [`design-review/final/desktop_advisor_reply.png`](design-review/final/desktop_advisor_reply.png)
- Decision Simulator: [`design-review/final/desktop_simulator.png`](design-review/final/desktop_simulator.png) · [`design-review/final/mobile_simulator.png`](design-review/final/mobile_simulator.png)
- About Data & Trust: [`design-review/final/desktop_trust.png`](design-review/final/desktop_trust.png)

---

## 18. Known Limitations & Future Scope

- Historical Maharashtra dataset ends at `2025-12-31`; real-time daily refreshes require configuring a live `CEDA_API_TOKEN` or `DATA_GOV_API_KEY`.
- Arrival quantities remain `NULL` across all source records.
- ML forecasting is trained and validated strictly on Soybean across 134 eligible Maharashtra markets; expanding trained models to Wheat, Cotton, Maize, Tur, and Chana is planned future work.
- Streaming/chunked Parquet aggregation or a database-backed analytical cache is recommended if deploying the backend strictly within a 512 MB RAM container limit.

---

## 19. Project Credits

- **Project**: KrishiNirnay AI (`krishinirnay-ai`, `v1.0.0`)
- **Market Data Attribution**: AGMARKNET Maharashtra historical records (`2015–2025`), processed cleanly in `dataset/processed/maharashtra_target_commodities.parquet`.
- **Workspace**: Developed in `sipna hackthon` repository. *(Individual author names are omitted here as none are recorded in repository metadata.)*
