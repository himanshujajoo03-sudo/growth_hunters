/**
 * DEMONSTRATION DATA ONLY
 * Synthetic Indian agricultural commodity time-series and benchmark metrics
 * modeled after typical AGMARKNET / CACP price structures.
 * Not connected to live exchange or APMC feeds.
 */

import type { CommodityId, CommodityProfile, PricePoint } from './types'

function buildSeries(
  basePrice: number,
  msp: number | null,
  baseArrivals: number,
  trendSlope: number,
  volatility: number,
  seed: number
): PricePoint[] {
  const points: PricePoint[] = []
  const totalDays = 365
  const anchorDate = new Date('2026-12-10T00:00:00')

  for (let i = totalDays - 1; i >= 0; i--) {
    const d = new Date(anchorDate)
    d.setDate(anchorDate.getDate() - i)
    const idx = totalDays - 1 - i

    // Deterministic seasonal + wave + micro-noise curve
    const seasonalWave = Math.sin((idx / 365) * Math.PI * 2 + seed) * (basePrice * 0.055)
    const mediumCycle = Math.cos((idx / 45) + seed * 1.7) * (basePrice * volatility * 0.35)
    const microNoise = Math.sin(idx * 1.9 + seed * 3.1) * (basePrice * volatility * 0.14)
    const drift = ((idx - totalDays / 2) / totalDays) * basePrice * trendSlope

    const modal = Math.round((basePrice + seasonalWave + mediumCycle + microNoise + drift) / 5) * 5
    const spread = Math.round((basePrice * (0.045 + volatility * 0.25)) / 5) * 5
    const minPrice = Math.max(400, modal - spread)
    const maxPrice = modal + spread

    // Arrivals tend to move inversely to price + harvest pulse
    const arrivalWave = Math.cos((idx / 365) * Math.PI * 2 + seed) * (baseArrivals * 0.32)
    const arrivalPulse = Math.abs(Math.sin(idx * 0.7 + seed)) * (baseArrivals * 0.18)
    const arrivalsTonnes = Math.max(180, Math.round(baseArrivals + arrivalWave + arrivalPulse))

    const iso = d.toISOString().slice(0, 10)
    const label = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })

    const point: PricePoint = {
      date: iso,
      label,
      modalPrice: modal,
      minPrice,
      maxPrice,
      msp,
      arrivalsTonnes,
    }

    // Add short-range forecast cone for the final 14 days as backtest/projection overlay
    if (i <= 13) {
      const step = 14 - i
      const forecastShift = trendSlope > 0 ? step * 4 : -step * 3
      point.forecastModal = Math.round((modal + forecastShift) / 5) * 5
      point.forecastLow = Math.round((point.forecastModal - basePrice * volatility * (0.35 + step * 0.03)) / 5) * 5
      point.forecastHigh = Math.round((point.forecastModal + basePrice * volatility * (0.35 + step * 0.03)) / 5) * 5
    }

    points.push(point)
  }

  return points
}

const wheatHistory = buildSeries(2660, 2425, 18400, 0.07, 0.045, 1.1)
const soybeanHistory = buildSeries(4480, 4892, 24600, -0.04, 0.065, 2.4)
const maizeHistory = buildSeries(2180, 2225, 22400, 0.03, 0.055, 3.8)
const cottonHistory = buildSeries(7360, 7121, 14200, 0.03, 0.052, 4.2)
const chanaHistory = buildSeries(6090, 5650, 9800, 0.09, 0.06, 5.5)
const turHistory = buildSeries(7480, 7550, 11800, 0.05, 0.068, 6.1)

function latestModal(history: PricePoint[]): number {
  return history[history.length - 1]?.modalPrice ?? 0
}

function latestArrivals(history: PricePoint[]): number {
  return history[history.length - 1]?.arrivalsTonnes ?? 0
}

