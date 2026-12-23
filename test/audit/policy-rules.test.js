import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { policyFindings } from '../../srv/lib/policy-rules.js'

// Pure rules: no server, no database. A Monday is 2026-10-12, a Saturday 2026-10-10.
const categories = { MEALS: { limitPerItem: 2000, receiptRequiredOver: 500, weekendAllowed: false }, TRAVEL: { limitPerItem: 30000, receiptRequiredOver: 2000, weekendAllowed: true } }
const item = (o = {}) => ({ itemNo: 10, categoryCode: 'MEALS', expenseDate: '2026-10-12', merchant: 'Cafe', amount: 400, hasReceipt: true, ...o })
const rules = fs => fs.map(f => `${f.rule}:${f.severity}`)
const ctx = (o = {}) => ({ categories, submittedOn: '2026-10-20', history: [], ...o })

describe('US-06 policy rules', () => {
  it('an item above the limit is a warning, above twice the limit it blocks', () => {
    assert.deepEqual(rules(policyFindings([item({ amount: 2500 })], ctx())), ['OVER_LIMIT:WARN'])
    assert.deepEqual(rules(policyFindings([item({ amount: 4001 })], ctx())), ['OVER_LIMIT:BLOCK'])
  })
  it('a receipt is mandatory above the category threshold', () => {
    assert.deepEqual(rules(policyFindings([item({ amount: 600, hasReceipt: false })], ctx())), ['MISSING_RECEIPT:BLOCK'])
    assert.deepEqual(policyFindings([item({ amount: 400, hasReceipt: false })], ctx()), [])
  })
  it('weekend spending is flagged unless the category allows it', () => {
    assert.deepEqual(rules(policyFindings([item({ expenseDate: '2026-10-10' })], ctx())), ['WEEKEND:WARN'])
    assert.deepEqual(policyFindings([item({ categoryCode: 'TRAVEL', expenseDate: '2026-10-10' })], ctx()), [])
  })
  it('an expense older than 90 days is stale', () => {
    assert.deepEqual(rules(policyFindings([item({ expenseDate: '2026-06-01' })], ctx())), ['STALE:WARN'])
  })
  it('a clean item has no findings', () => {
    assert.deepEqual(policyFindings([item()], ctx()), [])
  })
})
