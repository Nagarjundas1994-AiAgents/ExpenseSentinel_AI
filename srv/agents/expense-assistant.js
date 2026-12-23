import cds from '@sap/cds'
import { audit } from '../lib/common.js'

// The agent's only write tool stores a PROPOSAL. Executing it is a separate OData action
// (ClaimService.confirmProposal) that a person runs with their own identity and rules.
export default class ExpenseAssistant extends cds.ApplicationService {
  init() {
    this.on('proposeDecision', async req => {
      const db = cds.entities('expense')
      const { claimNo, decision, comment } = req.data
      if (!['APPROVED', 'REJECTED'].includes(decision)) return req.reject(400, 'decision must be APPROVED or REJECTED')
      if (decision === 'REJECTED' && !comment?.trim()) return req.reject(400, 'A comment is mandatory for a rejection')
      const claim = await SELECT.one.from(db.ExpenseClaims).where({ claimNo })
      if (!claim) return req.reject(404, `Expense claim ${claimNo} not found`)
      if (claim.status !== 'SUBMITTED') return req.reject(409, `Claim is ${claim.status}; nothing to decide`)
      const ID = cds.utils.uuid()
      await INSERT.into(db.AIRecommendations).entries({
        ID, kind: 'ACTION_PROPOSAL', subject: claimNo, claim_ID: claim.ID, status: 'PENDING', model: 'agent',
        text: `Proposed ${decision} for ${claimNo}`, payload: JSON.stringify({ decision, comment: comment ?? null }) })
      await audit(req, 'PROPOSE_DECISION', 'AIRecommendation', ID, `${decision} ${claimNo}`, 'AGENT')
      return { proposalId: ID, claimNo, decision, status: 'PENDING',
               message: 'Proposal saved. Open the approval inbox to confirm or dismiss it. Nothing has been approved yet.' }
    })
    return super.init()
  }
}
