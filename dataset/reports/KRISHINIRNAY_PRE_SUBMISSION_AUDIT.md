# KRISHINIRNAY AI — COMPLETE PRE-SUBMISSION AUDIT

**Audit Date:** 2026-12-18  
**Audit Scope:** Strict read-only end-to-end engineering, ML, data, security, UX, and hackathon-claims audit (`D:\sipna hackthon`). Zero application files, datasets, or trained models were modified.  
**Report Location Note:** No top-level `D:\sipna hackthon\reports\` directory exists; saved inside the existing project reports directory `D:\sipna hackthon\dataset\reports\` without creating unnecessary directories.

---

## 1. Executive Verdict

**BASELINE PRE-REMEDIATION VERDICT (`2026-12-18` pre-fix): `NOT READY`**  
**POST-P0-REMEDIATION VERDICT: `NOT READY FOR DEPLOYMENT` (Cloud container/hosted deployment pending artifact bundling & live cloud verification; Local end-to-end Genuine Parquet + Soybean XGBoost integration PASSES all automated checks)**

> See **[P0 Remediation Report & Verification Update](#p0-remediation-report--verification-update)** at the bottom of this document for the complete record of all P0 fixes applied, verified test suites (`16/16 pytest`, `3/3 npm test`, `0 lint errors`, `tsc -b && vite build`), live API outputs, and the remaining cloud deployment blockers (`backend/Dockerfile` build-context asset bundling, live Supabase connection, live `GEMINI_API_KEY`, and `docker build` verification).

KrishiNirnay AI contains two well-engineered halves that are **not yet wired together**:
1. **The Web Application (`src/` + `backend/app/`)** has clean React/Vite UI architecture, strong genuine-vs-synthetic data guardrails, passing unit/integration tests (`8/8` pytest, `3/3` calculation tests, clean `tsc -b && vite build`), and safe deterministic fallback when keys are absent — **but currently runs on an empty `genuine` SQLite table (`0` genuine rows, `5,080` `synthetic_demo` rows) and leaks static `DEMO_*` data inside several UI panels.**
2. **The Real Dataset & ML Pipeline (`dataset/` + `train_soybean_model.py` + `models/soybean/`)** genuinely processed `47,626,130` raw AGMARKNET rows (`2015–2025`) into `1,011,493` clean Maharashtra rows across six commodities (`Soybean`, `Wheat`, `Cotton`, `Maize`, `Tur`, `Chana`) and trained a verified, reproducible pooled Soybean XGBoost model (`Test MAE ₹73.89/qtl` vs `₹79.01/qtl` persistence baseline on `19,804` unseen 2024–2025 test predictions) — **but none of this is connected to the FastAPI backend or React frontend yet.**

---

## 2. Feature Verification Matrix

| Feature | Status | Verified Behavior & Evidence |
|---|---|---|
| **Market Overview** (`/`) | **Partially Working** | Renders clean empty genuine-data banner when `0` genuine SQL rows exist; works in `synthetic_demo` mode (`30` API points observed). However, leaks `DEMO_COMMODITIES` `dailyArrivalsTonnes` fallback (`src/context/MarketContext.tsx#L65-L68`), hardcoded `signal` badges (`MarketOverviewPage.tsx#L713`), and fallback `modalPrice ± 90` (`MarketContext.tsx#L279-L281`). |
| **Market Intelligence** (`/intelligence`) | **Partially Working** | Tab 1 (7D/30D trends & volatility) and Tab 2 (forecasting) connect cleanly to `/api/v1/intelligence/prices` and `/forecast`. **Broken/Mock in Tabs 3 & 4:** "Drivers & State Parity" and "12-Month Seasonality" unconditionally render static `DEMO_INTELLIGENCE` data (`MarketIntelligencePage.tsx#L842, L902, L941, L1009`) including fabricated `arrivalIndex` and `arrivalsSharePct` even when `dataScope === 'genuine'`. |
| **Price Trends & Charts** | **Partially Working** | API queries work cleanly (`200 OK` on `/api/v1/intelligence/prices?data_classification=synthetic_demo`). Live genuine trends show empty state (`0` genuine DB rows). |
| **AI Market Advisor** (`/advisor`) | **Partially Working** | Backend (`backend/app/services/advisor.py`) enforces `data_classification='genuine'`, computes net realization/MSP math before calling Gemini, avoids profit guarantees, and passed pytest (normal, incomplete, missing, mocked Gemini). **Gap:** Live DB returns `insufficient` (`0` genuine rows); `GEMINI_API_KEY` not configured live; UI Mandi dropdown hardcodes `DEMO_MANDIS` and defaults to `'MP-SEH-04'` (`AIMarketAdvisorPage.tsx#L21, L115, L325`). |
| **Mandi Finder** (`/mandis`) | **Working (with UI/Data Gaps)** | Net realization formula `Qty * Price - Transport - Market Charges - Handling` verified by unit tests (`src/lib/marketCalculations.test.ts` `3/3` passed) and `backend/tests/test_api.py`. Displays data provenance card & JSON quality report download. Clicking "Sync Official OGD" passes `fallbackToCsv=true` (`MandiFinderPage.tsx#L258`), triggering synthetic CSV seeding when OGD key is unset. |
| **Decision Simulator** (`/simulator`) | **Working (with Forecast Disconnect)** | 3-scenario comparison (`Sell immediately`, `Store and sell`, `Partial sell`) works cleanly and unit tests pass (`3/3`). Pre-fills future price from `/api/v1/intelligence/forecast` when available, otherwise requires user assumption — labels forecast as `"XGBoost 7D Forecast"` (`DecisionSimulatorPage.tsx#L142`) rather than next-observation model. |
| **Commodity Selection** | **Broken / Mismatched** | Frontend (`src/data/types.ts#L7`) & `backend/app/services/ingestion.py#L515-L570` support `wheat`, `soybean`, `onion`, `cotton`, `chana`, `paddy` — **`Maize` and `Tur` are missing** from the frontend and seed commodities despite being core targets in `maharashtra_target_commodities.parquet`. Header dropdown also displays static demo prices (`Header.tsx#L119`). |
| **District & Market Filters** | **Partially Working** | State filter (`src/data/mandis.ts#L8-L16`) is hardcoded to only `6` states (`MP, MH, Punjab, Rajasthan, Gujarat, UP`). Mandi Finder district filter works dynamically from `validDataMandis`. AI Advisor mandi selector uses static `DEMO_MANDIS` instead of `/api/v1/mandis`. |
| **Historical Price Analysis** | **Partially Working** | Offline Parquet pipeline (`1,011,493` clean genuine rows, `2015–2025`) is genuine and verified; live web backend still serves `5,080` `synthetic_demo` rows from `historical_market_sample.csv` (`GET /api/v1/health`). |
| **Price Forecasting** | **Split (Offline Working / Live Disconnected)** | **Offline Soybean model** (`models/soybean/xgboost_model.json`) is verified and reproducible (`MAE ₹73.89/qtl` vs `₹79.01/qtl` baseline). **Live backend** (`backend/app/services/forecasting.py`) does NOT load `xgboost_model.json` and currently returns `model_status: "unavailable"` (`0` genuine DB rows). Wheat, Cotton, Maize, Tur, and Chana have **no** trained models. |

