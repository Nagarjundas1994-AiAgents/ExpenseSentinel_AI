import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { riskScore } from '../../srv/lib/risk.js'

describe('US-09 risk score', () => {
  it('weights severities and ignores waived findings', () => {
    assert.deepEqual(riskScore([{ severity: 'BLOCK', status: 'OPEN' }, { severity: 'WARN', status: 'CONFIRMED' }, { severity: 'BLOCK', status: 'WAIVED' }]), { violations: 2, score: 52, level: 'HIGH' })
    assert.deepEqual(riskScore([{ severity: 'INFO', status: 'OPEN' }]), { violations: 1, score: 4, level: 'LOW' })
    assert.equal(riskScore([{ severity: 'BLOCK', status: 'OPEN' }, { severity: 'BLOCK', status: 'OPEN' }, { severity: 'BLOCK', status: 'OPEN' }]).score, 100)   // capped
  })
})
