import cds from '@sap/cds'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

process.env.CDS_REQUIRES_LLM_KIND ??= 'llm-mock'                     // tests never call a real LLM
const { GET, POST } = cds.test(import.meta.dirname + '/../..', '--with-mocks')

const as = n => ({ auth: { username: n, password: n } })
const [alice, bob, carol, dave, erin, frank] = ['alice', 'bob', 'carol', 'dave', 'erin', 'frank'].map(as)
const C = '/odata/v4/claims'
const CLM = n => `b1000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const TAXI = 'c1000000-0000-4000-8000-000000000004'
const rejects = (p, re) => assert.rejects(p, e => re.test(`${e.code} ${e.message} ${JSON.stringify(e.response?.data ?? '')}`))
const act = (id, action, user, body = {}) => POST(`${C}/ExpenseClaims(${id})/ClaimService.${action}`, body, user)

// Sprint 0: proves the shared model and seed data load. Each story appends its describe() blocks below.
describe('Sprint 0 foundation', () => {
  it('loads the shared model and the seed data', async () => {
    const { ExpenseClaims } = cds.entities('expense')
    assert.equal((await SELECT.from(ExpenseClaims)).length, 5)
  })
})
