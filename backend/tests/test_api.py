from contextlib import contextmanager
import csv
from datetime import date, timedelta
import math
from pathlib import Path
from types import SimpleNamespace
import sys
import httpx
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import settings
from app.database import Base, get_db
from app.main import app
from app.services import advisor as advisor_svc
from app.services import ceda_client as ceda_svc
from app.services.ingestion import seed_initial_reference_and_historical_data


def _build_genuine_csv(days: int = 100) -> str:
    lines = [
        'commodity,variety,mandi,apmc_code,district,state,observation_date,min_price,max_price,modal_price,arrival_tonnes,source'
    ]
    anchor = date(2026, 12, 10)
    prev_w = 2700.0
    prev_s = 4450.0
    for step in range(days - 1, -1, -1):
        d = (anchor - timedelta(days=step)).isoformat()
        t = days - 1 - step
        w_modal = round((0.72 * prev_w + 0.28 * (2720 + math.sin(t / 12.0) * 60)) / 5) * 5
        prev_w = float(w_modal)
        w_arr = '' if step % 7 == 0 and step != 0 else str(round(1250 + (t % 5) * 40, 1))
        lines.append(
            f'Wheat,Sharbati / Lokwan,Sehore Krishi Upaj Mandi,MP-SEH-04,Sehore,Madhya Pradesh,{d},{w_modal - 80},{w_modal + 80},{w_modal},{w_arr},agmarknet_official_csv'
        )
        s_modal = round((0.72 * prev_s + 0.28 * (4480 + math.cos(t / 10.0) * 90)) / 5) * 5
        prev_s = float(s_modal)
        s_arr = '' if step % 6 == 0 else str(round(1800 + (t % 4) * 50, 1))
        lines.append(
            f'Soybean,Yellow FAQ,Ujjain Chimanganj Mandi,MP-UJJ-02,Ujjain,Madhya Pradesh,{d},{s_modal - 100},{s_modal + 100},{s_modal},{s_arr},agmarknet_official_csv'
        )
    # Sparse 20-day genuine series for Onion at Yeola (below 75-day XGBoost threshold)
    for step in range(19, -1, -1):
        d = (anchor - timedelta(days=step)).isoformat()
        modal = 2850 + (19 - step) * 10
        lines.append(
            f'Onion,Red Nashik,Yeola APMC Onion Market,MH-YEO-05,Nashik,Maharashtra,{d},{modal - 120},{modal + 120},{modal},950,agmarknet_official_csv'
        )
    return '\n'.join(lines) + '\n'


