import importlib.util
import json
from types import SimpleNamespace
from typing import Any
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.config import settings
from app.models import Commodity, Mandi, MarketPrice
from app.schemas import (
    AdvisorDecision,
    AdvisorMarketDataRef,
    AdvisorRequest,
    AdvisorResponseOut,
)
from app.services.forecasting import generate_commodity_forecast
from app.services.genuine_parquet import (
    TARGET_COMMODITY_SPECS,
    compute_parquet_price_intelligence,
    resolve_apmc_code,
    resolve_target_commodity_slug,
)
from app.services.price_intelligence import compute_price_intelligence
from app.services.soybean_forecaster import predict_soybean_series

genai: Any = None
types: Any = None
GENAI_SDK_AVAILABLE = importlib.util.find_spec('google.genai') is not None


class _GeminiNarrativePayload(BaseModel):
    current_market_situation: str = Field(..., min_length=10)
    relevant_price_trend: str = Field(..., min_length=10)
    suggested_decision: AdvisorDecision
    reasons: list[str] = Field(..., min_length=1, max_length=6)
    potential_risks: list[str] = Field(..., min_length=1, max_length=6)
    important_assumptions: list[str] = Field(..., min_length=1, max_length=6)


DISCLAIMER_TEXT = {
    'en': (
        'Decision-support brief based strictly on stored market records and historical/backtested models. '
        'Agricultural market prices carry weather, policy, and arrival risks; no profit or future price is guaranteed.'
    ),
    'hi': (
        'यह सलाह केवल उपलब्ध मंडी रिकॉर्ड और ऐतिहासिक मॉडल आकलन पर आधारित है। '
        'कृषि बाज़ार भाव मौसम, सरकारी नीति और आवक पर निर्भर करते हैं; किसी भी लाभ या भविष्य के भाव की गारंटी नहीं है।'
    ),
}


def _find_mandi(db: Session, preferred_mandi: str | None) -> Any:
    if not preferred_mandi or not preferred_mandi.strip():
        return None
    term = preferred_mandi.strip()
    if settings.use_genuine_parquet:
        resolved = resolve_apmc_code(term)
        if resolved:
            return SimpleNamespace(**resolved)
        return None
    return db.scalar(
        select(Mandi).where((Mandi.apmc_code.ilike(term)) | (Mandi.name.ilike(f'%{term}%')))
    )


def _find_commodity(db: Session, commodity_input: str | None) -> Any:
    if not commodity_input or not commodity_input.strip():
        return None
    term = commodity_input.strip()
    if settings.use_genuine_parquet:
        slug = resolve_target_commodity_slug(term)
        if slug and slug in TARGET_COMMODITY_SPECS:
            return SimpleNamespace(**vars(TARGET_COMMODITY_SPECS[slug]))
        return None
    return db.scalar(
        select(Commodity).where((Commodity.slug == term.lower()) | (Commodity.name.ilike(term)))
    )


def _select_grounded_decision(
    req: AdvisorRequest,
    latest_modal: float,
    msp: float | None,
    change_7d_pct: float | None,
    forecast_7d_price: float | None,
    forecast_beats_baseline: bool | None,
    storage_cost_for_horizon_per_qtl: float | None,
    shelf_life_days: int,
    mandi_spread_inr: float | None,
    procurement_desk_open: bool | None,
) -> AdvisorDecision:
    if req.user_role == 'farmer':
        if req.selling_urgency == 'immediate' or req.storage_available is False:
            return 'sell'
        if shelf_life_days <= 75 and (change_7d_pct or 0) >= 4.0:
            return 'partial_selling'
        if msp is not None and latest_modal < msp * 0.96 and req.storage_available is True:
            return 'consider_storing'
        if (
            req.storage_available is True
            and forecast_7d_price is not None
            and storage_cost_for_horizon_per_qtl is not None
            and (forecast_7d_price - latest_modal) > storage_cost_for_horizon_per_qtl
            and forecast_beats_baseline is True
        ):
            return 'consider_storing'
        if req.storage_available is None or req.selling_urgency is None:
            return 'partial_selling'
        return 'partial_selling'

    if req.user_role == 'trader':
        if req.selling_urgency == 'immediate':
            return 'sell'
        if (
            req.storage_available is True
            and forecast_7d_price is not None
            and storage_cost_for_horizon_per_qtl is not None
            and (forecast_7d_price - latest_modal) > storage_cost_for_horizon_per_qtl * 1.2
            and forecast_beats_baseline is True
        ):
            return 'consider_storing'
        if mandi_spread_inr is not None and mandi_spread_inr >= 120:
            return 'partial_selling'
        return 'partial_selling'

    # procurement_agency
    if msp is not None and latest_modal <= msp:
        return 'consider_storing'
    if procurement_desk_open is False:
        return 'wait_for_more_information'
    return 'partial_selling'


