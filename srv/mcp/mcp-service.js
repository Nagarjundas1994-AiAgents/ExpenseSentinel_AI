import cds from '@sap/cds'
import { audit } from '../lib/common.js'

// tool -> [business service, function]. No logic here: the business services decide who may do what.
const ROUTES = {
  getClaimStatus: ['ClaimService', 'claimStatus'],
  getPendingApprovals: ['ClaimService', 'pendingApprovals'],
  getExpenseSummary: ['ClaimService', 'expenseSummary'],
  getClaimFindings: ['AuditService', 'claimFindings'],
  getEmployeeRisk: ['AuditService', 'employeeRisk'],
  getTopRiskEmployees: ['AuditService', 'topRiskEmployees'],
  getSpendByCategory: ['AuditService', 'spendByCategory'],
  getCategoryPolicy: ['AuditService', 'policyFor']
}

export default class ExpenseMcpService extends cds.ApplicationService {
  init() {
    for (const [tool, [service, fn]] of Object.entries(ROUTES)) {
      this.on(tool, async req => {
        const srv = await cds.connect.to(service)
        const result = await srv.send({ event: fn, data: req.data })        // same user, same tenant, same rules
        await audit(req, tool, 'McpTool', tool, JSON.stringify(req.data), 'MCP')
        return result
      })
    }
    return super.init()
  }
}
