"""CEDA Agri Market Data API client (Ashoka University).

Strictly follows the verified OpenAPI 3.0.0 specification at
https://api.ceda.ashoka.edu.in/documentation/swagger-ui-init.js:
  - GET  /agmarknet/commodities
  - GET  /agmarknet/geographies
  - POST /agmarknet/markets
  - POST /agmarknet/prices
  - POST /agmarknet/quantities

Never fabricates responses or executes live ingestion when CEDA_API_TOKEN is absent.
Attribution required when serving CEDA data:
  CEDA Agri Market Data (CEDA-AMD), Centre for Economic Data & Analysis, Ashoka University
"""

from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
import time
from typing import Any, Literal
import httpx
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from app.config import settings
from app.models import IngestionLog
from app.schemas import CedaStatusOut, IngestionResultOut, IngestionRowError, MarketPriceCreate
from app.services.ingestion import _parse_date, upsert_single_observation

CEDA_ATTRIBUTION = (
    'CEDA Agri Market Data (CEDA-AMD), Centre for Economic Data & Analysis, '
    'Ashoka University (https://ceda.ashoka.edu.in/agmarknet)'
)


class CedaCommodityItem(BaseModel):
    id: int
    name: str


class CedaDistrictItem(BaseModel):
    district_id: int
    district_name: str


class CedaGeographyItem(BaseModel):
    state_id: int
    state_name: str
    districts: list[CedaDistrictItem] = Field(default_factory=list)


class CedaMarketsRequest(BaseModel):
    commodity_id: int
    state_id: int
    district_id: int
    indicator: Literal['price', 'quantity'] = 'price'


class CedaMarketItem(BaseModel):
    census_state_id: int
    census_district_id: int
    market_id: int
    market_name: str


class CedaSeriesRequest(BaseModel):
    commodity_id: int
    state_id: int
    district_id: list[int] | None = None
    market_id: list[int] | None = None
    from_date: date
    to_date: date


class CedaPriceItem(BaseModel):
    date: date
    commodity_id: int
    census_state_id: int
    census_district_id: int
    market_id: int
    min_price: float | None = None
    max_price: float | None = None
    modal_price: float


class CedaQuantityItem(BaseModel):
    date: date
    commodity_id: int
    census_state_id: int
    census_district_id: int
    market_id: int
    quantity: float | None = None


class CedaApiError(RuntimeError):
    def __init__(self, error_type: str, message: str, status_code: int | None = None):
        super().__init__(message)
        self.error_type = error_type
        self.status_code = status_code


@dataclass
class _CacheEntry:
    expires_at: float
    value: Any


class CedaMetadataCache:
    """Simple TTL metadata cache to respect CEDA rate limits (~40 req/hr)."""

    def __init__(self, ttl_seconds: int = 3600):
        self.ttl_seconds = ttl_seconds
        self._store: dict[str, _CacheEntry] = {}

    def get(self, key: str) -> Any | None:
        entry = self._store.get(key)
        if not entry:
            return None
        if time.monotonic() >= entry.expires_at:
            self._store.pop(key, None)
            return None
        return entry.value

    def set(self, key: str, value: Any) -> None:
        self._store[key] = _CacheEntry(expires_at=time.monotonic() + self.ttl_seconds, value=value)

    def clear(self) -> None:
        self._store.clear()


_METADATA_CACHE = CedaMetadataCache(ttl_seconds=3600)


def date_range_batches(from_date: date, to_date: date, chunk_days: int = 90) -> list[tuple[date, date]]:
    if from_date > to_date:
        raise ValueError('from_date cannot exceed to_date')
    batches: list[tuple[date, date]] = []
    cursor = from_date
    while cursor <= to_date:
        end = min(to_date, cursor + timedelta(days=chunk_days - 1))
        batches.append((cursor, end))
        cursor = end + timedelta(days=1)
    return batches


