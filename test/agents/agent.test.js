import cds from '@sap/cds'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

process.env.CDS_REQUIRES_LLM_KIND ??= 'llm-mock'                     // no real LLM in tests: we test tools, rules and wiring
const { POST, GET } = cds.test(import.meta.dirname + '/../..', '--with-mocks')

const as = n => ({ auth: { username: n, password: n } })
const asUser = (id, roles) => new cds.User({ id, roles })
const rejects = (p, re) => assert.rejects(p, e => re.test(`${e.code} ${e.message} ${JSON.stringify(e.response?.data ?? '')}`))
const C = '/odata/v4/claims';
const CLM1 = 'b1000000-0000-4000-8000-000000000001';

describe('US-11 AI agent: tools', () => {
  it('gets the MCP tools and its own proposal action - and nothing that can approve or pay', async () => {
    const agent = await cds.connect.to('ExpenseAssistant')
    const names = (await cds.tx({ user: asUser('bob', ['Manager']) }, () => agent.send('buildTools'))).map(t => t.name)
    assert.ok(names.some(n => /^expensemcpservice_getclaimstatus$/i.test(n)), `no MCP tools in ${names}`)
    assert.ok(names.includes('proposeDecision'), `no proposeDecision in ${names}`)
    assert.ok(!names.some(n => /approve|reject|pay|confirm/i.test(n)), `dangerous tool in ${names}`)
  })

  it('the agent endpoint itself is protected: employees cannot use it', async () => {
    const agent = await cds.connect.to('ExpenseAssistant')
    await assert.rejects(cds.tx({ user: asUser('alice', ['Employee']) }, () => agent.send('proposeDecision', { claimNo: 'EX-2026-0001', decision: 'APPROVED' })), e => e.code == 403)
  })
})

describe('human-in-the-loop: the agent proposes, a person decides', () => {
  let proposalId
  const run = (user, args) => cds.tx({ user }, async () => (await cds.connect.to('ExpenseAssistant')).send('proposeDecision', args))
  it('proposeDecision only stores a proposal; the claim stays SUBMITTED', async () => {
    const r = await run(asUser('bob', ['Employee', 'Manager']), { claimNo: 'EX-2026-0001', decision: 'APPROVED' })
    assert.equal(r.status, 'PENDING'); proposalId = r.proposalId
    assert.equal((await GET(`${C}/ExpenseClaims(${CLM1})`, as('bob'))).data.status, 'SUBMITTED')
  })
  it('validates the proposal (bad decision, missing rejection comment, unknown claim)', async () => {
    const bob = asUser('bob', ['Manager'])
    await assert.rejects(run(bob, { claimNo: 'EX-2026-0001', decision: 'MAYBE' }), /APPROVED or REJECTED/)
    await assert.rejects(run(bob, { claimNo: 'EX-2026-0001', decision: 'REJECTED' }), /comment is mandatory/)
    await assert.rejects(run(bob, { claimNo: 'EX-0000-0000', decision: 'APPROVED' }), /not found/)
  })
  it('the wrong manager cannot confirm it (server-side authorization, not UI)', async () => {
    await rejects(POST(`${C}/confirmProposal`, { proposalId }, as('frank')), /assigned approver/)
    await rejects(POST(`${C}/confirmProposal`, { proposalId }, as('alice')), /403/)
  })
  it('the assigned manager confirms; the approval runs with the human identity', async () => {
    const { data } = await POST(`${C}/confirmProposal`, { proposalId }, as('bob'))
    assert.equal(data.status, 'APPROVED')
    const log = await cds.run(SELECT.from('expense.AuditLogs').where({ action: 'APPROVED', entityKey: 'EX-2026-0001' }))
    assert.equal(log[0].actor, 'bob')                                                    // not "agent"
  })
  it('a proposal can be confirmed only once and dismissed instead', async () => {
    await rejects(POST(`${C}/confirmProposal`, { proposalId }, as('bob')), /already CONFIRMED/)
    const r = await run(asUser('frank', ['Employee', 'Manager']), { claimNo: 'EX-2026-0002', decision: 'REJECTED', comment: 'Receipt missing' })
    assert.equal((await POST(`${C}/dismissProposal`, { proposalId: r.proposalId }, as('frank'))).data.value, 'dismissed')
    await rejects(POST(`${C}/confirmProposal`, { proposalId: r.proposalId }, as('frank')), /already DISMISSED/)
  })
  it('the audit rule still binds the human: a blocked claim cannot be confirmed (seam 2)', async () => {
    await cds.run(INSERT.into('expense.PolicyViolations').entries({ claim_ID: 'b1000000-0000-4000-8000-000000000005', rule: 'DUPLICATE', severity: 'BLOCK', status: 'OPEN', message: 'test' }))
    const r = await run(asUser('bob', ['Employee', 'Manager']), { claimNo: 'EX-2026-0005', decision: 'APPROVED' })
    await rejects(POST(`${C}/confirmProposal`, { proposalId: r.proposalId }, as('bob')), /blocking policy violation/)
  })
})
