using { expense as db } from '../db/schema';

/**
 * OWNER: Developer 1 (claims). Contract: docs/api-contracts/shared-contract.md
 * Changing a signature in this file needs a contract pull request that the maintainer approves.
 */
@path: 'claims'
@requires: 'authenticated-user'
service ClaimService {

  // ---- master data the screens need (read-only) ----
  @readonly entity ExpenseCategories as projection on db.ExpenseCategories;
  @readonly entity Employees   as projection on db.Employees { ID, employeeNo, userId, name, department, manager, approvalLimit };
  @readonly entity Departments as projection on db.Departments;

  // ---- US-01 / US-02 / US-03 / US-04: one entity, several audiences. Row-level rules are in claim-auth.cds ----
  entity ExpenseClaims as projection on db.ExpenseClaims actions {
    action approveClaim(comment : String) returns ExpenseClaims;
    action rejectClaim(comment : String)  returns ExpenseClaims;
    /** US-04: the finance officer reimburses an approved claim. */
    action payClaim(paymentRef : String(40)) returns Reimbursements;
  };
  entity ExpenseItems as projection on db.ExpenseItems;
  @readonly entity ClaimApprovals  as projection on db.ClaimApprovals;
  @readonly entity Reimbursements  as projection on db.Reimbursements;
  @readonly entity CardTransactions as projection on db.CardTransactions;
  /** Written by the audit engine (Developer 2). Read-only here: the approval rule reads it. */
  @readonly entity PolicyViolations as projection on db.PolicyViolations;

  /** Seam 1: Developer 2's audit engine listens to this event and writes PolicyViolations. */
  event ClaimSubmitted { claimNo : String; }

  // ---- human-in-the-loop: a person confirms what the AI agent only proposed (US-11) ----
  action confirmProposal(proposalId : UUID) returns ExpenseClaims;
  action dismissProposal(proposalId : UUID) returns String;

  // ---- US-05: corporate card feed ----
  type SyncResult { read : Integer; created : Integer; matched : Integer; }
  action syncCardFeed() returns SyncResult;

  // ---- read-model functions: the ONLY place these rules live. MCP tools and the UI both call them ----
  type ClaimStatusInfo { claimNo : String; title : String; status : String; auditStatus : String; totalAmount : Decimal(15,2);
                         employee : String; approver : String; openViolations : Integer; lastDecision : String; lastComment : String; }
  type PendingClaim    { claimNo : String; title : String; employee : String; totalAmount : Decimal(15,2); submittedOn : Date;
                         ageDays : Integer; auditStatus : String; openViolations : Integer; }
  type ExpenseSummary  { submitted : Integer; approved : Integer; rejected : Integer; paid : Integer;
                         pendingValue : Decimal(15,2); approvedUnpaidValue : Decimal(15,2); paidValue : Decimal(15,2); flaggedClaims : Integer; }

  function claimStatus(claimNo : String) returns ClaimStatusInfo;
  function pendingApprovals()            returns many PendingClaim;
  function expenseSummary()              returns ExpenseSummary;
}
