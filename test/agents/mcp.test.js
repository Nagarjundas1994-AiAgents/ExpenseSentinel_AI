import cds from '@sap/cds'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

process.env.CDS_REQUIRES_LLM_KIND ??= 'llm-mock';
const { POST } = cds.test(import.meta.dirname + '/../..', '--with-mocks')

// A tiny MCP client: JSON-RPC over HTTP (streamable HTTP transport answers with one SSE "message" event)
const MCP = '/mcp/expense-mcp';
const rpc = async (user, method, params, id = 1) => {
  const headers = { Accept: 'application/json, text/event-stream', 'Content-Type': 'application/json' }
  const r = await POST(MCP, { jsonrpc: '2.0', id, method, params }, { auth: user && { username: user, password: user }, headers, responseType: 'text' })
  return JSON.parse(String(r.data).split('\n').find(l => l.startsWith('data: ')).slice(6))
}
const tools = async user => (await rpc(user, 'tools/list')).result.tools
const allowed = async user => (await tools(user)).map(t => t.name).filter(n => n !== 'describe').sort()
const call = async (user, action, parameters) => {
  const r = await rpc(user, 'tools/call', { name: action, arguments: parameters ?? {} })
  if (r.error) return { isError: true, text: r.error.message }           // unknown / not-allowed tool: JSON-RPC error
  return { isError: !!r.result.isError, text: r.result.content[0].text }
}

describe('US-10 MCP server: discovery', () => {
  it('initialize announces the tools capability', async () => {
    const r = await rpc('bob', 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
    assert.ok(r.result.capabilities.tools)
    assert.equal(r.result.serverInfo.name, 'ExpenseMcpService')
  })
  it('exposes one read-only tool per business function (no entity query tool, no write tool)', async () => {
    const list = await tools('bob')
    assert.ok(list.some(t => t.name === 'getClaimFindings'))
    assert.ok(!list.some(t => ['query', 'call'].includes(t.name)))
    assert.ok(list.every(t => t.annotations.readOnlyHint === true))
  })
  it('lists only the tools the caller\'s roles allow', async () => {
    assert.deepEqual(await allowed('alice'), ['getCategoryPolicy', 'getClaimStatus'])                      // Employee
    assert.equal((await allowed('bob')).length, 8)                                                          // Manager
    assert.equal((await allowed('carol')).length, 4)                                                        // FinanceOfficer
    assert.equal((await allowed('dave')).length, 7)                                                         // Auditor (no pending approvals)
    assert.deepEqual(await allowed('nobody'), ['getCategoryPolicy'])                                        // authenticated, no role
  })
  it('each tool carries its doc comment as description and a typed input schema', async () => {
    const t = (await tools('bob')).find(x => x.name === 'getClaimFindings')
    assert.match(t.description, /Policy findings of one claim/)
    assert.equal(t.inputSchema.properties.claimNo.type, 'string')
  })
  it('rejects anonymous callers (401)', async () => {
    await assert.rejects(rpc(null, 'tools/list'), /401/)
  })
})

describe('US-10 MCP server: invocation and authorization', () => {
  it('a manager calls a tool and gets the same data as OData', async () => {
    const r = await call('bob', 'getClaimStatus', { claimNo: 'EX-2026-0001' })
    assert.equal(r.isError, false)
    assert.match(r.text, /EX-2026-0001/); assert.match(r.text, /SUBMITTED/)
  })
  it('listing a tool is not authorization: an employee cannot call a manager tool', async () => {
    const r = await call('alice', 'getPendingApprovals')
    assert.equal(r.isError, true)                                                        // not in her list, rejected before any handler
    assert.match(r.text, /not found/i)
  })
  it('row-level rules still apply: alice cannot read erin\'s claim through MCP either', async () => {
    const r = await call('alice', 'getClaimStatus', { claimNo: 'EX-2026-0002' })
    assert.equal(r.isError, true); assert.match(r.text, /not found/)
  })
  it('tool input is data, never code: an injection-style argument is just "not found"', async () => {
    const r = await call('bob', 'getClaimStatus', { claimNo: "EX-1' OR 1=1 --" })
    assert.equal(r.isError, true); assert.match(r.text, /not found/)
  })
  it('audit and analytics tools work for an auditor', async () => {
    assert.match((await call('dave', 'getCategoryPolicy', { categoryCode: 'MEALS' })).text, /limitPerItem/)
    assert.match((await call('dave', 'getSpendByCategory')).text, /HOTEL/)
    assert.match((await call('dave', 'getExpenseSummary')).text, /pendingValue/)
    assert.match((await call('dave', 'getEmployeeRisk', { userId: 'erin' })).text, /No risk score/)     // nothing computed yet
  })
  it('every tool call is audited with channel MCP and the real user', async () => {
    await call('frank', 'getPendingApprovals')
    const rows = await cds.run(SELECT.from('expense.AuditLogs').where({ channel: 'MCP', action: 'getPendingApprovals' }))
    assert.ok(rows.some(r => r.actor === 'frank'))
  })
})
