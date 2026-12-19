# KRISHINIRNAY AI — FINAL PRE-DEPLOYMENT REPORT

**Audit Date:** 2026-12-19  
**Git Baseline Checkpoint:** `d60e7ea` (`chore: checkpoint verified Cool Slate + Emerald Overview baseline`)  
**Scope:** Render Free memory optimization, regression & reproducibility verification, full Linux Docker build and `512 MB` container runtime verification, UI consistency audit, and `README.md`.

---

## 1. Docker Diagnostic & Safe Recovery Summary

- **Initial State**: `com.docker.service` was `Stopped` (`Manual`), `WSLService` was `Running`, and `docker-desktop` WSL2 distribution was `Stopped`.
- **Root Cause**: Earlier non-daemon launches (`docker desktop start`) exited after triggering child startup, causing the Windows command runner job object to terminate `com.docker.backend.exe` right after `docker API is available` logged at `2026-12-19T06:41:51Z`.
- **Safe Recovery**: Launched `Docker Desktop.exe --unattended` inside a persistent daemon task without resetting Docker, deleting WSL distributions, or modifying user containers/data. Engine `29.4.0` (`Docker Desktop`, `docker-desktop` v2 `Running`) came online cleanly.

---

## 2. Backend Memory Optimization Summary (No UI or Feature Changes)