*Note on Frontend UI Verification:* `tsc -b`, `vite build`, `npm test`, and `oxlint` were executed directly. Live interactive browser DOM/console/mobile-viewport verification via Chrome DevTools was **NOT VERIFIED** because Chrome remote debugging was unavailable earlier (`DevToolsActivePort` not found).

---

## 3. Dataset Audit Findings

- **Raw Source (`D:\sipna hackthon\dataset\raw`)**: `11` yearly AGMARKNET Parquet files (`2015–2025`), `47,626,130` rows total, unchanged and verified read-only.
- **Processed Dataset (`D:\sipna hackthon\dataset\processed\maharashtra_target_commodities.parquet`)**:
  - `1,011,493` clean rows (`30` columns), sorted by `Commodity`, `Market`, `Arrival_Date`, `District`, `Variety`, `Grade`, spanning `2015-01-01` to `2025-12-31`:
    - `Wheat`: `229,862` | `Chana`: `221,570` | `Soybean`: `210,219` | `Tur`: `178,389` | `Maize`: `113,062` | `Cotton`: `58,391`.
  - Standardized district spellings (`Amarawati -> Amravati`, `Vashim -> Washim`, `Yeotmal -> Yavatmal`) and `148` Nov/Dec 2025 `' APMC'` suffixes mapped 1-to-1 to legacy markets (`market_name_mapping.csv`), preserving originals in `Original_Commodity`, `Original_District`, `Original_Market`.
  - **Missing Values & Anomalies**: `66` hard-excluded corrupted rows and `2,575` soft-flagged retained rows preserved in `price_anomalies.parquet` (`2,641` total rows). `87` missing `Min_Price` rows kept strictly as `NULL`; `0` `Modal_Price` nulls; prices consistently in `₹/quintal`.
  - **Duplicates**: `0` full-row duplicates, `0` raw-key duplicates, and `0` standardized-key duplicates across `2015–2025`.
  - **November 2025 Transition & Gap**: `28`-day national blackout (`2025-11-05` to `2025-12-02`, `0` rows) preserved faithfully without synthetic interpolation.
- **CRITICAL ARRIVAL QUANTITY / DEMAND / SUPPLY AUDIT FINDING**:
  - The 2015–2025 raw & processed AGMARKNET Parquet dataset has **NO arrival quantity/volume column** (`0 / 11` files; only `Arrival_Date`).
  - **Fabricated / Misleading Arrival Claims Flagged in Frontend**:
    1. `src/context/MarketContext.tsx#L65-L68`: silently substitutes `base.dailyArrivalsTonnes` (from `DEMO_COMMODITIES`) whenever `comp.reported_arrivals_tonnes === null`.
    2. `src/pages/MarketIntelligencePage.tsx#L896-L980` (`DEMO_INTELLIGENCE`): renders fabricated `arrivalIndex` bars (`12-Month Seasonal Price vs. Arrival Index`), `arrivalsSharePct`, and weighted `"Supply"` / `"Demand"` attribution cards (`src/data/intelligence.ts#L24-L120`) without a real data source or demo-only warning in Genuine mode.
    3. `src/pages/AIMarketAdvisorPage.tsx#L59, L65`: example prompts ask `"What are the key price and arrival risks for this commodity?"` even though no genuine arrival data exists.
- **Live App vs. Processed Dataset**: The live application does **NOT** use `maharashtra_target_commodities.parquet`. `GET /api/v1/health` confirms `total_price_records: 5080`, `genuine_price_records: 0`, `synthetic_demo_price_records: 5080`.

---

## 4. ML Model Reproducibility & Leakage Audit

