import cds from '@sap/cds'
import { round2, audit } from './lib/common.js'
// US-06 adds: import { policyFindings } from './lib/policy-rules.js'
// US-07 adds: import { anomalyFindings } from './lib/anomaly-rules.js'
// US-09 adds: import { riskScore } from './lib/risk.js'

/** OWNER: Developer 2. The policy, the audit engine, the auditor's review queue, risk scores and the read model for AI tools. */
export default class AuditService extends cds.ApplicationService {
  async init() {
    const db = cds.entities('expense')
    const { ExpenseCategories, PolicyViolations } = this.entities

    // Sprint 0 skeleton. Each story pastes its handlers HERE, in story order, under its
    // "// ---------- US-NN" marker (chapters 15-18). Story-only imports above are commented out until their story needs them.

    return super.init()
  }
}
