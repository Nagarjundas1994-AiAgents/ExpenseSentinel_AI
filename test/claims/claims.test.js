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

describe('US-01 create an expense claim', () => {
  const body = (title = 'Taxi to client') => ({ title, purpose: 'Customer visit', items: [{ category_ID: TAXI, expenseDate: '2026-10-01', merchant: 'City Cabs', amount: 400 }] })

  it('creates with generated number, status SUBMITTED, approver and totals', async () => {
    const { data } = await POST(`${C}/ExpenseClaims`, body(), alice)
    assert.match(data.claimNo, /^EX-\d{4}-\d{4}$/)
    assert.equal(data.status, 'SUBMITTED')
    assert.equal(data.approver_ID, 'e1000000-0000-4000-8000-000000000002')     // Bob, Alice's manager
    assert.equal(Number(data.totalAmount), 400)
  })
  it('rejects a claim without items', async () => {
    await rejects(POST(`${C}/ExpenseClaims`, { title: 'Empty' }, alice), /at least one item/)
  })
  it('rejects amount 0, a future date and an unknown category', async () => {
    const item = (o) => ({ title: 'Bad item', items: [{ category_ID: TAXI, expenseDate: '2026-10-01', merchant: 'X', amount: 10, ...o }] })
    await rejects(POST(`${C}/ExpenseClaims`, item({ amount: 0 }), alice), /greater than 0/)
    await rejects(POST(`${C}/ExpenseClaims`, item({ expenseDate: '2999-01-01' }), alice), /in the future/)
    await rejects(POST(`${C}/ExpenseClaims`, item({ category_ID: 'c1000000-0000-4000-8000-0000000000ff' }), alice), /unknown category/)
  })
  it('rejects a duplicate title from the same employee', async () => {
    await rejects(POST(`${C}/ExpenseClaims`, body('Mumbai customer visit'), alice), /Duplicate claim/)
  })
  it('does not let a finance officer create claims (403)', async () => {
    await rejects(POST(`${C}/ExpenseClaims`, body('Finance claim'), carol), /403/)
  })
})

describe('US-02 view claims (row-level security)', () => {
  it('an employee sees only their own claims', async () => {
    const { data } = await GET(`${C}/ExpenseClaims?$select=claimNo`, alice)
    const nos = data.value.map(c => c.claimNo)
    assert.ok(nos.includes('EX-2026-0001'))
    assert.ok(!nos.includes('EX-2026-0002') && !nos.includes('EX-2026-0004'))   // Erin's claims
  })
  it('an employee cannot read the items of another employee\'s claim (child entity is protected too)', async () => {
    const { data } = await GET(`${C}/ExpenseItems?$filter=claim_ID eq ${CLM(2)}`, alice)
    assert.equal(data.value.length, 0)
  })
  it('managers and finance see everything; anonymous gets 401', async () => {
    assert.ok((await GET(`${C}/ExpenseClaims?$select=claimNo`, carol)).data.value.length >= 5)
    assert.ok((await GET(`${C}/ExpenseClaims?$select=claimNo`, bob)).data.value.length >= 5)
    await rejects(GET(`${C}/ExpenseClaims`), /401/)
  })
})

describe('US-03 approval workflow', () => {
  it('a rejection needs a comment', async () => {
    await rejects(act(CLM(1), 'rejectClaim', bob), /comment is mandatory/)
  })
  it('only the assigned manager approves', async () => {
    await rejects(act(CLM(1), 'approveClaim', frank), /assigned approver/)          // a manager, but not Alice's
    await rejects(act(CLM(1), 'approveClaim', alice), /403/)                        // an employee
  })
  it('refuses an amount above the manager\'s approval limit', async () => {
    await rejects(act(CLM(2), 'approveClaim', frank), /exceeds your approval limit/)  // 22 500 > 10 000
  })
  it('approves with history and an audit entry for the human', async () => {
    const { data } = await act(CLM(1), 'approveClaim', bob, { comment: 'Customer visit confirmed' })
    assert.equal(data.status, 'APPROVED')
    const [row] = await cds.run(SELECT.from('expense.ClaimApprovals').where({ claim_ID: CLM(1) }))
    assert.equal(row.decision, 'APPROVED')
    const log = await cds.run(SELECT.from('expense.AuditLogs').where({ action: 'APPROVED', entityKey: 'EX-2026-0001' }))
    assert.equal(log[0].actor, 'bob')
  })
  it('a decided claim cannot be decided again', async () => {
    await rejects(act(CLM(1), 'approveClaim', bob), /only SUBMITTED/)
  })
  it('a blocking policy violation stops the approval until an auditor waives it (seam 2)', async () => {
    await cds.run(INSERT.into('expense.PolicyViolations').entries({ claim_ID: CLM(5), rule: 'DUPLICATE', severity: 'BLOCK', status: 'OPEN', message: 'test' }))
    await rejects(act(CLM(5), 'approveClaim', bob), /blocking policy violation/)
    await cds.run(UPDATE('expense.PolicyViolations').set({ status: 'WAIVED' }).where({ claim_ID: CLM(5) }))
    assert.equal((await act(CLM(5), 'approveClaim', bob)).data.status, 'APPROVED')
  })
})

describe('read-model functions', () => {
  it('claimStatus returns the status and respects row-level rules', async () => {
    const { data } = await GET(`${C}/claimStatus(claimNo='EX-2026-0001')`, alice)
    assert.equal(data.status, 'APPROVED')
    assert.equal(data.employee, 'Alice Rao')
    await rejects(GET(`${C}/claimStatus(claimNo='EX-2026-0002')`, alice), /not found/)   // Erin's claim: invisible to Alice
  })
  it('pendingApprovals lists only the calling manager\'s submitted claims', async () => {
    const { data } = await GET(`${C}/pendingApprovals()`, frank)
    assert.deepEqual(data.value.map(c => c.claimNo), ['EX-2026-0002'])
    assert.equal(typeof data.value[0].ageDays, 'number')
    await rejects(GET(`${C}/pendingApprovals()`, alice), /403/)
  })
  it('expenseSummary counts claims and values', async () => {
    const { data } = await GET(`${C}/expenseSummary()`, carol)
    assert.ok(data.paid >= 1 && Number(data.paidValue) >= 2600)            // the seeded payment; later stories add more
    assert.equal(data.submitted >= 1, true)
    await rejects(GET(`${C}/expenseSummary()`, alice), /403/)
  })
})

describe('US-04 reimbursement', () => {
  it('only a finance officer pays', async () => {
    await rejects(act(CLM(3), 'payClaim', bob), /403/)
  })
  it('an unapproved claim cannot be paid', async () => {
    await rejects(act(CLM(2), 'payClaim', carol), /only APPROVED/)
  })
  it('a payment reference can be used only once', async () => {
    await rejects(act(CLM(3), 'payClaim', carol, { paymentRef: 'PAY-0001' }), /already used/)      // used by the seed data
  })
  it('pays an approved claim: reference generated, status PAID, audit entry', async () => {
    const { data } = await act(CLM(3), 'payClaim', carol)
    assert.match(data.paymentRef, /^PAY-\d{4}$/)
    assert.equal(Number(data.amount), 5750)
    assert.equal((await GET(`${C}/ExpenseClaims(${CLM(3)})`, carol)).data.status, 'PAID')
    await rejects(act(CLM(3), 'payClaim', carol), /only APPROVED/)                    // not twice
  })
})