### Independent Fresh-Process Verification (`models/soybean/`)
- Verified in a fresh Python process loading `D:\sipna hackthon\models\soybean\xgboost_model.json`:
  - `33` expected features (`4` categorical `District`, `Market`, `Variety`, `Grade` + `29` numeric lag/rolling/seasonal/spread features), `273` boosted trees with `best_iteration = 222` (reflecting `early_stopping_rounds=50`).
  - Exact inference on `19,804` unseen 2024–2025 test inputs reproduces `models/soybean/test_predictions.csv` `Predicted_Delta` within floating-point precision (`max abs diff = 5.86e-05 INR`), and `Last_Observed_Modal_Price + Predicted_Delta == Predicted_Modal_Price` (`max rounding diff = 0.01 INR`).
- **Metrics Independently Recomputed from `test_predictions.csv` (`n = 19,804`, Test `2024–2025`)**:
  - **Last Observed Price Baseline**: `MAE = ₹79.01/qtl`, `RMSE = ₹185.26/qtl` (matches `model_metrics.json`)
  - **Rolling 7-Observation Avg Baseline**: `MAE = ₹86.35/qtl`, `RMSE = ₹160.28/qtl` (matches `model_metrics.json`)
  - **XGBoost Regressor**: `MAE = ₹73.89/qtl`, `RMSE = ₹158.43/qtl`, `Guarded MAPE = 1.797%`, `R² (Level) = 0.64874`, `R² (Delta) = 0.26833` (exact match with `model_metrics.json` and `training_report.md`).
- **Chronological Integrity & Leakage Checks (`train_soybean_model.py`)**:
  - Splits strictly chronological (`Origin_Date <= 2022-12-31` Train `120,965`; `2023` Val `19,996`; `2024–2025` Test `19,804`), dropping `212` boundary-crossing pairs (`#L194-L202`).
  - `Horizon_Days` (`1..7`) is recorded for target filtering and evaluation, **not** included in `feature_cols` (`#L230-L263`).
  - Rolling averages/stds (`3, 7, 15`), lags (`1, 2, 3, 7`), and price changes are strictly causal (`<= Origin_Date`); categorical dtypes are fit solely from training categories (`#L268-L273`).
  - *Minor note:* `assign_market_tiers` (`#L44-L61`) and `preprocess_market_data.py` soft anomaly tail percentiles (`p0.1%`, `p99.9%`) inspect full-span counts/quantiles, though `Any_Anomaly_Flag` is excluded from XGBoost features (`0` target/feature leakage; structural market survivorship only).
- **Crucial Scope Caveats**:
  1. **Known-Market Future Evaluation Only**: `Train markets: 134 | Test markets: 134 | Unseen markets in Test: 0`. Results prove **future temporal generalization on the same 134 Tier-1/2 markets**, not spatial generalization to unseen mandis.
  2. **Next-Observation Horizon vs. Fixed 7-Day Claim**: The Soybean model predicts the **next available mandi quote within 1–7 calendar days** (`Horizon_Days` ranges `1..7`), **NOT** a guaranteed fixed 7-calendar-day forecast.
  3. **Live UI/API Mismatch**: `MarketOverviewPage.tsx#L383, L416`, `DecisionSimulatorPage.tsx#L142`, and `MarketIntelligencePage.tsx#L740` present forecasts as `"7D Forecast"` / `"7D Recursive Projection"` — and `backend/app/services/forecasting.py` generates a recursive 7-day SQL-based forecast (currently returning `unavailable`), NOT `models/soybean/xgboost_model.json`.

### Other Commodity Forecasting Status (Phase 4)

| Commodity | Processed Parquet Dataset | Training Pipeline | Trained Model Artifact | Independent Evaluation | Live API Integration | Frontend Support |
|---|---|---|---|---|---|---|
| **Soybean** | Available (`210,219` rows) | `train_soybean_model.py` | `models/soybean/xgboost_model.json` | Verified (`MAE ₹73.89`) | **Not Connected** (SQL `0` genuine rows) | Listed (uses `synthetic_demo` or empty) |
| **Wheat** | Available (`229,862` rows) | None | None | None | `unavailable` (no genuine SQL rows) | Listed |
| **Cotton** | Available (`58,391` rows) | None | None | None | `unavailable` | Listed |
| **Maize** | Available (`113,062` rows) | None | None | None | Not in `CORE_COMMODITIES` | **Missing from UI** |
| **Tur** | Available (`178,389` rows) | None | None | None | Not in `CORE_COMMODITIES` | **Missing from UI** |
| **Chana** | Available (`221,570` rows) | None | None | None | `unavailable` | Listed |

---

## 5. Backend/API Audit

- **Automated Tests**: `python -m pytest backend/tests/test_api.py -v` -> **`8 passed in 23.47s`** (`0` failed, `0` skipped).
- **Live Server & Endpoints** (`http://127.0.0.1:8000`, tested directly):
  - `GET /api/v1/health` -> `200 OK`, `database_backend: "sqlite_local_dev"`, `total_price_records: 5080` (`0` genuine / `5080` `synthetic_demo`), `ceda_status: "credentials_missing"`.
  - `GET /api/v1/commodities?data_classification=all` -> `200 OK` (`chana, cotton, onion, paddy, soybean, wheat`).
  - `GET /api/v1/intelligence/forecast?commodity=soybean` -> `200 OK`, `model_status: "unavailable"`, `synthetic_records_excluded: 1078`.
  - `GET /api/v1/intelligence/prices?commodity=soybean&data_classification=synthetic_demo&window_days=30` -> `200 OK` (`30` observations).
