using { expense as db } from '../db/schema';

/**
 * OWNER: Developer 2 (audit and intelligence). Contract: docs/api-contracts/shared-contract.md
 * Changing a signature in this file needs a contract pull request that the maintainer approves.
 */
@path: 'audit'
@requires: 'authenticated-user'
service AuditService {

  // ---- US-06: the expense policy (limits per category). Everybody reads it, auditors maintain it. ----
  entity ExpenseCategories as projection on db.ExpenseCategories;

  // ---- US-08: the auditor's review queue ----
  entity PolicyViolations as projection on db.PolicyViolations actions {
    action waive(reason : String)   returns PolicyViolations;
    action confirm(reason : String) returns PolicyViolations;
  };
  @readonly entity EmployeeRiskScores as projection on db.EmployeeRiskScores;
  @readonly entity AIRecommendations  as projection on db.AIRecommendations;
  @readonly entity IntegrationLogs    as projection on db.IntegrationLogs;
  @readonly entity AuditLogs          as projection on db.AuditLogs;

  // ---- US-06 / US-07: run the audit engine on one claim (it also runs automatically when a claim is submitted) ----
  type AuditResult { claimNo : String; auditStatus : String; findings : Integer; blocking : Integer; warnings : Integer; }
  action auditClaim(claimNo : String) returns AuditResult;

  // ---- US-09: monthly risk scores ----
  action computeRiskScores(period : String(7)) returns Integer;

  // ---- read-model functions: the ONLY place these rules live. MCP tools and the UI both call them ----
  type Finding       { rule : String; severity : String; status : String; message : String; merchant : String; amount : Decimal(15,2); expenseDate : Date; }
  type RiskInfo      { employee : String; period : String; claims : Integer; violations : Integer; totalAmount : Decimal(15,2); score : Integer; level : String; }
  type CategorySpend { category : String; items : Integer; amount : Decimal(15,2); flaggedItems : Integer; }
  type Policy        { code : String; name : String; limitPerItem : Decimal(15,2); receiptRequiredOver : Decimal(15,2); weekendAllowed : Boolean; }

  function claimFindings(claimNo : String)   returns many Finding;
  function employeeRisk(userId : String)     returns RiskInfo;
  function topRiskEmployees(limit : Integer) returns many RiskInfo;
  function spendByCategory()                 returns many CategorySpend;
  function policyFor(categoryCode : String)  returns Policy;
}