def _build_insufficient_response(
    req: AdvisorRequest,
    reason_en: str,
    reason_hi: str,
    missing_inputs: list[str],
    assumptions_en: list[str],
    assumptions_hi: list[str],
    available_mandis_hint: list[str] | None = None,
    commodity_obj: Commodity | None = None,
    mandi_obj: Mandi | None = None,
    synthetic_excluded: int = 0,
) -> AdvisorResponseOut:
    is_hi = req.language == 'hi'
    reasons = [reason_hi if is_hi else reason_en]
    if available_mandis_hint:
        hint_str = ', '.join(available_mandis_hint[:5])
        reasons.append(
            f'डेटा उपलब्ध मंडियां: {hint_str}।'
            if is_hi
            else f'Available mandis with verified records: {hint_str}.'
        )

    return AdvisorResponseOut(
        user_role=req.user_role,
        language=req.language,
        data_classification='genuine',
        synthetic_records_excluded=synthetic_excluded,
        data_sufficiency='insufficient',
        generation_mode='deterministic_grounded_fallback',
        gemini_used=False,
        gemini_model=None,
        gemini_unavailable_reason='Skipped LLM call because sufficient verified market records were not available.',
        current_market_situation=reason_hi if is_hi else reason_en,
        relevant_price_trend=(
            'पर्याप्त ऐतिहासिक मूल्य श्रृंखला उपलब्ध नहीं होने के कारण रुझान और पूर्वानुमान नहीं दिखाए जा सकते।'
            if is_hi
            else 'Price trend and forecast cannot be established because verified observations are missing for this selection.'
        ),
        suggested_decision='wait_for_more_information',
        reasons=reasons,
        potential_risks=[
            (
                'अधूरे डेटा के आधार पर बिक्री या भंडारण का निर्णय लेने से आर्थिक नुकसान का जोखिम बढ़ सकता है।'
                if is_hi
                else 'Acting without verified mandi price observations increases mispricing and logistics risk.'
            )
        ],
        relevant_market_data=AdvisorMarketDataRef(
            commodity=commodity_obj.name if commodity_obj else req.commodity,
            variety=commodity_obj.default_variety if commodity_obj else None,
            mandi_name=mandi_obj.name if mandi_obj else req.preferred_mandi,
            apmc_code=mandi_obj.apmc_code if mandi_obj else None,
            district=mandi_obj.district if mandi_obj else None,
            state=mandi_obj.state if mandi_obj else req.state,
            observation_date=None,
            latest_modal_price=None,
            latest_min_price=None,
            latest_max_price=None,
            latest_arrival_tonnes=None,
            msp=commodity_obj.msp if commodity_obj else None,
            msp_gap_inr=None,
            msp_gap_pct=None,
            change_7d_pct=None,
            change_30d_pct=None,
            daily_volatility_std_pct=None,
            source=None,
            is_historical=True,
            forecast_status='unavailable',
            forecast_model_name=None,
            forecast_7d_price=None,
            forecast_7d_lower=None,
            forecast_7d_upper=None,
            model_mae=None,
            baseline_mae=None,
            net_spot_per_qtl=None,
            gross_spot_value_inr=None,
            estimated_net_spot_total_inr=None,
            estimated_storage_cost_total_inr=None,
        ),
        important_assumptions=assumptions_hi if is_hi else assumptions_en,
        missing_inputs=missing_inputs,
        disclaimer=DISCLAIMER_TEXT[req.language],
    )