- **Architecture & Error Handling (`backend/app/main.py`)**:
  - Registers 8 modular routers cleanly (`/docs`, `/redoc`, custom `HTTPException` / `RequestValidationError` / `IntegrityError` JSON handlers).
  - CORS uses `settings.cors_origin_list` + `cors_origin_regex` (`backend/app/config.py#L21-L34`), defaulting safely to `localhost:5173` & `127.0.0.1:5173` (`allow_methods=['GET', 'POST', 'OPTIONS']`).
- **Backend Gaps Found**:
  1. `models/soybean/xgboost_model.json` and `dataset/processed/maharashtra_target_commodities.parquet` are completely unintegrated with FastAPI.
  2. Live Supabase PostgreSQL (`DATABASE_URL` unset) is **`NOT VERIFIED`** in this environment.
  3. Global CLI `uvicorn` fails if Python 3.13 is on PATH instead of Python 3.14 (`python -m uvicorn` works); `.env` does not exist locally (uses defaults).

---

## 6. Frontend/Build Audit

- **Unit Tests (`npm test`)**: `3/3` passed (`src/lib/marketCalculations.test.ts`).
- **Lint (`npm run lint`)**: Exited `0` (`0` errors, `1` warning inside saved third-party `backend/data/ceda_samples/swagger-ui-init.js#L561`).
- **Production Build (`npm run build`)**: `tsc -b && vite build` exited `0` (`2924` modules transformed in `2.39s`; code-split lazy route chunks emitted in `dist/`).
- **Code Inspection Defects**:
  - **Mock Leaks in Active App**: `MarketContext.tsx#L65-L68` (`dailyArrivalsTonnes` demo fallback), `MarketContext.tsx#L279-L281` (`benchmarkModal` fallback + `min/max +- 90` + `activeBuyers: 50` + `distanceKm ?? 100`), `MarketIntelligencePage.tsx#L232, L842, L902, L941, L993, L1009` (`DEMO_INTELLIGENCE` tabs), `Header.tsx#L119` (static demo dropdown prices), `MarketOverviewPage.tsx#L713` (static signal badges), `AIMarketAdvisorPage.tsx#L21, L115, L325` (hardcoded `DEMO_MANDIS` & `'MP-SEH-04'`).
  - **Browser Console / Mobile Responsiveness Runtime**: **`NOT VERIFIED`** live in Chrome (Chrome DevTools remote port inactive).

---

## 7. AI Advisor Audit

- **Secret Protection**: Verified via `Select-String` across `src/` and `backend/`; `GEMINI_API_KEY` is read strictly server-side via `settings.gemini_api_key` (`backend/app/config.py#L19`), zero keys in frontend code.
- **Evidence Grounding (`backend/app/services/advisor.py`)**:
  - Queries only `data_classification='genuine'`, computes net realization/MSP/storage math deterministically first (`#L565-L610`), requests structured Pydantic JSON from Gemini (`_GeminiNarrativePayload`), explicitly forbids profit guarantees/invented prices in `system_prompt` (`#L653-L662`), includes `DISCLAIMER_TEXT` in English & Hindi (`#L33-L42`), and falls back cleanly to deterministic rule-based response on missing keys or exceptions (`#L678-L694`).
  - Verified in `pytest` (`test_grounded_advisor_normal_incomplete_and_missing_data` and mocked Gemini test).
- **Audit Gaps**:
  1. **Live Gemini API call**: **`NOT VERIFIED`** (`GEMINI_API_KEY` unset; `test_api.py` uses mocking).
  2. **Missing Explicit LLM Timeout**: `genai.Client(api_key=gemini_key)` (`advisor.py#L664`) sets no explicit HTTP request timeout (`http_options=types.HttpOptions(timeout=...)`).
  3. **Live DB State**: Currently always returns `data_sufficiency='insufficient'` / `wait_for_more_information` because `krishinirnay_dev.db` has `0` genuine observations.

---

## 8. Security Audit & Deployment Readiness

- **Credentials & `.gitignore`**: Clean. `.gitignore` excludes `.env`, `.env.*`, `backend/.env`, `*.db`, `node_modules`, `dist`. Only `.env.example` templates exist; zero hardcoded secrets found in source scans. Note: repository is not currently initialized as a Git repo (`fatal: not a git repository`).
- **Deployment Blockers Found**:
  1. **Container Build Context Misses Trained Models (`backend/Dockerfile`)**: Deploying `backend/` separately (`README.md` Step 2) copies only `backend/`. `D:\sipna hackthon\models\soybean\` and `D:\sipna hackthon\dataset\processed\` reside at repo root and would NOT exist inside the container.
  2. **Hardcoded Windows Developer Paths**: `D:\sipna hackthon\dataset\preprocess_market_data.py#L14-L16` and `D:\sipna hackthon\train_soybean_model.py#L16-L17` hardcode `Path(r"D:\sipna hackthon\...")`. (`backend/app/config.py` uses portable `Path(__file__).resolve()`).
  3. **Ephemeral SQLite Default (`DATABASE_URL` unset)**: Deploying without Supabase `DATABASE_URL` loses data across container restarts.
  4. **Vercel SPA (`vercel.json`)**: Pre-configured cleanly (`framework: vite`, SPA rewrite), requires `VITE_API_BASE_URL` and matching backend `CORS_ORIGINS`.

---

## 9. Hackathon Claim Verification

- **Supported Claims**:
  - Genuine 2015–2025 Maharashtra Soybean pipeline (`210,219` clean rows) & reproducible leakage-free XGBoost (`Test MAE ₹73.89/qtl` beating both `₹79.01` persistence and `₹86.35` rolling-7 baselines across all 5 Vidarbha districts).
  - Transparent genuine vs. `synthetic_demo` isolation, NULL preservation (`886` null arrivals in dev DB, `87` null `Min_Price` in processed Parquet), and accurate Mandi Finder / Simulator financial math.
