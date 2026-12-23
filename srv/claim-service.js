import cds from '@sap/cds'
import { today, daysBetween, round2, audit, nextNumber } from './lib/common.js'
// US-05 adds: import { syncCardFeed } from './integrations/card-feed.js'

/** OWNER: Developer 1. Every business rule for claims, approvals, reimbursements and the card feed lives in this class. */
export default class ClaimService extends cds.ApplicationService {
  async init() {
    const db = cds.entities('expense')
    const { ExpenseClaims } = this.entities

    // Sprint 0 skeleton. Each story pastes its handlers HERE, in story order, under its
    // "// ---------- US-NN" marker (chapters 11-14). Story-only imports above are commented out until their story needs them.

    return super.init()
  }
}