def _deterministic_narrative(
    req: AdvisorRequest,
    decision: AdvisorDecision,
    ref: AdvisorMarketDataRef,
    forecast_status: str,
    forecast_beats_baseline: bool | None,
    mandi_spread_inr: float | None,
    top_mandi_label: str | None,
    assumptions_en: list[str],
    assumptions_hi: list[str],
) -> _GeminiNarrativePayload:
    is_hi = req.language == 'hi'
    obs_date_str = ref.observation_date.isoformat() if ref.observation_date else 'N/A'
    arrival_text_en = (
        f'{ref.latest_arrival_tonnes} tonnes'
        if ref.latest_arrival_tonnes is not None
        else 'not reported (NULL in source)'
    )
    arrival_text_hi = (
        f'{ref.latest_arrival_tonnes} टन'
        if ref.latest_arrival_tonnes is not None
        else 'उपलब्ध नहीं (स्रोत में अनुपस्थित)'
    )

    if is_hi:
        situation = (
            f'{obs_date_str} के ताज़ा उपलब्ध रिकॉर्ड ({ref.source}) के अनुसार '
            f'{ref.mandi_name} में {ref.commodity} का मॉडल भाव ₹{ref.latest_modal_price}/क्विंटल है '
            f'(न्यूनतम ₹{ref.latest_min_price}, अधिकतम ₹{ref.latest_max_price}, आवक: {arrival_text_hi})।'
        )
        if ref.msp is not None and ref.msp_gap_inr is not None:
            situation += (
                f' यह ₹{ref.msp}/क्विंटल MSP से ₹{abs(ref.msp_gap_inr):.0f}/क्विंटल '
                f'({"ऊपर" if ref.msp_gap_inr >= 0 else "नीचे"}) है।'
            )

        trend_parts = []
        if ref.change_7d_pct is not None:
            trend_parts.append(f'वास्तविक 7-दिन का बदलाव {ref.change_7d_pct:+.2f}% रहा')
        if ref.change_30d_pct is not None:
            trend_parts.append(f'30-दिन का बदलाव {ref.change_30d_pct:+.2f}% रहा')
        if ref.daily_volatility_std_pct is not None:
            trend_parts.append(f'दैनिक अस्थिरता {ref.daily_volatility_std_pct:.2f}% है')
        if forecast_status == 'xgboost_ready' and ref.forecast_7d_price is not None:
            trend_parts.append(
                f'मॉडल पूर्वानुमान (वास्तविक रिकॉर्ड से अलग): अगले उपलब्ध बाज़ार दिन (1–7 दिन के भीतर) का XGBoost अनुमान '
                f'₹{ref.forecast_7d_price}/क्विंटल है (2024–25 टेस्ट MAE ₹{ref.model_mae}, बेसलाइन MAE ₹{ref.baseline_mae})'
            )
        elif ref.forecast_7d_price is not None:
            trend_parts.append(
                f'पूर्वानुमान स्थिति: पर्याप्त डेटा के अभाव में केवल अंतिम-भाव बेसलाइन (₹{ref.forecast_7d_price}/क्विंटल) उपलब्ध है'
            )
        else:
            trend_parts.append(
                f'पूर्वानुमान स्थिति: {ref.commodity} के लिए अभी कोई प्रशिक्षित XGBoost मॉडल एकीकृत नहीं है; विश्लेषण केवल सत्यापित ऐतिहासिक भावों पर आधारित है'
            )
        trend = '। '.join(trend_parts) + '।'

        reasons = [
            f'{ref.commodity} का वर्तमान मॉडल भाव ₹{ref.latest_modal_price}/क्विंटल (तारीख: {obs_date_str}) है।',
        ]
        if ref.net_spot_per_qtl is not None:
            reasons.append(
                f'मंडी शुल्क, हम्माली और अनुमानित भाड़े के बाद शुद्ध स्पॉट प्राप्ति ~₹{ref.net_spot_per_qtl}/क्विंटल है।'
            )
        if mandi_spread_inr is not None and top_mandi_label:
            reasons.append(
                f'सक्रिय मंडियों के बीच मूल्य अंतर ₹{mandi_spread_inr:.0f}/क्विंटल तक है (शीर्ष मंडी: {top_mandi_label})।'
            )

        risks = [
            'मंडी में अचानक आवक बढ़ने या मौसम परिवर्तन से भाव में उतार-चढ़ाव आ सकता है।',
            'निर्धारित नमी सीमा से अधिक नमी या गुणवत्ता कटौती से शुद्ध प्राप्ति कम हो सकती है।',
            'भंडारण लागत और वजन में कमी (shrinkage) से संभावित मूल्य बढ़त घट सकती है; किसी लाभ की गारंटी नहीं है।',
        ]
        assumptions = assumptions_hi
    else:
        situation = (
            f'As of {obs_date_str} ({ref.source}), {ref.commodity} at {ref.mandi_name} '
            f'recorded an actual modal price of ₹{ref.latest_modal_price}/qtl '
            f'(min ₹{ref.latest_min_price}, max ₹{ref.latest_max_price}; arrivals: {arrival_text_en}).'
        )
        if ref.msp is not None and ref.msp_gap_inr is not None:
            direction = 'above' if ref.msp_gap_inr >= 0 else 'below'
            situation += (
                f' Spot modal trades ₹{abs(ref.msp_gap_inr):.0f}/qtl ({abs(ref.msp_gap_pct or 0):.1f}%) '
                f'{direction} the ₹{ref.msp}/qtl MSP.'
            )

        trend_parts = []
        if ref.change_7d_pct is not None:
            trend_parts.append(f'Actual observed 7-day change: {ref.change_7d_pct:+.2f}%')
        if ref.change_30d_pct is not None:
            trend_parts.append(f'30-day change: {ref.change_30d_pct:+.2f}%')
        if ref.daily_volatility_std_pct is not None:
            trend_parts.append(f'daily return std dev: {ref.daily_volatility_std_pct:.2f}%')

        actual_trend = '; '.join(trend_parts) if trend_parts else 'Limited observed history available.'
        if forecast_status == 'xgboost_ready' and ref.forecast_7d_price is not None:
            beat_note = (
                'outperformed' if forecast_beats_baseline else 'did not beat'
            )
            fc_text = (
                f'Model forecast (distinct from actuals): trained XGBoost predicts ₹{ref.forecast_7d_price}/qtl '
                f'for the next available market observation within 1–7 calendar days (not a fixed 7-day target; '
                f'series test MAE ₹{ref.model_mae} vs persistence baseline MAE ₹{ref.baseline_mae}; model {beat_note} baseline).'
            )
        elif ref.forecast_7d_price is not None:
            fc_text = (
                f'Model forecast (distinct from actuals): insufficient historical depth for XGBoost; '
                f'Last-Observed-Price baseline sits at ₹{ref.forecast_7d_price}/qtl (baseline MAE ₹{ref.baseline_mae}).'
            )
        else:
            fc_text = (
                f'Forecast status: no trained ML forecasting model is currently integrated for {ref.commodity}; '
                f'recommendation relies strictly on verified historical price trends and cost math.'
            )
        trend = f'{actual_trend}. {fc_text}'

        reasons = [
            f'Verified observation on {obs_date_str} shows modal ₹{ref.latest_modal_price}/qtl at {ref.mandi_name}.',
        ]
        if ref.net_spot_per_qtl is not None:
            reasons.append(
                f'After mandi fees, hammali, and estimated transport, net spot realization is ~₹{ref.net_spot_per_qtl}/qtl.'
            )
        if ref.estimated_storage_cost_total_inr is not None:
            reasons.append(
                f'Estimated storage carry over {req.expected_storage_duration_days} days is ~₹{ref.estimated_storage_cost_total_inr:,.0f} total.'
            )
        if mandi_spread_inr is not None and top_mandi_label:
            reasons.append(
                f'Observed cross-mandi spread is ₹{mandi_spread_inr:.0f}/qtl (highest current quote: {top_mandi_label}).'
            )

        risks = [
            'Sudden mandi arrival surges or policy interventions (OMSS/stock limits) can compress prices.',
            'Moisture or grade deviations at weighbridge can reduce realized price below modal quotes.',
            'Storage shrinkage, carry interest, and forecast error mean holding carries downside risk with no profit guarantee.',
        ]
        assumptions = assumptions_en

    return _GeminiNarrativePayload(
        current_market_situation=situation,
        relevant_price_trend=trend,
        suggested_decision=decision,
        reasons=reasons,
        potential_risks=risks,
        important_assumptions=assumptions,
    )