- **Partially Supported Claims**:
  - `"From Price Prediction to Profit-Oriented Decisions"`: The **individual steps** (price forecast page, Mandi Finder net realization, 3-scenario Simulator, AI Advisor) exist and work on `synthetic_demo` UI / mocked tests, **but the live end-to-end chain fails in default Genuine mode** because genuine Parquet data & the trained Soybean XGBoost model are not loaded into FastAPI, and `DecisionSimulatorPage` / `AIMarketAdvisorPage` receive `unavailable` / `insufficient` from live backend APIs.
  - Bilingual English/Hindi Advisor: Backend logic & deterministic fallback work; live Gemini narrative enhancement is `NOT VERIFIED` without `GEMINI_API_KEY`.
- **Unsupported / Exaggerated Claims**:
  - Multi-commodity XGBoost forecasting for Wheat, Cotton, Maize, Tur, Chana (no trained models exist beyond Soybean; `Maize` and `Tur` are absent from the frontend).
  - `"7D Forecast"` branding on UI charts when the genuine trained model predicts **next available observation within 1–7 days** (`Horizon_Days` 1..7), not fixed `t + 7d`.
  - `"Daily Mandi Arrivals"` / `"Supply"` / `"12-Month Arrival Index"` visuals when raw AGMARKNET Parquet has zero arrival quantity data and relies on synthetic `DEMO_INTELLIGENCE` / `DEMO_COMMODITIES` arrays.

---

## 10. Critical Blockers (P0)
1. **Integrate Genuine Processed Data & Trained Soybean Model into FastAPI**: Seed/ingest `D:\sipna hackthon\dataset\processed\maharashtra_target_commodities.parquet` (at minimum Tier-1/2 Maharashtra records) into PostgreSQL/SQLite tagged `data_classification='genuine'`, and connect `models/soybean/xgboost_model.json` inference (matching the exact 33 features & `(District, Market, Variety, Grade)` series rules) inside `backend/app/services/forecasting.py` (with explicit horizon labeling: *"Next available quote within 1–7 days"*).
2. **Eliminate Remaining Static `DEMO_*` Leaks in Genuine Mode**:
   - Remove `base.dailyArrivalsTonnes` fallback in `src/context/MarketContext.tsx#L65-L68` and `?? commodity.benchmarkModal` in `#L279-L281`.
   - Hide or dynamically compute Tabs 3 & 4 (`MarketIntelligencePage.tsx#L829-L981`), `Header.tsx#L119`, `MarketOverviewPage.tsx#L713`, and `AIMarketAdvisorPage.tsx#L325` (`DEMO_MANDIS` -> `/api/v1/mandis`) when `dataScope === 'genuine'`.
   - Stop claiming arrival volume/supply/demand indices where raw data lacks arrival quantities.
3. **Align Supported Commodities End-to-End**: Add `Maize` and `Tur` to `src/data/types.ts`, `src/data/commodities.ts`, and `backend/app/services/ingestion.py` (or clearly restrict scope to commodities actually backed by data).

## 11. Important Fixes (P1)
4. **Package Model Artifacts Inside Backend Deployment Scope**: Copy or mount `models/soybean/` cleanly relative to `backend/` (`Path(__file__).resolve()`) so `backend/Dockerfile` deployments include `xgboost_model.json`.
5. **Fix Hardcoded Windows Paths**: Replace `Path(r"D:\sipna hackthon\...")` in `dataset/preprocess_market_data.py` and `train_soybean_model.py` with `Path(__file__).resolve().parent`.
6. **Add Explicit Gemini Timeout & Fix Mandi Sync UX**: Pass an explicit HTTP timeout (`http_options=types.HttpOptions(timeout=20000)`) in `backend/app/services/advisor.py#L664`, and change `MandiFinderPage.tsx#L258` `triggerOfficialSync(false)` so the "Sync Official OGD" button does not trigger synthetic demo seeding.
7. **Clarify Forecast Horizon Copy in UI**: Update `"7D Forecast"` labels (`MarketOverviewPage.tsx#L383`, `DecisionSimulatorPage.tsx#L142`) to accurately distinguish next-observation `(1–7d)` predictions vs baseline/user assumptions.
8. **Configure Live Secrets & Verify Externally**: Configure Supabase `DATABASE_URL`, `GEMINI_API_KEY`, and optionally `CEDA_API_TOKEN`, then test live Postgres queries, Gemini output, and browser UI console checks.

## 12. Optional Improvements (P2)
9. Train and evaluate genuine XGBoost models separately for `Wheat`, `Cotton`, `Maize`, `Tur`, and `Chana` (using the same `train_soybean_model.py` leakage-free framework) only after fixing Soybean integration.
10. Initialize Git (`git init`) and confirm `.env` files remain excluded before pushing to GitHub; narrow `.oxlintrc.json` to ignore third-party `backend/data/ceda_samples/swagger-ui-init.js`.

---

