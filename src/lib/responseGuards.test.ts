import assert from 'node:assert/strict'
import test from 'node:test'
import {
  asArray,
  ensureApiArray,
  InvalidApiResponseError,
  parseApiJsonBody,
} from './responseGuards.ts'

test('parseApiJsonBody rejects HTTP 200 HTML SPA fallback instead of returning {}', () => {
  assert.throws(
    () =>
      parseApiJsonBody(
        '<!doctype html><html><body><div id="root"></div></body></html>',
        200,
        true,
        'text/html; charset=utf-8'
      ),
    (err: unknown) =>
      err instanceof InvalidApiResponseError && err.code === 'INVALID_API_RESPONSE'
  )
})

test('ensureApiArray rejects non-array object {} returned by misrouted endpoints', () => {
  assert.throws(
    () => ensureApiArray({}, '/api/v1/comparisons/commodities'),
    (err: unknown) =>
      err instanceof InvalidApiResponseError && err.code === 'INVALID_API_RESPONSE'
  )
  const valid = ensureApiArray([{ commodity_slug: 'soybean' }], '/api/v1/comparisons/commodities')
  assert.equal(valid.length, 1)
})

test('asArray normalizes null, undefined, and non-array payloads safely to []', () => {
  assert.deepEqual(asArray(null), [])
  assert.deepEqual(asArray(undefined), [])
  assert.deepEqual(asArray({} as unknown as unknown[]), [])
  assert.deepEqual(asArray([1, 2, 3]), [1, 2, 3])
})
