import cds from '@sap/cds'
import { round2, audit } from './lib/common.js'
import { policyFindings } from './lib/policy-rules.js'
// US-07 adds: import { anomalyFindings } from './lib/anomaly-rules.js'
// US-09 adds: import { riskScore } from './lib/risk.js'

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

    return super.init()
  }
}