## 13. Recommended Next Steps in Priority Order
1. **Fix `MarketContext.tsx`, `MarketIntelligencePage.tsx`, `AIMarketAdvisorPage.tsx`, and `Header.tsx`** so zero `DEMO_*` prices, arrivals, signals, or mandis appear when `dataScope === 'genuine'`, and update `CommodityId` to match the 6 Maharashtra target crops (`Soybean, Wheat, Cotton, Maize, Tur, Chana`) or explicitly align them.
2. **Copy `models/soybean/` into `backend/artifacts/soybean/`** (using portable relative paths) and wire a genuine model loader + inference adapter into `backend/app/services/forecasting.py` (while labeling Wheat/Cotton/Maize/Tur/Chana honestly as baseline-only / no trained XGBoost yet).
3. **Load a curated genuine subset of `maharashtra_target_commodities.parquet`** (e.g., 2023–2025 Tier-1 Vidarbha + Maharashtra hubs) into Supabase PostgreSQL (`data_classification='genuine'`) so Market Overview, Market Intelligence, Mandi Finder, Decision Simulator, and AI Advisor work seamlessly on real historical records end-to-end.
4. **Add Gemini timeout, set `DATABASE_URL` + `GEMINI_API_KEY` + `CORS_ORIGINS` on backend host, build Docker image, deploy frontend to Vercel, and run live Chrome browser QA across all 5 routes.**

---

## 14. Commands and Test Results Executed During Audit

| Check | Command | Outcome | Notes |
|---|---|---|---|
| **Backend Integration Tests** | `python -m pytest backend/tests/test_api.py -v` | **PASSED (`8/8` in 23.47s)** | Exit code `0`; Gemini & CEDA HTTP calls are mocked/offline-tested inside pytest. |
| **Frontend Calculation Tests** | `npm test` (`node --test src/lib/marketCalculations.test.ts`) | **PASSED (`3/3`)** | Exit code `0`; verifies Module A & Module B net payout formulas. |
| **Linter** | `npm run lint` (`oxlint`) | **PASSED (`0` errors, `1` warning)** | Exit code `0`; 1 warning in `backend/data/ceda_samples/swagger-ui-init.js`. |
| **Production Build** | `npm run build` (`tsc -b && vite build`) | **PASSED (`2924` modules, `2.39s`)** | Exit code `0`; lazy page bundles emitted to `dist/`. |
| **Live Backend Health & API** | `Invoke-RestMethod` against `http://127.0.0.1:8000/api/v1/*` | **PASSED (`200 OK`)** | Verified `5080` `synthetic_demo` rows, `0` `genuine` rows, `unavailable` soybean forecast, `ceda_status: credentials_missing`, `sqlite_local_dev`. |
| **Fresh-Process Model Check** | Python load of `models/soybean/xgboost_model.json` & replay on `maharashtra_target_commodities.parquet` | **PASSED (exact match)** | `19,804` predictions reproduced within `5.86e-05 INR`; `MAE 73.89` vs `79.01` & `86.35`; `Unseen markets in Test: 0`. |
| **Live Chrome UI Console QA** | Chrome DevTools (`browser` subagent) | **NOT VERIFIED** | Chrome remote debugging port (`DevToolsActivePort`) not active earlier. |
| **Supabase / Gemini / Docker Live** | External cloud / Docker daemon | **NOT VERIFIED** | `DATABASE_URL`, `GEMINI_API_KEY`, `CEDA_API_TOKEN` unset locally. |

---

## Final Answer

## P0 Remediation Report & Verification Update

### 1. P0 Issues Fixed

1. **Genuine Processed Dataset Integrated (`backend/app/services/genuine_parquet.py`, `backend/app/config.py`)**
   - Loaded processed genuine Maharashtra dataset (`dataset/processed/maharashtra_target_commodities.parquet`) read-only via configurable portable paths (`Settings.resolved_genuine_parquet_path`: checks `GENUINE_PARQUET_PATH` -> `backend/data/maharashtra_target_commodities.parquet` -> `../dataset/processed/maharashtra_target_commodities.parquet`) without hardcoded Windows `D:\sipna hackthon` assumptions.
   - Exposed all **6 target commodities** (`Soybean`, `Wheat`, `Cotton`, `Maize`, `Tur`, `Chana`) and deterministic APMC codes for **338 Maharashtra (District, Market) pairs**.
   - Preserved missing arrival quantities strictly as `None`/`NULL` (zero fabricated arrivals) and missing dataset conditions as explicit HTTP `503` (`GENUINE_DATASET_UNAVAILABLE`), with zero silent fallback to `synthetic_demo` rows.
2. **Soybean XGBoost Inference Integrated (`backend/app/services/soybean_forecaster.py`, `backend/app/routers/intelligence.py`)**
   - Integrated `models/soybean/xgboost_model.json` and `models/soybean/model_metrics.json` reusing the exact 33 leakage-free chronological features and `(District, Market, Variety, Grade)` categorical granularity from `train_soybean_model.py`.
   - Restricted predictions strictly to the **134 eligible Tier-1/Tier-2 markets (144 series)**; omitted Tier-3 markets (e.g. `Ghoti`), unknown APMC codes (`MH-XXX-DOESNOTEXIST`), and all 5 non-Soybean crops return explicit `model_status: "unavailable"`.
   - Reconstructs `predicted_modal_price = round(last_observed_modal_price + predicted_delta, 2)`, exposes `origin_date`, `variety`, `grade`, and clearly defines the horizon as **"Next available market observation within 1–7 calendar days from the forecast origin date (NOT a guaranteed fixed 7-day calendar date)."**
   - Missing model artifacts return explicit HTTP `503` (`MODEL_ARTIFACT_UNAVAILABLE`).
