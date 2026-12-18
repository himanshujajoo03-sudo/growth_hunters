/**
 * Pure financial & realization calculation helpers for KrishiNirnay AI.
 * Used by Mandi Finder (Module A) and Decision Simulator (Module B).
 */

export interface MandiRealizationInput {
  quantityQtl: number
  sellingPricePerQtl: number
  userTransportCostPerQtl: number
  userHandlingCostPerQtl: number
  mandiFeePct: number
}

export interface MandiRealizationResult {
  grossValue: number
  transportCost: number
  marketCharges: number
  handlingCosts: number
  totalExpenses: number
  netRealization: number
  netPerQtl: number
}

/**
 * MODULE A Formula:
 * Estimated net realization =
 *   Quantity * Selling price
 *   - Transport cost
 *   - Market charges
 *   - Handling costs
 */
export function calculateMandiNetRealization(
  input: MandiRealizationInput
): MandiRealizationResult {
  const qty = Math.max(0, input.quantityQtl)
  const price = Math.max(0, input.sellingPricePerQtl)
  const transportPerQtl = Math.max(0, input.userTransportCostPerQtl)
  const handlingPerQtl = Math.max(0, input.userHandlingCostPerQtl)
  const feePct = Math.max(0, input.mandiFeePct)

  const grossValue = Math.round(qty * price)
  const transportCost = Math.round(qty * transportPerQtl)
  const marketCharges = Math.round(grossValue * (feePct / 100))
  const handlingCosts = Math.round(qty * handlingPerQtl)
  const totalExpenses = transportCost + marketCharges + handlingCosts
  const netRealization = grossValue - totalExpenses
  const netPerQtl = qty > 0 ? Math.round(netRealization / qty) : 0

  return {
    grossValue,
    transportCost,
    marketCharges,
    handlingCosts,
    totalExpenses,
    netRealization,
    netPerQtl,
  }
}

export type CashUrgencyLevel = 'low' | 'medium' | 'high'

export interface ThreeScenarioInput {
  quantityQtl: number
  currentSellingPricePerQtl: number
  estimatedFuturePricePerQtl: number | null
  storageCostPerQtlMonth: number
  transportCostPerQtl: number
  handlingCostPerQtl: number
  mandiFeePct: number
  storageDurationDays: number
  partialSellPct: number // 0 to 100 sold immediately
  cashUrgency: CashUrgencyLevel
}

export interface ScenarioBreakdown {
  id: 'immediate' | 'store_all' | 'partial'
  label: string
  available: boolean
  immediateSoldQty: number
  storedQty: number
  grossRevenue: number | null
  marketCharges: number | null
  transportCost: number | null
  handlingCost: number | null
  storageCost: number | null
  totalExpenses: number | null
  netReturn: number | null
  netPerQtl: number | null
  immediateCashInflow: number
  deltaVsImmediate: number | null
}

export interface ThreeScenarioComparisonResult {
  immediate: ScenarioBreakdown
  storeAll: ScenarioBreakdown
  partial: ScenarioBreakdown
  recommendedByUrgencyAndReturn: 'immediate' | 'store_all' | 'partial'
  guidanceNote: string
}

function computePortionNet(
  qty: number,
  pricePerQtl: number,
  transportPerQtl: number,
  handlingPerQtl: number,
  mandiFeePct: number,
  storagePerQtlMonth: number,
  storageDays: number
) {
  const gross = qty * pricePerQtl
  const marketCharges = gross * (mandiFeePct / 100)
  const transport = qty * transportPerQtl
  const handling = qty * handlingPerQtl
  const storage = qty * storagePerQtlMonth * (storageDays / 30)
  const totalExpenses = marketCharges + transport + handling + storage
  const net = gross - totalExpenses
  return {
    gross: Math.round(gross),
    marketCharges: Math.round(marketCharges),
    transport: Math.round(transport),
    handling: Math.round(handling),
    storage: Math.round(storage),
    totalExpenses: Math.round(totalExpenses),
    net: Math.round(net),
  }
}

