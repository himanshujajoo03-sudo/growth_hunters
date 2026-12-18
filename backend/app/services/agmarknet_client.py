from datetime import datetime, timezone
import httpx
from sqlalchemy.orm import Session
from app.config import settings
from app.models import IngestionLog
from app.schemas import IngestionResultOut, IngestionRowError, MarketPriceCreate, parse_optional_float
from app.services.ingestion import _parse_date, ingest_csv_content, upsert_single_observation

OGD_BASE_URL = 'https://api.data.gov.in/resource'


def sync_from_official_ogd_or_fallback(
    db: Session,
    commodity_filter: str | None = None,
    state_filter: str | None = None,
    limit: int = 100,
    fallback_to_csv: bool = True,
) -> IngestionResultOut:
    """
    Attempt to sync daily APMC mandi prices from the official Government of India
    OGD Platform (data.gov.in, resource 9ef84268-d588-465a-a308-a864a43d0070).

    Never fabricates official API success: if DATA_GOV_API_KEY is absent or the
    upstream endpoint fails/times out, logs the real failure reason and either
    executes the historical CSV fallback or returns the honest error status.
    """
    api_key = settings.data_gov_api_key.strip()
    resource_id = settings.data_gov_resource_id.strip()

    if not api_key:
        reason = (
            'DATA_GOV_API_KEY is not configured. Official data.gov.in OGD API '
            f'(resource {resource_id}) requires a registered API key.'
        )
        return _handle_official_failure(db, reason, fallback_to_csv)

    params: dict[str, str | int] = {
        'api-key': api_key,
        'format': 'json',
        'limit': limit,
    }
    if commodity_filter:
        params['filters[commodity]'] = commodity_filter
    if state_filter:
        params['filters[state]'] = state_filter

    url = f'{OGD_BASE_URL}/{resource_id}'
    try:
        with httpx.Client(timeout=12.0) as client:
            resp = client.get(url, params=params)
            resp.raise_for_status()
            payload = resp.json()
    except httpx.HTTPError as exc:
        reason = f'Official data.gov.in request failed: {exc.__class__.__name__}: {exc}'
        return _handle_official_failure(db, reason, fallback_to_csv)
    except ValueError as exc:
        reason = f'Official data.gov.in returned invalid JSON: {exc}'
        return _handle_official_failure(db, reason, fallback_to_csv)

    records = payload.get('records')
    if not isinstance(records, list):
        reason = 'Official data.gov.in response lacked a valid records list.'
        return _handle_official_failure(db, reason, fallback_to_csv)

    inserted = 0
    skipped_dup = 0
    failed = 0
    errors: list[IngestionRowError] = []
    fetch_ts = datetime.now(timezone.utc)

    for idx, rec in enumerate(records, start=1):
        try:
            modal_val = parse_optional_float(rec.get('modal_price'))
            if modal_val is None:
                raise ValueError('modal_price missing in OGD record')

            price_payload = MarketPriceCreate(
                commodity=str(rec.get('commodity') or ''),
                variety=str(rec.get('variety') or 'FAQ'),
                mandi=str(rec.get('market') or ''),
                district=str(rec.get('district') or ''),
                state=str(rec.get('state') or ''),
                observation_date=_parse_date(rec.get('arrival_date')),
                min_price=rec.get('min_price'),
                max_price=rec.get('max_price'),
                modal_price=modal_val,
                arrival_tonnes=rec.get('arrivals'),  # Preserved as None if omitted
                source=f'data.gov.in/{resource_id}',
                source_type='official_api',
                data_classification='genuine',
                is_historical=False,
                fetch_timestamp=fetch_ts,
            )
            was_inserted, _ = upsert_single_observation(db, price_payload)
            if was_inserted:
                inserted += 1
            else:
                skipped_dup += 1
        except Exception as exc:
            failed += 1
            errors.append(IngestionRowError(row_number=idx, reason=str(exc)))

    detail = (
        f'Synced {len(records)} official records from data.gov.in/{resource_id}: '
        f'{inserted} inserted, {skipped_dup} duplicates skipped, {failed} failed.'
    )
    db.add(
        IngestionLog(
            source_name=f'data.gov.in/{resource_id}',
            source_type='official_api',
            is_historical=False,
            status='completed' if failed == 0 else 'partial_success',
            records_received=len(records),
            records_inserted=inserted,
            records_skipped_duplicate=skipped_dup,
            records_failed=failed,
            detail=detail,
        )
    )
    db.commit()

    return IngestionResultOut(
        source_name=f'data.gov.in/{resource_id}',
        source_type='official_api',
        data_classification='genuine',
        is_historical=False,
        status='completed' if failed == 0 else 'partial_success',
        records_received=len(records),
        records_inserted=inserted,
        records_skipped_duplicate=skipped_dup,
        records_failed=failed,
        detail=detail,
        errors=errors[:25],
    )


def _handle_official_failure(
    db: Session,
    reason: str,
    fallback_to_csv: bool,
) -> IngestionResultOut:
    db.add(
        IngestionLog(
            source_name=f'data.gov.in/{settings.data_gov_resource_id}',
            source_type='official_api',
            data_classification='genuine',
            is_historical=False,
            status='unavailable',
            records_received=0,
            records_inserted=0,
            records_skipped_duplicate=0,
            records_failed=0,
            detail=reason,
        )
    )
    db.commit()

    if fallback_to_csv and settings.historical_csv_path.exists():
        result = ingest_csv_content(
            db,
            settings.historical_csv_path.read_text(encoding='utf-8'),
            source_name='historical_agmarknet_csv_fallback',
            source_type='historical_csv',
            data_classification='synthetic_demo',
            import_filename=settings.historical_csv_path.name,
            is_historical=True,
        )
        result.status = 'fallback_synthetic_demo_csv'
        result.detail = f'{reason} Fell back to SYNTHETIC DEMO CSV import. {result.detail}'
        return result

    return IngestionResultOut(
        source_name=f'data.gov.in/{settings.data_gov_resource_id}',
        source_type='official_api',
        data_classification='genuine',
        is_historical=False,
        status='unavailable',
        records_received=0,
        records_inserted=0,
        records_skipped_duplicate=0,
        records_failed=0,
        detail=reason,
        errors=[],
    )