@contextmanager
def make_test_client(
    tmp_path: Path,
    seed_genuine: bool = False,
    use_genuine_parquet: bool = False,
):
    prev_use_parquet = settings.use_genuine_parquet
    settings.use_genuine_parquet = use_genuine_parquet
    db_file = tmp_path / 'test_krishinirnay.db'
    test_engine = create_engine(f'sqlite:///{db_file.as_posix()}', connect_args={'check_same_thread': False})
    TestingSessionLocal = sessionmaker(bind=test_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    Base.metadata.create_all(bind=test_engine)

    with TestingSessionLocal() as db:
        seed_initial_reference_and_historical_data(db, settings.historical_csv_path)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            if seed_genuine:
                res = client.post(
                    '/api/v1/ingestion/csv',
                    files={'file': ('genuine_export.csv', _build_genuine_csv(100).encode('utf-8'), 'text/csv')},
                    params={'source_name': 'agmarknet_official_csv', 'data_classification': 'genuine'},
                )
                assert res.status_code == 200
            yield client
    finally:
        settings.use_genuine_parquet = prev_use_parquet
        app.dependency_overrides.clear()


def test_health_and_synthetic_vs_genuine_separation(tmp_path: Path):
    with make_test_client(tmp_path, seed_genuine=False) as client:
        res = client.get('/api/v1/health')
        assert res.status_code == 200
        body = res.json()
        assert body['status'] == 'ok'
        assert body['synthetic_demo_price_records'] == 5080
        assert body['genuine_price_records'] == 0
        assert body['missing_arrival_records_preserved_as_null'] > 0

        # Synthetic records MUST NOT enter genuine-only forecasting
        fc = client.get(
            '/api/v1/intelligence/forecast',
            params={'commodity': 'wheat', 'mandi': 'MP-IND-01'},
        )
        assert fc.status_code == 200
        fc_body = fc.json()
        assert fc_body['data_classification'] == 'genuine'
        assert fc_body['model_status'] == 'unavailable'
        assert fc_body['observations_count'] == 0
        assert fc_body['synthetic_records_excluded'] == 150

        # Synthetic records MUST NOT be used as genuine market observations in AI Advisor
        adv = client.post(
            '/api/v1/advisor/recommend',
            json={
                'user_role': 'farmer',
                'commodity': 'wheat',
                'preferred_mandi': 'MP-IND-01',
                'quantity_qtl': 100,
                'language': 'en',
            },
        )
        assert adv.status_code == 200
        adv_body = adv.json()
        assert adv_body['data_classification'] == 'genuine'
        assert adv_body['data_sufficiency'] == 'insufficient'
        assert adv_body['suggested_decision'] == 'wait_for_more_information'
        assert adv_body['synthetic_records_excluded'] == 150
        assert adv_body['relevant_market_data']['latest_modal_price'] is None


def test_commodities_and_mandis_endpoints(tmp_path: Path):
    with make_test_client(tmp_path, seed_genuine=True) as client:
        c_res = client.get('/api/v1/commodities')
        assert c_res.status_code == 200
        commodities = c_res.json()
        assert len(commodities) >= 6
        wheat = next(c for c in commodities if c['slug'] == 'wheat')
        assert wheat['latest_modal_price'] is not None

        m_res = client.get('/api/v1/mandis', params={'state': 'Maharashtra'})
        assert m_res.status_code == 200
        mandis = m_res.json()
        assert len(mandis) >= 3
        assert all(m['state'] == 'Maharashtra' for m in mandis)


def test_prices_filtering_null_preservation_and_duplicate_prevention(tmp_path: Path):
    with make_test_client(tmp_path, seed_genuine=False) as client:
        # Querying synthetic_demo explicitly returns seeded demo data; genuine defaults to 0
        q_gen = client.get('/api/v1/prices', params={'commodity': 'wheat'})
        assert q_gen.status_code == 200
        assert q_gen.json()['total'] == 0

        q_syn = client.get(
            '/api/v1/prices',
            params={'commodity': 'wheat', 'state': 'Madhya Pradesh', 'data_classification': 'synthetic_demo', 'limit': 20},
        )
        assert q_syn.status_code == 200
        assert q_syn.json()['total'] > 0

        # Insert genuine record with missing arrival_tonnes (None) -> must remain None, NOT 0
        post_payload = {
            'commodity': 'Wheat',
            'variety': 'Sharbati / Lokwan',
            'mandi': 'Indore Laxmibai Nagar APMC',
            'district': 'Indore',
            'state': 'Madhya Pradesh',
            'observation_date': '2026-12-15',
            'min_price': 2600,
            'max_price': 2850,
            'modal_price': 2740,
            'arrival_tonnes': None,
            'source': 'manual_qa_test',
            'source_type': 'manual_entry',
            'data_classification': 'genuine',
            'is_historical': True,
        }
        create_res = client.post('/api/v1/prices', json=post_payload)
        assert create_res.status_code == 201
        created = create_res.json()
        assert created['arrival_tonnes'] is None
        assert created['data_classification'] == 'genuine'

        dup_res = client.post('/api/v1/prices', json=post_payload)
        assert dup_res.status_code == 409
        assert dup_res.json()['error']['code'] == 'HTTP_409'

        bad_payload = dict(post_payload)
        bad_payload['observation_date'] = '2026-12-16'
        bad_payload['min_price'] = 2900
        bad_res = client.post('/api/v1/prices', json=bad_payload)
        assert bad_res.status_code == 422
        assert bad_res.json()['error']['code'] == 'VALIDATION_ERROR'


def test_genuine_csv_import_idempotent_null_arrivals_and_invalid_reporting(tmp_path: Path):
    with make_test_client(tmp_path, seed_genuine=False) as client:
        # Row 1: valid with blank arrival (must become NULL)
        # Row 2: valid with explicit 0 arrival (must stay 0.0)
        # Row 3: invalid price bounds (min > modal -> must be reported, NOT silently dropped)
        # Row 4: missing modal_price -> invalid
        csv_body = (
            'Commodity,Variety,Market,District,State,Arrival_Date,Min_Price,Max_Price,Modal_Price,Arrivals\n'
            'Wheat,Sharbati / Lokwan,Indore Laxmibai Nagar APMC,Indore,Madhya Pradesh,20/12/2026,2610,2820,2720,\n'
            'Wheat,Sharbati / Lokwan,Indore Laxmibai Nagar APMC,Indore,Madhya Pradesh,21/12/2026,2620,2840,2735,0\n'
            'Wheat,Sharbati / Lokwan,Indore Laxmibai Nagar APMC,Indore,Madhya Pradesh,22/12/2026,2950,3000,2735,110\n'
            'Wheat,Sharbati / Lokwan,Indore Laxmibai Nagar APMC,Indore,Madhya Pradesh,23/12/2026,2600,2800,,110\n'
        )
        res = client.post(
            '/api/v1/ingestion/csv',
            files={'file': ('agmarknet_indore_dec.csv', csv_body.encode('utf-8'), 'text/csv')},
            params={'source_name': 'agmarknet_manual_export', 'data_classification': 'genuine'},
        )
        assert res.status_code == 200
        out = res.json()
        assert out['data_classification'] == 'genuine'
        assert out['import_filename'] == 'agmarknet_indore_dec.csv'
        assert out['records_received'] == 4
        assert out['records_inserted'] == 2
        assert out['records_failed'] == 2
        assert out['invalid_price_count'] == 2
        assert len(out['errors']) == 2

        # Re-importing same CSV must be idempotent (0 new inserts, 2 duplicates skipped)
        res2 = client.post(
            '/api/v1/ingestion/csv',
            files={'file': ('agmarknet_indore_dec.csv', csv_body.encode('utf-8'), 'text/csv')},
            params={'source_name': 'agmarknet_manual_export', 'data_classification': 'genuine'},
        )
        assert res2.status_code == 200
        out2 = res2.json()
        assert out2['records_inserted'] == 0
        assert out2['records_skipped_duplicate'] == 2

        # Verify NULL vs 0.0 preservation
        check = client.get(
            '/api/v1/prices',
            params={'commodity': 'wheat', 'date_from': '2026-12-20', 'date_to': '2026-12-21', 'data_classification': 'genuine'},
        ).json()['items']
        by_date = {item['observation_date']: item for item in check}
        assert by_date['2026-12-20']['arrival_tonnes'] is None
        assert by_date['2026-12-21']['arrival_tonnes'] == 0.0
        assert by_date['2026-12-20']['import_filename'] == 'agmarknet_indore_dec.csv'


def test_ceda_missing_credentials_and_rate_limit_error_handling(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(ceda_svc.settings, 'ceda_api_token', '')

    with make_test_client(tmp_path, seed_genuine=False) as client:
        # 1. Missing credentials status & refusal to run live ingestion
        st = client.get('/api/v1/ingestion/ceda/status')
        assert st.status_code == 200
        assert st.json()['status'] == 'credentials_missing'
        assert st.json()['token_configured'] is False

        sync_res = client.post(
            '/api/v1/ingestion/ceda/sync',
            json={
                'commodities': ['Soybean'],
                'state': 'Maharashtra',
                'districts': ['Akola'],
                'from_date': '2025-01-01',
                'to_date': '2025-01-31',
            },
        )
        assert sync_res.status_code == 200
        assert sync_res.json()['status'] == 'credentials_missing'
        assert sync_res.json()['records_received'] == 0
        assert sync_res.json()['records_inserted'] == 0

    # 2. HTTP 429 retry + backoff + genuine normalization using MockTransport
    calls = {'commodities': 0}

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers.get('Authorization') == 'Bearer ceda-test-jwt'
        if request.url.path.endswith('/agmarknet/commodities'):
            calls['commodities'] += 1
            if calls['commodities'] == 1:
                return httpx.Response(429, headers={'Retry-After': '0'}, json={'message': 'rate limit'})
            return httpx.Response(200, json={'commodities': [{'id': 13, 'name': 'Soybean'}]})
        if request.url.path.endswith('/agmarknet/geographies'):
            return httpx.Response(
                200,
                json={
                    'geographies': [
                        {
                            'state_id': 27,
                            'state_name': 'Maharashtra',
                            'districts': [{'district_id': 501, 'district_name': 'Akola'}],
                        }
                    ]
                },
            )
        if request.url.path.endswith('/agmarknet/markets'):
            return httpx.Response(
                200,
                json={
                    'data': [
                        {
                            'census_state_id': 27,
                            'census_district_id': 501,
                            'market_id': 9001,
                            'market_name': 'Akola Krishi Utpanna Bazar',
                        }
                    ]
                },
            )
        if request.url.path.endswith('/agmarknet/prices'):
            return httpx.Response(
                200,
                json={
                    'data': [
                        {
                            'date': '2025-11-10',
                            'commodity_id': 13,
                            'census_state_id': 27,
                            'census_district_id': 501,
                            'market_id': 9001,
                            'min_price': 4300,
                            'max_price': 4650,
                            'modal_price': 4520,
                        }
                    ]
                },
            )
        if request.url.path.endswith('/agmarknet/quantities'):
            return httpx.Response(200, json={'data': []})  # Missing arrival quantity -> must stay NULL
        return httpx.Response(404)

    mock_http = httpx.Client(transport=httpx.MockTransport(handler))
    cache = ceda_svc.CedaMetadataCache()
    client_obj = ceda_svc.CedaApiClient(
        api_token='ceda-test-jwt',
        max_retries=2,
        cache=cache,
        sleep_fn=lambda _s: None,
        http_client=mock_http,
    )

    db_file = tmp_path / 'ceda_mock.db'
    eng = create_engine(f'sqlite:///{db_file.as_posix()}')
    Base.metadata.create_all(bind=eng)
    Sess = sessionmaker(bind=eng, autoflush=False, autocommit=False, expire_on_commit=False)
    with Sess() as db:
        out = ceda_svc.sync_ceda_market_data(
            db,
            commodity_names=['Soybean'],
            state_name='Maharashtra',
            district_names=['Akola'],
            from_date=date(2025, 11, 1),
            to_date=date(2025, 11, 15),
            client=client_obj,
        )
        assert out.status == 'completed'
        assert out.data_classification == 'genuine'
        assert out.records_inserted == 1
        assert out.missing_arrival_count == 1
        assert calls['commodities'] == 2  # Retried once on 429

    # 3. Persistent 429 raises rate_limited safely
    always_429 = httpx.Client(
        transport=httpx.MockTransport(lambda _r: httpx.Response(429, json={'message': 'limit'}))
    )
    failing_client = ceda_svc.CedaApiClient(
        api_token='ceda-test-jwt',
        max_retries=1,
        cache=ceda_svc.CedaMetadataCache(),
        sleep_fn=lambda _s: None,
        http_client=always_429,
    )
    st_err = failing_client.check_status()
    assert st_err.status == 'error'
    assert '429' in st_err.detail


def test_price_intelligence_forecasting_and_quality_report(tmp_path: Path):
    with make_test_client(tmp_path, seed_genuine=True) as client:
        # 1. 7D, 30D, 90D, 1Y genuine price intelligence
        intel_7 = client.get(
            '/api/v1/intelligence/prices',
            params={'commodity': 'wheat', 'mandi': 'MP-SEH-04', 'window_days': 7, 'data_classification': 'genuine'},
        )
        assert intel_7.status_code == 200
        assert len(intel_7.json()['observations']) == 7

        intel_90 = client.get(
            '/api/v1/intelligence/prices',
            params={'commodity': 'wheat', 'mandi': 'MP-SEH-04', 'window_days': 90, 'data_classification': 'genuine'},
        )
        assert intel_90.status_code == 200
        assert len(intel_90.json()['observations']) == 90

        # 2. Genuine 100-day series -> XGBoost rolling-origin evaluation
        fc_xgb = client.get(
            '/api/v1/intelligence/forecast',
            params={'commodity': 'wheat', 'mandi': 'MP-SEH-04'},
        )
        assert fc_xgb.status_code == 200
        xgb_body = fc_xgb.json()
        assert xgb_body['data_classification'] == 'genuine'
        assert xgb_body['model_status'] == 'xgboost_ready'
        assert xgb_body['observations_count'] == 100
        assert xgb_body['synthetic_records_excluded'] == 150
        assert xgb_body['evaluation']['folds_evaluated'] >= 4
        assert xgb_body['evaluation']['uncertainty_estimated'] is True

        # 3. Genuine 20-day sparse series -> Persistence baseline fallback
        fc_sparse = client.get(
            '/api/v1/intelligence/forecast',
            params={'commodity': 'onion', 'mandi': 'MH-YEO-05'},
        )
        assert fc_sparse.status_code == 200
        assert fc_sparse.json()['model_status'] == 'insufficient_data_baseline'
        assert fc_sparse.json()['observations_count'] == 20

        # 4. Legacy /api/v1/forecasts endpoint has no synthetic confidence_pct
        fc_list = client.get('/api/v1/forecasts', params={'commodity': 'wheat'})
        assert fc_list.status_code == 200
        assert all(row['confidence_pct'] is None for row in fc_list.json())

        # 5. Data quality report endpoint
        qr = client.get('/api/v1/ingestion/quality-report')
        assert qr.status_code == 200
        qr_body = qr.json()
        assert qr_body['genuine_records_count'] == 220
        assert qr_body['synthetic_demo_records_count'] == 5080
        assert qr_body['missing_arrival_pct'] is not None
        assert len(qr_body['target_vidarbha_coverage']) == 30  # 6 commodities x 5 Vidarbha districts


def test_grounded_advisor_normal_incomplete_and_missing_data(tmp_path: Path):
    with make_test_client(tmp_path, seed_genuine=True) as client:
        normal_res = client.post(
            '/api/v1/advisor/recommend',
            json={
                'user_role': 'farmer',
                'commodity': 'wheat',
                'preferred_mandi': 'MP-SEH-04',
                'quantity_qtl': 100,
                'selling_urgency': 'flexible',
                'storage_available': True,
                'expected_storage_duration_days': 30,
                'estimated_transport_cost_per_qtl': 45,
                'estimated_storage_cost_per_qtl_month': 32,
                'language': 'en',
                'question': 'Should I sell wheat today or store for 30 days?',
            },
        )
        assert normal_res.status_code == 200
        norm = normal_res.json()
        assert norm['data_classification'] == 'genuine'
        assert norm['data_sufficiency'] == 'sufficient'
        assert norm['relevant_market_data']['latest_arrival_tonnes'] is not None

        incomplete_hi = client.post(
            '/api/v1/advisor/recommend',
            json={
                'user_role': 'trader',
                'commodity': 'soybean',
                'preferred_mandi': 'MP-UJJ-02',
                'language': 'hi',
            },
        )
        assert incomplete_hi.status_code == 200
        inc = incomplete_hi.json()
        assert inc['language'] == 'hi'
        assert inc['data_sufficiency'] == 'partial'
        assert 'quantity_qtl' in inc['missing_inputs']

        missing_obs = client.post(
            '/api/v1/advisor/recommend',
            json={
                'user_role': 'procurement_agency',
                'commodity': 'paddy',
                'preferred_mandi': 'MH-NAS-01',
                'language': 'en',
            },
        )
        assert missing_obs.status_code == 200
        assert missing_obs.json()['data_sufficiency'] == 'insufficient'
        assert missing_obs.json()['suggested_decision'] == 'wait_for_more_information'


def test_grounded_advisor_gemini_integration_mocked(tmp_path: Path, monkeypatch):
    class FakeModels:
        def generate_content(self, **_kwargs):
            return SimpleNamespace(
                text=(
                    '{"current_market_situation": "Actual genuine Wheat modal price at Sehore on 2026-12-10.",'
                    '"relevant_price_trend": "Observed actuals vs rolling-origin XGBoost projection.",'
                    '"suggested_decision": "consider_storing",'
                    '"reasons": ["Rolling-origin evaluation uses genuine historical records."],'
                    '"potential_risks": ["Arrival spikes can compress prices; no profits guaranteed."],'
                    '"important_assumptions": ["Based on genuine CSV observations and user storage assumptions."]}'
                )
            )

    class FakeClient:
        def __init__(self, api_key: str, **_kwargs):
            assert api_key == 'test-key-not-real'
            self.models = FakeModels()

    monkeypatch.setattr(advisor_svc.settings, 'gemini_api_key', 'test-key-not-real')
    monkeypatch.setattr(advisor_svc, 'genai', SimpleNamespace(Client=FakeClient))
    monkeypatch.setattr(advisor_svc, 'GENAI_SDK_AVAILABLE', True)

    with make_test_client(tmp_path, seed_genuine=True) as client:
        res = client.post(
            '/api/v1/advisor/recommend',
            json={
                'user_role': 'farmer',
                'commodity': 'wheat',
                'preferred_mandi': 'MP-SEH-04',
                'quantity_qtl': 100,
                'selling_urgency': 'flexible',
                'storage_available': True,
                'expected_storage_duration_days': 30,
                'estimated_transport_cost_per_qtl': 45,
                'estimated_storage_cost_per_qtl_month': 32,
                'language': 'en',
                'question': 'Should I store wheat?',
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body['gemini_used'] is True
        assert body['generation_mode'] == 'gemini_api'
        assert body['data_classification'] == 'genuine'
        assert body['relevant_market_data']['observation_date'] == '2026-12-10'


def test_genuine_parquet_loading_and_six_commodities_coverage(tmp_path: Path):
    with make_test_client(tmp_path, seed_genuine=False, use_genuine_parquet=True) as client:
        health = client.get('/api/v1/health')
        assert health.status_code == 200
        h = health.json()
        assert h['status'] == 'ok'
        assert h['genuine_dataset_available'] is True
        assert h['parquet_genuine_records'] == 372162
        assert h['genuine_price_records'] == 372162
        assert h['soybean_model_available'] is True

        comps = client.get('/api/v1/comparisons/commodities', params={'data_classification': 'genuine'})
        assert comps.status_code == 200
        rows = comps.json()
        slugs = {r['commodity_slug'] for r in rows}
        assert slugs == {'soybean', 'wheat', 'cotton', 'maize', 'tur', 'chana'}
        assert sum(r['observations_count'] for r in rows) == 372162
        # AGMARKNET processed dataset has no arrival quantity; never fabricate 0
        assert all(r['reported_arrivals_tonnes'] is None for r in rows)
        assert all(r['latest_modal_price'] is not None for r in rows)


def test_genuine_mode_never_falls_back_to_synthetic_on_non_maharashtra_filter(tmp_path: Path):
    with make_test_client(tmp_path, seed_genuine=False, use_genuine_parquet=True) as client:
        res_prices = client.get(
            '/api/v1/prices',
            params={'commodity': 'wheat', 'state': 'Madhya Pradesh', 'data_classification': 'genuine'},
        )
        assert res_prices.status_code == 200
        assert res_prices.json()['total'] == 0
        assert res_prices.json()['items'] == []

        res_mandis = client.get(
            '/api/v1/comparisons/mandis',
            params={'commodity': 'soybean', 'state': 'Madhya Pradesh', 'data_classification': 'genuine'},
        )
        assert res_mandis.status_code == 200
        assert res_mandis.json() == []


def test_soybean_xgboost_model_inference_horizon_and_replay_parity(tmp_path: Path):
    with make_test_client(tmp_path, seed_genuine=False, use_genuine_parquet=True) as client:
        fc = client.get(
            '/api/v1/intelligence/forecast',
            params={'commodity': 'soybean', 'mandi': 'MH-WAS-WASHIM'},
        )
        assert fc.status_code == 200
        body = fc.json()
        assert body['model_status'] == 'xgboost_ready'
        assert body['mandi_code'] == 'MH-WAS-WASHIM'
        assert body['origin_date'] == '2025-12-31'
        assert body['last_observed_modal_price'] == 5850.0
        assert body['predicted_delta'] is not None
        assert body['predicted_modal_price'] == round(
            body['last_observed_modal_price'] + body['predicted_delta'], 2
        )
        assert 'next available market observation within 1' in body['forecast_horizon_label'].lower()
        assert 'not a guaranteed fixed 7' in body['forecast_horizon_label'].lower()
        assert len(body['forecast_horizon']) == 1
        assert body['evaluation']['beats_baseline'] is True

        # Check saved OOS test_predictions.csv alignment for Washim Yellow|FAQ
        pred_csv = BACKEND_DIR.parent / 'models' / 'soybean' / 'test_predictions.csv'
        with pred_csv.open('r', encoding='utf-8') as f:
            washim_rows = [
                r
                for r in csv.DictReader(f)
                if r['District'] == 'Washim' and r['Market'] == 'Washim' and r['Variety'] == 'Yellow' and r['Grade'] == 'FAQ'
            ]
        assert len(washim_rows) > 0
        assert body['evaluation']['test_observations'] == len(washim_rows)
        backtest_by_target = {pt['observation_date']: pt for pt in body['backtest']}
        last_csv_row = washim_rows[-1]
        assert last_csv_row['Target_Date'] in backtest_by_target
        matched = backtest_by_target[last_csv_row['Target_Date']]
        assert matched['actual_modal_price'] == float(last_csv_row['Actual_Future_Modal_Price'])
        assert matched['model_predicted_price'] == float(last_csv_row['Predicted_Modal_Price'])


def test_soybean_unsupported_mandi_and_other_commodities_unavailable(tmp_path: Path):
    from app.services.soybean_forecaster import predict_soybean_series
    from app.services.genuine_parquet import resolve_apmc_code

    with make_test_client(tmp_path, seed_genuine=False, use_genuine_parquet=True) as client:
        # 1. All 5 non-Soybean commodities must honestly return unavailable (never fake XGBoost)
        for slug in ('wheat', 'cotton', 'maize', 'tur', 'chana'):
            res = client.get('/api/v1/intelligence/forecast', params={'commodity': slug})
            assert res.status_code == 200
            assert res.json()['model_status'] == 'unavailable'
            assert res.json()['forecast_horizon'] == []

        # 2. Unsupported/omitted Tier-3 Soybean market (not in trained Tier-1/2 markets)
        akole_meta = resolve_apmc_code('Akole')
        assert akole_meta is not None
        res_tier3 = client.get(
            '/api/v1/intelligence/forecast',
            params={'commodity': 'soybean', 'mandi': akole_meta['apmc_code']},
        )
        assert res_tier3.status_code == 200
        assert res_tier3.json()['model_status'] == 'unavailable'
        assert 'eligible tier-1/tier-2' in res_tier3.json()['status_reason'].lower()

        # 3. Direct function check for unknown APMC code returns explicit unavailable
        unknown_rep = predict_soybean_series(apmc_code='MH-XXX-DOESNOTEXIST')
        assert unknown_rep.model_status == 'unavailable'


def test_genuine_intelligence_district_benchmarks_and_seasonality(tmp_path: Path):
    with make_test_client(tmp_path, seed_genuine=False, use_genuine_parquet=True) as client:
        for slug in ('soybean', 'maize', 'tur', 'chana', 'wheat', 'cotton'):
            res = client.get(
                '/api/v1/intelligence/prices',
                params={'commodity': slug, 'window_days': 30, 'data_classification': 'genuine'},
            )
            assert res.status_code == 200
            body = res.json()
            assert body['commodity_slug'] == slug
            assert len(body['observations']) > 0
            assert all(obs['arrival_tonnes'] is None for obs in body['observations'])
            assert len(body['district_benchmarks']) > 0
            assert len(body['monthly_price_seasonality']) == 12


def test_genuine_advisor_uses_parquet_and_soybean_model(tmp_path: Path):
    with make_test_client(tmp_path, seed_genuine=False, use_genuine_parquet=True) as client:
        soy_res = client.post(
            '/api/v1/advisor/recommend',
            json={
                'user_role': 'farmer',
                'commodity': 'soybean',
                'preferred_mandi': 'MH-WAS-WASHIM',
                'quantity_qtl': 40,
                'selling_urgency': 'flexible',
                'storage_available': True,
                'expected_storage_duration_days': 30,
                'language': 'en',
                'question': 'What is my next-observation forecast and market situation in Washim?',
            },
        )
        assert soy_res.status_code == 200
        soy_body = soy_res.json()
        assert soy_body['data_classification'] == 'genuine'
        assert soy_body['relevant_market_data']['latest_modal_price'] == 5850.0
        assert soy_body['relevant_market_data']['observation_date'] == '2025-12-31'
        assert soy_body['relevant_market_data']['latest_arrival_tonnes'] is None
        assert soy_body['relevant_market_data']['forecast_status'] == 'xgboost_ready'

        tur_res = client.post(
            '/api/v1/advisor/recommend',
            json={
                'user_role': 'trader',
                'commodity': 'tur',
                'language': 'en',
                'question': 'Compare Tur spot market situation.',
            },
        )
        assert tur_res.status_code == 200
        assert tur_res.json()['relevant_market_data']['forecast_status'] == 'unavailable'
        assert tur_res.json()['relevant_market_data']['latest_modal_price'] is not None


def test_missing_genuine_parquet_returns_explicit_503_error(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(settings, 'genuine_parquet_path', str(tmp_path / 'missing_dataset.parquet'))
    with make_test_client(tmp_path, seed_genuine=False, use_genuine_parquet=True) as client:
        health = client.get('/api/v1/health')
        assert health.status_code == 200
        assert health.json()['status'] == 'degraded'
        assert health.json()['genuine_dataset_available'] is False

        comps = client.get('/api/v1/comparisons/commodities', params={'data_classification': 'genuine'})
        assert comps.status_code == 503
        assert comps.json()['error']['code'] == 'GENUINE_DATASET_UNAVAILABLE'


def test_missing_soybean_model_returns_explicit_503_error(tmp_path: Path, monkeypatch):
    empty_model_dir = tmp_path / 'empty_models'
    empty_model_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(settings, 'soybean_model_dir', str(empty_model_dir))
    with make_test_client(tmp_path, seed_genuine=False, use_genuine_parquet=True) as client:
        res = client.get(
            '/api/v1/intelligence/forecast',
            params={'commodity': 'soybean', 'mandi': 'MH-WAS-WASHIM'},
        )
        assert res.status_code == 503
        assert res.json()['error']['code'] == 'MODEL_ARTIFACT_UNAVAILABLE'
