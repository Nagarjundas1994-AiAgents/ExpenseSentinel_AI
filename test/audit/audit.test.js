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
// Until US-08 adds the claimFindings read model, read the violations written by the engine directly.
const findings = async (claimNo) => {
  const { ExpenseClaims, PolicyViolations } = cds.entities('expense')
  const claim = await SELECT.one.from(ExpenseClaims).where({ claimNo })
  return claim ? SELECT.from(PolicyViolations).where({ claim_ID: claim.ID }) : []
}

// Sprint 0: proves the shared model and seed data load. Each story appends its describe() blocks below.
describe('Sprint 0 foundation', () => {
  it('loads the shared model and the seed data', async () => {
    const { ExpenseCategories } = cds.entities('expense')
    assert.equal((await SELECT.from(ExpenseCategories)).length, 6)
  })
})

describe('US-06 expense policy and audit engine', () => {
  it('everybody reads the policy, only auditors change it', async () => {
    assert.equal((await GET(`${A}/ExpenseCategories`, alice)).data.value.length, 6)
    await rejects(PATCH(`${A}/ExpenseCategories(${CAT(3)})`, { limitPerItem: 99999 }, alice), /403/)
  })
  it('validates policy changes', async () => {
    await rejects(PATCH(`${A}/ExpenseCategories(${CAT(3)})`, { limitPerItem: 0 }, dave), /greater than 0/)
    await rejects(POST(`${A}/ExpenseCategories`, { code: 'lower', name: 'x', limitPerItem: 1, receiptRequiredOver: 1 }, dave), /capital letters/)
    await rejects(POST(`${A}/ExpenseCategories`, { code: 'MEALS', name: 'x', limitPerItem: 1, receiptRequiredOver: 1 }, dave), /already exists/)
    assert.equal((await POST(`${A}/ExpenseCategories`, { code: 'PHONE', name: 'Phone and data', limitPerItem: 800, receiptRequiredOver: 300 }, dave)).status, 201)
  })
  it('policyFor returns the written policy of one category', async () => {
    const { data } = await GET(`${A}/policyFor(categoryCode='MEALS')`, alice)
    assert.equal(Number(data.limitPerItem), 2000)
    await rejects(GET(`${A}/policyFor(categoryCode='NOPE')`, alice), /not found/)
  })
  it('auditClaim flags claim 2 (over limit, no receipt, weekend) and finds claim 1 clean', async () => {
    const bad = (await audit('EX-2026-0002')).data
    assert.equal(bad.auditStatus, 'FLAGGED'); assert.equal(bad.blocking, 2); assert.equal(bad.warnings, 1)
    const ok = (await audit('EX-2026-0001')).data
    assert.equal(ok.auditStatus, 'CLEAN'); assert.equal(ok.blocking, 0)
  })
  it('a submitted claim is audited automatically in the same transaction (seam 1)', async () => {
    // Developer 1's US-01 handler emits ClaimSubmitted on POST ExpenseClaims. Until US-01 is
    // merged, emit the same event inside a transaction that inserts the claim and its item.
    const db = cds.entities('expense')
    const claims = await cds.connect.to('ClaimService')
    const claimNo = 'EX-2026-0099'
    await cds.tx({ user: new cds.User({ id: 'alice', roles: ['Employee'] }) }, async () => {
      await INSERT.into(db.ExpenseClaims).entries({
        claimNo, title: 'Client lunch',
        employee_ID: 'e1000000-0000-4000-8000-000000000001',
        department_ID: 'd1000000-0000-4000-8000-000000000001',
        approver_ID: 'e1000000-0000-4000-8000-000000000002',
        status: 'SUBMITTED', submittedOn: '2026-10-15', currency_code: 'INR', totalAmount: 3000
      })
      const { ID } = await SELECT.one.from(db.ExpenseClaims).where({ claimNo })
      await INSERT.into(db.ExpenseItems).entries({
        claim_ID: ID, itemNo: 10, category_ID: CAT(3), expenseDate: '2026-10-14',
        merchant: 'Taj Cafe', amount: 3000, hasReceipt: false
      })
      await claims.emit('ClaimSubmitted', { claimNo })
    })
    const { data: claim } = await GET(`${C}/ExpenseClaims?$filter=claimNo eq '${claimNo}'`, alice)
    assert.equal(claim.value.length, 1)
    assert.equal(claim.value[0].auditStatus, 'FLAGGED')
    const rules = (await findings(claimNo)).map(f => `${f.rule}:${f.severity}`)
    assert.ok(rules.includes('MISSING_RECEIPT:BLOCK') && rules.includes('OVER_LIMIT:WARN'), rules.join())
  })
  it('only auditors run the engine by hand; an unknown claim is 404', async () => {
    await rejects(audit('EX-2026-0002', bob), /403/)
    await rejects(audit('EX-9999-0001'), /not found/)
  })
  it('running the engine twice does not duplicate findings', async () => {
    const before = (await findings('EX-2026-0002')).length
    await audit('EX-2026-0002')
    assert.equal((await findings('EX-2026-0002')).length, before)
  })
})
