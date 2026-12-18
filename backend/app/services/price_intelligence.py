from datetime import timedelta
import math
from statistics import mean, stdev
from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session
from app.models import Commodity, Mandi, MarketArrival, MarketPrice
from app.schemas import (
    DataClassificationFilter,
    MandiWindowComparisonOut,
    PriceIntelligenceOut,
    PriceTrendPointOut,
    VolatilityMetricsOut,
)


def _pct_change(current: float, previous: float | None) -> tuple[float | None, float | None]:
    if previous is None or previous == 0:
        return None, None
    diff = round(current - previous, 2)
    pct = round((diff / previous) * 100, 2)
    return diff, pct


def compute_price_intelligence(
    db: Session,
    commodity_slug: str,
    window_days: int = 30,
    apmc_code: str | None = None,
    state: str | None = None,
    data_classification: DataClassificationFilter = 'genuine',
) -> PriceIntelligenceOut | None:
    commodity = db.scalar(
        select(Commodity).where(
            (Commodity.slug == commodity_slug.lower()) | (Commodity.name.ilike(commodity_slug))
        )
    )
    if not commodity:
        return None

    selected_mandi: Mandi | None = None
    if apmc_code:
        selected_mandi = db.scalar(
            select(Mandi).where(Mandi.apmc_code.ilike(apmc_code.strip()))
        )
        if not selected_mandi:
            return None

    stmt = (
        select(MarketPrice, Mandi, MarketArrival)
        .join(Mandi, MarketPrice.mandi_id == Mandi.id)
        .outerjoin(
            MarketArrival,
            and_(
                MarketArrival.commodity_id == MarketPrice.commodity_id,
                MarketArrival.mandi_id == MarketPrice.mandi_id,
                MarketArrival.observation_date == MarketPrice.observation_date,
                MarketArrival.data_classification == MarketPrice.data_classification,
            ),
        )
        .where(MarketPrice.commodity_id == commodity.id)
    )

    if selected_mandi:
        stmt = stmt.where(MarketPrice.mandi_id == selected_mandi.id)
    elif state and state.upper() != 'ALL':
        stmt = stmt.where(MarketPrice.state.ilike(state.strip()))

    if data_classification != 'all':
        stmt = stmt.where(MarketPrice.data_classification == data_classification)

    syn_count_stmt = select(func.count(MarketPrice.id)).where(
        MarketPrice.commodity_id == commodity.id,
        MarketPrice.data_classification == 'synthetic_demo',
    )
    if selected_mandi:
        syn_count_stmt = syn_count_stmt.where(MarketPrice.mandi_id == selected_mandi.id)
    elif state and state.upper() != 'ALL':
        syn_count_stmt = syn_count_stmt.where(MarketPrice.state.ilike(state.strip()))
    synthetic_excluded = (
        (db.scalar(syn_count_stmt) or 0) if data_classification == 'genuine' else 0
    )

    raw_rows = db.execute(stmt.order_by(MarketPrice.observation_date.asc())).all()

    # Aggregate to daily observations (if single mandi, 1 row/day; if multi-mandi, daily cross-mandi summary)
    by_date: dict = {}
    for price, _mandi, arrival in raw_rows:
        bucket = by_date.setdefault(
            price.observation_date,
            {'modals': [], 'mins': [], 'maxs': [], 'arrivals': [], 'sources': set(), 'hist': False},
        )
        bucket['modals'].append(price.modal_price)
        if price.min_price is not None:
            bucket['mins'].append(price.min_price)
        if price.max_price is not None:
            bucket['maxs'].append(price.max_price)
        if arrival and arrival.arrival_tonnes is not None:
            bucket['arrivals'].append(arrival.arrival_tonnes)
        bucket['sources'].add(price.source)
        bucket['hist'] = bucket['hist'] or price.is_historical

    full_series: list[PriceTrendPointOut] = []
    for obs_date in sorted(by_date.keys()):
        b = by_date[obs_date]
        modal_avg = round(sum(b['modals']) / len(b['modals']), 2)
        min_val = round(min(b['mins']), 2) if b['mins'] else None
        max_val = round(max(b['maxs']), 2) if b['maxs'] else None
        # Preserve missing arrivals strictly as None
        arrival_val = round(sum(b['arrivals']), 2) if b['arrivals'] else None
        full_series.append(
            PriceTrendPointOut(
                observation_date=obs_date,
                min_price=min_val,
                max_price=max_val,
                modal_price=modal_avg,
                arrival_tonnes=arrival_val,
                source=', '.join(sorted(b['sources'])),
                is_historical=b['hist'],
            )
        )

    if not full_series:
        return PriceIntelligenceOut(
            commodity_slug=commodity.slug,
            commodity_name=commodity.name,
            variety=commodity.default_variety,
            mandi_code=selected_mandi.apmc_code if selected_mandi else None,
            mandi_name=selected_mandi.name if selected_mandi else 'All Available Mandis',
            state=selected_mandi.state if selected_mandi else (state or 'ALL'),
            window_days=window_days,
            total_available_days=0,
            observations=[],
            metrics=VolatilityMetricsOut(
                latest_date=None,
                latest_modal_price=None,
                latest_min_price=None,
                latest_max_price=None,
                period_min_price=None,
                period_max_price=None,
                period_avg_modal_price=None,
                change_1d_abs=None,
                change_1d_pct=None,
                change_7d_abs=None,
                change_7d_pct=None,
                change_30d_abs=None,
                change_30d_pct=None,
                daily_return_std_pct=None,
                annualized_volatility_pct=None,
                coefficient_of_variation_pct=None,
                avg_intraday_spread_pct=None,
            ),
            mandi_comparisons=[],
            data_classification=data_classification,
            synthetic_records_excluded=synthetic_excluded,
            is_historical=True,
        )

    latest_date = full_series[-1].observation_date
    cutoff_date = latest_date - timedelta(days=window_days - 1)
    window_series = [pt for pt in full_series if pt.observation_date >= cutoff_date]

    latest_pt = full_series[-1]
    prev_1d = full_series[-2].modal_price if len(full_series) >= 2 else None

    target_7d = latest_date - timedelta(days=7)
    candidates_7d = [pt for pt in full_series if pt.observation_date <= target_7d]
    prev_7d = candidates_7d[-1].modal_price if candidates_7d else None

    target_30d = latest_date - timedelta(days=30)
    candidates_30d = [pt for pt in full_series if pt.observation_date <= target_30d]
    prev_30d = candidates_30d[-1].modal_price if candidates_30d else None

    c1_abs, c1_pct = _pct_change(latest_pt.modal_price, prev_1d)
    c7_abs, c7_pct = _pct_change(latest_pt.modal_price, prev_7d)
    c30_abs, c30_pct = _pct_change(latest_pt.modal_price, prev_30d)

    w_modals = [pt.modal_price for pt in window_series]
    w_mins = [pt.min_price for pt in window_series if pt.min_price is not None]
    w_maxs = [pt.max_price for pt in window_series if pt.max_price is not None]

    # Daily percentage returns over the selected window
    daily_returns: list[float] = []
    for i in range(1, len(window_series)):
        prev_m = window_series[i - 1].modal_price
        curr_m = window_series[i].modal_price
        if prev_m > 0:
            daily_returns.append(((curr_m - prev_m) / prev_m) * 100.0)

    daily_ret_std = round(stdev(daily_returns), 3) if len(daily_returns) >= 2 else None
    annualized_vol = round(daily_ret_std * math.sqrt(252), 2) if daily_ret_std is not None else None
    avg_modal = round(mean(w_modals), 2)
    cov_pct = (
        round((stdev(w_modals) / avg_modal) * 100, 2)
        if len(w_modals) >= 2 and avg_modal > 0
        else None
    )

    spreads = [
        ((pt.max_price - pt.min_price) / pt.modal_price) * 100
        for pt in window_series
        if pt.min_price is not None and pt.max_price is not None and pt.modal_price > 0
    ]
    avg_spread_pct = round(mean(spreads), 2) if spreads else None

    metrics = VolatilityMetricsOut(
        latest_date=latest_pt.observation_date,
        latest_modal_price=latest_pt.modal_price,
        latest_min_price=latest_pt.min_price,
        latest_max_price=latest_pt.max_price,
        period_min_price=round(min(w_mins), 2) if w_mins else round(min(w_modals), 2),
        period_max_price=round(max(w_maxs), 2) if w_maxs else round(max(w_modals), 2),
        period_avg_modal_price=avg_modal,
        change_1d_abs=c1_abs,
        change_1d_pct=c1_pct,
        change_7d_abs=c7_abs,
        change_7d_pct=c7_pct,
        change_30d_abs=c30_abs,
        change_30d_pct=c30_pct,
        daily_return_std_pct=daily_ret_std,
        annualized_volatility_pct=annualized_vol,
        coefficient_of_variation_pct=cov_pct,
        avg_intraday_spread_pct=avg_spread_pct,
    )

    # Cross-mandi comparison over the same window
    mandi_stmt = select(Mandi).order_by(Mandi.name)
    if state and state.upper() != 'ALL':
        mandi_stmt = mandi_stmt.where(Mandi.state.ilike(state.strip()))
    mandis = db.scalars(mandi_stmt).all()

    comparisons: list[MandiWindowComparisonOut] = []
    for m in mandis:
        m_stmt = (
            select(MarketPrice, MarketArrival)
            .outerjoin(
                MarketArrival,
                and_(
                    MarketArrival.commodity_id == MarketPrice.commodity_id,
                    MarketArrival.mandi_id == MarketPrice.mandi_id,
                    MarketArrival.observation_date == MarketPrice.observation_date,
                    MarketArrival.data_classification == MarketPrice.data_classification,
                ),
            )
            .where(
                MarketPrice.commodity_id == commodity.id,
                MarketPrice.mandi_id == m.id,
            )
        )
        if data_classification != 'all':
            m_stmt = m_stmt.where(MarketPrice.data_classification == data_classification)
        m_rows = db.execute(m_stmt.order_by(MarketPrice.observation_date.asc())).all()

        if not m_rows:
            continue

        m_latest_date = m_rows[-1][0].observation_date
        m_cutoff = m_latest_date - timedelta(days=window_days - 1)
        m_window = [r for r in m_rows if r[0].observation_date >= m_cutoff]

        m_modals = [r[0].modal_price for r in m_window]
        m_rets = [
            ((m_modals[i] - m_modals[i - 1]) / m_modals[i - 1]) * 100
            for i in range(1, len(m_modals))
            if m_modals[i - 1] > 0
        ]
        m_vol = round(stdev(m_rets), 3) if len(m_rets) >= 2 else None
        m_start_modal = m_window[0][0].modal_price
        m_end_modal = m_window[-1][0].modal_price
        _, m_window_pct = _pct_change(m_end_modal, m_start_modal if len(m_window) > 1 else None)

        last_price_row, last_arr_row = m_rows[-1]
        comparisons.append(
            MandiWindowComparisonOut(
                apmc_code=m.apmc_code,
                mandi_name=m.name,
                district=m.district,
                state=m.state,
                observations_in_window=len(m_window),
                total_observations=len(m_rows),
                latest_date=last_price_row.observation_date,
                latest_modal_price=last_price_row.modal_price,
                min_price=last_price_row.min_price,
                max_price=last_price_row.max_price,
                window_avg_modal_price=round(mean(m_modals), 2),
                window_change_pct=m_window_pct,
                daily_return_std_pct=m_vol,
                latest_arrival_tonnes=last_arr_row.arrival_tonnes if last_arr_row else None,
                is_historical=last_price_row.is_historical,
            )
        )

    comparisons.sort(key=lambda x: x.latest_modal_price, reverse=True)

    return PriceIntelligenceOut(
        commodity_slug=commodity.slug,
        commodity_name=commodity.name,
        variety=commodity.default_variety,
        mandi_code=selected_mandi.apmc_code if selected_mandi else None,
        mandi_name=selected_mandi.name if selected_mandi else 'All Available Mandis',
        state=selected_mandi.state if selected_mandi else (state or 'ALL'),
        window_days=window_days,
        total_available_days=len(full_series),
        observations=window_series,
        metrics=metrics,
        mandi_comparisons=comparisons,
        data_classification=data_classification,
        synthetic_records_excluded=synthetic_excluded,
        is_historical=any(pt.is_historical for pt in window_series),
    )