class CedaApiClient:
    def __init__(
        self,
        api_token: str | None = None,
        base_url: str | None = None,
        timeout_seconds: float | None = None,
        max_retries: int | None = None,
        cache: CedaMetadataCache | None = None,
        sleep_fn=time.sleep,
        http_client: httpx.Client | None = None,
    ):
        self.api_token = (settings.ceda_api_token if api_token is None else api_token).strip()
        self.base_url = (base_url or settings.ceda_base_url).rstrip('/')
        self.timeout_seconds = timeout_seconds or settings.ceda_timeout_seconds
        self.max_retries = max_retries if max_retries is not None else settings.ceda_max_retries
        self.cache = cache or _METADATA_CACHE
        self._sleep = sleep_fn
        self._external_client = http_client

    @property
    def has_token(self) -> bool:
        return bool(self.api_token)

    def _request(self, method: str, path: str, json_body: dict[str, Any] | None = None) -> dict[str, Any]:
        if not self.has_token:
            raise CedaApiError(
                'credentials_missing',
                'CEDA_API_TOKEN is not configured; live requests to CEDA API are disabled.',
                status_code=401,
            )

        url = f'{self.base_url}{path}'
        headers = {
            'Authorization': f'Bearer {self.api_token}',
            'Accept': 'application/json',
        }
        attempts = max(1, self.max_retries + 1)

        for attempt in range(attempts):
            try:
                if self._external_client is not None:
                    resp = self._external_client.request(
                        method,
                        url,
                        json=json_body,
                        headers=headers,
                        timeout=self.timeout_seconds,
                    )
                else:
                    with httpx.Client(timeout=self.timeout_seconds) as client:
                        resp = client.request(method, url, json=json_body, headers=headers)
            except httpx.TimeoutException as exc:
                if attempt < attempts - 1:
                    self._sleep(min(8.0, 1.5 * (2**attempt)))
                    continue
                raise CedaApiError('timeout', f'CEDA API request timed out: {exc}') from exc
            except httpx.HTTPError as exc:
                if attempt < attempts - 1:
                    self._sleep(min(8.0, 1.5 * (2**attempt)))
                    continue
                raise CedaApiError('network_error', f'CEDA API transport error: {exc}') from exc

            if resp.status_code == 429:
                if attempt < attempts - 1:
                    retry_after_raw = resp.headers.get('Retry-After', '').strip()
                    wait_sec = float(retry_after_raw) if retry_after_raw.isdigit() else float(2 ** (attempt + 1))
                    self._sleep(min(30.0, wait_sec))
                    continue
                raise CedaApiError(
                    'rate_limited',
                    'CEDA API rate limit exceeded (HTTP 429 Too Many Requests).',
                    status_code=429,
                )

            if resp.status_code in (401, 403):
                raise CedaApiError(
                    'unauthorized',
                    f'CEDA API rejected authentication token (HTTP {resp.status_code}).',
                    status_code=resp.status_code,
                )

            if resp.status_code >= 500:
                if attempt < attempts - 1:
                    self._sleep(min(8.0, 1.5 * (2**attempt)))
                    continue
                raise CedaApiError(
                    'upstream_error',
                    f'CEDA API server error (HTTP {resp.status_code}).',
                    status_code=resp.status_code,
                )

            if resp.status_code >= 400:
                raise CedaApiError(
                    'bad_request',
                    f'CEDA API returned HTTP {resp.status_code}: {resp.text[:250]}',
                    status_code=resp.status_code,
                )

            try:
                data = resp.json()
            except ValueError as exc:
                raise CedaApiError('invalid_response', f'CEDA API returned invalid JSON: {exc}') from exc

            if not isinstance(data, dict):
                raise CedaApiError('invalid_response', 'Unexpected CEDA API response structure.')
            return data

        raise CedaApiError('network_error', 'Exhausted CEDA API retry budget.')

    def get_commodities(self, use_cache: bool = True) -> list[CedaCommodityItem]:
        if use_cache:
            cached = self.cache.get('commodities')
            if cached is not None:
                return cached
        payload = self._request('GET', '/agmarknet/commodities')
        items = [CedaCommodityItem.model_validate(item) for item in payload.get('commodities', [])]
        self.cache.set('commodities', items)
        return items

    def get_geographies(self, use_cache: bool = True) -> list[CedaGeographyItem]:
        if use_cache:
            cached = self.cache.get('geographies')
            if cached is not None:
                return cached
        payload = self._request('GET', '/agmarknet/geographies')
        items = [CedaGeographyItem.model_validate(item) for item in payload.get('geographies', [])]
        self.cache.set('geographies', items)
        return items

    def get_markets(
        self,
        req: CedaMarketsRequest,
        use_cache: bool = True,
    ) -> list[CedaMarketItem]:
        cache_key = f'markets:{req.commodity_id}:{req.state_id}:{req.district_id}:{req.indicator}'
        if use_cache:
            cached = self.cache.get(cache_key)
            if cached is not None:
                return cached
        payload = self._request('POST', '/agmarknet/markets', json_body=req.model_dump(mode='json'))
        items = [CedaMarketItem.model_validate(item) for item in payload.get('data', [])]
        self.cache.set(cache_key, items)
        return items

    def get_prices(self, req: CedaSeriesRequest) -> list[CedaPriceItem]:
        payload = self._request(
            'POST',
            '/agmarknet/prices',
            json_body=req.model_dump(mode='json', exclude_none=True),
        )
        return [CedaPriceItem.model_validate(item) for item in payload.get('data', [])]

    def get_quantities(self, req: CedaSeriesRequest) -> list[CedaQuantityItem]:
        payload = self._request(
            'POST',
            '/agmarknet/quantities',
            json_body=req.model_dump(mode='json', exclude_none=True),
        )
        return [CedaQuantityItem.model_validate(item) for item in payload.get('data', [])]

    def check_status(self) -> CedaStatusOut:
        cached_comms = self.cache.get('commodities') or []
        cached_geos = self.cache.get('geographies') or []
        if not self.has_token:
            return CedaStatusOut(
                base_url=self.base_url,
                status='credentials_missing',
                token_configured=False,
                attribution=CEDA_ATTRIBUTION,
                cached_commodities=len(cached_comms),
                cached_states=len(cached_geos),
                detail='CEDA_API_TOKEN is not set. Register at https://ceda.ashoka.edu.in/data-portal/ and configure CEDA_API_TOKEN to enable authenticated sync.',
            )

        try:
            comms = self.get_commodities(use_cache=False)
            return CedaStatusOut(
                base_url=self.base_url,
                status='connected',
                token_configured=True,
                attribution=CEDA_ATTRIBUTION,
                cached_commodities=len(comms),
                cached_states=len(cached_geos),
                detail=f'Authenticated CEDA API connection verified ({len(comms)} commodities indexed).',
            )
        except CedaApiError as exc:
            return CedaStatusOut(
                base_url=self.base_url,
                status='error',
                token_configured=True,
                attribution=CEDA_ATTRIBUTION,
                cached_commodities=len(cached_comms),
                cached_states=len(cached_geos),
                detail=str(exc),
            )