3. **All Six Target Commodities Aligned Across Backend & Frontend**
   - Updated `CommodityId` (`src/data/types.ts`) and data/API wiring (`src/data/*`, `src/lib/api.ts`, `src/context/MarketContext.tsx`) from legacy `onion`/`paddy` to `soybean | wheat | cotton | maize | tur | chana`.
   - Genuine historical analytics, volatility metrics, district benchmarks (including Vidarbha-5 flags), and 12-month price-only seasonality work for all six commodities; forecasting UI is restricted strictly to Soybean.
4. **Misleading Demo & Arrival Claims Removed (`src/components/layout/Header.tsx`, `src/pages/*.tsx`, `src/context/MarketContext.tsx`)**
   - Removed silent `DEMO_COMMODITIES`, `DEMO_MANDIS`, and `DEMO_INTELLIGENCE` leaks in `genuine` mode (`MarketContext.tsx`, `MarketIntelligencePage.tsx`, `AIMarketAdvisorPage.tsx`, `Header.tsx`).
   - Replaced empty/misleading `Daily Arrival Volume` UI cards when AGMARKNET arrivals are `NULL` with honest genuine **Daily Quote Spread (`Max - Min`)** charts and explicit `"Arrivals N/A in source"` notices (`MarketOverviewPage.tsx`).
   - Replaced `"7D Forecast"` UI labels with `"Next-Obs (1–7d)"` across Overview, Intelligence Tab 2, Advisor, and Decision Simulator (`MarketOverviewPage.tsx`, `MarketIntelligencePage.tsx`, `AIMarketAdvisorPage.tsx`, `DecisionSimulatorPage.tsx`).
   - Disabled fake weighted `Supply/Demand` drivers, `arrivalIndex` bars, and `exportParityInr` anchors in Genuine Mode; Tab 3 now renders live Maharashtra District Modal Benchmarks (`priceIntel.district_benchmarks`) and Tab 4 renders genuine 2015–2025 monthly price indices (`priceIntel.monthly_price_seasonality`).
   - Fixed `MandiFinderPage.tsx` `handleSyncOfficial` (`triggerOfficialSync(false)`) and nullable `distanceKm`/`minPrice`/`maxPrice` handling.
5. **Expanded Automated Verification (`backend/tests/test_api.py`)**
   - Updated `make_test_client` to isolate SQLite unit tests (`use_genuine_parquet=False` by default, restored via `@contextmanager`) while adding **8 dedicated integration tests** running with `use_genuine_parquet=True` proving Parquet loading, 6-commodity coverage, no synthetic fallback, XGBoost inference & `test_predictions.csv` replay parity, unsupported mandi & 5-crop `unavailable` status, Advisor integration, and HTTP `503` error handling.

### 2. P0 Issues Still Remaining (Cloud Deployment Blockers)

1. **`backend/Dockerfile` Standalone Asset Packaging Not Bundled & `docker build` Not Verified:** `backend/Dockerfile` uses `COPY . .`, whereas `dataset/processed/maharashtra_target_commodities.parquet` and `models/soybean/` sit in repo-root directories above `backend/`. Deploying `./backend` alone as a Docker build context without copying/mounting those artifacts into `backend/data/` and `backend/artifacts/soybean/` will cause `/api/v1/health` to start `degraded` and data/forecast endpoints to return HTTP `503`.
2. **External Managed Services Not Live-Tested in This Session:**
   - Live Supabase PostgreSQL (`DATABASE_URL`) was not connected/tested (local backend runs against SQLite + read-only Parquet).
   - Live Google Gemini (`GEMINI_API_KEY`) was verified via unit-mocked client and live deterministic grounded fallback (`gemini_used=false`), not with a live API key against Gemini servers.
   - Live `CEDA_API_TOKEN` remains unconfigured (`credentials_missing`).

### 3. Changed File List

**Backend:**
- `backend/requirements.txt` (`pyarrow>=18.0.0`)
- `backend/app/config.py` (portable `resolved_genuine_parquet_path`, `resolved_soybean_model_dir`, `use_genuine_parquet`)
- `backend/app/main.py` (HTTP `503` handlers for `GenuineDatasetUnavailableError` & `SoybeanModelUnavailableError`)
- `backend/app/schemas.py` (`DistrictBenchmarkOut`, `MonthlySeasonalPriceOut`, `origin_date`, `variety`, `grade`, `predicted_delta`, `predicted_modal_price`, `forecast_horizon_label`, `eligible_mandis_sample`)
- `backend/app/routers/health.py`, `commodities.py`, `mandis.py`, `prices.py`, `comparisons.py`, `intelligence.py`
- `backend/app/services/ingestion.py` (`COMMODITY_NAME_ALIASES`, `maize` & `tur` reference commodities)
- `backend/app/services/genuine_parquet.py` *(created)*
- `backend/app/services/soybean_forecaster.py` *(created)*
- `backend/app/services/data_quality.py`
- `backend/app/services/advisor.py`
- `backend/tests/test_api.py` (8 SQL/Advisor tests fixed for isolation + 8 new Parquet/XGBoost/`503` integration tests)

**Frontend:**
- `src/data/types.ts`, `src/data/commodities.ts`, `src/data/mandis.ts`, `src/data/intelligence.ts`
- `src/lib/api.ts`
- `src/context/useMarket.ts`, `src/context/MarketContext.tsx`
- `src/components/shared/SignalBadge.tsx`
- `src/components/layout/Header.tsx`
- `src/pages/MarketOverviewPage.tsx`, `src/pages/MarketIntelligencePage.tsx`, `src/pages/AIMarketAdvisorPage.tsx`, `src/pages/MandiFinderPage.tsx`, `src/pages/DecisionSimulatorPage.tsx`

### 4. Test Results Executed After Final Code Edits

