import csv
import io
import re
from datetime import date, datetime, timezone
from pathlib import Path
from sqlalchemy import delete, select
from sqlalchemy.orm import Session
from app.models import Commodity, Forecast, IngestionLog, Mandi, MarketArrival, MarketPrice
from app.schemas import (
    DataClassification,
    IngestionResultOut,
    IngestionRowError,
    MarketPriceCreate,
    parse_optional_float,
)

HEADER_ALIASES: dict[str, tuple[str, ...]] = {
    'commodity': ('commodity', 'commodity_name'),
    'mandi': ('mandi', 'mandi_name', 'market', 'market_name', 'apmc'),
    'district': ('district', 'district_name'),
    'state': ('state', 'state_name'),
    'observation_date': ('observation_date', 'arrival_date', 'price_date', 'reported_date', 'date'),
    'modal_price': ('modal_price', 'modal_x0020_price', 'modal price (rs./quintal)', 'modal'),
}

COMMODITY_NAME_ALIASES: dict[str, tuple[str, str]] = {
    'soyabean': ('soybean', 'Soybean'),
    'soybean': ('soybean', 'Soybean'),
    'wheat': ('wheat', 'Wheat'),
    'cotton': ('cotton', 'Cotton'),
    'maize': ('maize', 'Maize'),
    'arhar (tur/red gram)(whole)': ('tur', 'Tur'),
    'arhar': ('tur', 'Tur'),
    'tur': ('tur', 'Tur'),
    'bengal gram (gram)(whole)': ('chana', 'Chana'),
    'chana': ('chana', 'Chana'),
}


def _slugify(text: str) -> str:
    return re.sub(r'[^a-z0-9]+', '-', text.strip().lower()).strip('-')


def _parse_date(raw: object) -> date:
    if isinstance(raw, date) and not isinstance(raw, datetime):
        return raw
    text = str(raw or '').strip()
    if not text:
        raise ValueError('observation_date is required')
    for fmt in ('%Y-%m-%d', '%d/%m/%Y', '%d-%m-%Y', '%Y/%m/%d', '%d-%b-%Y', '%d %b %Y'):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    raise ValueError(f'Invalid observation_date format: {text!r}')


def _validate_required_csv_headers(fieldnames: list[str]) -> None:
    lowered = {f.strip().lower() for f in fieldnames if f}
    missing = [
        canonical
        for canonical, aliases in HEADER_ALIASES.items()
        if not any(alias in lowered for alias in aliases)
    ]
    if missing:
        raise ValueError(
            f'CSV is missing required column(s): {", ".join(missing)}. '
            'Expected AGMARKNET or CEDA market price headers.'
        )


def _normalize_row(raw_row: dict[str, str | None]) -> dict[str, object]:
    lowered = {
        str(k).strip().lower(): (v.strip() if isinstance(v, str) else v)
        for k, v in raw_row.items()
        if k is not None
    }

    def pick(*keys: str) -> str | None:
        for key in keys:
            val = lowered.get(key)
            if val is not None and str(val).strip() != '':
                return str(val).strip()
        return None

    def pick_raw(*keys: str) -> str | None:
        for key in keys:
            if key in lowered:
                return lowered[key]
        return None

    raw_com = pick(*HEADER_ALIASES['commodity'])
    if raw_com and raw_com.lower() in COMMODITY_NAME_ALIASES:
        raw_com = COMMODITY_NAME_ALIASES[raw_com.lower()][1]

    return {
        'commodity': raw_com,
        'variety': pick('variety', 'commodity_variety') or 'FAQ',
        'mandi': pick(*HEADER_ALIASES['mandi']),
        'apmc_code': pick('apmc_code', 'market_code', 'market_id'),
        'district': pick(*HEADER_ALIASES['district']),
        'state': pick(*HEADER_ALIASES['state']),
        'observation_date': pick(*HEADER_ALIASES['observation_date']),
        'min_price': pick_raw('min_price', 'min_x0020_price', 'min price (rs./quintal)', 'min'),
        'max_price': pick_raw('max_price', 'max_x0020_price', 'max price (rs./quintal)', 'max'),
        'modal_price': pick_raw(*HEADER_ALIASES['modal_price']),
        'arrival_tonnes': pick_raw(
            'arrival_tonnes',
            'arrivals_tonnes',
            'arrivals (in tonnes)',
            'arrivals',
            'arrival_qty',
            'quantity',
        ),
        'source': pick('source'),
    }


