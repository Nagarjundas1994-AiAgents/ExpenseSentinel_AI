using { ClaimService as S } from './claim-service';

// OWNER: Developer 1. Roles: Employee, Manager, FinanceOfficer, Auditor, Administrator
annotate S.ExpenseClaims with @restrict: [
  { grant: 'READ',   to: 'Employee', where: 'employee.userId = $user' },   // US-02: my claims only
  { grant: 'CREATE', to: 'Employee' },                                       // US-01
  { grant: 'READ',   to: ['Manager', 'FinanceOfficer', 'Auditor', 'Administrator'] },
  { grant: ['approveClaim', 'rejectClaim'], to: 'Manager' },                 // handler adds: must be the assigned approver
  { grant: 'payClaim', to: 'FinanceOfficer' }
];

annotate S.ExpenseItems with @restrict: [
  { grant: 'READ',   to: 'Employee', where: 'claim.employee.userId = $user' },
  { grant: 'CREATE', to: 'Employee' },
  { grant: 'READ',   to: ['Manager', 'FinanceOfficer', 'Auditor', 'Administrator'] }
];

annotate S.ClaimApprovals with @restrict: [
  { grant: 'READ', to: 'Employee', where: 'claim.employee.userId = $user' },
  { grant: 'READ', to: ['Manager', 'FinanceOfficer', 'Auditor', 'Administrator'] }
];

annotate S.Reimbursements with @restrict: [
  { grant: 'READ', to: 'Employee', where: 'claim.employee.userId = $user' },
  { grant: 'READ', to: ['FinanceOfficer', 'Manager', 'Auditor', 'Administrator'] }
];

annotate S.CardTransactions with @restrict: [
  { grant: 'READ', to: 'Employee', where: 'employee.userId = $user' },
  { grant: 'READ', to: ['FinanceOfficer', 'Auditor', 'Administrator'] }
];

annotate S.PolicyViolations with @restrict: [
  { grant: 'READ', to: 'Employee', where: 'claim.employee.userId = $user' },
  { grant: 'READ', to: ['Manager', 'FinanceOfficer', 'Auditor', 'Administrator'] }
];

annotate S.confirmProposal with @requires: 'Manager';
annotate S.dismissProposal with @requires: 'Manager';
annotate S.syncCardFeed    with @requires: 'FinanceOfficer';
annotate S.claimStatus     with @requires: ['Employee', 'Manager', 'FinanceOfficer', 'Auditor', 'Administrator'];
annotate S.pendingApprovals with @requires: ['Manager', 'Administrator'];
annotate S.expenseSummary  with @requires: ['FinanceOfficer', 'Manager', 'Auditor', 'Administrator'];
