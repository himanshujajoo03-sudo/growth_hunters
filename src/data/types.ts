/**
 * DEMONSTRATION DATA SCHEMA — KrishiNirnay AI
 * All market figures, mandi prices, and forecast bands in this module are
 * realistic synthetic demonstration data for frontend UI prototyping.
 */

export type CommodityId = 'soybean' | 'wheat' | 'cotton' | 'maize' | 'tur' | 'chana'
export type DateRangeKey = '7D' | '30D' | '90D' | '1Y'
export type IndianState =
  | 'ALL'
  | 'Madhya Pradesh'
  | 'Maharashtra'
  | 'Punjab'
  | 'Rajasthan'
  | 'Gujarat'
  | 'Uttar Pradesh'

export type MarketSignal = 'Accumulate / Hold' | 'Staggered Sell' | 'Sell at Spot' | 'Procurement Watch'

export interface PricePoint {
  date: string
  label: string
  modalPrice: number | null
  minPrice: number | null
  maxPrice: number | null
  msp: number | null
  arrivalsTonnes: number | null
  forecastModal?: number
  forecastLow?: number
  forecastHigh?: number
  isForecast?: boolean
}

export interface CommodityProfile {
  id: CommodityId
  name: string
  variety: string
  season: 'Rabi' | 'Kharif' | 'Horticulture'
  unit: 'Quintal'
  msp: number | null
  mspLabel: string
  benchmarkModal: number | null
  dayChangePct: number
  weekChangePct: number
  monthChangePct: number
  dailyArrivalsTonnes: number | null
  arrivalsChangePct: number
  volatilityIndex: number // 0-100 scale
  signal: MarketSignal | null
  storageShelfLifeDays: number
  storageCostPerQtlMonth: number
  moistureStandardPct: number
  summaryDriver: string
  priceHistory365: PricePoint[]
}

export interface MandiRecord {
  id: string
  name: string
  apmcCode: string
  district: string
  state: Exclude<IndianState, 'ALL'>
  distanceKm: number | null
  activeCommodities: CommodityId[]
  // Base multiplier vs national benchmark for realistic price dispersion
  priceFactor: Record<CommodityId, number>
  arrivalsShare: Record<CommodityId, number>
  mandiFeePct: number
  hammaliPerQtl: number
  activeBuyers: number | null
  procurementDeskOpen: boolean
  gradeStandard: string
  moistureCutoffPct: number
  lastUpdated: string
  dayChangePct: number
}

export interface MarketDriver {
  id: string
  category: 'Supply' | 'Demand' | 'Policy' | 'Weather'
  impact: 'Bullish' | 'Neutral' | 'Bearish'
  weightPct: number
  title: string
  detail: string
}

export interface RegionalParityPoint {
  state: Exclude<IndianState, 'ALL'>
  modalPrice: number
  arrivalsSharePct: number | null
  yoyChangePct: number | null
  mspGapPct: number | null
}

export interface SeasonalMonthPoint {
  month: string
  priceIndex: number // 100 = annual average
  arrivalIndex: number | null // 100 = annual average
}

export interface CommodityIntelligence {
  commodityId: CommodityId
  drivers: MarketDriver[]
  regionalParity: RegionalParityPoint[]
  seasonality: SeasonalMonthPoint[]
  procurementNote: string
  exportParityInr: number
}
