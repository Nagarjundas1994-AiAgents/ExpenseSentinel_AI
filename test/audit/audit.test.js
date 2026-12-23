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
    const { data: claim } = await POST(`${C}/ExpenseClaims`, { title: 'Client lunch', items: [{ category_ID: CAT(3), expenseDate: '2026-10-14', merchant: 'Taj Cafe', amount: 3000 }] }, alice)
    assert.equal((await GET(`${C}/ExpenseClaims(${claim.ID})`, alice)).data.auditStatus, 'FLAGGED')
    const rules = (await findings(claim.claimNo)).map(f => `${f.rule}:${f.severity}`)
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

describe('US-07 anomaly detection in the engine', () => {
  it('claim 5 repeats the hotel stay of claim 1: duplicate, blocking', async () => {
    const r = (await audit('EX-2026-0005')).data
    assert.equal(r.auditStatus, 'FLAGGED'); assert.equal(r.blocking, 1)
    assert.ok((await findings('EX-2026-0005')).some(f => f.rule === 'DUPLICATE' && /EX-2026-0001/.test(f.message)))
    assert.ok(!(await findings('EX-2026-0001')).some(f => f.rule === 'DUPLICATE'))      // only the later claim is flagged
  })
  it('a card statement with a different amount is flagged (card feed seam)', async () => {
    await cds.run(UPDATE('expense.ExpenseItems').set({ cardTxn_ID: 'f1000000-0000-4000-8000-000000000002' }).where({ ID: 'a1000000-0000-4000-8000-000000000005' }))   // 4 500 claimed, 18 000 on the card
    await audit('EX-2026-0002')
    assert.ok((await findings('EX-2026-0002')).some(f => f.rule === 'CARD_MISMATCH'))
    await cds.run(UPDATE('expense.ExpenseItems').set({ cardTxn_ID: null }).where({ ID: 'a1000000-0000-4000-8000-000000000005' }))
  })
  it('round amounts are informational and do not flag a claim on their own', async () => {
    const f = await findings('EX-2026-0001')
    assert.ok(f.some(x => x.rule === 'ROUND_AMOUNT' && x.severity === 'INFO'))
    assert.equal((await GET(`${C}/ExpenseClaims(b1000000-0000-4000-8000-000000000001)`, bob)).data.auditStatus, 'CLEAN')
  })
})