| Suite | Command | Result | Scope |
| :--- | :--- | :--- | :--- |
| Backend Pytest | `python -m pytest tests/test_api.py -v` (in `backend/`) | **16 passed, 0 failed** (`38.88s`) | 8 SQL/CSV/CEDA/Advisor isolation tests + 8 genuine Parquet (`1,011,493` rows), 6 commodities, Soybean XGBoost inference & `test_predictions.csv` replay parity, unsupported mandi/commodity, and HTTP `503` missing dataset/model tests |
| Frontend Unit Tests | `npm test` (`node --test src/lib/marketCalculations.test.ts`) | **3 passed, 0 failed** (`139.68ms`) | Module A net realization + Module B 3-scenario logic + null future price guard |
| Frontend Lint | `npm run lint` (`oxlint`) | **0 errors**, 1 warning | 34 files scanned (`ceda_samples/swagger-ui-init.js` has 1 pre-existing upstream warning) |
| Frontend Production Build | `npm run build` (`tsc -b && vite build`) | **Passed** (`2.08s`) | Clean TypeScript project build + Vite bundle across lazy-loaded routes |

### 5. Genuine Record Counts (`maharashtra_target_commodities.parquet`)

Verified from live `GET /api/v1/health` and `GET /api/v1/comparisons/commodities?data_classification=genuine`:
- **Total Genuine Parquet Records:** `1,011,493` (`synthetic_demo` in SQLite: `5,080`, strictly separated)
- **Commodity Coverage (Maharashtra, arrivals strictly `NULL` / `None`):**
  - `soybean`: `210,219` observations (latest `2025-12-31`, modal ref `₹4,700.79/qtl`)
  - `wheat`: `229,862` observations (latest `2025-12-31`, modal ref `₹2,535.94/qtl`)
  - `cotton`: `58,391` observations (latest `2025-12-31`, modal ref `₹7,661.89/qtl`)
  - `maize`: `113,062` observations (latest `2025-12-31`, modal ref `₹1,878.50/qtl`)
  - `tur`: `178,389` observations (latest `2025-12-31`, modal ref `₹6,795.80/qtl`)
  - `chana`: `221,570` observations (latest `2025-12-31`, modal ref `₹4,971.67/qtl`)

### 6. Model Integration Status & Verified Live API Examples

- **Soybean XGBoost (`models/soybean/xgboost_model.json`)**: **Integrated & Verified**
  - `GET /api/v1/intelligence/forecast?commodity=soybean&mandi=MH-WAS-WASHIM` -> `model_status: "xgboost_ready"`, `variety: "Yellow"`, `grade: "FAQ"`, `origin_date: "2025-12-31"`, `last_observed_modal_price: 5850.0`, `predicted_delta: -30.63`, `predicted_modal_price: 5819.37`, `evaluation.test_observations: 213`, `forecast_horizon_label: "Next available market observation within 1–7 calendar days from the forecast origin date (NOT a guaranteed fixed 7-day calendar date)."`
- **Other Commodities Forecasting**: **Intentionally Unavailable (Honest Fallback)**
  - `GET /api/v1/intelligence/forecast?commodity=wheat` -> `model_status: "unavailable"`, `status_reason: "Forecasting is currently unavailable for Wheat: only Maharashtra Soybean has a genuinely trained and verified XGBoost model (models/soybean/xgboost_model.json)..."`
- **Historical Intelligence & District Benchmarks**:
  - `GET /api/v1/intelligence/prices?commodity=tur&window_days=30&data_classification=genuine` -> `26` window observations, `latest_modal_price: 6795.8`, `14` `district_benchmarks`, `12` `monthly_price_seasonality` months.
- **Evidence-Grounded AI Advisor**:
  - `POST /api/v1/advisor/recommend` (`soybean`, `MH-WAS-WASHIM`, `40` qtl) -> `generation_mode: "deterministic_grounded_fallback"`, `suggested_decision: "partial_selling"`, `latest_modal_price: 5850.0`, `observation_date: "2025-12-31"`, `forecast_status: "xgboost_ready"`, `latest_arrival_tonnes: null`.

### 7. Remaining Limitations

1. Trained ML forecasting covers **Maharashtra Soybean Tier-1/Tier-2 markets (`134` markets / `144` series)** only; `0` unseen/Tier-3 markets and `0` non-Soybean commodities have trained models.
2. In February 2025, many Maharashtra mandis switched AGMARKNET reported grades (`FAQ` -> `Non-FAQ`), so series with discontinued `FAQ` quotes note stale origin dates (e.g. Akola `Yellow|FAQ` `2025-01-25`) unless queried under active `Non-FAQ` or switched to continuously reported series such as Washim `Yellow|FAQ` (`2025-12-31`).
3. AGMARKNET raw source contains **zero arrival quantity/tonnage**; arrival-dependent UI components report `NULL` / omitted rather than inventing numbers.
4. Spatial distances (`distanceKm`) and mandi buyer counts are unavailable in the AGMARKNET dataset and preserved as `null`.

### 8. Final Verdict

**VERDICT: `NOT READY FOR DEPLOYMENT`**  
*(Local hackathon run and genuine ML/Parquet evaluation are verified and ready for live demonstration, but cloud production deployment is **not yet ready** until `maharashtra_target_commodities.parquet` and `models/soybean/` are copied into the `backend/` Docker build context (`backend/data/` & `backend/artifacts/soybean/`) or mounted, a container `docker build` passes, and live Supabase `DATABASE_URL` + `GEMINI_API_KEY` environment variables are verified.)*
