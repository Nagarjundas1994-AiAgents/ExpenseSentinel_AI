import cds from '@sap/cds'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

process.env.CDS_REQUIRES_LLM_KIND ??= 'llm-mock'
const { GET, POST, PATCH } = cds.test(import.meta.dirname + '/../..', '--with-mocks')

const as = n => ({ auth: { username: n, password: n } })
const [alice, bob, carol, dave] = ['alice', 'bob', 'carol', 'dave'].map(as)
const A = '/odata/v4/audit', C = '/odata/v4/claims'
const CAT = n => `c1000000-0000-4000-8000-${String(n).padStart(12, '0')}`       // 1 TRAVEL, 2 HOTEL, 3 MEALS, 4 TAXI, 5 OFFICE, 6 GIFT
const rejects = (p, re) => assert.rejects(p, e => re.test(`${e.code} ${e.message} ${JSON.stringify(e.response?.data ?? '')}`))
const audit = (claimNo, user = dave) => POST(`${A}/auditClaim`, { claimNo }, user)
const findings = async (claimNo, user = dave) => (await GET(`${A}/claimFindings(claimNo='${claimNo}')`, user)).data.value

// Sprint 0: proves the shared model and seed data load. Each story appends its describe() blocks below.
describe('Sprint 0 foundation', () => {
  it('loads the shared model and the seed data', async () => {
    const { ExpenseCategories } = cds.entities('expense')
    assert.equal((await SELECT.from(ExpenseCategories)).length, 6)
  })
})
