import http from 'node:http'
import { fileURLToPath } from 'node:url'

// MOCK of the external corporate card provider (REST). Same contract as the real provider would offer:
//   GET /transactions?page=1&pageSize=50  ->  { items: [...], hasMore: boolean }
// Start it with `npm run mock:cards` (port 4010). Tests start it on a random port.
const DATA = {
  transactions: [
    { txnId: 'CT-9001', cardLast4: '1111', date: '2026-10-12', merchant: 'Taj Hotels Mumbai', amount: 9500, currency: 'INR' },
    { txnId: 'CT-9101', cardLast4: '1111', date: '2026-10-13', merchant: 'Cafe Leopold', amount: 1800, currency: 'INR' },
    { txnId: 'CT-9102', cardLast4: '9999', date: '2026-10-14', merchant: 'Unknown Cardholder Store', amount: 700, currency: 'INR' }
  ]
}

export function createCardProviderMock() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const name = url.pathname.slice(1)
    if (req.method !== 'GET' || !DATA[name]) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'not found' })) }
    const page = Number(url.searchParams.get('page') ?? 1), size = Number(url.searchParams.get('pageSize') ?? 50)
    const items = DATA[name].slice((page - 1) * size, page * size)
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ items, hasMore: page * size < DATA[name].length }))
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createCardProviderMock().listen(4010, () => console.log('Card provider mock on http://localhost:4010'))
}
