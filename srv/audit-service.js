import cds from '@sap/cds'
import { round2, audit } from './lib/common.js'
import { policyFindings } from './lib/policy-rules.js'
import { anomalyFindings } from './lib/anomaly-rules.js'
import { riskScore } from './lib/risk.js'

/** OWNER: Developer 2. The policy, the audit engine, the auditor's review queue, risk scores and the read model for AI tools. */
export default class AuditService extends cds.ApplicationService {
  async init() {
    const db = cds.entities('expense')
    const { ExpenseCategories, PolicyViolations } = this.entities

    // ---------- US-06: the expense policy and the audit engine ----------
    this.before(['CREATE', 'UPDATE'], ExpenseCategories, async req => {
      const c = req.data
      if (c.code !== undefined && !/^[A-Z_]{2,12}$/.test(c.code ?? '')) return req.reject(400, 'The category code needs 2 to 12 capital letters or underscores')
      if (c.limitPerItem !== undefined && !(Number(c.limitPerItem) > 0)) return req.reject(400, 'The limit per item must be greater than 0')
      if (c.receiptRequiredOver !== undefined && Number(c.receiptRequiredOver) < 0) return req.reject(400, 'The receipt threshold cannot be negative')
      if (req.event === 'CREATE' && await SELECT.one.from(db.ExpenseCategories).where({ code: c.code })) return req.reject(409, `Category ${c.code} already exists`)
    })
    this.on('policyFor', async req => {
      const c = await SELECT.one.from(db.ExpenseCategories).where({ code: req.data.categoryCode })
      return c ? { code: c.code, name: c.name, limitPerItem: c.limitPerItem, receiptRequiredOver: c.receiptRequiredOver, weekendAllowed: !!c.weekendAllowed }
               : req.reject(404, `Category ${req.data.categoryCode} not found`)
    })

    // Extension points: US-07 (anomaly detection) replaces these two functions. Until then only the policy runs.
    let anomalyRules = () => []
    let extraContext = async () => ({ history: [], cardAmounts: {} })

    const refreshStatus = async claimID => {
      const all = await SELECT.from(db.PolicyViolations).where({ claim_ID: claimID })
      const live = all.filter(v => v.status !== 'WAIVED' && v.severity !== 'INFO')
      await UPDATE(db.ExpenseClaims, claimID).with({ auditStatus: live.length ? 'FLAGGED' : 'CLEAN' })
      return { all, blocking: live.filter(v => v.severity === 'BLOCK').length, warnings: live.filter(v => v.severity === 'WARN').length, auditStatus: live.length ? 'FLAGGED' : 'CLEAN' }
    }

    const runAudit = async (claimNo, req) => {
      const claim = await SELECT.one.from(db.ExpenseClaims).where({ claimNo })
      if (!claim) return req.reject(404, `Expense claim ${claimNo} not found`)
      const [items, cats] = await Promise.all([SELECT.from(db.ExpenseItems).where({ claim_ID: claim.ID }).orderBy('itemNo'), SELECT.from(db.ExpenseCategories)])
      const codeOf = Object.fromEntries(cats.map(c => [c.ID, c.code]))
      const ctx = { categories: Object.fromEntries(cats.map(c => [c.code, c])), submittedOn: claim.submittedOn, ...(await extraContext(claim, items, codeOf)) }
      const mapped = items.map(i => ({ ...i, categoryCode: codeOf[i.category_ID], cardAmount: ctx.cardAmounts?.[i.ID] }))
      const findings = [...policyFindings(mapped, ctx), ...anomalyRules(mapped, ctx)]

      // decisions an auditor already made stay; the open findings are recalculated
      const old = await SELECT.from(db.PolicyViolations).where({ claim_ID: claim.ID })
      await DELETE.from(db.PolicyViolations).where({ claim_ID: claim.ID, status: 'OPEN' })
      for (const f of findings) {
        const item = items.find(i => i.itemNo === f.itemNo)
        if (old.some(o => o.status !== 'OPEN' && o.item_ID === item.ID && o.rule === f.rule)) continue
        await INSERT.into(db.PolicyViolations).entries({ claim_ID: claim.ID, item_ID: item.ID, rule: f.rule, severity: f.severity, message: f.message, status: 'OPEN' })
      }
      const r = await refreshStatus(claim.ID)
      await audit(req, 'AUDIT_CLAIM', 'ExpenseClaim', claimNo, `${r.all.length} findings`, 'ENGINE')
      return { claimNo, auditStatus: r.auditStatus, findings: r.all.length, blocking: r.blocking, warnings: r.warnings }
    }
    this.on('auditClaim', req => runAudit(req.data.claimNo, req))

    // seam 1: Developer 1 emits ClaimSubmitted; the engine runs in the same transaction, so the claim is never saved without its audit
    cds.once('served', async () => {
      const claims = await cds.connect.to('ClaimService')
      claims.on('ClaimSubmitted', msg => runAudit(msg.data.claimNo, msg))
    })

    // ---------- US-07: anomaly detection (duplicates, round amounts, outliers, card mismatch) ----------
    anomalyRules = anomalyFindings
    extraContext = async (claim, items, codeOf) => {
      const earlier = await SELECT.from(db.ExpenseClaims).columns('ID', 'claimNo').where({ claimNo: { '<': claim.claimNo } })
      const byClaim = Object.fromEntries(earlier.map(c => [c.ID, c.claimNo]))
      const past = earlier.length ? await SELECT.from(db.ExpenseItems).where({ claim_ID: { in: earlier.map(c => c.ID) } }) : []
      const cards = await SELECT.from(db.CardTransactions).where({ ID: { in: items.map(i => i.cardTxn_ID).filter(Boolean) } })
      const amountOfCard = Object.fromEntries(cards.map(c => [c.ID, Number(c.amount)]))
      return {
        history: past.map(i => ({ claimNo: byClaim[i.claim_ID], categoryCode: codeOf[i.category_ID], expenseDate: i.expenseDate, merchant: i.merchant, amount: i.amount })),
        cardAmounts: Object.fromEntries(items.filter(i => i.cardTxn_ID).map(i => [i.ID, amountOfCard[i.cardTxn_ID]]))
      }
    }

    // ---------- US-08: the auditor's review queue ----------
    const review = status => async req => {
      const { ID } = req.params[0]
      const reason = req.data.reason?.trim()
      if (!reason || reason.length < 5) return req.reject(400, 'A reason of at least 5 characters is mandatory')
      const v = await SELECT.one.from(db.PolicyViolations, ID)
      if (!v) return req.reject(404, 'Violation not found')
      if (v.status !== 'OPEN') return req.reject(409, `Violation is already ${v.status}`)
      await UPDATE(db.PolicyViolations, ID).with({ status, reviewer: req.user.id, reason, reviewedAt: new Date().toISOString() })
      await refreshStatus(v.claim_ID)
      await audit(req, status, 'PolicyViolation', v.rule, reason)
      return SELECT.one.from(db.PolicyViolations, ID)
    }
    this.on('waive', PolicyViolations, review('WAIVED'))
    this.on('confirm', PolicyViolations, review('CONFIRMED'))

    this.on('claimFindings', async req => {
      const claim = await SELECT.one.from(db.ExpenseClaims).where({ claimNo: req.data.claimNo })
      if (!claim) return req.reject(404, `Expense claim ${req.data.claimNo} not found`)
      const [vs, items] = await Promise.all([SELECT.from(db.PolicyViolations).where({ claim_ID: claim.ID }), SELECT.from(db.ExpenseItems).where({ claim_ID: claim.ID })])
      const order = { BLOCK: 0, WARN: 1, INFO: 2 }
      return vs.map(v => { const i = items.find(x => x.ID === v.item_ID); return { rule: v.rule, severity: v.severity, status: v.status, message: v.message, merchant: i?.merchant, amount: i?.amount, expenseDate: i?.expenseDate } })
        .sort((a, b) => order[a.severity] - order[b.severity] || a.rule.localeCompare(b.rule))
    })

    // ---------- US-09: employee risk scores and spend analytics ----------
    this.on('computeRiskScores', async req => {
      const { period } = req.data
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period ?? '')) return req.reject(400, 'The period must look like 2026-10')
      const [emps, claims] = await Promise.all([SELECT.from(db.Employees), SELECT.from(db.ExpenseClaims).where({ submittedOn: { like: `${period}%` } })])
      await DELETE.from(db.EmployeeRiskScores).where({ period })
      let scored = 0
      for (const e of emps) {
        const mine = claims.filter(c => c.employee_ID === e.ID)
        if (!mine.length) continue
        const vs = await SELECT.from(db.PolicyViolations).where({ claim_ID: { in: mine.map(c => c.ID) } })
        const r = riskScore(vs)
        await INSERT.into(db.EmployeeRiskScores).entries({ employee_ID: e.ID, period, claims: mine.length, violations: r.violations,
          totalAmount: round2(mine.reduce((s, c) => s + Number(c.totalAmount), 0)), score: r.score, level: r.level })
        scored++
      }
      await audit(req, 'RISK_SCORES', 'EmployeeRiskScore', period, `${scored} employees`)
      return scored
    })

    const latest = async where => SELECT.from(db.EmployeeRiskScores).columns('employee.name as employee', 'employee.userId as userId', 'period', 'claims', 'violations', 'totalAmount', 'score', 'level').where(where)
    this.on('employeeRisk', async req => {
      const rows = (await latest({ 'employee.userId': req.data.userId })).sort((a, b) => b.period.localeCompare(a.period))
      return rows.length ? (({ userId, ...r }) => r)(rows[0]) : req.reject(404, `No risk score for ${req.data.userId}: run computeRiskScores first`)
    })
    this.on('topRiskEmployees', async req => {
      const n = Math.min(Math.max(Number(req.data.limit) || 5, 1), 50)
      const rows = await latest({})
      const newest = rows.reduce((m, r) => r.period > m ? r.period : m, '')
      return rows.filter(r => r.period === newest).sort((a, b) => b.score - a.score || a.employee.localeCompare(b.employee)).slice(0, n).map(({ userId, ...r }) => r)
    })
    this.on('spendByCategory', async () => {
      const [cats, items, claims, vs] = await Promise.all([SELECT.from(db.ExpenseCategories), SELECT.from(db.ExpenseItems), SELECT.from(db.ExpenseClaims).columns('ID', 'status'),
        SELECT.from(db.PolicyViolations).where({ severity: { in: ['WARN', 'BLOCK'] }, status: { '!=': 'WAIVED' } })])
      const live = new Set(claims.filter(c => c.status !== 'REJECTED').map(c => c.ID)), flagged = new Set(vs.map(v => v.item_ID))
      return cats.map(c => {
        const mine = items.filter(i => i.category_ID === c.ID && live.has(i.claim_ID))
        return { category: c.code, items: mine.length, amount: round2(mine.reduce((s, i) => s + Number(i.amount), 0)), flaggedItems: mine.filter(i => flagged.has(i.ID)).length }
      }).sort((a, b) => b.amount - a.amount)
    })

    return super.init()
  }
}
