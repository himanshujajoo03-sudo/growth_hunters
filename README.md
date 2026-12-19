# KrishiNirnay AI

**Evidence-grounded agricultural market intelligence, mandi net-realization comparison, leakage-free price forecasting, and Gemini-powered selling decision support for Maharashtra crop markets.**

[![Frontend](https://img.shields.io/badge/Frontend-React%2019%20%2B%20Vite%20%2B%20TypeScript-047857)](https://growthhunters-ten.vercel.app/)
[![Backend](https://img.shields.io/badge/Backend-FastAPI%20%2B%20Python-0f766e)](https://growth-hunters.onrender.com/docs)
[![ML](https://img.shields.io/badge/ML-XGBoost%20(Soybean)-2563eb)](#g-ai-integration)
[![AI](https://img.shields.io/badge/AI-Google%20Gemini%20API-d97706)](#g-ai-integration)
[![Data](https://img.shields.io/badge/Data-1.01M%20AGMARKNET%20Rows-334155)](#j-data-sources-and-methodology)

**KrishiNirnay AI** turns `1,011,493` cleaned historical Maharashtra AGMARKNET mandi records (`2015–2025`), cost-adjusted APMC net-realization math, a chronologically validated Soybean XGBoost model, and live Google Gemini structured reasoning into clear sell, store, or partial-sell decision briefs for farmers, traders, and procurement agencies—especially across Vidarbha.

- **Live Frontend (Vercel):** https://growthhunters-ten.vercel.app/
- **Hosted Backend API (Render):** https://growth-hunters.onrender.com/ (Swagger docs at `/docs`)
- **GitHub Repository:** https://github.com/himanshujajoo03-sudo/growth_hunters
- **Team:** Growth Hunters

---

## Table of Contents

- [Problem Statement](#b-problem-statement)
- [Proposed Solution](#c-proposed-solution)
- [Target Users](#d-target-users)
- [Signature Feature: Evidence-Grounded Smart Selling Decision Engine](#e-signature-feature-evidence-grounded-smart-selling-decision-engine)
- [Key Features](#f-key-features)
- [AI Integration](#g-ai-integration)
- [Vibe-Coding Qualifier Evidence](#h-vibe-coding-qualifier-evidence)
- [Vibe Log](#i-vibe-log)
- [Data Sources and Methodology](#j-data-sources-and-methodology)
- [Technology Stack](#k-technology-stack)
- [System Architecture](#l-system-architecture)
- [Running Locally](#m-running-locally)
- [Deployment](#n-deployment)
- [Security and Limitations](#o-security-and-limitations)
- [Screenshots](#screenshots)
- [Team](#p-team)

---

## B. Problem Statement

In Indian agricultural markets, choosing **where** and **when** to sell harvested produce is difficult because spot prices vary significantly across districts, APMC mandis, crop varieties, and grades. A higher headline modal price in a distant mandi often disappears once transport freight, APMC market charges, weighing/handling fees, and storage carrying costs are deducted. Meanwhile, farmers and aggregators rarely have access to verified multi-year price benchmarks, Minimum Support Price (MSP) spreads, or honest uncertainty-aware market guidance—and generic AI chatbots frequently hallucinate prices when ungrounded.

---

## C. Proposed Solution

**KrishiNirnay AI** bridges raw mandi data and practical financial decisions in a single Cool Slate + Emerald web platform:

1. **Grounds every screen in verified historical data** (`1,011,493` cleaned Maharashtra records across `Soybean`, `Wheat`, `Cotton`, `Maize`, `Tur`, and `Chana` from `2015-01-01` to `2025-12-31`).
2. **Computes net realization transparently** after user-entered transport, APMC fees, handling, and storage costs.
3. **Provides honest, leakage-free ML forecasting** strictly where validated (`Soybean` next-observation `1–7` calendar day prediction across `134` Tier-1/Tier-2 mandis), while displaying explicit unavailable states for crops without trained models.
4. **Synthesizes actionable selling briefs via Google Gemini** constrained to server-computed JSON evidence, backed by a deterministic evidence-grounded fallback engine so the workflow never breaks or invents numbers.

---

## D. Target Users

| User Group | Primary Decision Need | How KrishiNirnay AI Helps |
| --- | --- | --- |
| **Farmers (Producers)** | Should I sell immediately at my local mandi, haul to a neighboring APMC, or store? | Compares net take-home pay (`Quantity × Modal Price − Transport − APMC Charges − Handling`), shows MSP gaps, simulates immediate vs. stored sales, and explains market signals in simple **English** and **Hindi** (with **Marathi** UI labels on Overview). |
| **Agricultural Traders** | Which Vidarbha/Maharashtra markets show spatial spreads or short-term price pressure? | Filters historical prices by district, mandi, variety, and grade; tracks 7D/30D/90D/1Y return volatility and `1–7` day Soybean next-observation directional estimates. |
| **Procurement Agencies** | Where are spot prices trading below or near statutory MSP? | Benchmarks modal prices against MSP across Maharashtra and Vidarbha districts (`Akola`, `Amravati`, `Nagpur`, `Washim`, `Yavatmal`) with role-tailored advisor briefs. |

---

## E. Signature Feature: Evidence-Grounded Smart Selling Decision Engine

### What It Does
Located in `/advisor` (`POST /api/v1/advisor/recommend`), the **Evidence-Grounded Smart Selling Decision Engine** converts a user's crop, preferred mandi, quantity (`qtl`), selling urgency, storage availability, duration, and transport/storage costs into a structured, role-specific market recommendation (`Sell at Spot`, `Consider Storing`, `Partial Selling`, or `Wait for More Information`).

### Who Benefits
Farmers deciding whether storage pays off after carrying costs, traders evaluating short-term spot vs. hold spreads, and procurement teams monitoring below-MSP zones.

### Why It Is Different from Generic AI Chatbots
Generic LLMs guess commodity prices from stale pretraining weights or invent mandi statistics. KrishiNirnay AI **never lets the LLM calculate prices or look up unverified facts**:

1. **Deterministic Evidence Retrieval (`backend/app/services/advisor.py`)**: FastAPI first queries verified Parquet/database records for the exact crop and mandi, returning latest modal/min/max prices, exact observation date, MSP spread, 7D/30D changes, daily volatility, cross-mandi comparisons, and (for eligible Maharashtra Soybean series) the XGBoost next-observation forecast.
2. **Precomputed Financial Arithmetic**: FastAPI computes spot gross value, net spot value after transport, estimated storage cost over the chosen horizon, and rule-based decision context into a strict `context_packet`.
3. **Structured Gemini Synthesis (`_GeminiNarrativePayload`)**: Only this verified `VERIFIED_INPUT_JSON` packet is sent to Google Gemini with strict JSON-schema enforcement (`temperature=0.1`) prohibiting fabricated numbers or profit guarantees.
4. **Deterministic Grounded Fallback**: If `GEMINI_API_KEY` is unconfigured, the dataset lacks sufficient records for the requested selection, or the upstream LLM call fails/times out, the backend activates `_deterministic_narrative` / `_build_insufficient_response` and explicitly labels `generation_mode` (`gemini_api` vs. `deterministic_grounded_fallback`) and `data_sufficiency`.

---

## F. Key Features

All routes in [`src/App.tsx`](src/App.tsx) are lazy-loaded and connected to FastAPI endpoints:

| Feature / Route | Implemented Capabilities |
| --- | --- |
| **Market Overview (`/`)** | Crop & state filters, latest recorded modal price with observation date, statutory MSP comparison, 7D/30D/90D/1Y modal trend chart with MSP line, top recent mandis, Soybean next-observation ML preview (when applicable), Decision Brief, and **English / हिन्दी / मराठी** language support. |
| **Mandi Explorer (`/mandis`)** | Searchable Maharashtra APMC table with district, crop, variety, and grade context plus interactive net-realization calculator (`Quantity × Modal Price − Transport − APMC Market Charges − Handling`). |
| **Price Trends (`/trends`)** | Interactive 7D, 30D, 90D, and 1Y modal and intraday min–max price range charts, period volatility metrics, district comparisons, 12-month seasonal price index (`2015–2025`), and CSV export. |
| **AI Forecast (`/forecast`)** | Dedicated Soybean XGBoost forecasting (`134` eligible Tier-1/Tier-2 Maharashtra mandis, `144` series) displaying last observed price, predicted next-observation (`1–7` calendar days) change, 2024–2025 backtest metrics vs. baselines, and explicit unavailable states for Wheat, Cotton, Maize, Tur, and Chana. |
| **AI Market Advisor (`/advisor`)** | Role-aware (`Farmer`, `Trader`, `Procurement Agency`) decision workspace in **English** and **Hindi (`हिन्दी`)** with quick sample prompts, structured situation/trend/reasons/risks/assumptions cards, verified market data badges, and Gemini/fallback attribution. |
| **Decision Simulator (`/simulator`)** | Side-by-side 3-scenario financial comparison (**Sell Immediately**, **Store & Sell Later**, **Partial Sell + Store**) with `0–120` day duration sensitivity, cash urgency settings, itemised ledger, and CSV export. |
| **About Data & Trust (`/trust`)** | Transparent disclosure of record counts, crop date spans, missing-arrival `NULL` handling, Nov 2025 reporting gap, CEDA/CSV ingestion status, and downloadable JSON quality audit report. |

---

## G. AI Integration

KrishiNirnay AI integrates two complementary, clearly separated intelligence layers:

### 1. XGBoost Price Forecasting (Soybean Only)
- **Model Artifact:** [`models/soybean/xgboost_model.json`](models/soybean/xgboost_model.json) trained via [`train_soybean_model.py`](train_soybean_model.py) and loaded at runtime in [`backend/app/services/soybean_forecaster.py`](backend/app/services/soybean_forecaster.py).
- **Target & Framing:** Predicts the price change (`predicted_delta`) for the **next available market observation within `1–7` calendar days** (not a guaranteed fixed 7th-day price), using strict causal lags, rolling means/std, seasonal features, and `(District, Market, Variety, Grade)` granularity.
- **Honest Scope:** Forecasting is served only for eligible Maharashtra Soybean series; the other five crops provide historical analytics and explicitly report forecast unavailability.

### 2. Google Gemini Live API Integration (AI Market Advisor)
- **SDK & Config:** Uses `google-genai==3.6.1` server-side in [`backend/app/services/advisor.py`](backend/app/services/advisor.py) with `GEMINI_API_KEY` and `GEMINI_MODEL` read from environment variables via [`backend/app/config.py`](backend/app/config.py).
- **Configured Model:** **`gemini-3.5-flash-lite`** via `GEMINI_MODEL` (overriding the legacy `gemini-2.5-flash` code default in `config.py`, which Google deprecated for new keys with `404 NOT_FOUND`). Verified live via `POST /api/v1/advisor/recommend` returning `200 OK` with `"generation_mode": "gemini_api"`, `"gemini_used": true`, and `"gemini_model": "gemini-3.5-flash-lite"`.
- **Structured Output & Guardrails:** Enforces `response_mime_type='application/json'` and `response_schema=_GeminiNarrativePayload` (`temperature=0.1`, `HttpOptions(timeout=20000)`), ensuring outputs stay grounded in backend-supplied data and automatically fall back to `deterministic_grounded_fallback` if Gemini is unavailable.

### Clear Distinction of Outputs
Every response and UI card separates:
- **Historical Observations:** Actual recorded AGMARKNET modal/min/max prices and their exact `observation_date`.
- **Model Predictions:** Soybean XGBoost `predicted_modal_price`, `predicted_delta`, and `model_mae` (`₹73.89/qtl` test MAE).
- **AI-Generated Explanations:** Gemini-structured narrative synthesizing the verified data packet without inventing prices.

---

## H. Vibe-Coding Qualifier Evidence

| Qualifier Criterion | Project Implementation & Verification Evidence |
| --- | --- |
| **1. Problem Statement Selection** | Addresses post-harvest selling, mandi selection, and price-uncertainty decisions for Indian farmers, traders, and procurement agencies in Maharashtra/Vidarbha. |
| **2. AI-Assisted Interface Development** | Multi-route React 19 + TypeScript + Tailwind v4 SaaS UI (`7` routes, responsive desktop/tablet/mobile layouts, Cool Slate + Emerald design system, Recharts visualizations). |
| **3. Working AI Action Trigger** | Clicking **"Generate Grounded Recommendation"** (or any quick example prompt) in `/advisor` triggers `POST /api/v1/advisor/recommend` with live form parameters. |
| **4. Level 1 Interactive AI Workflow** | Users adjust Role, Commodity, Preferred Mandi, Quantity, Selling Urgency, Storage Availability, Duration, Transport/Storage Costs, and Language (`en`/`hi`) to receive dynamic net-realization math + structured decision cards. |
| **5. Level 2 Live API Integration** | Real server-side `google-genai==3.6.1` `client.models.generate_content(...)` call to `gemini-3.5-flash-lite` using `response_schema=_GeminiNarrativePayload`; live call verified (`generation_mode: "gemini_api"`, `gemini_used: true`) alongside genuine Parquet + XGBoost inference. |
| **6. Live Deployment** | Frontend hosted on **Vercel** (https://growthhunters-ten.vercel.app/) and FastAPI Docker backend hosted on **Render** (https://growth-hunters.onrender.com/). |
| **7. Public GitHub Repository** | Full source code, preprocessing script, ML training script, tests, and deployment configs published at https://github.com/himanshujajoo03-sudo/growth_hunters. |
| **8. Vibe Log** | Documented transparently below, separating AI-assisted acceleration from human engineering decisions, debugging, and validation. |

---

## I. Vibe Log

### AI Tools Used
- **Antigravity:** Interactive full-stack scaffolding, backend/frontend wiring, Parquet memory profiling, Docker debugging, UI consistency passes, and production bug diagnosis.
- **ChatGPT:** Brainstorming agricultural market workflows, validating problem framing, and reviewing UI/UX layout structure.
- **Google AI Studio / Gemini (`gemini-3.5-flash-lite`):** API key provisioning and powering the live evidence-grounded AI Market Advisor endpoint.

### Development Journey
1. **Frontend & Backend Foundation:** Built the initial 5-page React + Vite + Recharts UI and FastAPI + SQLAlchemy + Pydantic v2 backend, keeping initial sample data strictly separated under `synthetic_demo`.
2. **Dataset Inspection & Preprocessing (`47.6M` → `1.01M` rows):** Explored `11` yearly raw AGMARKNET Parquet files in memory-safe batches, built [`dataset/preprocess_market_data.py`](dataset/preprocess_market_data.py) to standardize crop/district names (`Soyabean → Soybean`, `Amarawati → Amravati`, `Vashim → Washim`), mapped post-Nov-2025 `' APMC'` market suffixes, documented corrupt price anomalies separately, and preserved the Nov 2025 reporting gap and missing arrival quantities as `NULL`.
3. **Model Readiness Audit & Soybean XGBoost Training:** Audited per-market history to reject naive daily-interpolation assumptions, grouped strictly by `(District, Market, Variety, Grade)`, trained a pooled `XGBRegressor` in [`train_soybean_model.py`](train_soybean_model.py) predicting `target_delta` on causal lags/rolling features with chronological `<=2022 / 2023 / 2024–2025` splits, and verified it beats persistence and rolling-7 baselines.
4. **Controlled UI/UX Recovery:** Audited early cluttered dashboards, then executed a controlled redesign starting from `OverviewPage` to establish the unified Cool Slate (`#F8FAFC`) + Emerald (`#047857`) hierarchy, farmer-friendly labels, and neutral decision chips across desktop (`1440px`), tablet (`768px`), and mobile (`390px`).
5. **512 MB Docker Memory Optimization:** Initial container footprints spiked past `617 MB` peak RAM during full-table PyArrow-to-Pandas loads. Refactored [`genuine_parquet.py`](backend/app/services/genuine_parquet.py) to stream batches with `memory_map=True`, replaced runtime `scikit-learn` imports with NumPy metrics (`Booster` inference with `0.0` numerical diff), and verified a `512 MB` swapless Linux Docker run holding **`301.9 MiB` resident RSS** (`368.4 MiB` peak process HWM, `OOMKilled=false`).
6. **Production & Live Gemini Debugging:**
   - **Vercel White Screen (`dae4d09`):** Diagnosed a minified `TypeError: le.find is not a function` caused by missing runtime guards when Vercel received unexpected non-JSON HTML or non-array API payloads; added `src/lib/responseGuards.ts` and route validation.
   - **Gemini Model Deprecation & Config Reload:** Diagnosed `google.genai.errors.ClientError` (`404 NOT_FOUND` on `gemini-2.5-flash` for new keys), switched `GEMINI_MODEL` to `gemini-3.5-flash-lite`, caught stale cached `Settings()` in an un-reloaded Uvicorn process, restarted cleanly, and verified live `200 OK` structured Gemini JSON output.

### Human Engineering Contribution
AI tools accelerated boilerplate and exploration, while human review and decisions drove correctness at every stage:
- Defining agricultural domain constraints (cost-adjusted net realization, MSP benchmarks, separating incompatible crop varieties/grades, never faking arrival volumes).
- Enforcing strict leakage-free ML validation (rejecting random splits, excluding `Horizon_Days` from features, keeping unsupported crops explicitly unforecasted).
- Reviewing diffs, running 16 backend `pytest` tests + frontend unit/build checks, diagnosing deployment issues on Render/Vercel, and verifying genuine vs. synthetic data boundaries.

---

## J. Data Sources and Methodology

- **Source File:** [`dataset/processed/maharashtra_target_commodities.parquet`](dataset/processed/maharashtra_target_commodities.parquet) built reproducibly by [`dataset/preprocess_market_data.py`](dataset/preprocess_market_data.py) from `11` yearly AGMARKNET-derived Parquet files (`47,626,130` raw All-India rows scanned).
- **Retained Coverage:** **`1,011,493` cleaned Maharashtra rows** (`2015-01-01` → `2025-12-31`, actual observations end `2025-12-31`) across `32` standardized districts and `338` standardized `(District, Market)` entities (`66` corrupt extremes excluded; `2,641` anomaly rows flagged in `price_anomalies.parquet`).
- **Vidarbha Focus Districts:** Akola (`32,411`), Amravati (`54,063`), Nagpur (`51,027`), Washim (`43,098`), Yavatmal (`45,918`).

| Crop | Retained Records | Date Span | Statutory MSP (`₹/qtl`) | ML Forecast Status |
| --- | ---: | --- | ---: | --- |
| **Soybean** | 210,219 | `2015-01-01` → `2025-12-31` | ₹4,892 | **XGBoost Trained** (`134` Tier-1/2 mandis, `1–7d` next-obs) |
| **Wheat** | 229,862 | `2015-01-01` → `2025-12-31` | ₹2,425 | Unavailable (Historical analytics only) |
| **Cotton** | 58,391 | `2015-01-01` → `2025-12-31` | ₹7,121 | Unavailable (Historical analytics only) |
| **Maize** | 113,062 | `2015-01-01` → `2025-12-31` | ₹2,225 | Unavailable (Historical analytics only) |
| **Tur** | 178,389 | `2015-01-01` → `2025-12-31` | ₹7,550 | Unavailable (Historical analytics only) |
| **Chana** | 221,570 | `2015-01-01` → `2025-12-31` | ₹5,650 | Unavailable (Historical analytics only) |

### Soybean XGBoost Evaluation (`models/soybean/model_metrics.json`)
- **Series Scope:** `134` Tier-1/Tier-2 mandis, `144` `(District, Market, Variety, Grade)` series (`208` sparse series excluded).
- **Chronological Split:** Train `<= 2022-12-31` (`120,965` pairs) → Validation `2023` (`19,996` pairs) → Unseen Test `2024–2025` (`19,804` pairs).
- **Forecast Target:** Next available market observation within `1–7` calendar days (not a fixed 7-day calendar forecast).

| Model (`2024–2025` Unseen Test, `n = 19,804`) | MAE (`₹/qtl`) | RMSE (`₹/qtl`) | Guarded MAPE | R² (Level) |
| --- | ---: | ---: | ---: | ---: |
| **Last-Observation Persistence Baseline** | ₹79.01 | ₹185.26 | 1.92% | 0.520 |
| **Rolling 7-Observation Average Baseline** | ₹86.35 | ₹160.28 | 2.09% | 0.640 |
| **Pooled XGBoost Regressor** | **₹73.89** | **₹158.43** | **1.80%** | **0.649** |

XGBoost outperformed the last-observation persistence baseline by **6.48% MAE** (`₹73.89` vs. `₹79.01`) and **14.48% RMSE** (`₹158.43` vs. `₹185.26`), beating persistence MAE across `98 / 134` markets.

---

## K. Technology Stack

| Layer | Technologies Used |
| --- | --- |
| **Frontend** | React `19.3.1`, TypeScript `~7.0`, Vite `8.4`, Tailwind CSS v4 (`@tailwindcss/vite`), Radix UI (`select`, `slider`, `tabs`, `slot`), Recharts `3.11`, React Router `7.18`, Lucide React |
| **Backend API** | Python `3.12+`, FastAPI, Uvicorn, Pydantic v2 & `pydantic-settings`, SQLAlchemy `2.0`, `httpx` |
| **Data & ML Runtime** | PyArrow (streaming `memory_map=True`), Pandas, NumPy, XGBoost (`xgb.Booster`) |
| **AI Integration** | Google GenAI SDK (`google-genai==3.6.1`, configured with `gemini-3.5-flash-lite`) + deterministic grounded fallback |
| **Storage** | Cleaned Parquet dataset (`maharashtra_target_commodities.parquet`), SQLite local dev DB / optional Supabase PostgreSQL (`psycopg[binary]`) |
| **Testing & Tooling** | `pytest`, Node `--test`, `oxlint`, Docker |
| **Deployment** | Vercel (Frontend SPA) & Render (Docker Web Service) |

---

## L. System Architecture

```mermaid
flowchart LR
    U["User: Farmer / Trader / Procurement Agency"] --> FE["React + Vite Frontend on Vercel"]
    FE -->|"HTTPS REST /api/v1/*"| API["FastAPI Backend on Render Docker"]

    subgraph Engine["Backend Services"]
        API --> PQ["Genuine Parquet Store: 1,011,493 Rows"]
        API --> XGB["Soybean XGBoost Engine: 144 Series"]
        API --> CALC["Deterministic Financial & Trend Precomputation"]
        CALC --> PKT["Verified Input JSON Packet"]
        PQ --> PKT
        XGB --> PKT
    end

    PKT -->|"If GEMINI_API_KEY configured"| GEM["Google Gemini API: gemini-3.5-flash-lite"]
    PKT -->|"If key missing or API fails"| FB["Deterministic Grounded Fallback"]
    GEM -->|"Structured JSON Schema"| RESP["AdvisorResponseOut: Decision, Evidence & Risks"]
    FB --> RESP
    RESP --> FE
```

---

## M. Running Locally

### Prerequisites
- **Node.js** `20+`
- **Python** `3.12+`

### 1. Clone & Create Environment Files from Examples
```powershell
git clone https://github.com/himanshujajoo03-sudo/growth_hunters.git
cd growth_hunters
Copy-Item .env.example .env.local
Copy-Item backend\.env.example backend\.env
```
- For **local Vite dev**, leave `VITE_API_BASE_URL` unset/empty in `.env.local` so [`vite.config.ts`](vite.config.ts) proxies `/api` cleanly to `http://127.0.0.1:8000`.
- In `backend\.env`, optionally add your own `GEMINI_API_KEY=...` and set `GEMINI_MODEL=gemini-3.5-flash-lite` (no spaces around `=`). Without `GEMINI_API_KEY`, the Advisor runs cleanly in deterministic grounded fallback mode. Never commit `.env` or `.env.local`.

### 2. Start Backend (`FastAPI`)
```powershell
python -m pip install -r backend\requirements.txt
Set-Location backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
- Interactive API docs: `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/api/v1/health`

### 3. Start Frontend (`React + Vite`)
In a second terminal from the repository root:
```powershell
npm install
npm run dev
```
- Open `http://127.0.0.1:5173/`

### 4. Verification Commands
```powershell
# Backend tests (16 integration & parity tests)
Set-Location backend
python -m pytest -v

# Frontend calculation & response-guard tests, lint, and production build
Set-Location ..
npm test
npm run lint
npm run build
```

---

## N. Deployment

- **Frontend (Vercel):** Configured via [`vercel.json`](vercel.json) (`npm run build`, output directory `dist`, SPA rewrites to `index.html`). Set `VITE_API_BASE_URL=https://growth-hunters.onrender.com` in Vercel Environment Variables.
- **Backend (Render Docker Web Service):** Built from repository root `.` using [`backend/Dockerfile`](backend/Dockerfile) and root [`.dockerignore`](.dockerignore), packaging FastAPI, `maharashtra_target_commodities.parquet`, and `models/soybean/` artifacts. Tested under a swapless `512 MB` Linux Docker constraint (`VmRSS` `301.9 MiB`, `VmHWM` peak `368.4 MiB`, `OOMKilled=false`).

### Deployment Environment Variables Checklist
| Variable | Service | Required | Purpose |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | Vercel (Public) | Production | Hosted Render backend URL without trailing slash. |
| `CORS_ORIGINS` | Render (Backend) | Production | Allowed Vercel origin (`https://growthhunters-ten.vercel.app`). |
| `GEMINI_API_KEY` | Render (Secret) | For Live AI | Server-side Google Gemini API key (never exposed to frontend). |
| `GEMINI_MODEL` | Render (Backend) | Recommended | Set to `gemini-3.5-flash-lite` (overrides legacy `gemini-2.5-flash` code default). |
| `USE_GENUINE_PARQUET` | Render (Backend) | Optional (`true`) | Enables genuine Maharashtra Parquet loading. |
| `DATABASE_URL` | Render (Secret) | Optional | Supabase PostgreSQL URI; defaults to local SQLite when omitted. |
| `CEDA_API_TOKEN` / `DATA_GOV_API_KEY` | Render (Secret) | Optional | Optional external live sync credentials. |

---

## O. Security and Limitations

- **Server-Side Secrets Only:** `GEMINI_API_KEY`, `DATABASE_URL`, `CEDA_API_TOKEN`, and `DATA_GOV_API_KEY` are read solely by FastAPI and never sent to Vite/browser bundles; `.env` files are gitignored.
- **Historical, Not Live Spot Quotes:** Dataset coverage ends on `2025-12-31`. Live daily updates require external API tokens (`CEDA_API_TOKEN` / `DATA_GOV_API_KEY`).
- **No Arrival Volume Data:** The AGMARKNET-derived source dataset has **no arrival quantity/volume column**. Missing arrivals remain `NULL`—never converted to zero—and supply/arrival charts are intentionally absent.
- **Soybean-Only Forecasting:** Only Maharashtra **Soybean** (`134` Tier-1/2 markets) has a trained XGBoost model. Forecasts cover the next available observation (`1–7` calendar days) and never guarantee profits.
- **Preserved Reporting Blackout:** The Nov 2025 (`2025-11-05` to `2025-12-02`) 28-day reporting gap is preserved without synthetic interpolation.

---

## Screenshots

Verified desktop (`1440px`), tablet (`768px`), and mobile (`390px`) captures exist under [`design-review/final/`](design-review/final/):

- Overview (`1440px` / `390px`): [`desktop_overview.png`](design-review/final/desktop_overview.png) · [`mobile_overview.png`](design-review/final/mobile_overview.png)
- Mandi Explorer & Calculator: [`desktop_mandis.png`](design-review/final/desktop_mandis.png) · [`desktop_mandis_calculator.png`](design-review/final/desktop_mandis_calculator.png)
- Price Trends: [`desktop_trends.png`](design-review/final/desktop_trends.png) · [`mobile_trends.png`](design-review/final/mobile_trends.png)
- AI Forecast & Unsupported Crop State: [`desktop_forecast.png`](design-review/final/desktop_forecast.png) · [`desktop_forecast_wheat_unsupported.png`](design-review/final/desktop_forecast_wheat_unsupported.png)
- AI Market Advisor: [`desktop_advisor.png`](design-review/final/desktop_advisor.png) · [`desktop_advisor_reply.png`](design-review/final/desktop_advisor_reply.png)
- Decision Simulator: [`desktop_simulator.png`](design-review/final/desktop_simulator.png) · [`mobile_simulator.png`](design-review/final/mobile_simulator.png)
- About Data & Trust: [`desktop_trust.png`](design-review/final/desktop_trust.png)

---

## P. Team

**Team Name:** Growth Hunters

| Member | Role | Focus Area | Profile / Contact |
| --- | --- | --- | --- |
| `[Team Member 1 Name]` | `[Role Placeholder]` | `[e.g., Full-Stack & Architecture]` | `[GitHub / LinkedIn URL]` |
| `[Team Member 2 Name]` | `[Role Placeholder]` | `[e.g., Data Engineering & ML]` | `[GitHub / LinkedIn URL]` |
| `[Team Member 3 Name]` | `[Role Placeholder]` | `[e.g., UI/UX & QA Verification]` | `[GitHub / LinkedIn URL]` |

*(Placeholder rows are left for team details not recorded in repository metadata; replace with verified member names and links before final portal submission.)*
