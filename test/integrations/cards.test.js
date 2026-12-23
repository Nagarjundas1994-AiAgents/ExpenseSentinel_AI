import cds from '@sap/cds'
import { describe, it, after } from 'node:test'
import assert from 'node:assert/strict'
import { createCardProviderMock } from '../../mocks/card-provider-mock.js'

process.env.CDS_REQUIRES_LLM_KIND ??= 'llm-mock'
const provider = createCardProviderMock().listen(0)
cds.env.requires.CardProvider.credentials = { url: `http://127.0.0.1:${provider.address().port}` }   // point the remote service at the mock
const { POST } = cds.test(import.meta.dirname + '/../..', '--with-mocks')
const as = n => ({ auth: { username: n, password: n } })
const C = '/odata/v4/claims'

describe('US-05 corporate card feed (REST mock)', () => {
  it('only finance officers may synchronise', async () => {
    await assert.rejects(POST(`${C}/syncCardFeed`, {}, as('bob')), /403/)
  })

  it('imports new transactions, skips known ones and links claim items', async () => {
    const { data } = await POST(`${C}/syncCardFeed`, {}, as('carol'))
    assert.deepEqual(data, { '@odata.context': data['@odata.context'], read: 3, created: 1, matched: 3 })
    const linked = await cds.run(SELECT.from('expense.ExpenseItems').where({ cardTxn_ID: { '!=': null } }))
    assert.deepEqual(linked.map(i => Number(i.amount)).sort((a, b) => a - b), [1800, 9500, 18000])
    const [log] = await cds.run(SELECT.from('expense.IntegrationLogs').where({ system: 'CARDS' }))
    assert.equal(log.status, 'PARTIAL')                                      // card 9999 belongs to nobody
  })

  it('does not import or link the same transactions twice', async () => {
    const { data } = await POST(`${C}/syncCardFeed`, {}, as('carol'))
    assert.equal(data.created, 0); assert.equal(data.matched, 0)
  })

  it('reports a provider outage as 502', async () => {
    provider.close()
    await assert.rejects(POST(`${C}/syncCardFeed`, {}, as('carol')), /502/)
  })
})
after(() => provider.close())