1. **[backend/app/services/genuine_parquet.py](file:///d:/sipna%20hackthon/backend/app/services/genuine_parquet.py)**: Switched from full-table `pq.read_table` to streaming `pq.ParquetFile(path, memory_map=True).iter_batches(batch_size=100_000, use_threads=False)`, filtering `Excluded_From_Clean` inside PyArrow per batch, converting one commodity at a time into categorical columns, and calling `pa.default_memory_pool().release_unused()`.
2. **[backend/app/services/soybean_forecaster.py](file:///d:/sipna%20hackthon/backend/app/services/soybean_forecaster.py)** & **[backend/app/services/forecasting.py](file:///d:/sipna%20hackthon/backend/app/services/forecasting.py)**: Replaced `sklearn.metrics` with NumPy `_mae`/`_rmse` helpers, lazy-loaded `xgboost`, and used `xgb.Booster({'nthread': 1})` with explicit `iteration_range=(0, best_iteration + 1)` (`MAX_ABS_DIFF = 0.0` vs. `XGBRegressor.predict()`).
3. **[backend/requirements.txt](file:///d:/sipna%20hackthon/backend/requirements.txt)**: Removed runtime `scikit-learn==1.9.1`.
4. **[backend/app/services/advisor.py](file:///d:/sipna%20hackthon/backend/app/services/advisor.py)**: Lazy-imported `google.genai` and `google.genai.types` only when `GEMINI_API_KEY` is configured and invoked.

---

## 3. Linux Docker Verification (`--memory=512m --memory-swap=512m`)

Built directly from repository root:
```powershell
docker build -f backend/Dockerfile -t krishinirnay-backend .
```
- **Build Context**: `9.14 MB` (via root `.dockerignore` excluding `dataset/raw/`, `node_modules/`, `dist/`, `src/`, `.env`).
- **Actual Image Size (`docker images krishinirnay-backend`)**: **`495 MB` content size** / **`1.55 GB` disk usage** *(due to `xgboost==3.4.1` pulling `nvidia_nccl_cu13` 206.6 MB wheel on Linux x86_64)*.
- **In-Container Artifacts Verified (`/app`)**:
  - `/app/data/maharashtra_target_commodities.parquet` (`6.5M`)
  - `/app/data/historical_market_sample.csv` (`695K`)
  - `/app/artifacts/soybean/xgboost_model.json` (`846K`)
  - `/app/artifacts/soybean/model_metrics.json` (`24K`)

### Endpoint Smoke Tests (Zero Errors, `OOMKilled=false`, `ExitCode=0`)

| Request Executed Inside 512 MB Container | HTTP Status | Observed Output |
| --- | --- | --- |
| `GET /api/v1/health` (cold startup + Parquet + XGBoost init, `9.4s`) | `200 OK` | `genuine_price_records=1011493`, `genuine_dataset_available=true`, `soybean_model_available=true` |
| `GET /api/v1/intelligence/prices?commodity=soybean&window_days=30&data_classification=genuine` | `200 OK` | `latest_modal_price=4700.79`, `28` observations |
| `GET /api/v1/intelligence/forecast?commodity=soybean&mandi=MH-WAS-WASHIM` | `200 OK` | `last_observed_modal_price=5850.0`, `predicted_modal_price=5819.37`, `predicted_delta=-30.63` |
| Repeated mixed load (`5×` Wheat 30D prices + Soybean mandi comparisons + Akola XGBoost forecast = `15` requests) | `15 / 15` `200 OK` | Zero errors in `docker logs`, `OOMKilled=false`, `Status=running` |

### Actual Measured Linux Container Memory (`krishi-test`, Swap Disabled: `512m / 512m`)

| Metric Source | Measured Value | Limit / Notes |
| --- | --- | --- |
| `docker stats` (after `/health` + Parquet + XGBoost) | **`219.5 MiB` (`42.87%`)** | Active working set (`512 MiB` limit) |
| `docker stats` (after all `18` requests) | **`225.8 MiB` (`44.10%`)** | Active working set (`512 MiB` limit) |
| Uvicorn `/proc/7/status` `VmRSS` (Resident Set) | **`309,168 kB` (`301.9 MiB` / `316.6 MB`)** | `RssAnon: 213.5 MiB` · `RssFile: 88.4 MiB` (**`<350 MB` achieved**) |
| Uvicorn `/proc/7/status` `VmHWM` (Peak Process RSS) | **`377,236 kB` (`368.4 MiB` / `386.3 MB`)** | **Below `400 MB` target** |
| Cgroup `memory.current` (incl. kernel page cache) | **`397.9 MiB` (`417,185,792 B`)** | Reclaimable file cache included |
| Cgroup `memory.peak` (incl. kernel page cache) | **`441.9 MiB` (`463,384,576 B`)** | `70.1 MiB` headroom below `512 MiB`, `OOMKilled=false` |

*(Host Windows `K32GetProcessMemoryInfo` `--no-sklearn` baseline also measured `364.1–376.2 MB` steady WS and `376.9–387.3 MB` Peak WS; parity `MAX_ABS_DIFF = 0.0`.)*

---

## 4. Regression Test, Lint & Build Summary

| Check | Command | Result |
| --- | --- | --- |
| Backend Integration Suite | `Set-Location backend; python -m pytest -v` | **16 passed, 0 failed** (`37.24s`) |
| Frontend Unit Tests | `npm test` | **3 passed, 0 failed** (`188.8ms`) |
| Static Lint | `npm run lint` (`oxlint`) | **0 errors** (1 pre-existing warning in `backend/data/ceda_samples/swagger-ui-init.js`) |
| Production Build | `npm run build` | **Passed** (`2.27s`, `dist/` emitted cleanly) |
| UI & Responsive Audit | Headless Chrome `1440px` / `768px` / `390px` across all 7 routes (`24` screenshots) | **Passed** (0 severe console errors, 0 overflow) |

---

## 5. Operational Notes & Optional Improvements

- Setting `GEMINI_API_KEY` lazily imports `google-genai` (`~25 MiB`) on the first `/api/v1/advisor/recommend` call, leaving comfortable headroom inside `512 MiB` for single-worker Render Free deployments.
- To reduce the `1.55 GB` image size further in future, `xgboost` could be switched to a CPU-only index wheel (`nvidia_nccl_cu13` currently accounts for `206.6 MB` compressed inside the Linux image), though build and runtime inside Docker succeeded as-is.
- Dataset boundary remains historical AGMARKNET Maharashtra `2015-01-01` → `2025-12-31` (`NULL` arrival tonnage, Soybean-only ML forecast across 134 eligible Tier-1/2 mandis).

---

## Final Verdict

**READY FOR RENDER FREE**

Verified inside a swapless `512 MB` Linux Docker container (`--memory=512m --memory-swap=512m`) built from repository root: cold health check (`1,011,493` genuine rows + `xgboost_model.json`), historical price intelligence, Washim Soybean forecast (`₹5,850.0` → `₹5,819.37`), and 15 repeated requests all returned `200 OK` with `OOMKilled=false`, `docker stats` at **`225.8 MiB / 512 MiB` (`44.10%`)**, Uvicorn `VmRSS` **`301.9 MiB` (`316.6 MB`)**, `VmHWM` peak **`368.4 MiB` (`386.3 MB`)**, and cgroup peak **`441.9 MiB`**.
