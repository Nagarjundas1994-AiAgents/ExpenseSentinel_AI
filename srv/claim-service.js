import cds from '@sap/cds'
import { today, daysBetween, round2, audit, nextNumber } from './lib/common.js'
import { syncCardFeed } from './integrations/card-feed.js'

/** OWNER: Developer 1. Every business rule for claims, approvals, reimbursements and the card feed lives in this class. */
export default class ClaimService extends cds.ApplicationService {
  async init() {
    const db = cds.entities('expense')
    const { ExpenseClaims } = this.entities

    // ---------- US-01: create an expense claim ----------
    this.before('CREATE', ExpenseClaims, async req => {
      const c = req.data
      const me = await SELECT.one.from(db.Employees).where({ userId: req.user.id })
      if (!me) return req.reject(400, `No employee record for user ${req.user.id}`)
      if (!c.items?.length) return req.reject(400, 'An expense claim needs at least one item')

      let total = 0
      for (const [i, it] of c.items.entries()) {
        if (!(await SELECT.one.from(db.ExpenseCategories, it.category_ID))) return req.reject(400, `Item ${i + 1}: unknown category`)
        if (!(Number(it.amount) > 0)) return req.reject(400, `Item ${i + 1}: amount must be greater than 0`)
        if (String(it.expenseDate) > today()) return req.reject(400, `Item ${i + 1}: the expense date is in the future`)
        it.itemNo = (i + 1) * 10
        it.hasReceipt ??= false
        total += Number(it.amount)
      }

      // duplicate detection: the same person submitting the same title twice
      const open = await SELECT.from(db.ExpenseClaims).columns('claimNo', 'title').where({ employee_ID: me.ID, status: 'SUBMITTED' })
      const dup = open.find(o => o.title.trim().toLowerCase() === (c.title ?? '').trim().toLowerCase())
      if (dup) return req.reject(409, `Duplicate claim: ${dup.claimNo} already has the title "${dup.title}"`)

      const all = await SELECT.from(db.ExpenseClaims).columns('claimNo')
      c.claimNo = nextNumber(`EX-${new Date().getFullYear()}-`, 4, all.map(x => x.claimNo))
      Object.assign(c, { employee_ID: me.ID, department_ID: me.department_ID, approver_ID: me.manager_ID, status: 'SUBMITTED',
                         auditStatus: 'NOT_CHECKED', submittedOn: today(), currency_code: 'INR', totalAmount: round2(total) })
    })
    this.after('CREATE', ExpenseClaims, async (_, req) => {
      await audit(req, 'CREATE', 'ExpenseClaim', req.data.claimNo, `total ${req.data.totalAmount}`)
      await this.emit('ClaimSubmitted', { claimNo: req.data.claimNo })        // seam 1: the audit engine (Developer 2) listens
    })

    // ---------- US-03: approve / reject ----------
    const decideClaim = async (req, ID, decision, comment) => {
      if (decision === 'REJECTED' && !comment) return req.reject(400, 'A comment is mandatory when rejecting a claim')
      const claim = await SELECT.one.from(db.ExpenseClaims, ID)
      if (!claim) return req.reject(404, 'Expense claim not found')
      if (claim.status !== 'SUBMITTED') return req.reject(409, `Claim is ${claim.status}; only SUBMITTED claims can be decided`)
      const [approver, employee] = await Promise.all([SELECT.one.from(db.Employees, claim.approver_ID), SELECT.one.from(db.Employees, claim.employee_ID)])
      if (approver?.userId !== req.user.id) return req.reject(403, 'Only the assigned approver may decide this claim')
      if (employee?.userId === req.user.id) return req.reject(403, 'You cannot decide your own claim')
      if (decision === 'APPROVED') {
        if (Number(claim.totalAmount) > Number(approver.approvalLimit))
          return req.reject(400, `Amount ${claim.totalAmount} exceeds your approval limit ${approver.approvalLimit}`)
        // seam 2: blocking findings of the audit engine (Developer 2) stop an approval until an auditor waives them
        const blocking = await SELECT.from(db.PolicyViolations).where({ claim_ID: ID, severity: 'BLOCK', status: { in: ['OPEN', 'CONFIRMED'] } })
        if (blocking.length) return req.reject(409, `${blocking.length} blocking policy violation(s) must be waived by an auditor first: ${blocking.map(b => b.rule).join(', ')}`)
      }
      await UPDATE(db.ExpenseClaims, ID).with({ status: decision })
      await INSERT.into(db.ClaimApprovals).entries({ claim_ID: ID, approver_ID: approver.ID, decision, comment, decidedAt: new Date().toISOString() })
      await audit(req, decision, 'ExpenseClaim', claim.claimNo, comment ?? '')
      return SELECT.one.from(db.ExpenseClaims, ID)
    }
    const decide = decision => req => decideClaim(req, req.params[0].ID, decision, req.data.comment?.trim())
    this.on('approveClaim', ExpenseClaims, decide('APPROVED'))
    this.on('rejectClaim', ExpenseClaims, decide('REJECTED'))

    // ---------- human-in-the-loop: the AI agent only PROPOSES; this runs with the human's identity and the same rules ----------
    const loadProposal = async (req, id) => {
      const p = await SELECT.one.from(db.AIRecommendations, id)
      if (!p || p.kind !== 'ACTION_PROPOSAL') return req.reject(404, 'Proposal not found')
      if (p.status !== 'PENDING') return req.reject(409, `Proposal is already ${p.status}`)
      return p
    }
    this.on('confirmProposal', async req => {
      const p = await loadProposal(req, req.data.proposalId)
      const { decision, comment } = JSON.parse(p.payload)
      const claim = await decideClaim(req, p.claim_ID, decision, comment?.trim())
      await UPDATE(db.AIRecommendations, p.ID).with({ status: 'CONFIRMED' })
      await audit(req, 'CONFIRM_PROPOSAL', 'AIRecommendation', p.ID, `${decision} ${p.subject}`)
      return claim
    })
    this.on('dismissProposal', async req => {
      const p = await loadProposal(req, req.data.proposalId)
      await UPDATE(db.AIRecommendations, p.ID).with({ status: 'DISMISSED' })
      await audit(req, 'DISMISS_PROPOSAL', 'AIRecommendation', p.ID)
      return 'dismissed'
    })

    // ---------- read-model functions (also used by the MCP tools) ----------
    const openViolations = async ID => (await SELECT.from(db.PolicyViolations).where({ claim_ID: ID, status: 'OPEN' })).length
    this.on('claimStatus', async req => {
      const visible = await this.run(SELECT.one.from(ExpenseClaims).columns('ID').where({ claimNo: req.data.claimNo }))
      if (!visible) return req.reject(404, `Expense claim ${req.data.claimNo} not found`)
      const c = await SELECT.one.from(db.ExpenseClaims, visible.ID)
        .columns('claimNo', 'title', 'status', 'auditStatus', 'totalAmount', 'employee.name as employee', 'approver.name as approver')
      const last = await SELECT.one.from(db.ClaimApprovals).where({ claim_ID: visible.ID }).orderBy('decidedAt desc')
      return { ...c, openViolations: await openViolations(visible.ID), lastDecision: last?.decision, lastComment: last?.comment }
    })

    this.on('pendingApprovals', async req => {
      const where = { status: 'SUBMITTED', ...(!req.user.is('Administrator') && { 'approver.userId': req.user.id }) }
      const rows = await SELECT.from(db.ExpenseClaims)
        .columns('ID', 'claimNo', 'title', 'employee.name as employee', 'totalAmount', 'submittedOn', 'auditStatus').where(where).orderBy('claimNo')
      return Promise.all(rows.map(async ({ ID, ...r }) => ({ ...r, ageDays: daysBetween(r.submittedOn, today()), openViolations: await openViolations(ID) })))
    })

    this.on('expenseSummary', async () => {
      const cs = await SELECT.from(db.ExpenseClaims).columns('status', 'auditStatus', 'totalAmount')
      const count = s => cs.filter(c => c.status === s).length
      const sum = s => round2(cs.filter(c => c.status === s).reduce((t, c) => t + Number(c.totalAmount), 0))
      return { submitted: count('SUBMITTED'), approved: count('APPROVED'), rejected: count('REJECTED'), paid: count('PAID'),
               pendingValue: sum('SUBMITTED'), approvedUnpaidValue: sum('APPROVED'), paidValue: sum('PAID'),
               flaggedClaims: cs.filter(c => c.auditStatus === 'FLAGGED').length }
    })

    // ---------- US-04: reimbursement ----------
    this.on('payClaim', ExpenseClaims, async req => {
      const { ID } = req.params[0]
      const claim = await SELECT.one.from(db.ExpenseClaims, ID)
      if (!claim) return req.reject(404, 'Expense claim not found')
      if (claim.status !== 'APPROVED') return req.reject(409, `Claim is ${claim.status}; only APPROVED claims can be paid`)
      const all = await SELECT.from(db.Reimbursements).columns('paymentRef')
      const paymentRef = req.data.paymentRef?.trim() || nextNumber('PAY-', 4, all.map(x => x.paymentRef))
      if (all.some(x => x.paymentRef === paymentRef)) return req.reject(409, `Payment reference ${paymentRef} is already used`)
      const pay = { ID: cds.utils.uuid(), claim_ID: ID, amount: claim.totalAmount, paymentRef, paidOn: today(), paidBy: req.user.id }
      await INSERT.into(db.Reimbursements).entries(pay)
      await UPDATE(db.ExpenseClaims, ID).with({ status: 'PAID' })
      await audit(req, 'PAY', 'ExpenseClaim', claim.claimNo, `${paymentRef} ${claim.totalAmount}`)
      return SELECT.one.from(db.Reimbursements, pay.ID)
    })

    // ---------- US-05: corporate card feed ----------
    this.on('syncCardFeed', req => syncCardFeed(req))

    return super.init()
  }
}
