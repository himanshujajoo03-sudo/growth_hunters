import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculateMandiNetRealization,
  calculateThreeScenarios,
} from './marketCalculations.ts'

test('Module A: Mandi net realization matches Quantity * Price - Transport - MarketCharges - Handling', () => {
  const res = calculateMandiNetRealization({
    quantityQtl: 100,
    sellingPricePerQtl: 2700,
    userTransportCostPerQtl: 50,
    userHandlingCostPerQtl: 25,
    mandiFeePct: 1.5,
  })

  assert.equal(res.grossValue, 270000)
  assert.equal(res.transportCost, 5000)
  assert.equal(res.marketCharges, 4050)
  assert.equal(res.handlingCosts, 2500)
  assert.equal(res.totalExpenses, 11550)
  assert.equal(res.netRealization, 258450)
  assert.equal(res.netPerQtl, 2585)
})

test('Module B: 3-scenario comparison with upside and low vs medium vs high urgency', () => {
  const lowUrgency = calculateThreeScenarios({
    quantityQtl: 100,
    currentSellingPricePerQtl: 2600,
    estimatedFuturePricePerQtl: 2850,
    storageCostPerQtlMonth: 32,
    transportCostPerQtl: 45,
    handlingCostPerQtl: 20,
    mandiFeePct: 1.5,
    storageDurationDays: 30,
    partialSellPct: 50,
    cashUrgency: 'low',
  })

  // Immediate: 260000 - 3900 (1.5%) - 4500 - 2000 = 249600
  assert.equal(lowUrgency.immediate.netReturn, 249600)
  assert.equal(lowUrgency.immediate.immediateCashInflow, 249600)

  // Store all: 285000 - 4275 (1.5%) - 4500 - 2000 - 3200 = 271025
  assert.equal(lowUrgency.storeAll.netReturn, 271025)
  assert.equal(lowUrgency.storeAll.immediateCashInflow, 0)
  assert.equal(lowUrgency.storeAll.deltaVsImmediate, 21425)
  assert.equal(lowUrgency.recommendedByUrgencyAndReturn, 'store_all')

  // Partial 50/50: 124800 + 135513 = 260313
  assert.equal(lowUrgency.partial.immediateCashInflow, 124800)
  assert.equal(lowUrgency.partial.netReturn, 260313)

  const medUrgency = calculateThreeScenarios({
    quantityQtl: 100,
    currentSellingPricePerQtl: 2600,
    estimatedFuturePricePerQtl: 2850,
    storageCostPerQtlMonth: 32,
    transportCostPerQtl: 45,
    handlingCostPerQtl: 20,
    mandiFeePct: 1.5,
    storageDurationDays: 30,
    partialSellPct: 50,
    cashUrgency: 'medium',
  })
  assert.equal(medUrgency.recommendedByUrgencyAndReturn, 'partial')

  const highUrgency = calculateThreeScenarios({
    quantityQtl: 100,
    currentSellingPricePerQtl: 2600,
    estimatedFuturePricePerQtl: 2850,
    storageCostPerQtlMonth: 32,
    transportCostPerQtl: 45,
    handlingCostPerQtl: 20,
    mandiFeePct: 1.5,
    storageDurationDays: 30,
    partialSellPct: 50,
    cashUrgency: 'high',
  })
  assert.equal(highUrgency.recommendedByUrgencyAndReturn, 'immediate')
})

test('Module B: Missing future price disables Store and Partial scenarios cleanly', () => {
  const res = calculateThreeScenarios({
    quantityQtl: 80,
    currentSellingPricePerQtl: 4400,
    estimatedFuturePricePerQtl: null,
    storageCostPerQtlMonth: 45,
    transportCostPerQtl: 50,
    handlingCostPerQtl: 25,
    mandiFeePct: 1.0,
    storageDurationDays: 30,
    partialSellPct: 40,
    cashUrgency: 'low',
  })

  assert.equal(res.immediate.available, true)
  assert.equal(res.storeAll.available, false)
  assert.equal(res.storeAll.netReturn, null)
  assert.equal(res.partial.available, false)
  assert.equal(res.partial.netReturn, null)
  assert.equal(res.recommendedByUrgencyAndReturn, 'immediate')
})