describe('US-08 auditor review queue', () => {
  const open = async () => (await GET(`${A}/PolicyViolations?$filter=status eq 'OPEN' and severity eq 'BLOCK'`, dave)).data.value
  it('only auditors review; a reason is mandatory', async () => {
    const v = (await open())[0]
    await rejects(POST(`${A}/PolicyViolations(${v.ID})/AuditService.waive`, { reason: 'ok to waive' }, bob), /403/)
    await rejects(POST(`${A}/PolicyViolations(${v.ID})/AuditService.waive`, { reason: '  ' }, dave), /reason/)
  })
  it('the manager is blocked by a duplicate until the auditor decides (seam 2, end to end)', async () => {
    await rejects(POST(`${C}/ExpenseClaims(b1000000-0000-4000-8000-000000000005)/ClaimService.approveClaim`, {}, bob), /DUPLICATE/)
    const dup = (await open()).find(v => v.rule === 'DUPLICATE')
    const { data } = await POST(`${A}/PolicyViolations(${dup.ID})/AuditService.waive`, { reason: 'Second booking was a different night' }, dave)
    assert.equal(data.status, 'WAIVED'); assert.equal(data.reviewer, 'dave')
    assert.equal((await POST(`${C}/ExpenseClaims(b1000000-0000-4000-8000-000000000005)/ClaimService.approveClaim`, {}, bob)).data.status, 'APPROVED')
  })
  it('a decided violation cannot be decided again', async () => {
    const waived = (await GET(`${A}/PolicyViolations?$filter=status eq 'WAIVED'`, dave)).data.value[0]
    await rejects(POST(`${A}/PolicyViolations(${waived.ID})/AuditService.confirm`, { reason: 'changed my mind' }, dave), /already WAIVED/)
  })
  const live = async claimID => (await GET(`${A}/PolicyViolations?$filter=status eq 'OPEN' and severity ne 'INFO'`, dave)).data.value.filter(v => v.claim_ID === claimID)
  const status = async claimID => (await GET(`${C}/ExpenseClaims(${claimID})`, dave)).data.auditStatus
  it('waiving every live finding turns the claim clean', async () => {
    const claim2 = 'b1000000-0000-4000-8000-000000000002';
    await audit('EX-2026-0002')                                                       // recalculate: two blocking findings and one warning
    const vs = await live(claim2)
    assert.equal(vs.length, 3)
    for (const v of vs) { assert.equal(await status(claim2), 'FLAGGED'); await POST(`${A}/PolicyViolations(${v.ID})/AuditService.waive`, { reason: 'Approved by the CFO in advance' }, dave) }
    assert.equal(await status(claim2), 'CLEAN')
  })
  it('a confirmed finding keeps the claim flagged', async () => {
    const { data: claim } = await POST(`${C}/ExpenseClaims`, { title: 'Team dinner', items: [{ category_ID: CAT(3), expenseDate: '2026-10-14', merchant: 'Bukhara', amount: 5100, hasReceipt: true }] }, alice)
    const [v] = await live(claim.ID)
    await POST(`${A}/PolicyViolations(${v.ID})/AuditService.confirm`, { reason: 'Policy breach confirmed with the manager' }, dave)
    assert.equal(await status(claim.ID), 'FLAGGED')
  })
  it('claimFindings is sorted with blocking findings first and closed to employees', async () => {
    const f = await findings('EX-2026-0002')
    assert.equal(f[0].severity, 'BLOCK')
    await rejects(GET(`${A}/claimFindings(claimNo='EX-2026-0002')`, alice), /403/)
  })
})

describe('US-09 risk scores and analytics', () => {
  it('validates the period and the role', async () => {
    await rejects(POST(`${A}/computeRiskScores`, { period: '2026-13' }, dave), /2026-10/)
    await rejects(POST(`${A}/computeRiskScores`, { period: '2026-10' }, bob), /403/)
  })
  it('scores employees from their open findings', async () => {
    await cds.run(DELETE.from('expense.PolicyViolations'))                          // start from a clean slate, then audit again
    for (const no of ['EX-2026-0001', 'EX-2026-0002', 'EX-2026-0005']) await audit(no)
    assert.equal((await POST(`${A}/computeRiskScores`, { period: '2026-10' }, dave)).data.value, 2)
    const erin = (await GET(`${A}/employeeRisk(userId='erin')`, dave)).data
    assert.equal(erin.score, 100); assert.equal(erin.level, 'HIGH'); assert.equal(erin.claims, 1)
    const alice = (await GET(`${A}/employeeRisk(userId='alice')`, dave)).data
    assert.equal(alice.score, 48); assert.equal(alice.level, 'MEDIUM'); assert.equal(alice.claims, 2)
  })
  it('topRiskEmployees ranks by score; employeeRisk is closed to employees', async () => {
    const top = (await GET(`${A}/topRiskEmployees(limit=1)`, bob)).data.value
    assert.deepEqual(top.map(t => t.employee), ['Erin Shah'])
    await rejects(GET(`${A}/employeeRisk(userId='alice')`, alice), /403/)
    await rejects(GET(`${A}/employeeRisk(userId='frank')`, dave), /No risk score/)
  })
  it('spendByCategory sums spend per category and counts flagged items', async () => {
    const rows = (await GET(`${A}/spendByCategory()`, carol)).data.value
    assert.ok(rows.every((r, i) => i === 0 || Number(rows[i - 1].amount) >= Number(r.amount)))     // largest first
    assert.ok(rows.find(r => r.category === 'MEALS').flaggedItems >= 1)
  })
})