export function calculateThreeScenarios(
  input: ThreeScenarioInput
): ThreeScenarioComparisonResult {
  const qty = Math.max(0, input.quantityQtl)
  const currentPrice = Math.max(0, input.currentSellingPricePerQtl)
  const futurePrice =
    input.estimatedFuturePricePerQtl !== null && input.estimatedFuturePricePerQtl > 0
      ? input.estimatedFuturePricePerQtl
      : null
  const splitPct = Math.min(100, Math.max(0, input.partialSellPct))
  const days = Math.max(0, input.storageDurationDays)

  // Scenario 1: Sell immediately (100% spot)
  const immCalc = computePortionNet(
    qty,
    currentPrice,
    input.transportCostPerQtl,
    input.handlingCostPerQtl,
    input.mandiFeePct,
    0,
    0
  )
  const immediate: ScenarioBreakdown = {
    id: 'immediate',
    label: '1. Sell Immediately',
    available: qty > 0 && currentPrice > 0,
    immediateSoldQty: qty,
    storedQty: 0,
    grossRevenue: immCalc.gross,
    marketCharges: immCalc.marketCharges,
    transportCost: immCalc.transport,
    handlingCost: immCalc.handling,
    storageCost: 0,
    totalExpenses: immCalc.totalExpenses,
    netReturn: immCalc.net,
    netPerQtl: qty > 0 ? Math.round(immCalc.net / qty) : 0,
    immediateCashInflow: immCalc.net,
    deltaVsImmediate: 0,
  }

  // Scenario 2: Store and sell later (100% stored)
  if (futurePrice === null) {
    const storeAll: ScenarioBreakdown = {
      id: 'store_all',
      label: '2. Store & Sell Later',
      available: false,
      immediateSoldQty: 0,
      storedQty: qty,
      grossRevenue: null,
      marketCharges: null,
      transportCost: null,
      handlingCost: null,
      storageCost: null,
      totalExpenses: null,
      netReturn: null,
      netPerQtl: null,
      immediateCashInflow: 0,
      deltaVsImmediate: null,
    }
    const immPartQty = Number(((qty * splitPct) / 100).toFixed(2))
    const storedPartQty = Number((qty - immPartQty).toFixed(2))
    const partialSpot = computePortionNet(
      immPartQty,
      currentPrice,
      input.transportCostPerQtl,
      input.handlingCostPerQtl,
      input.mandiFeePct,
      0,
      0
    )
    const partial: ScenarioBreakdown = {
      id: 'partial',
      label: `3. Partial Sell (${splitPct}% / ${100 - splitPct}%)`,
      available: false,
      immediateSoldQty: immPartQty,
      storedQty: storedPartQty,
      grossRevenue: null,
      marketCharges: null,
      transportCost: null,
      handlingCost: null,
      storageCost: null,
      totalExpenses: null,
      netReturn: null,
      netPerQtl: null,
      immediateCashInflow: partialSpot.net,
      deltaVsImmediate: null,
    }
    return {
      immediate,
      storeAll,
      partial,
      recommendedByUrgencyAndReturn: 'immediate',
      guidanceNote:
        'Estimated future selling price is unavailable. Only Scenario 1 (Sell Immediately) can be computed reliably; enter a price assumption to evaluate storing.',
    }
  }

  const storeCalc = computePortionNet(
    qty,
    futurePrice,
    input.transportCostPerQtl,
    input.handlingCostPerQtl,
    input.mandiFeePct,
    input.storageCostPerQtlMonth,
    days
  )
  const storeAll: ScenarioBreakdown = {
    id: 'store_all',
    label: '2. Store & Sell Later',
    available: qty > 0,
    immediateSoldQty: 0,
    storedQty: qty,
    grossRevenue: storeCalc.gross,
    marketCharges: storeCalc.marketCharges,
    transportCost: storeCalc.transport,
    handlingCost: storeCalc.handling,
    storageCost: storeCalc.storage,
    totalExpenses: storeCalc.totalExpenses,
    netReturn: storeCalc.net,
    netPerQtl: qty > 0 ? Math.round(storeCalc.net / qty) : 0,
    immediateCashInflow: 0,
    deltaVsImmediate: storeCalc.net - immCalc.net,
  }

  // Scenario 3: Partial sell now + store remaining
  const immPartQty = Number(((qty * splitPct) / 100).toFixed(2))
  const storedPartQty = Number((qty - immPartQty).toFixed(2))

  const p1 = computePortionNet(
    immPartQty,
    currentPrice,
    input.transportCostPerQtl,
    input.handlingCostPerQtl,
    input.mandiFeePct,
    0,
    0
  )
  const p2 = computePortionNet(
    storedPartQty,
    futurePrice,
    input.transportCostPerQtl,
    input.handlingCostPerQtl,
    input.mandiFeePct,
    input.storageCostPerQtlMonth,
    days
  )

  const partialNet = p1.net + p2.net
  const partial: ScenarioBreakdown = {
    id: 'partial',
    label: `3. Partial Sell (${splitPct}% / ${100 - splitPct}%)`,
    available: qty > 0,
    immediateSoldQty: immPartQty,
    storedQty: storedPartQty,
    grossRevenue: p1.gross + p2.gross,
    marketCharges: p1.marketCharges + p2.marketCharges,
    transportCost: p1.transport + p2.transport,
    handlingCost: p1.handling + p2.handling,
    storageCost: p2.storage,
    totalExpenses: p1.totalExpenses + p2.totalExpenses,
    netReturn: partialNet,
    netPerQtl: qty > 0 ? Math.round(partialNet / qty) : 0,
    immediateCashInflow: p1.net,
    deltaVsImmediate: partialNet - immCalc.net,
  }

  const storeBeatsImmediate = (storeAll.deltaVsImmediate ?? 0) > 0
  let recommended: 'immediate' | 'store_all' | 'partial' = 'immediate'
  let guidanceNote = ''

  if (input.cashUrgency === 'high') {
    if (storeBeatsImmediate && splitPct > 0) {
      recommended = 'immediate'
      guidanceNote =
        'High cash urgency prioritizes immediate liquidity (100% spot sale), though partial selling can capture limited upside if partial cash suffices.'
    } else {
      recommended = 'immediate'
      guidanceNote =
        'Sell immediately maximizes both immediate cash flow and estimated net return under current assumptions.'
    }
  } else if (input.cashUrgency === 'medium') {
    if (storeBeatsImmediate) {
      recommended = 'partial'
      guidanceNote =
        'Medium cash urgency favors partial selling: locks immediate liquidity on the spot share while retaining exposure to potential future upside.'
    } else {
      recommended = 'immediate'
      guidanceNote =
        'Projected future price does not offset storage carry; selling immediately preserves higher net return.'
    }
  } else {
    if (storeBeatsImmediate) {
      recommended = 'store_all'
      guidanceNote =
        'Low cash urgency allows storing 100% if your future price assumption materializes above carrying costs (not guaranteed).'
    } else {
      recommended = 'immediate'
      guidanceNote =
        'Even with low cash urgency, immediate sale outperforms storing under the entered future price and storage cost assumptions.'
    }
  }

  return {
    immediate,
    storeAll,
    partial,
    recommendedByUrgencyAndReturn: recommended,
    guidanceNote,
  }
}