def sync_ceda_market_data(
    db: Session,
    commodity_names: list[str],
    state_name: str,
    district_names: list[str],
    from_date: date,
    to_date: date,
    client: CedaApiClient | None = None,
) -> IngestionResultOut:
    """
    Fetch genuine historical prices & arrivals from CEDA API into SQLAlchemy models.
    Never executes live ingestion when CEDA_API_TOKEN is missing.
    """
    ceda = client or CedaApiClient()
    if not ceda.has_token:
        detail = 'CEDA_API_TOKEN is missing; live CEDA ingestion skipped.'
        db.add(
            IngestionLog(
                source_name='ceda_agmarknet_api',
                source_type='official_api',
                data_classification='genuine',
                is_historical=True,
                status='credentials_missing',
                records_received=0,
                records_inserted=0,
                records_skipped_duplicate=0,
                records_failed=0,
                detail=detail,
            )
        )
        db.commit()
        return IngestionResultOut(
            source_name='ceda_agmarknet_api',
            source_type='official_api',
            data_classification='genuine',
            is_historical=True,
            status='credentials_missing',
            records_received=0,
            records_inserted=0,
            records_skipped_duplicate=0,
            records_failed=0,
            detail=detail,
            errors=[],
        )

    try:
        all_comms = ceda.get_commodities()
        all_geos = ceda.get_geographies()
    except CedaApiError as exc:
        detail = f'CEDA metadata lookup failed: {exc}'
        db.add(
            IngestionLog(
                source_name='ceda_agmarknet_api',
                source_type='official_api',
                data_classification='genuine',
                is_historical=True,
                status='error',
                records_received=0,
                records_inserted=0,
                records_skipped_duplicate=0,
                records_failed=0,
                detail=detail,
            )
        )
        db.commit()
        return IngestionResultOut(
            source_name='ceda_agmarknet_api',
            source_type='official_api',
            data_classification='genuine',
            is_historical=True,
            status='error',
            records_received=0,
            records_inserted=0,
            records_skipped_duplicate=0,
            records_failed=0,
            detail=detail,
            errors=[],
        )

    state_obj = next((g for g in all_geos if g.state_name.strip().lower() == state_name.strip().lower()), None)
    if not state_obj:
        raise CedaApiError('bad_request', f"State '{state_name}' not found in CEDA geographies.")

    target_districts = [
        d for d in state_obj.districts if d.district_name.strip().lower() in {x.strip().lower() for x in district_names}
    ]
    target_comms = [
        c for c in all_comms if c.name.strip().lower() in {x.strip().lower() for x in commodity_names}
    ]

    received = 0
    inserted = 0
    skipped_dup = 0
    failed = 0
    invalid_price_count = 0
    missing_arrival_count = 0
    errors: list[IngestionRowError] = []
    fetch_ts = datetime.now(timezone.utc)

    for comm in target_comms:
        for dist in target_districts:
            try:
                markets = ceda.get_markets(
                    CedaMarketsRequest(
                        commodity_id=comm.id,
                        state_id=state_obj.state_id,
                        district_id=dist.district_id,
                        indicator='price',
                    )
                )
            except CedaApiError as exc:
                failed += 1
                errors.append(IngestionRowError(row_number=0, reason=f'{comm.name}/{dist.district_name}: {exc}'))
                continue

            market_map = {m.market_id: m.market_name for m in markets}
            if not market_map:
                continue

            for batch_start, batch_end in date_range_batches(from_date, to_date, chunk_days=90):
                req = CedaSeriesRequest(
                    commodity_id=comm.id,
                    state_id=state_obj.state_id,
                    district_id=[dist.district_id],
                    market_id=list(market_map.keys()),
                    from_date=batch_start,
                    to_date=batch_end,
                )
                try:
                    price_items = ceda.get_prices(req)
                    qty_items = ceda.get_quantities(req)
                except CedaApiError as exc:
                    failed += 1
                    errors.append(
                        IngestionRowError(
                            row_number=0,
                            reason=f'{comm.name}/{dist.district_name} ({batch_start}..{batch_end}): {exc}',
                        )
                    )
                    continue

                qty_by_key = {(q.date, q.market_id): q.quantity for q in qty_items}
                for idx, p in enumerate(price_items, start=1):
                    received += 1
                    arr_qty = qty_by_key.get((p.date, p.market_id), None)
                    if arr_qty is None:
                        missing_arrival_count += 1
                    try:
                        payload = MarketPriceCreate(
                            commodity=comm.name,
                            variety='AGMARKNET',
                            mandi=market_map.get(p.market_id, f'CEDA Market {p.market_id}'),
                            district=dist.district_name,
                            state=state_obj.state_name,
                            observation_date=_parse_date(p.date),
                            min_price=p.min_price,
                            max_price=p.max_price,
                            modal_price=p.modal_price,
                            arrival_tonnes=arr_qty,
                            source='ceda_agmarknet_api',
                            source_type='official_api',
                            data_classification='genuine',
                            is_historical=True,
                            fetch_timestamp=fetch_ts,
                        )
                        was_inserted, _ = upsert_single_observation(
                            db,
                            payload,
                            apmc_code=f'CEDA-{state_obj.state_id}-{p.market_id}',
                        )
                        if was_inserted:
                            inserted += 1
                        else:
                            skipped_dup += 1
                    except Exception as exc:
                        failed += 1
                        invalid_price_count += 1
                        errors.append(IngestionRowError(row_number=idx, reason=str(exc)))

    status = 'completed' if failed == 0 else ('partial_success' if inserted > 0 else 'error')
    detail = (
        f'CEDA sync: {received} received, {inserted} genuine inserted, '
        f'{skipped_dup} duplicates skipped, {failed} failed.'
    )
    db.add(
        IngestionLog(
            source_name='ceda_agmarknet_api',
            source_type='official_api',
            data_classification='genuine',
            is_historical=True,
            status=status,
            records_received=received,
            records_inserted=inserted,
            records_skipped_duplicate=skipped_dup,
            records_failed=failed,
            detail=detail,
        )
    )
    db.commit()

    return IngestionResultOut(
        source_name='ceda_agmarknet_api',
        source_type='official_api',
        data_classification='genuine',
        is_historical=True,
        status=status,
        records_received=received,
        records_inserted=inserted,
        records_skipped_duplicate=skipped_dup,
        records_failed=failed,
        invalid_price_count=invalid_price_count,
        missing_arrival_count=missing_arrival_count,
        detail=detail,
        errors=errors[:25],
    )
