// US-06: the written expense policy as pure functions (no database, no clock, no LLM), so they are easy to unit test.
// An item is { itemNo, categoryCode, expenseDate, amount, hasReceipt }.
// ctx is { categories: { CODE: { limitPerItem, receiptRequiredOver, weekendAllowed } }, submittedOn }.

const dayOfWeek = d => new Date(`${d}T00:00:00Z`).getUTCDay()               // 0 = Sunday, 6 = Saturday
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5)
const f = (item, rule, severity, message) => ({ itemNo: item.itemNo, rule, severity, message })

export function policyFindings(items, ctx) {
  const out = []
  for (const it of items) {
    const cat = ctx.categories[it.categoryCode]
    if (!cat) continue
    const amount = Number(it.amount)
    if (amount > 2 * Number(cat.limitPerItem)) out.push(f(it, 'OVER_LIMIT', 'BLOCK', `${it.categoryCode} item of ${amount} is more than twice the limit of ${cat.limitPerItem}`))
    else if (amount > Number(cat.limitPerItem)) out.push(f(it, 'OVER_LIMIT', 'WARN', `${it.categoryCode} item of ${amount} exceeds the limit of ${cat.limitPerItem}`))
    if (amount > Number(cat.receiptRequiredOver) && !it.hasReceipt) out.push(f(it, 'MISSING_RECEIPT', 'BLOCK', `A receipt is required above ${cat.receiptRequiredOver} (item ${amount})`))
    if ([0, 6].includes(dayOfWeek(it.expenseDate)) && !cat.weekendAllowed) out.push(f(it, 'WEEKEND', 'WARN', `${it.categoryCode} expense on a weekend (${it.expenseDate})`))
    if (ctx.submittedOn && days(it.expenseDate, ctx.submittedOn) > 90) out.push(f(it, 'STALE', 'WARN', `Expense is ${days(it.expenseDate, ctx.submittedOn)} days old; the limit is 90`))
  }
  return out
}
