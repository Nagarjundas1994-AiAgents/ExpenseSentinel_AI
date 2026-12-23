import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { anomalyFindings, median } from '../../srv/lib/anomaly-rules.js'

// Pure rules: no server, no database. A Monday is 2026-10-12, a Saturday 2026-10-10.
const categories = { MEALS: { limitPerItem: 2000, receiptRequiredOver: 500, weekendAllowed: false }, TRAVEL: { limitPerItem: 30000, receiptRequiredOver: 2000, weekendAllowed: true } }
const item = (o = {}) => ({ itemNo: 10, categoryCode: 'MEALS', expenseDate: '2026-10-12', merchant: 'Cafe', amount: 400, hasReceipt: true, ...o })
const rules = fs => fs.map(f => `${f.rule}:${f.severity}`)
const ctx = (o = {}) => ({ categories, submittedOn: '2026-10-20', history: [], ...o })

describe('US-07 anomaly rules', () => {
  const past = (o = {}) => ({ claimNo: 'EX-2026-0001', categoryCode: 'MEALS', expenseDate: '2026-10-12', merchant: 'Cafe', amount: 400, ...o })
  it('the same merchant, date and amount in an earlier claim is a duplicate (case-insensitive)', () => {
    assert.deepEqual(rules(anomalyFindings([item({ merchant: ' CAFE ' })], ctx({ history: [past()] }))), ['DUPLICATE:BLOCK'])
  })
  it('a duplicate inside the same claim is found too', () => {
    const fs = anomalyFindings([item({ itemNo: 10 }), item({ itemNo: 20 })], ctx())
    assert.deepEqual(fs.map(f => f.itemNo), [20])
  })
  it('round amounts are informational', () => {
    assert.deepEqual(rules(anomalyFindings([item({ amount: 1500 })], ctx())), ['ROUND_AMOUNT:INFO'])
  })
  it('an outlier needs at least three earlier items and more than 3 times their median', () => {
    const peers = [past({ amount: 300, expenseDate: '2026-09-01' }), past({ amount: 400, expenseDate: '2026-09-02' }), past({ amount: 500, expenseDate: '2026-09-03' })]
    assert.deepEqual(rules(anomalyFindings([item({ amount: 1300 })], ctx({ history: peers }))), ['OUTLIER:WARN'])
    assert.deepEqual(anomalyFindings([item({ amount: 1300 })], ctx({ history: peers.slice(0, 2) })), [])
    assert.equal(median([5, 1, 3]), 3)
  })
  it('a different amount on the card statement is flagged', () => {
    assert.deepEqual(rules(anomalyFindings([item({ cardAmount: 350 })], ctx())), ['CARD_MISMATCH:WARN'])
  })
})