def resolve_or_create_commodity(db: Session, name_or_slug: str, default_variety: str = 'FAQ') -> Commodity:
    stripped = name_or_slug.strip()
    alias = COMMODITY_NAME_ALIASES.get(stripped.lower())
    if alias:
        slug, canonical_name = alias
    else:
        slug, canonical_name = _slugify(stripped), stripped
    existing = db.scalar(
        select(Commodity).where((Commodity.slug == slug) | (Commodity.name.ilike(canonical_name)))
    )
    if existing:
        return existing

    created = Commodity(
        slug=slug,
        name=canonical_name,
        default_variety=default_variety,
        season='Rabi',
        unit='Quintal',
    )
    db.add(created)
    db.flush()
    return created


def resolve_or_create_mandi(
    db: Session,
    mandi_name_or_code: str,
    district: str,
    state: str,
    apmc_code: str | None = None,
) -> Mandi:
    code = (apmc_code or '').strip()
    existing = db.scalar(
        select(Mandi).where(
            (Mandi.apmc_code.ilike(code or mandi_name_or_code))
            | (Mandi.name.ilike(mandi_name_or_code.strip()))
        )
    )
    if existing:
        return existing

    generated_code = code or f'{state[:2].upper()}-{district[:3].upper()}-{_slugify(mandi_name_or_code)[:6].upper()}'
    created = Mandi(
        apmc_code=generated_code,
        name=mandi_name_or_code.strip(),
        district=district.strip(),
        state=state.strip(),
    )
    db.add(created)
    db.flush()
    return created


def upsert_single_observation(
    db: Session,
    payload: MarketPriceCreate,
    apmc_code: str | None = None,
) -> tuple[bool, MarketPrice | None]:
    """
    Validate and insert a single market price + optional arrival record.
    Returns (inserted: bool, record: MarketPrice | None). False indicates duplicate.
    """
    commodity = resolve_or_create_commodity(db, payload.commodity, payload.variety)
    mandi = resolve_or_create_mandi(db, payload.mandi, payload.district, payload.state, apmc_code=apmc_code)

    duplicate = db.scalar(
        select(MarketPrice).where(
            MarketPrice.commodity_id == commodity.id,
            MarketPrice.variety == payload.variety,
            MarketPrice.mandi_id == mandi.id,
            MarketPrice.observation_date == payload.observation_date,
            MarketPrice.data_classification == payload.data_classification,
        )
    )
    if duplicate:
        return False, None

    fetch_ts = payload.fetch_timestamp or datetime.now(timezone.utc)
    price_row = MarketPrice(
        commodity_id=commodity.id,
        variety=payload.variety,
        mandi_id=mandi.id,
        district=payload.district,
        state=payload.state,
        observation_date=payload.observation_date,
        min_price=payload.min_price,
        max_price=payload.max_price,
        modal_price=payload.modal_price,
        source=payload.source,
        source_type=payload.source_type,
        data_classification=payload.data_classification,
        import_filename=payload.import_filename,
        is_historical=payload.is_historical,
        fetch_timestamp=fetch_ts,
    )
    db.add(price_row)

    existing_arrival = db.scalar(
        select(MarketArrival).where(
            MarketArrival.commodity_id == commodity.id,
            MarketArrival.mandi_id == mandi.id,
            MarketArrival.observation_date == payload.observation_date,
            MarketArrival.data_classification == payload.data_classification,
        )
    )
    if not existing_arrival:
        arrival_row = MarketArrival(
            commodity_id=commodity.id,
            mandi_id=mandi.id,
            observation_date=payload.observation_date,
            arrival_tonnes=payload.arrival_tonnes,
            unit='Tonnes',
            source=payload.source,
            data_classification=payload.data_classification,
            import_filename=payload.import_filename,
            is_historical=payload.is_historical,
            fetch_timestamp=fetch_ts,
        )
        db.add(arrival_row)

    db.flush()
    return True, price_row


