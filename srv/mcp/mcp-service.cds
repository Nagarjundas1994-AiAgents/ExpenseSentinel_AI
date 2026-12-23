using { ClaimService as C } from '../claim-service';
using { AuditService as A } from '../audit-service';

/**
 * OWNER: Developer 2. A small, read-only facade for AI clients.
 * No entities are exposed (that would create a generic "query" tool). Each tool forwards to ONE
 * function of a business service, in the same request context, so the caller's roles still decide.
 * Description text comes from the doc comments below, not from @Core.Description.
 */
@protocol: 'mcp'
@path: 'expense-mcp'
@requires: 'authenticated-user'
@mcp.instructions: 'ExpenseSentinel expense audit tools. Amounts are in INR. Use claim numbers like EX-2026-0001 and category codes like MEALS. These tools only read data; they cannot approve, reject or pay anything.'
service ExpenseMcpService {

  /** Status, amount, audit state and latest approval decision of one expense claim. */
  @requires: ['Employee', 'Manager', 'FinanceOfficer', 'Auditor', 'Administrator']
  function getClaimStatus(/** e.g. EX-2026-0001 */ claimNo : String) returns C.ClaimStatusInfo;

  /** Expense claims waiting for the calling manager's decision. */
  @requires: ['Manager', 'Administrator']
  function getPendingApprovals() returns many C.PendingClaim;

  /** Counts and values: claims by status, pending and unpaid value, flagged claims. */
  @requires: ['FinanceOfficer', 'Manager', 'Auditor', 'Administrator']
  function getExpenseSummary() returns C.ExpenseSummary;

  /** Policy findings of one claim: rule, severity, review status, merchant and amount. */
  @requires: ['Auditor', 'Manager', 'Administrator']
  function getClaimFindings(/** e.g. EX-2026-0002 */ claimNo : String) returns many A.Finding;

  /** Latest risk score of one employee, by login name. */
  @requires: ['Auditor', 'Manager', 'Administrator']
  function getEmployeeRisk(/** e.g. erin */ userId : String) returns A.RiskInfo;

  /** Employees with the highest risk score in the latest scored month. */
  @requires: ['Auditor', 'Manager', 'Administrator']
  function getTopRiskEmployees(/** 1 to 50, default 5 */ limit : Integer) returns many A.RiskInfo;

  /** Spend, item count and flagged items per expense category. */
  @requires: ['Auditor', 'FinanceOfficer', 'Manager', 'Administrator']
  function getSpendByCategory() returns many A.CategorySpend;

  /** The written policy of one category: item limit, receipt threshold, weekend rule. */
  @requires: 'authenticated-user'
  function getCategoryPolicy(/** e.g. MEALS */ categoryCode : String) returns A.Policy;
}
