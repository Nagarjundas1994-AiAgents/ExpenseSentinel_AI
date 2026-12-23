import cds from '@sap/cds'
import { integrationLog, audit } from '../lib/common.js'

/** Read every page of the card provider: { items: [...], hasMore: true|false } */
async function readAll(provider, path) {
  const rows = []
  for (let page = 1; page <= 100; page++) {                       // hard stop: never loop forever on a broken API
    const r = await provider.send({ method: 'GET', path: `${path}?page=${page}&pageSize=50` })
    rows.push(...(r.items ?? []))
    if (!r.hasMore) return rows
  }
  throw new Error(`${path}: more than 100 pages`)
}

/**
 * US-05: import corporate card transactions from the card provider (REST) and link them to claim items.
 * The provider is a remote service named CardProvider (see package.json, cds.requires). Locally it is a mock server.
 * An item is linked when employee, date and amount are identical and the item has no card transaction yet.
 */
export async function syncCardFeed(req) {
  const db = cds.entities('expense')
  const result = { read: 0, created: 0, matched: 0 }
  const problems = []
  try {
    const provider = await cds.connect.to('CardProvider')
    const txns = await readAll(provider, '/transactions')
    result.read = txns.length
    for (const t of txns) {
      if (await SELECT.one.from(db.CardTransactions).where({ externalId: t.txnId })) continue        // duplicate: already imported
      const emp = await SELECT.one.from(db.Employees).where({ cardLast4: t.cardLast4 })
      if (!emp) { problems.push(`Transaction ${t.txnId}: unknown card ending ${t.cardLast4}`); continue }
      await INSERT.into(db.CardTransactions).entries({ externalId: t.txnId, employee_ID: emp.ID, cardLast4: t.cardLast4,
        txnDate: t.date, merchant: t.merchant, amount: t.amount, currency_code: t.currency ?? 'INR' })
      result.created++
    }

    // link unmatched transactions to unmatched claim items
    const [cards, items, claims] = await Promise.all([SELECT.from(db.CardTransactions), SELECT.from(db.ExpenseItems).where({ cardTxn_ID: null }),
      SELECT.from(db.ExpenseClaims).columns('ID', 'employee_ID', 'claimNo')])
    const owner = Object.fromEntries(claims.map(c => [c.ID, c.employee_ID])), claimNo = Object.fromEntries(claims.map(c => [c.ID, c.claimNo]))
    items.sort((a, b) => (claimNo[a.claim_ID] + a.itemNo).localeCompare(claimNo[b.claim_ID] + b.itemNo))      // the earlier claim gets the card first
    const linked = new Set((await SELECT.from(db.ExpenseItems).columns('cardTxn_ID').where({ cardTxn_ID: { '!=': null } })).map(i => i.cardTxn_ID))
    for (const card of cards.filter(c => c.employee_ID && !linked.has(c.ID))) {
      const item = items.find(i => !i.cardTxn_ID && owner[i.claim_ID] === card.employee_ID && i.expenseDate === card.txnDate && Number(i.amount) === Number(card.amount))
      if (!item) continue
      await UPDATE(db.ExpenseItems, item.ID).with({ cardTxn_ID: card.ID })
      item.cardTxn_ID = card.ID
      result.matched++
    }
  } catch (e) {
    await cds.tx(() => integrationLog('CARDS', 'syncCardFeed', 'FAILED', 0, 1, [e.message], req.user.id))
    return req.reject(502, `Card provider call failed: ${e.message}`)
  }
  await integrationLog('CARDS', 'syncCardFeed', problems.length ? 'PARTIAL' : 'SUCCESS', result.created, problems.length, problems, req.user.id)
  await audit(req, 'CARD_SYNC', 'CardTransaction', '*', JSON.stringify(result))
  return result
}
