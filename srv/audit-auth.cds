using { AuditService as S } from './audit-service';

// OWNER: Developer 2. Roles: Employee, Manager, FinanceOfficer, Auditor, Administrator
annotate S.ExpenseCategories with @restrict: [
  { grant: 'READ', to: 'authenticated-user' },
  { grant: ['CREATE', 'UPDATE'], to: ['Auditor', 'Administrator'] }
];

annotate S.PolicyViolations with @restrict: [
  { grant: 'READ', to: ['Auditor', 'Manager', 'FinanceOfficer', 'Administrator'] },
  { grant: ['waive', 'confirm'], to: 'Auditor' }
];

annotate S.EmployeeRiskScores with @restrict: [{ grant: 'READ', to: ['Auditor', 'Manager', 'Administrator'] }];
annotate S.AIRecommendations  with @restrict: [{ grant: 'READ', to: ['Auditor', 'Manager', 'Administrator'] }];
annotate S.IntegrationLogs    with @restrict: [{ grant: 'READ', to: ['FinanceOfficer', 'Auditor', 'Administrator'] }];
annotate S.AuditLogs          with @restrict: [{ grant: 'READ', to: ['Auditor', 'Administrator'] }];

annotate S.auditClaim        with @requires: ['Auditor', 'Administrator'];
annotate S.computeRiskScores with @requires: ['Auditor', 'Administrator'];
annotate S.claimFindings     with @requires: ['Auditor', 'Manager', 'Administrator'];
annotate S.employeeRisk      with @requires: ['Auditor', 'Manager', 'Administrator'];
annotate S.topRiskEmployees  with @requires: ['Auditor', 'Manager', 'Administrator'];
annotate S.spendByCategory   with @requires: ['Auditor', 'FinanceOfficer', 'Manager', 'Administrator'];
annotate S.policyFor         with @requires: 'authenticated-user';
