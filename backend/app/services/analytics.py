from datetime import date
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models import Commodity, Mandi, MarketArrival, MarketPrice
from app.schemas import CommodityComparisonItem, DataClassificationFilter, MandiComparisonItem


def compare_commodities(
    db: Session,
    state: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    data_classification: DataClassificationFilter = 'genuine',
) -> list[CommodityComparisonItem]:
    commodities = db.scalars(select(Commodity).order_by(Commodity.name)).all()
    results: list[CommodityComparisonItem] = []

    for c in commodities:
        price_q = select(MarketPrice).where(MarketPrice.commodity_id == c.id)
        if data_classification != 'all':
            price_q = price_q.where(MarketPrice.data_classification == data_classification)
        if state and state.upper() != 'ALL':
            price_q = price_q.where(MarketPrice.state.ilike(state))
        if date_from:
            price_q = price_q.where(MarketPrice.observation_date >= date_from)
        if date_to:
            price_q = price_q.where(MarketPrice.observation_date <= date_to)

        prices = db.scalars(price_q.order_by(MarketPrice.observation_date.desc())).all()
        if not prices:
            results.append(
                CommodityComparisonItem(
                    commodity_slug=c.slug,
                    commodity_name=c.name,
                    variety=c.default_variety,
                    season=c.season,
                    msp=c.msp,
                    observations_count=0,
                    latest_date=None,
                    avg_modal_price=None,
                    min_observed_price=None,
                    max_observed_price=None,
                    latest_modal_price=None,
                    msp_spread_pct=None,
                    reported_arrivals_tonnes=None,
                    missing_arrival_records=0,
                    data_classification=data_classification,
                    is_historical=True,
                )
            )
            continue

        latest_date = prices[0].observation_date
        latest_day_prices = [p.modal_price for p in prices if p.observation_date == latest_date]
        latest_modal = round(sum(latest_day_prices) / len(latest_day_prices), 2)
        avg_modal = round(sum(p.modal_price for p in prices) / len(prices), 2)
        min_obs = min((p.min_price if p.min_price is not None else p.modal_price) for p in prices)
        max_obs = max((p.max_price if p.max_price is not None else p.modal_price) for p in prices)
        msp_spread_pct = (
            round(((latest_modal - c.msp) / c.msp) * 100, 2) if c.msp else None
        )

        # Arrivals: preserve NULLs strictly — count missing arrival rows separately
        arr_q = select(MarketArrival).join(Mandi, MarketArrival.mandi_id == Mandi.id).where(
            MarketArrival.commodity_id == c.id
        )
        if data_classification != 'all':
            arr_q = arr_q.where(MarketArrival.data_classification == data_classification)
        if state and state.upper() != 'ALL':
            arr_q = arr_q.where(Mandi.state.ilike(state))
        if date_from:
            arr_q = arr_q.where(MarketArrival.observation_date >= date_from)
        if date_to:
            arr_q = arr_q.where(MarketArrival.observation_date <= date_to)

        arrivals = db.scalars(arr_q).all()
        non_null_arrivals = [a.arrival_tonnes for a in arrivals if a.arrival_tonnes is not None]
        missing_arrivals = sum(1 for a in arrivals if a.arrival_tonnes is None)
        reported_sum = round(sum(non_null_arrivals), 2) if non_null_arrivals else None

        results.append(
            CommodityComparisonItem(
                commodity_slug=c.slug,
                commodity_name=c.name,
                variety=c.default_variety,
                season=c.season,
                msp=c.msp,
                observations_count=len(prices),
                latest_date=latest_date,
                avg_modal_price=avg_modal,
                min_observed_price=min_obs,
                max_observed_price=max_obs,
                latest_modal_price=latest_modal,
                msp_spread_pct=msp_spread_pct,
                reported_arrivals_tonnes=reported_sum,
                missing_arrival_records=missing_arrivals,
                data_classification=data_classification,
                is_historical=any(p.is_historical for p in prices),
            )
        )

    return results


def compare_mandis(
    db: Session,
    commodity_slug: str,
    state: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    data_classification: DataClassificationFilter = 'genuine',
) -> list[MandiComparisonItem]:
    commodity = db.scalar(
        select(Commodity).where(
            (Commodity.slug == commodity_slug.lower()) | (Commodity.name.ilike(commodity_slug))
        )
    )
    if not commodity:
        return []

    mandis_q = select(Mandi).order_by(Mandi.name)
    if state and state.upper() != 'ALL':
        mandis_q = mandis_q.where(Mandi.state.ilike(state))
    mandis = db.scalars(mandis_q).all()

    items: list[MandiComparisonItem] = []
    for m in mandis:
        pq = select(MarketPrice).where(
            MarketPrice.commodity_id == commodity.id,
            MarketPrice.mandi_id == m.id,
        )
        if data_classification != 'all':
            pq = pq.where(MarketPrice.data_classification == data_classification)
        if date_from:
            pq = pq.where(MarketPrice.observation_date >= date_from)
        if date_to:
            pq = pq.where(MarketPrice.observation_date <= date_to)

        prices = db.scalars(pq.order_by(MarketPrice.observation_date.desc())).all()
        if not prices:
            continue

        latest = prices[0]
        arr_stmt = select(MarketArrival.arrival_tonnes).where(
            MarketArrival.commodity_id == commodity.id,
            MarketArrival.mandi_id == m.id,
            MarketArrival.observation_date == latest.observation_date,
        )
        if data_classification != 'all':
            arr_stmt = arr_stmt.where(MarketArrival.data_classification == data_classification)
        latest_arrival = db.scalar(arr_stmt)
        avg_modal = round(sum(p.modal_price for p in prices) / len(prices), 2)

        items.append(
            MandiComparisonItem(
                apmc_code=m.apmc_code,
                mandi_name=m.name,
                district=m.district,
                state=m.state,
                distance_km=m.distance_km,
                mandi_fee_pct=m.mandi_fee_pct,
                hammali_per_qtl=m.hammali_per_qtl,
                procurement_desk_open=m.procurement_desk_open,
                latest_date=latest.observation_date,
                latest_modal_price=latest.modal_price,
                min_price=latest.min_price,
                max_price=latest.max_price,
                avg_modal_price=avg_modal,
                latest_arrival_tonnes=latest_arrival,
                observations_count=len(prices),
                source=latest.source,
                data_classification=data_classification,
                is_historical=latest.is_historical,
            )
        )

    items.sort(key=lambda x: x.latest_modal_price or 0, reverse=True)
    return items
