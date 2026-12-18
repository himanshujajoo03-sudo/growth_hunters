/**
 * DEMONSTRATION DATA ONLY
 * Commodity intelligence drivers, regional price parity, and seasonal indices.
 */

import type { CommodityId, CommodityIntelligence } from './types'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function makeSeasonal(priceCurve: number[], arrivalCurve: number[]) {
  return MONTHS.map((month, i) => ({
    month,
    priceIndex: priceCurve[i],
    arrivalIndex: arrivalCurve[i],
  }))
}

export const DEMO_INTELLIGENCE: Record<CommodityId, CommodityIntelligence> = {
  wheat: {
    commodityId: 'wheat',
    procurementNote:
      'FCI and MP state agencies hold moderate buffer stocks; private roller flour mills are paying ₹180–260/qtl above MSP for high-protein Sharbati and Lokwan lots.',
    exportParityInr: 2590,
    drivers: [
      {
        id: 'w-1',
        category: 'Demand',
        impact: 'Bullish',
        weightPct: 38,
        title: 'Roller Flour Mill Restocking',
        detail: 'Pre-winter bakery and atta demand has reduced mill pipeline cover to 16 days.',
      },
      {
        id: 'w-2',
        category: 'Supply',
        impact: 'Bullish',
        weightPct: 29,
        title: 'Lower Off-Season Mandi Arrivals',
        detail: 'Daily arrivals dropped 8.6% WoW across Sehore, Indore, and Khanna hubs.',
      },
      {
        id: 'w-3',
        category: 'Policy',
        impact: 'Bearish',
        weightPct: 21,
        title: 'OMSS Weekly Tender Cap',
        detail: 'Open Market Sale Scheme releases cap runaway upside near ₹2,820/qtl.',
      },
      {
        id: 'w-4',
        category: 'Weather',
        impact: 'Neutral',
        weightPct: 12,
        title: 'Rabi Sowing Soil Moisture',
        detail: 'Normal winter minimum temperatures in Indo-Gangetic belt support next crop establishment.',
      },
    ],
    regionalParity: [
      { state: 'Madhya Pradesh', modalPrice: 2785, arrivalsSharePct: 34, yoyChangePct: 7.8, mspGapPct: 14.8 },
      { state: 'Punjab', modalPrice: 2690, arrivalsSharePct: 28, yoyChangePct: 5.2, mspGapPct: 10.9 },
      { state: 'Rajasthan', modalPrice: 2715, arrivalsSharePct: 16, yoyChangePct: 6.4, mspGapPct: 12.0 },
      { state: 'Uttar Pradesh', modalPrice: 2635, arrivalsSharePct: 14, yoyChangePct: 4.9, mspGapPct: 8.7 },
      { state: 'Gujarat', modalPrice: 2740, arrivalsSharePct: 5, yoyChangePct: 6.1, mspGapPct: 13.0 },
      { state: 'Maharashtra', modalPrice: 2705, arrivalsSharePct: 3, yoyChangePct: 5.6, mspGapPct: 11.5 },
    ],
    seasonality: makeSeasonal(
      [104, 102, 95, 89, 91, 94, 97, 99, 102, 105, 109, 113],
      [62, 58, 128, 195, 168, 112, 84, 72, 78, 86, 82, 75]
    ),
  },
  soybean: {
    commodityId: 'soybean',
    procurementNote:
      'Spot prices hover 8.5% below the ₹4,892/qtl MSP due to peak Kharif arrivals. NAFED PSS registration and solvent plant crushing margins remain the primary price catalysts.',
    exportParityInr: 4680,
    drivers: [
      {
        id: 's-1',
        category: 'Supply',
        impact: 'Bearish',
        weightPct: 42,
        title: 'Peak Kharif Harvest Pressure',
        detail: 'Malwa and Marathwada arrivals rose 14.2% WoW, overwhelming immediate warehouse intake.',
      },
      {
        id: 's-2',
        category: 'Policy',
        impact: 'Bullish',
        weightPct: 28,
        title: 'NAFED MSP Procurement Desks',
        detail: 'State PSS procurement windows in MP and Maharashtra provide a structural floor near ₹4,650–4,892.',
      },
      {
        id: 's-3',
        category: 'Demand',
        impact: 'Bullish',
        weightPct: 19,
        title: 'Soymeal Export Parity Improving',
        detail: 'Indian non-GMO soymeal inquiries from Southeast Asia strengthen crusher buying at dips.',
      },
      {
        id: 's-4',
        category: 'Weather',
        impact: 'Neutral',
        weightPct: 11,
        title: 'Moisture Variance in Late Lots',
        detail: '11–13% moisture lots face ₹120–180/qtl quality deductions at solvent plants.',
      },
    ],
    regionalParity: [
      { state: 'Maharashtra', modalPrice: 4580, arrivalsSharePct: 37, yoyChangePct: -4.2, mspGapPct: -6.4 },
      { state: 'Madhya Pradesh', modalPrice: 4510, arrivalsSharePct: 44, yoyChangePct: -5.1, mspGapPct: -7.8 },
      { state: 'Rajasthan', modalPrice: 4490, arrivalsSharePct: 13, yoyChangePct: -3.9, mspGapPct: -8.2 },
      { state: 'Gujarat', modalPrice: 4430, arrivalsSharePct: 4, yoyChangePct: -4.8, mspGapPct: -9.4 },
      { state: 'Uttar Pradesh', modalPrice: 4390, arrivalsSharePct: 1, yoyChangePct: -5.5, mspGapPct: -10.3 },
      { state: 'Punjab', modalPrice: 4350, arrivalsSharePct: 1, yoyChangePct: -5.8, mspGapPct: -11.1 },
    ],
    seasonality: makeSeasonal(
      [103, 105, 107, 108, 106, 103, 101, 98, 94, 89, 91, 95],
      [96, 84, 76, 68, 62, 58, 52, 49, 78, 188, 205, 184]
    ),
  },
  maize: {
    commodityId: 'maize',
    procurementNote:
      'SYNTHETIC DEMO NOTE ONLY: Genuine Maharashtra Maize history is loaded via FastAPI/Parquet without a trained forecasting model yet.',
    exportParityInr: 2320,
    drivers: [
      {
        id: 'm-1',
        category: 'Demand',
        impact: 'Neutral',
        weightPct: 40,
        title: 'Demo Poultry & Starch Feed Reference',
        detail: 'Synthetic demonstration driver only; live AGMARKNET feed prices have no causal driver feed.',
      },
      {
        id: 'm-2',
        category: 'Supply',
        impact: 'Neutral',
        weightPct: 35,
        title: 'Demo Kharif/Rabi Harvest Flow',
        detail: 'Synthetic demonstration driver only; raw Parquet contains no arrival tonnage.',
      },
      {
        id: 'm-3',
        category: 'Policy',
        impact: 'Neutral',
        weightPct: 25,
        title: 'Demo Ethanol Blending Reference',
        detail: 'Synthetic demonstration placeholder — not derived from genuine market records.',
      },
    ],
    regionalParity: [
      { state: 'Maharashtra', modalPrice: 2180, arrivalsSharePct: null, yoyChangePct: null, mspGapPct: -2.0 },
      { state: 'Madhya Pradesh', modalPrice: 2140, arrivalsSharePct: null, yoyChangePct: null, mspGapPct: -3.8 },
    ],
    seasonality: makeSeasonal(
      [98, 99, 100, 102, 104, 105, 104, 101, 97, 94, 96, 98],
      [95, 88, 76, 65, 58, 52, 48, 54, 92, 165, 198, 174]
    ),
  },
  cotton: {
    commodityId: 'cotton',
    procurementNote:
      'CCI minimum support buying anchors downside risk while Gujarat and Vidarbha ginners compete for low-moisture 28mm+ staple Kapas.',
    exportParityInr: 7540,
    drivers: [
      {
        id: 'c-1',
        category: 'Demand',
        impact: 'Bullish',
        weightPct: 35,
        title: 'Spinning Mill Forward Coverage',
        detail: 'Improved yarn export margins lifted ginning mill capacity utilization to 78%.',
      },
      {
        id: 'c-2',
        category: 'Policy',
        impact: 'Bullish',
        weightPct: 27,
        title: 'CCI Active Floor Operations',
        detail: 'CCI centers in Gujarat, Punjab, and Vidarbha absorb 8.5% moisture FAQ lots smoothly.',
      },
      {
        id: 'c-3',
        category: 'Supply',
        impact: 'Neutral',
        weightPct: 24,
        title: 'Steady Second-Picking Arrivals',
        detail: 'Arrivals up 4.1% WoW with cleaner trash content compared to first picking.',
      },
      {
        id: 'c-4',
        category: 'Weather',
        impact: 'Bearish',
        weightPct: 14,
        title: 'Global ICE Cotton Softness',
        detail: 'Subdued international lint futures restrict domestic upside above ₹7,700/qtl.',
      },
    ],
    regionalParity: [
      { state: 'Gujarat', modalPrice: 7620, arrivalsSharePct: 32, yoyChangePct: 4.1, mspGapPct: 7.0 },
      { state: 'Maharashtra', modalPrice: 7510, arrivalsSharePct: 29, yoyChangePct: 3.4, mspGapPct: 5.5 },
      { state: 'Punjab', modalPrice: 7490, arrivalsSharePct: 19, yoyChangePct: 3.1, mspGapPct: 5.2 },
      { state: 'Madhya Pradesh', modalPrice: 7340, arrivalsSharePct: 11, yoyChangePct: 2.2, mspGapPct: 3.1 },
      { state: 'Rajasthan', modalPrice: 7310, arrivalsSharePct: 6, yoyChangePct: 1.9, mspGapPct: 2.7 },
      { state: 'Uttar Pradesh', modalPrice: 7220, arrivalsSharePct: 3, yoyChangePct: 1.4, mspGapPct: 1.4 },
    ],
    seasonality: makeSeasonal(
      [98, 101, 104, 106, 105, 103, 101, 99, 96, 94, 95, 98],
      [148, 126, 96, 68, 46, 32, 24, 28, 54, 142, 212, 224]
    ),
  },
  chana: {
    commodityId: 'chana',
    procurementNote:
      'Tight carry-over stocks in Latur, Indore, and Kota keep Chana well above MSP. Dal millers bid premiums for bold-seeded clean lots.',
    exportParityInr: 6250,
    drivers: [
      {
        id: 'ch-1',
        category: 'Supply',
        impact: 'Bullish',
        weightPct: 41,
        title: 'Low Warehouse Carry-Over',
        detail: 'Private stockist inventories are estimated 18% lower YoY entering the winter quarter.',
      },
      {
        id: 'ch-2',
        category: 'Demand',
        impact: 'Bullish',
        weightPct: 31,
        title: 'Besan & Chana Dal Grinding',
        detail: 'Institutional catering and winter retail demand drive consistent mill buying.',
      },
      {
        id: 'ch-3',
        category: 'Policy',
        impact: 'Bearish',
        weightPct: 18,
        title: 'Duty-Free Yellow Pea Substitution',
        detail: 'Imported yellow peas act as a partial ceiling on steep pulses rallies.',
      },
      {
        id: 'ch-4',
        category: 'Weather',
        impact: 'Neutral',
        weightPct: 10,
        title: 'Rabi Acreage Progress',
        detail: 'Adequate residual soil moisture in MP and Rajasthan supports normal acreage.',
      },
    ],
    regionalParity: [
      { state: 'Maharashtra', modalPrice: 6320, arrivalsSharePct: 27, yoyChangePct: 9.4, mspGapPct: 11.9 },
      { state: 'Rajasthan', modalPrice: 6270, arrivalsSharePct: 24, yoyChangePct: 8.6, mspGapPct: 11.0 },
      { state: 'Madhya Pradesh', modalPrice: 6210, arrivalsSharePct: 31, yoyChangePct: 8.1, mspGapPct: 9.9 },
      { state: 'Gujarat', modalPrice: 6190, arrivalsSharePct: 9, yoyChangePct: 7.4, mspGapPct: 9.6 },
      { state: 'Uttar Pradesh', modalPrice: 6110, arrivalsSharePct: 6, yoyChangePct: 6.2, mspGapPct: 8.1 },
      { state: 'Punjab', modalPrice: 6040, arrivalsSharePct: 3, yoyChangePct: 5.5, mspGapPct: 6.9 },
    ],
    seasonality: makeSeasonal(
      [104, 101, 93, 90, 94, 97, 99, 102, 104, 106, 105, 105],
      [64, 78, 178, 198, 156, 104, 82, 74, 68, 69, 65, 64]
    ),
  },
  tur: {
    commodityId: 'tur',
    procurementNote:
      'SYNTHETIC DEMO NOTE ONLY: Genuine Maharashtra Tur (Arhar) historical prices are loaded via FastAPI/Parquet without a trained forecasting model yet.',
    exportParityInr: 7650,
    drivers: [
      {
        id: 't-1',
        category: 'Policy',
        impact: 'Neutral',
        weightPct: 45,
        title: 'Demo MSP / Buffer Procurement Reference',
        detail: 'Synthetic demonstration placeholder only.',
      },
      {
        id: 't-2',
        category: 'Supply',
        impact: 'Neutral',
        weightPct: 35,
        title: 'Demo Kharif Pulse Acreage Reference',
        detail: 'Synthetic demonstration placeholder — not from genuine data.',
      },
      {
        id: 't-3',
        category: 'Demand',
        impact: 'Neutral',
        weightPct: 20,
        title: 'Demo Dal Mill Of-Take Reference',
        detail: 'Synthetic demonstration placeholder.',
      },
    ],
    regionalParity: [
      { state: 'Maharashtra', modalPrice: 7480, arrivalsSharePct: null, yoyChangePct: null, mspGapPct: -0.9 },
      { state: 'Madhya Pradesh', modalPrice: 7350, arrivalsSharePct: null, yoyChangePct: null, mspGapPct: -2.6 },
    ],
    seasonality: makeSeasonal(
      [101, 100, 98, 99, 102, 104, 105, 103, 100, 97, 96, 98],
      [120, 145, 118, 88, 70, 56, 48, 52, 68, 84, 96, 110]
    ),
  },
}