def ingest_csv_content(
    db: Session,
    csv_text: str,
    source_name: str = 'agmarknet_csv_export',
    source_type: str = 'historical_csv',
    data_classification: DataClassification = 'genuine',
    import_filename: str | None = None,
    is_historical: bool = True,
) -> IngestionResultOut:
    """
    Validate and bulk-ingest AGMARKNET/CEDA CSV observations idempotently.
    - Preserves missing arrivals strictly as NULL (None).
    - Separates `genuine` imports from `synthetic_demo`.
    - Records invalid price/validation errors explicitly without silent drops.
    """
    if source_name == 'historical_agmarknet_csv_fallback' or 'synthetic' in source_name.lower():
        data_classification = 'synthetic_demo'

    reader = csv.DictReader(io.StringIO(csv_text.lstrip('\ufeff')))
    if not reader.fieldnames:
        raise ValueError('CSV file has no header row.')
    _validate_required_csv_headers(list(reader.fieldnames))

    received = 0
    failed = 0
    invalid_price_count = 0
    missing_arrival_count = 0
    errors: list[IngestionRowError] = []
    valid_rows: list[tuple[MarketPriceCreate, str | None]] = []

    resolved_source_type = (
        source_type
        if source_type in ('official_api', 'historical_csv', 'manual_entry')
        else 'historical_csv'
    )

    for idx, raw_row in enumerate(reader, start=2):
        if not any((v or '').strip() for v in raw_row.values()):
            continue

        received += 1
        norm = _normalize_row(raw_row)
        try:
            obs_date = _parse_date(norm['observation_date'])
            modal_val = parse_optional_float(norm['modal_price'])
            if modal_val is None or modal_val <= 0:
                invalid_price_count += 1
                raise ValueError('modal_price is required and must be greater than 0')

            row_source = str(norm['source'] or source_name)
            row_classification: DataClassification = (
                'synthetic_demo'
                if ('synthetic' in row_source.lower() or row_source == 'historical_agmarknet_csv_fallback')
                else data_classification
            )

            try:
                payload = MarketPriceCreate(
                    commodity=str(norm['commodity'] or ''),
                    variety=str(norm['variety'] or 'FAQ'),
                    mandi=str(norm['mandi'] or ''),
                    district=str(norm['district'] or ''),
                    state=str(norm['state'] or ''),
                    observation_date=obs_date,
                    min_price=norm['min_price'],  # type: ignore[arg-type]
                    max_price=norm['max_price'],  # type: ignore[arg-type]
                    modal_price=modal_val,
                    arrival_tonnes=norm['arrival_tonnes'],  # type: ignore[arg-type]
                    source=row_source,
                    source_type=resolved_source_type,  # type: ignore[arg-type]
                    data_classification=row_classification,
                    import_filename=import_filename,
                    is_historical=is_historical,
                )
            except Exception as price_exc:
                err_msg = str(price_exc).lower()
                if 'price' in err_msg or 'greater than 0' in err_msg:
                    invalid_price_count += 1
                raise

            if payload.arrival_tonnes is None:
                missing_arrival_count += 1

            apmc_code = str(norm['apmc_code']) if norm['apmc_code'] else None
            valid_rows.append((payload, apmc_code))
        except Exception as exc:
            failed += 1
            errors.append(IngestionRowError(row_number=idx, reason=str(exc)))

    # 1. Bulk-resolve or create missing Commodities
    commodity_by_slug: dict[str, Commodity] = {}
    commodity_by_name: dict[str, Commodity] = {}
    for c in db.scalars(select(Commodity)).all():
        commodity_by_slug[c.slug.lower()] = c
        commodity_by_name[c.name.strip().lower()] = c

    new_commodities: list[Commodity] = []
    for payload, _ in valid_rows:
        slug = _slugify(payload.commodity)
        name_key = payload.commodity.strip().lower()
        if slug not in commodity_by_slug and name_key not in commodity_by_name:
            created = Commodity(
                slug=slug,
                name=payload.commodity.strip(),
                default_variety=payload.variety,
                season='Rabi',
                unit='Quintal',
            )
            new_commodities.append(created)
            commodity_by_slug[slug] = created
            commodity_by_name[name_key] = created

    if new_commodities:
        db.add_all(new_commodities)
        db.flush()

    # 2. Bulk-resolve or create missing Mandis
    mandi_by_code: dict[str, Mandi] = {}
    mandi_by_name: dict[str, Mandi] = {}
    for m in db.scalars(select(Mandi)).all():
        mandi_by_code[m.apmc_code.strip().lower()] = m
        mandi_by_name[m.name.strip().lower()] = m

    new_mandis: list[Mandi] = []
    for payload, apmc_code in valid_rows:
        code_key = (apmc_code or payload.mandi).strip().lower()
        name_key = payload.mandi.strip().lower()
        if code_key not in mandi_by_code and name_key not in mandi_by_name:
            generated_code = (
                apmc_code.strip()
                if apmc_code and apmc_code.strip()
                else f'{payload.state[:2].upper()}-{payload.district[:3].upper()}-{_slugify(payload.mandi)[:6].upper()}'
            )
            created_m = Mandi(
                apmc_code=generated_code,
                name=payload.mandi.strip(),
                district=payload.district.strip(),
                state=payload.state.strip(),
            )
            new_mandis.append(created_m)
            mandi_by_code[generated_code.lower()] = created_m
            mandi_by_name[name_key] = created_m

    if new_mandis:
        db.add_all(new_mandis)
        db.flush()

    # 3. Prefetch existing price & arrival keys (scoped by data_classification so synthetic never blocks genuine)
    existing_price_keys: set[tuple[int, str, int, date, str]] = set(
        db.execute(
            select(
                MarketPrice.commodity_id,
                MarketPrice.variety,
                MarketPrice.mandi_id,
                MarketPrice.observation_date,
                MarketPrice.data_classification,
            )
        ).all()
    )
    existing_arrival_keys: set[tuple[int, int, date, str]] = set(
        db.execute(
            select(
                MarketArrival.commodity_id,
                MarketArrival.mandi_id,
                MarketArrival.observation_date,
                MarketArrival.data_classification,
            )
        ).all()
    )

    # 4. Build bulk insert batches with deduplication
    fetch_ts = datetime.now(timezone.utc)
    new_price_rows: list[MarketPrice] = []
    new_arrival_rows: list[MarketArrival] = []
    inserted = 0
    skipped_dup = 0

    for payload, apmc_code in valid_rows:
        slug = _slugify(payload.commodity)
        comm = commodity_by_slug.get(slug) or commodity_by_name[payload.commodity.strip().lower()]
        code_key = (apmc_code or '').strip().lower()
        mandi = (
            (mandi_by_code.get(code_key) if code_key else None)
            or mandi_by_name.get(payload.mandi.strip().lower())
            or mandi_by_code[payload.mandi.strip().lower()]
        )

        price_key = (
            comm.id,
            payload.variety,
            mandi.id,
            payload.observation_date,
            payload.data_classification,
        )
        if price_key in existing_price_keys:
            skipped_dup += 1
            continue

        existing_price_keys.add(price_key)
        row_ts = payload.fetch_timestamp or fetch_ts
        new_price_rows.append(
            MarketPrice(
                commodity_id=comm.id,
                variety=payload.variety,
                mandi_id=mandi.id,
                district=payload.district,
                state=payload.state,
                observation_date=payload.observation_date,
                min_price=payload.min_price,
                max_price=payload.max_price,
                modal_price=payload.modal_price,
                source=payload.source,
                source_type=payload.source_type,
                data_classification=payload.data_classification,
                import_filename=payload.import_filename,
                is_historical=payload.is_historical,
                fetch_timestamp=row_ts,
            )
        )
        inserted += 1

        arr_key = (comm.id, mandi.id, payload.observation_date, payload.data_classification)
        if arr_key not in existing_arrival_keys:
            existing_arrival_keys.add(arr_key)
            new_arrival_rows.append(
                MarketArrival(
                    commodity_id=comm.id,
                    mandi_id=mandi.id,
                    observation_date=payload.observation_date,
                    arrival_tonnes=payload.arrival_tonnes,
                    unit='Tonnes',
                    source=payload.source,
                    data_classification=payload.data_classification,
                    import_filename=payload.import_filename,
                    is_historical=payload.is_historical,
                    fetch_timestamp=row_ts,
                )
            )

    if new_price_rows:
        db.add_all(new_price_rows)
    if new_arrival_rows:
        db.add_all(new_arrival_rows)

    status = 'completed' if failed == 0 else ('partial_success' if inserted > 0 else 'failed')
    detail = (
        f'Processed {received} rows ({data_classification}): {inserted} inserted, '
        f'{skipped_dup} duplicates skipped, {failed} failed validation '
        f'({invalid_price_count} invalid prices, {missing_arrival_count} missing arrivals preserved as NULL).'
    )

    db.add(
        IngestionLog(
            source_name=source_name,
            source_type=source_type,
            data_classification=data_classification,
            import_filename=import_filename,
            is_historical=is_historical,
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
        source_name=source_name,
        source_type=source_type,
        data_classification=data_classification,
        import_filename=import_filename,
        is_historical=is_historical,
        status=status,
        records_received=received,
        records_inserted=inserted,
        records_skipped_duplicate=skipped_dup,
        records_failed=failed,
        invalid_price_count=invalid_price_count,
        missing_arrival_count=missing_arrival_count,
        detail=detail,
        errors=errors[:100],
    )


def seed_initial_reference_and_historical_data(db: Session, csv_path: Path) -> IngestionResultOut | None:
    """
    Idempotently seed core commodities, mandis, and SYNTHETIC DEMO DATA CSV.
    Strictly tagged `data_classification='synthetic_demo'` so it never enters genuine ML/advisor flows.
    """
    core_commodities = [
        Commodity(
            slug='wheat',
            name='Wheat',
            default_variety='Sharbati / Lokwan (FAQ)',
            season='Rabi',
            unit='Quintal',
            msp=2425.0,
            msp_label='RMS 2026-27 MSP',
            storage_shelf_life_days=270,
            storage_cost_per_qtl_month=32.0,
            moisture_standard_pct=12.0,
        ),
        Commodity(
            slug='soybean',
            name='Soybean',
            default_variety='Yellow FAQ',
            season='Kharif',
            unit='Quintal',
            msp=4892.0,
            msp_label='KMS 2026-27 MSP',
            storage_shelf_life_days=210,
            storage_cost_per_qtl_month=45.0,
            moisture_standard_pct=10.5,
        ),
        Commodity(
            slug='cotton',
            name='Cotton',
            default_variety='Kapas Medium Staple',
            season='Kharif',
            unit='Quintal',
            msp=7121.0,
            msp_label='KMS 2026-27 MSP',
            storage_shelf_life_days=180,
            storage_cost_per_qtl_month=58.0,
            moisture_standard_pct=8.5,
        ),
        Commodity(
            slug='maize',
            name='Maize',
            default_variety='Yellow / Hybrid FAQ',
            season='Kharif',
            unit='Quintal',
            msp=2225.0,
            msp_label='KMS 2026-27 MSP',
            storage_shelf_life_days=180,
            storage_cost_per_qtl_month=35.0,
            moisture_standard_pct=14.0,
        ),
        Commodity(
            slug='tur',
            name='Tur',
            default_variety='Arhar / Red Gram (Whole)',
            season='Kharif',
            unit='Quintal',
            msp=7550.0,
            msp_label='KMS 2026-27 MSP',
            storage_shelf_life_days=300,
            storage_cost_per_qtl_month=52.0,
            moisture_standard_pct=12.0,
        ),
        Commodity(
            slug='chana',
            name='Chana',
            default_variety='Desi Chickpea (Bold)',
            season='Rabi',
            unit='Quintal',
            msp=5650.0,
            msp_label='RMS 2026-27 MSP',
            storage_shelf_life_days=240,
            storage_cost_per_qtl_month=48.0,
            moisture_standard_pct=11.0,
        ),
        Commodity(
            slug='onion',
            name='Onion',
            default_variety='Red Nashik (Garwa)',
            season='Horticulture',
            unit='Quintal',
            msp=None,
            msp_label='No Statutory MSP',
            storage_shelf_life_days=65,
            storage_cost_per_qtl_month=95.0,
            moisture_standard_pct=14.0,
        ),
        Commodity(
            slug='paddy',
            name='Paddy',
            default_variety='Common / Grade-A',
            season='Kharif',
            unit='Quintal',
            msp=2300.0,
            msp_label='KMS 2026-27 MSP',
            storage_shelf_life_days=300,
            storage_cost_per_qtl_month=28.0,
            moisture_standard_pct=17.0,
        ),
    ]
    existing_slugs = set(db.scalars(select(Commodity.slug)).all())
    missing_commodities = [c for c in core_commodities if c.slug not in existing_slugs]
    if missing_commodities:
        db.add_all(missing_commodities)
        db.flush()

    existing_mandis = db.scalar(select(Mandi.id).limit(1))
    if not existing_mandis:
        mandis = [
            Mandi(apmc_code='MP-IND-01', name='Indore Laxmibai Nagar APMC', district='Indore', state='Madhya Pradesh', distance_km=38, mandi_fee_pct=1.5, hammali_per_qtl=22, active_buyers=68, procurement_desk_open=True),
            Mandi(apmc_code='MP-SEH-04', name='Sehore Krishi Upaj Mandi', district='Sehore', state='Madhya Pradesh', distance_km=72, mandi_fee_pct=1.5, hammali_per_qtl=20, active_buyers=44, procurement_desk_open=True),
            Mandi(apmc_code='MP-UJJ-02', name='Ujjain Chimanganj Mandi', district='Ujjain', state='Madhya Pradesh', distance_km=64, mandi_fee_pct=1.5, hammali_per_qtl=21, active_buyers=59, procurement_desk_open=True),
            Mandi(apmc_code='MH-NAS-01', name='Lasalgaon APMC', district='Nashik', state='Maharashtra', distance_km=185, mandi_fee_pct=1.0, hammali_per_qtl=26, active_buyers=92, procurement_desk_open=False),
            Mandi(apmc_code='MH-AKO-03', name='Akola Krishi Utpanna Bazar', district='Akola', state='Maharashtra', distance_km=142, mandi_fee_pct=1.0, hammali_per_qtl=24, active_buyers=51, procurement_desk_open=True),
            Mandi(apmc_code='MH-LAT-02', name='Latur Golai APMC', district='Latur', state='Maharashtra', distance_km=240, mandi_fee_pct=1.0, hammali_per_qtl=23, active_buyers=63, procurement_desk_open=True),
            Mandi(apmc_code='PB-LUD-01', name='Khanna Grain Market', district='Ludhiana', state='Punjab', distance_km=310, mandi_fee_pct=2.0, hammali_per_qtl=18, active_buyers=78, procurement_desk_open=True),
            Mandi(apmc_code='PB-BAT-02', name='Bathinda Cotton & Grain Mandi', district='Bathinda', state='Punjab', distance_km=280, mandi_fee_pct=2.0, hammali_per_qtl=19, active_buyers=47, procurement_desk_open=True),
            Mandi(apmc_code='RJ-KOT-01', name='Kota Bhamashah Krishi Mandi', district='Kota', state='Rajasthan', distance_km=118, mandi_fee_pct=1.6, hammali_per_qtl=21, active_buyers=56, procurement_desk_open=True),
            Mandi(apmc_code='GJ-RAJ-01', name='Rajkot Bedi APMC', district='Rajkot', state='Gujarat', distance_km=260, mandi_fee_pct=0.8, hammali_per_qtl=22, active_buyers=74, procurement_desk_open=True),
            Mandi(apmc_code='UP-AGR-01', name='Agra Naveen Galla Mandi', district='Agra', state='Uttar Pradesh', distance_km=195, mandi_fee_pct=1.5, hammali_per_qtl=20, active_buyers=49, procurement_desk_open=True),
            Mandi(apmc_code='MH-YEO-05', name='Yeola APMC Onion Market', district='Nashik', state='Maharashtra', distance_km=170, mandi_fee_pct=1.0, hammali_per_qtl=25, active_buyers=61, procurement_desk_open=False),
        ]
        db.add_all(mandis)
        db.flush()

    db.execute(delete(Forecast).where(Forecast.model_version == 'krishinirnay-baseline-v1'))
    db.commit()

    if csv_path.exists():
        return ingest_csv_content(
            db,
            csv_path.read_text(encoding='utf-8'),
            source_name='historical_agmarknet_csv_fallback',
            source_type='historical_csv',
            data_classification='synthetic_demo',
            import_filename=csv_path.name,
            is_historical=True,
        )
    return None
