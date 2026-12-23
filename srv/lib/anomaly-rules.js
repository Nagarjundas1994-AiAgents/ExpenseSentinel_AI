// US-07: patterns that no single policy line describes. Pure functions, like policy-rules.js.
// An item is { itemNo, categoryCode, expenseDate, merchant, amount, cardAmount? }.
// ctx.history are items of EARLIER claims: [{ claimNo, categoryCode, expenseDate, merchant, amount }].

export const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const f = (item, rule, severity, message) => ({ itemNo: item.itemNo, rule, severity, message })
const key = x => `${x.merchant.trim().toLowerCase()}|${x.expenseDate}|${Number(x.amount)}`

export function anomalyFindings(items, ctx) {
  const out = [], seen = []
  for (const it of items) {
    const earlier = ctx.history.find(h => key(h) === key(it))
    const sameClaim = seen.find(s => key(s) === key(it))
    if (earlier) out.push(f(it, 'DUPLICATE', 'BLOCK', `Same merchant, date and amount as ${earlier.claimNo}`))
    else if (sameClaim) out.push(f(it, 'DUPLICATE', 'BLOCK', `Same merchant, date and amount as item ${sameClaim.itemNo} of this claim`))
    seen.push(it)

    if (Number(it.amount) >= 1000 && Number(it.amount) % 500 === 0) out.push(f(it, 'ROUND_AMOUNT', 'INFO', `Round amount ${it.amount}`))

    const peers = ctx.history.filter(h => h.categoryCode === it.categoryCode).map(h => Number(h.amount))
    if (peers.length >= 3 && Number(it.amount) > 3 * median(peers)) out.push(f(it, 'OUTLIER', 'WARN', `${it.amount} is more than 3 times the median ${median(peers)} of ${peers.length} earlier ${it.categoryCode} items`))

    if (it.cardAmount != null && Number(it.cardAmount) !== Number(it.amount)) out.push(f(it, 'CARD_MISMATCH', 'WARN', `Claimed ${it.amount} but the card statement shows ${it.cardAmount}`))
  }
  return out
}