def run_grounded_market_advisor(db: Session, req: AdvisorRequest) -> AdvisorResponseOut:
    is_hi = req.language == 'hi'
    missing_inputs: list[str] = []
    assumptions_en: list[str] = []
    assumptions_hi: list[str] = []

    if req.quantity_qtl is None:
        missing_inputs.append('quantity_qtl')
        assumptions_en.append('Quantity (quintals) was not provided; calculations are presented per quintal.')
        assumptions_hi.append('मात्रा (क्विंटल) नहीं दी गई; गणना प्रति क्विंटल के आधार पर दिखाई गई है।')
    if req.selling_urgency is None:
        missing_inputs.append('selling_urgency')
        assumptions_en.append('Selling urgency was not specified; balanced timing is assumed.')
        assumptions_hi.append('बिक्री की तात्कालिकता स्पष्ट नहीं है; संतुलित समय मानकर आकलन किया गया है।')
    if req.storage_available is None:
        missing_inputs.append('storage_available')
        assumptions_en.append('Storage availability was not specified.')
        assumptions_hi.append('भंडारण उपलब्धता स्पष्ट नहीं की गई है।')

    # 1. Check commodity input & presence in DB
    commodity_obj = _find_commodity(db, req.commodity)
    if not req.commodity or not req.commodity.strip():
        all_comms = (
            [spec.name for spec in TARGET_COMMODITY_SPECS.values()]
            if settings.use_genuine_parquet
            else [c.name for c in db.scalars(select(Commodity).order_by(Commodity.name)).all()]
        )
        return _build_insufficient_response(
            req,
            reason_en=f'No commodity was specified. Select one of the tracked commodities: {", ".join(all_comms)}.',
            reason_hi=f'फसल (commodity) का नाम नहीं दिया गया। उपलब्ध फसलें: {", ".join(all_comms)}।',
            missing_inputs=['commodity', *missing_inputs],
            assumptions_en=assumptions_en or ['Awaiting commodity selection before retrieving mandi records.'],
            assumptions_hi=assumptions_hi or ['मंडी डेटा देखने के लिए फसल का चयन आवश्यक है।'],
        )

    if not commodity_obj:
        all_comms = (
            [spec.name for spec in TARGET_COMMODITY_SPECS.values()]
            if settings.use_genuine_parquet
            else [c.name for c in db.scalars(select(Commodity).order_by(Commodity.name)).all()]
        )
        return _build_insufficient_response(
            req,
            reason_en=f"Commodity '{req.commodity}' was not found in the database. Available commodities: {', '.join(all_comms)}.",
            reason_hi=f"डेटाबेस में '{req.commodity}' उपलब्ध नहीं है। उपलब्ध फसलें: {', '.join(all_comms)}।",
            missing_inputs=['valid_commodity', *missing_inputs],
            assumptions_en=assumptions_en or ['Advisor refuses to invent prices for untracked commodities.'],
            assumptions_hi=assumptions_hi or ['असत्यापित फसल के लिए अनुमानित भाव नहीं बनाए जा सकते।'],
        )

    # 2. Check preferred mandi if provided
    mandi_obj = _find_mandi(db, req.preferred_mandi)
    if req.preferred_mandi and req.preferred_mandi.strip() and not mandi_obj:
        missing_inputs.append('valid_preferred_mandi')
        assumptions_en.append(
            f"Preferred mandi '{req.preferred_mandi}' was not found; falling back to available {commodity_obj.name} mandis."
        )
        assumptions_hi.append(
            f"चुनी गई मंडी '{req.preferred_mandi}' नहीं मिली; उपलब्ध मंडियों के डेटा का उपयोग किया गया है।"
        )

    apmc_code = mandi_obj.apmc_code if mandi_obj else None
    if settings.use_genuine_parquet:
        intel = compute_parquet_price_intelligence(
            commodity_slug=commodity_obj.slug,
            window_days=30,
            apmc_code=apmc_code,
            state=req.state,
        )
        syn_count = (
            db.scalar(
                select(func.count(MarketPrice.id))
                .join(Commodity, MarketPrice.commodity_id == Commodity.id)
                .where(
                    Commodity.slug == commodity_obj.slug,
                    MarketPrice.data_classification == 'synthetic_demo',
                )
            )
            or 0
        )
        if intel:
            intel.synthetic_records_excluded = syn_count
        if commodity_obj.slug == 'soybean' and (not req.state or req.state.strip().upper() == 'ALL' or req.state.strip().lower() == 'maharashtra'):
            forecast = predict_soybean_series(
                apmc_code=apmc_code or (intel.mandi_comparisons[0].apmc_code if intel and intel.mandi_comparisons else None),
                synthetic_excluded=syn_count,
            )
        else:
            forecast = None
        synthetic_excluded = syn_count
    else:
        intel = compute_price_intelligence(
            db,
            commodity_slug=commodity_obj.slug,
            window_days=30,
            apmc_code=apmc_code,
            state=req.state,
            data_classification='genuine',
        )
        forecast = generate_commodity_forecast(
            db,
            commodity_slug=commodity_obj.slug,
            apmc_code=apmc_code,
            state=req.state,
        )
        synthetic_excluded = intel.synthetic_records_excluded if intel else 0

    # Handle missing genuine market observations for this commodity/mandi/state combination
    if not intel or not intel.observations or intel.metrics.latest_modal_price is None:
        fallback_intel = (
            compute_parquet_price_intelligence(
                commodity_slug=commodity_obj.slug,
                window_days=30,
            )
            if settings.use_genuine_parquet
            else compute_price_intelligence(
                db,
                commodity_slug=commodity_obj.slug,
                window_days=30,
                data_classification='genuine',
            )
        )
        hint_mandis = (
            [f'{m.mandi_name} ({m.apmc_code})' for m in fallback_intel.mandi_comparisons]
            if fallback_intel
            else []
        )
        syn_note_en = (
            f' ({synthetic_excluded} synthetic demo records were strictly excluded.)'
            if synthetic_excluded > 0
            else ''
        )
        syn_note_hi = (
            f' ({synthetic_excluded} सिंथेटिक डेमो रिकॉर्ड सख्ती से अलग रखे गए हैं।)'
            if synthetic_excluded > 0
            else ''
        )
        return _build_insufficient_response(
            req,
            reason_en=(
                f'No genuine market price observations exist for {commodity_obj.name}'
                f'{f" at {mandi_obj.name}" if mandi_obj else ""}'
                f'{f" in {req.state}" if req.state and req.state.upper() != "ALL" else ""}.{syn_note_en}'
            ),
            reason_hi=(
                f'{commodity_obj.name} के लिए चयनित मंडी या राज्य में कोई वास्तविक (Genuine) मूल्य रिकॉर्ड उपलब्ध नहीं है।{syn_note_hi}'
            ),
            missing_inputs=['genuine_market_price_observations', *missing_inputs],
            assumptions_en=assumptions_en
            or ['No price estimates or recommendations are fabricated when genuine historical records are absent.'],
            assumptions_hi=assumptions_hi
            or ['वास्तविक मंडी डेटा के बिना कोई अनुमान या सलाह नहीं दी जा सकती।'],
            available_mandis_hint=hint_mandis,
            commodity_obj=commodity_obj,
            mandi_obj=mandi_obj,
            synthetic_excluded=synthetic_excluded,
        )

    # 3. Pre-calculate deterministic financial & market metrics
    latest_obs = intel.observations[-1]
    latest_modal = intel.metrics.latest_modal_price
    msp = commodity_obj.msp
    msp_gap_inr = round(latest_modal - msp, 2) if msp is not None else None
    msp_gap_pct = round((msp_gap_inr / msp) * 100, 2) if (msp and msp_gap_inr is not None) else None

    target_mandi_comp = (
        intel.mandi_comparisons[0] if mandi_obj and intel.mandi_comparisons else (
            intel.mandi_comparisons[0] if intel.mandi_comparisons else None
        )
    )
    ref_mandi = mandi_obj
    if ref_mandi is None and target_mandi_comp:
        if settings.use_genuine_parquet:
            resolved_ref = resolve_apmc_code(target_mandi_comp.apmc_code)
            ref_mandi = SimpleNamespace(**resolved_ref) if resolved_ref else None
        else:
            ref_mandi = db.scalar(select(Mandi).where(Mandi.apmc_code == target_mandi_comp.apmc_code))

    mandi_fee_pct = ref_mandi.mandi_fee_pct if ref_mandi else 1.5
    hammali_per_qtl = ref_mandi.hammali_per_qtl if ref_mandi else 20.0
    if req.estimated_transport_cost_per_qtl is not None:
        transport_per_qtl = req.estimated_transport_cost_per_qtl
    elif ref_mandi and ref_mandi.distance_km is not None:
        transport_per_qtl = round((ref_mandi.distance_km / 100.0) * 85.0, 2)
        missing_inputs.append('estimated_transport_cost_per_qtl')
        assumptions_en.append(
            f'Transport cost omitted; estimated ₹{transport_per_qtl}/qtl from {ref_mandi.distance_km} km distance at ₹85/qtl/100km.'
        )
        assumptions_hi.append(
            f'परिवहन खर्च नहीं दिया गया; {ref_mandi.distance_km} किमी दूरी के आधार पर ~₹{transport_per_qtl}/क्विंटल माना गया है।'
        )
    else:
        transport_per_qtl = 0.0
        missing_inputs.append('estimated_transport_cost_per_qtl')
        assumptions_en.append('Transport cost was not provided and mandi distance is unknown; freight set to ₹0 in net figure.')
        assumptions_hi.append('परिवहन खर्च उपलब्ध नहीं है; शुद्ध भाव में भाड़ा शामिल नहीं किया गया है।')

    mandi_fee_per_qtl = round(latest_modal * (mandi_fee_pct / 100.0), 2)
    net_spot_per_qtl = round(latest_modal - mandi_fee_per_qtl - hammali_per_qtl - transport_per_qtl, 2)

    storage_days = req.expected_storage_duration_days
    if req.storage_available is True and storage_days is None:
        storage_days = 30
        missing_inputs.append('expected_storage_duration_days')
        assumptions_en.append('Storage duration not specified; 30-day evaluation window assumed.')
        assumptions_hi.append('भंडारण अवधि नहीं दी गई; 30 दिन की अवधि मानकर आकलन किया गया है।')

    storage_cost_month = (
        req.estimated_storage_cost_per_qtl_month
        if req.estimated_storage_cost_per_qtl_month is not None
        else commodity_obj.storage_cost_per_qtl_month
    )
    if req.estimated_storage_cost_per_qtl_month is None and (req.storage_available is True or storage_days):
        missing_inputs.append('estimated_storage_cost_per_qtl_month')
        assumptions_en.append(
            f'Storage cost omitted; using commodity baseline ₹{storage_cost_month}/qtl/month.'
        )
        assumptions_hi.append(
            f'भंडारण शुल्क नहीं दिया गया; मानक ₹{storage_cost_month}/क्विंटल/माह उपयोग किया गया है।'
        )

    storage_cost_for_horizon_per_qtl = (
        round(storage_cost_month * (storage_days / 30.0), 2) if storage_days else None
    )

    gross_spot_total = round(latest_modal * req.quantity_qtl, 2) if req.quantity_qtl else None
    net_spot_total = round(net_spot_per_qtl * req.quantity_qtl, 2) if req.quantity_qtl else None
    storage_total = (
        round(storage_cost_for_horizon_per_qtl * req.quantity_qtl, 2)
        if (req.quantity_qtl and storage_cost_for_horizon_per_qtl is not None)
        else None
    )

    if latest_obs.arrival_tonnes is None:
        assumptions_en.append('Latest arrival volume is missing (NULL) in source records and was not treated as zero.')
        assumptions_hi.append('ताज़ा आवक डेटा स्रोत में अनुपस्थित (NULL) है और इसे शून्य नहीं माना गया है।')

    # Cross-mandi spread
    mandi_spread_inr: float | None = None
    top_mandi_label: str | None = None
    if len(intel.mandi_comparisons) >= 2:
        highest = intel.mandi_comparisons[0]
        lowest = intel.mandi_comparisons[-1]
        mandi_spread_inr = round(highest.latest_modal_price - lowest.latest_modal_price, 2)
        top_mandi_label = f'{highest.mandi_name} (₹{highest.latest_modal_price}/qtl)'

    # Forecast extraction
    fc_horizon_7 = (
        forecast.forecast_horizon[-1]
        if forecast and forecast.forecast_horizon
        else None
    )
    fc_status = forecast.model_status if forecast else 'unavailable'
    if fc_status == 'insufficient_data_baseline':
        assumptions_en.append(
            f'Only {forecast.observations_count if forecast else 0} daily observations available; XGBoost skipped in favor of persistence baseline.'
        )
        assumptions_hi.append(
            'पर्याप्त ऐतिहासिक दिन उपलब्ध नहीं हैं; XGBoost के बजाय अंतिम-भाव बेसलाइन का उपयोग किया गया है।'
        )

    market_ref = AdvisorMarketDataRef(
        commodity=commodity_obj.name,
        variety=commodity_obj.default_variety,
        mandi_name=ref_mandi.name if ref_mandi else intel.mandi_name,
        apmc_code=ref_mandi.apmc_code if ref_mandi else intel.mandi_code,
        district=ref_mandi.district if ref_mandi else None,
        state=ref_mandi.state if ref_mandi else intel.state,
        observation_date=latest_obs.observation_date,
        latest_modal_price=latest_modal,
        latest_min_price=intel.metrics.latest_min_price,
        latest_max_price=intel.metrics.latest_max_price,
        latest_arrival_tonnes=latest_obs.arrival_tonnes,
        msp=msp,
        msp_gap_inr=msp_gap_inr,
        msp_gap_pct=msp_gap_pct,
        change_7d_pct=intel.metrics.change_7d_pct,
        change_30d_pct=intel.metrics.change_30d_pct,
        daily_volatility_std_pct=intel.metrics.daily_return_std_pct,
        source=latest_obs.source,
        is_historical=intel.is_historical,
        forecast_status=fc_status,
        forecast_model_name=forecast.model_name if forecast else None,
        forecast_7d_price=fc_horizon_7.predicted_modal_price if fc_horizon_7 else None,
        forecast_7d_lower=fc_horizon_7.lower_bound if fc_horizon_7 else None,
        forecast_7d_upper=fc_horizon_7.upper_bound if fc_horizon_7 else None,
        model_mae=forecast.evaluation.model_mae if forecast else None,
        baseline_mae=forecast.evaluation.baseline_mae if forecast else None,
        net_spot_per_qtl=net_spot_per_qtl,
        gross_spot_value_inr=gross_spot_total,
        estimated_net_spot_total_inr=net_spot_total,
        estimated_storage_cost_total_inr=storage_total,
    )

    deterministic_decision = _select_grounded_decision(
        req=req,
        latest_modal=latest_modal,
        msp=msp,
        change_7d_pct=intel.metrics.change_7d_pct,
        forecast_7d_price=market_ref.forecast_7d_price,
        forecast_beats_baseline=forecast.evaluation.beats_baseline if forecast else None,
        storage_cost_for_horizon_per_qtl=storage_cost_for_horizon_per_qtl,
        shelf_life_days=commodity_obj.storage_shelf_life_days,
        mandi_spread_inr=mandi_spread_inr,
        procurement_desk_open=ref_mandi.procurement_desk_open if ref_mandi else None,
    )

    data_sufficiency = (
        'partial'
        if (missing_inputs or fc_status != 'xgboost_ready' or latest_obs.arrival_tonnes is None)
        else 'sufficient'
    )

    if not assumptions_en:
        assumptions_en.append('Analysis uses stored historical APMC records and rolling-origin evaluation without profit guarantees.')
    if not assumptions_hi:
        assumptions_hi.append('यह विश्लेषण उपलब्ध ऐतिहासिक मंडी रिकॉर्ड और रोलिंग-ऑरिजिन आकलन पर आधारित है।')

    # 4. Call Gemini API if configured; otherwise fall back honestly to deterministic grounded brief
    gemini_key = settings.gemini_api_key.strip()
    gemini_used = False
    gemini_unavailable_reason: str | None = None
    narrative: _GeminiNarrativePayload | None = None

    if not gemini_key:
        gemini_unavailable_reason = (
            'GEMINI_API_KEY is not configured on the backend; using deterministic evidence-grounded brief.'
        )
    elif not GENAI_SDK_AVAILABLE:
        gemini_unavailable_reason = 'google-genai SDK is not installed; using deterministic evidence-grounded brief.'
    else:
        context_packet = {
            'user_request': req.model_dump(mode='json'),
            'verified_market_data': market_ref.model_dump(mode='json'),
            'cross_mandi_context': {
                'mandi_spread_inr': mandi_spread_inr,
                'top_mandi': top_mandi_label,
                'mandis_count': len(intel.mandi_comparisons),
            },
            'deterministic_precomputation': {
                'suggested_decision_hint': deterministic_decision,
                'mandi_fee_pct': mandi_fee_pct,
                'hammali_per_qtl': hammali_per_qtl,
                'transport_cost_per_qtl_used': transport_per_qtl,
                'storage_cost_per_qtl_for_horizon': storage_cost_for_horizon_per_qtl,
                'missing_inputs': missing_inputs,
                'required_assumptions': assumptions_hi if is_hi else assumptions_en,
            },
        }
        lang_instruction = (
            'Respond strictly in simple, clear Hindi (Devanagari script) suitable for Indian farmers and mandi participants.'
            if is_hi
            else 'Respond in simple, clear, practical English.'
        )
        system_prompt = (
            'You are KrishiNirnay AI, an evidence-grounded Indian agricultural market advisor. '
            'STRICT RULES: '
            '1) Use ONLY the numbers, dates, mandi names, and model evaluation metrics present in VERIFIED_INPUT_JSON. '
            '2) NEVER invent market prices, mandi names, arrival numbers, or independent numerical forecasts. '
            '3) Clearly distinguish ACTUAL HISTORICAL OBSERVATIONS (with observation_date and source) from MODEL FORECASTS (with MAE/baseline status). '
            '4) NEVER guarantee profits or invent accuracy percentages. '
            '5) If data is missing or forecast status is insufficient_data_baseline, explain that honestly. '
            f'6) {lang_instruction}'
        )
        try:
            global genai, types
            active_genai = genai
            active_types = types
            if active_genai is None:
                from google import genai as _genai
                from google.genai import types as _types

                genai = _genai
                types = _types
                active_genai = _genai
                active_types = _types
            http_opts = active_types.HttpOptions(timeout=20000) if active_types else None
            client = (
                active_genai.Client(api_key=gemini_key, http_options=http_opts)
                if http_opts is not None
                else active_genai.Client(api_key=gemini_key)
            )
            gen_cfg = (
                active_types.GenerateContentConfig(
                    system_instruction=system_prompt,
                    response_mime_type='application/json',
                    response_schema=_GeminiNarrativePayload,
                    temperature=0.1,
                )
                if active_types is not None
                else None
            )
            resp = client.models.generate_content(
                model=settings.gemini_model,
                contents=f'VERIFIED_INPUT_JSON:\n{json.dumps(context_packet, ensure_ascii=False)}',
                config=gen_cfg,
            )
            if resp.text:
                narrative = _GeminiNarrativePayload.model_validate_json(resp.text)
                gemini_used = True
        except Exception as exc:
            gemini_unavailable_reason = (
                f'Gemini API call failed ({exc.__class__.__name__}); fell back to deterministic evidence-grounded brief.'
            )

    if narrative is None:
        narrative = _deterministic_narrative(
            req=req,
            decision=deterministic_decision,
            ref=market_ref,
            forecast_status=fc_status,
            forecast_beats_baseline=forecast.evaluation.beats_baseline if forecast else None,
            mandi_spread_inr=mandi_spread_inr,
            top_mandi_label=top_mandi_label,
            assumptions_en=assumptions_en,
            assumptions_hi=assumptions_hi,
        )

    return AdvisorResponseOut(
        user_role=req.user_role,
        language=req.language,
        data_classification='genuine',
        synthetic_records_excluded=synthetic_excluded,
        data_sufficiency=data_sufficiency,
        generation_mode='gemini_api' if gemini_used else 'deterministic_grounded_fallback',
        gemini_used=gemini_used,
        gemini_model=settings.gemini_model if gemini_used else None,
        gemini_unavailable_reason=gemini_unavailable_reason,
        current_market_situation=narrative.current_market_situation,
        relevant_price_trend=narrative.relevant_price_trend,
        suggested_decision=narrative.suggested_decision,
        reasons=narrative.reasons,
        potential_risks=narrative.potential_risks,
        relevant_market_data=market_ref,
        important_assumptions=narrative.important_assumptions,
        missing_inputs=missing_inputs,
        disclaimer=DISCLAIMER_TEXT[req.language],
    )