export const DEMO_COMMODITIES: Record<CommodityId, CommodityProfile> = {
  wheat: {
    id: 'wheat',
    name: 'Wheat',
    variety: 'Sharbati / Lokwan (FAQ)',
    season: 'Rabi',
    unit: 'Quintal',
    msp: 2425,
    mspLabel: 'RMS 2026-27 MSP',
    benchmarkModal: latestModal(wheatHistory),
    dayChangePct: 1.24,
    weekChangePct: 3.15,
    monthChangePct: 5.4,
    dailyArrivalsTonnes: latestArrivals(wheatHistory),
    arrivalsChangePct: -8.6,
    volatilityIndex: 28,
    signal: 'Staggered Sell',
    storageShelfLifeDays: 270,
    storageCostPerQtlMonth: 32,
    moistureStandardPct: 12.0,
    summaryDriver:
      'Tightening private mill inventories in MP and North India are supporting a 9–11% premium above MSP.',
    priceHistory365: wheatHistory,
  },
  soybean: {
    id: 'soybean',
    name: 'Soybean',
    variety: 'Yellow FAQ (Oilseed)',
    season: 'Kharif',
    unit: 'Quintal',
    msp: 4892,
    mspLabel: 'KMS 2026-27 MSP',
    benchmarkModal: latestModal(soybeanHistory),
    dayChangePct: -0.68,
    weekChangePct: -1.9,
    monthChangePct: -3.8,
    dailyArrivalsTonnes: latestArrivals(soybeanHistory),
    arrivalsChangePct: 14.2,
    volatilityIndex: 44,
    signal: 'Accumulate / Hold',
    storageShelfLifeDays: 210,
    storageCostPerQtlMonth: 45,
    moistureStandardPct: 10.5,
    summaryDriver:
      'Heavy post-harvest arrivals keep spot quotes 8.5% below MSP; NAFED procurement desks and DOC export demand indicate recovery in 30–45 days.',
    priceHistory365: soybeanHistory,
  },
  maize: {
    id: 'maize',
    name: 'Maize',
    variety: 'Yellow / Hybrid Feed Grade',
    season: 'Kharif',
    unit: 'Quintal',
    msp: 2225,
    mspLabel: 'KMS Synthetic Demo Ref',
    benchmarkModal: latestModal(maizeHistory),
    dayChangePct: 0.48,
    weekChangePct: 1.9,
    monthChangePct: 3.4,
    dailyArrivalsTonnes: latestArrivals(maizeHistory),
    arrivalsChangePct: 2.1,
    volatilityIndex: 38,
    signal: 'Staggered Sell',
    storageShelfLifeDays: 210,
    storageCostPerQtlMonth: 35,
    moistureStandardPct: 14.0,
    summaryDriver:
      'Synthetic demo series only. Switch to Genuine Mode for verified Maharashtra AGMARKNET Maize history (no trained forecasting model yet).',
    priceHistory365: maizeHistory,
  },
  cotton: {
    id: 'cotton',
    name: 'Cotton',
    variety: 'Kapas Medium Staple (28mm)',
    season: 'Kharif',
    unit: 'Quintal',
    msp: 7121,
    mspLabel: 'KMS 2026-27 MSP',
    benchmarkModal: latestModal(cottonHistory),
    dayChangePct: 0.42,
    weekChangePct: 1.65,
    monthChangePct: 2.9,
    dailyArrivalsTonnes: latestArrivals(cottonHistory),
    arrivalsChangePct: 4.1,
    volatilityIndex: 36,
    signal: 'Staggered Sell',
    storageShelfLifeDays: 180,
    storageCostPerQtlMonth: 58,
    moistureStandardPct: 8.5,
    summaryDriver:
      'CCI procurement floors and spinning mill restocking in Gujarat & Telangana keep Kapas steady above MSP.',
    priceHistory365: cottonHistory,
  },
  chana: {
    id: 'chana',
    name: 'Chana',
    variety: 'Desi Chickpea (Bold)',
    season: 'Rabi',
    unit: 'Quintal',
    msp: 5650,
    mspLabel: 'RMS 2026-27 MSP',
    benchmarkModal: latestModal(chanaHistory),
    dayChangePct: 0.95,
    weekChangePct: 2.8,
    monthChangePct: 6.7,
    dailyArrivalsTonnes: latestArrivals(chanaHistory),
    arrivalsChangePct: -11.3,
    volatilityIndex: 41,
    signal: 'Accumulate / Hold',
    storageShelfLifeDays: 240,
    storageCostPerQtlMonth: 48,
    moistureStandardPct: 11.0,
    summaryDriver:
      'Low carry-over stocks in Rajasthan and MP plus winter festival dal milling demand sustain upward momentum above ₹6,000/qtl.',
    priceHistory365: chanaHistory,
  },
  tur: {
    id: 'tur',
    name: 'Tur',
    variety: 'Arhar / Red Gram Whole (FAQ)',
    season: 'Kharif',
    unit: 'Quintal',
    msp: 7550,
    mspLabel: 'KMS Synthetic Demo Ref',
    benchmarkModal: latestModal(turHistory),
    dayChangePct: 0.35,
    weekChangePct: 1.2,
    monthChangePct: 4.1,
    dailyArrivalsTonnes: latestArrivals(turHistory),
    arrivalsChangePct: -3.2,
    volatilityIndex: 44,
    signal: 'Procurement Watch',
    storageShelfLifeDays: 270,
    storageCostPerQtlMonth: 52,
    moistureStandardPct: 12.0,
    summaryDriver:
      'Synthetic demo series only. Switch to Genuine Mode for verified Maharashtra AGMARKNET Tur / Arhar historical records.',
    priceHistory365: turHistory,
  },
}

export const COMMODITY_LIST: CommodityProfile[] = Object.values(DEMO_COMMODITIES)
