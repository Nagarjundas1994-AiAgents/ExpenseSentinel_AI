namespace expense;

using { cuid, managed, Currency } from '@sap/cds/common';

// ---------- Reusable types (shared contract: change only via a PR the maintainer approves) ----------
type Amount         : Decimal(15, 2);
type ClaimStatus    : String(10) enum { SUBMITTED; APPROVED; REJECTED; PAID; };
type AuditState     : String(12) enum { NOT_CHECKED; CLEAN; FLAGGED; };
type Severity       : String(5)  enum { INFO; WARN; BLOCK; };
type ViolationState : String(10) enum { OPEN; WAIVED; CONFIRMED; };
type RiskLevel      : String(6)  enum { LOW; MEDIUM; HIGH; };

// ---------- Organisation ----------
entity Departments : cuid, managed {
  code       : String(10) @mandatory;
  name       : String(60) @mandatory;
  costCenter : String(10);
}

entity Employees : cuid, managed {
  employeeNo    : String(10) @mandatory;
  userId        : String(60) @mandatory;      // login name, matches $user.id
  name          : String(100) @mandatory;
  email         : String(255);
  department    : Association to Departments;
  manager       : Association to Employees;   // approver of this employee's claims
  approvalLimit : Amount default 0;           // largest claim this manager may approve
  cardLast4     : String(4);                  // corporate card, used by the card feed (US-05)
}

// ---------- Policy (read by everybody, maintained by auditors: Developer 2) ----------
entity ExpenseCategories : cuid, managed {
  code               : String(12) @mandatory;
  name               : String(60) @mandatory;
  limitPerItem       : Amount @mandatory;     // above this an item is a WARN, above twice this a BLOCK
  receiptRequiredOver: Amount @mandatory;     // above this a receipt is mandatory
  weekendAllowed     : Boolean default false;
}

// ---------- Claims (Developer 1) ----------
entity ExpenseClaims : cuid, managed {
  claimNo     : String(12);                   // EX-2026-0001
  employee    : Association to Employees;
  department  : Association to Departments;
  approver    : Association to Employees;
  title       : String(100) @mandatory;
  purpose     : String(255);
  submittedOn : Date;
  status      : ClaimStatus default 'SUBMITTED';
  auditStatus : AuditState default 'NOT_CHECKED';   // written by the audit engine (Developer 2)
  totalAmount : Amount;
  currency    : Currency;
  items       : Composition of many ExpenseItems on items.claim = $self;
  approvals   : Composition of many ClaimApprovals on approvals.claim = $self;
}

entity ExpenseItems : cuid {
  claim       : Association to ExpenseClaims;
  itemNo      : Integer;
  category    : Association to ExpenseCategories @mandatory;
  expenseDate : Date @mandatory;
  merchant    : String(80) @mandatory;
  description : String(120);
  amount      : Amount @mandatory;
  hasReceipt  : Boolean default false;
  cardTxn     : Association to CardTransactions;     // set by the card feed (US-05)
}

entity ClaimApprovals : cuid, managed {
  claim     : Association to ExpenseClaims;
  approver  : Association to Employees;
  decision  : String(10);
  comment   : String(500);
  decidedAt : Timestamp;
}

entity Reimbursements : cuid, managed {
  claim      : Association to ExpenseClaims;
  amount     : Amount;
  paymentRef : String(40);
  paidOn     : Date;
  paidBy     : String(60);
}

entity CardTransactions : cuid, managed {
  externalId : String(30) @mandatory;         // id in the card provider system
  employee   : Association to Employees;
  cardLast4  : String(4);
  txnDate    : Date;
  merchant   : String(80);
  amount     : Amount;
  currency   : Currency;
}

// ---------- Audit (Developer 2) ----------
entity PolicyViolations : cuid, managed {
  claim    : Association to ExpenseClaims;
  item     : Association to ExpenseItems;
  rule     : String(20);                      // OVER_LIMIT, MISSING_RECEIPT, DUPLICATE ...
  severity : Severity;
  message  : String(300);
  status   : ViolationState default 'OPEN';
  reviewer : String(60);
  reason   : String(500);
  reviewedAt : Timestamp;
}

entity EmployeeRiskScores : cuid, managed {
  employee    : Association to Employees;
  period      : String(7);                    // 2026-11
  claims      : Integer;
  violations  : Integer;
  totalAmount : Amount;
  score       : Integer;
  level       : RiskLevel;
}

// ---------- Shared plumbing ----------
entity AIRecommendations : cuid, managed {
  kind    : String(20);                       // ACTION_PROPOSAL
  subject : String(40);                       // claim number
  claim   : Association to ExpenseClaims;
  status  : String(10);                       // PENDING, CONFIRMED, DISMISSED
  model   : String(40);
  text    : String(1000);
  payload : LargeString;                      // JSON { decision, comment }
}

entity AuditLogs : cuid {
  at        : Timestamp @cds.on.insert: $now;
  actor     : String(60);
  channel   : String(10);                     // ODATA, MCP, AGENT
  action    : String(40);
  entity    : String(40);
  entityKey : String(60);
  detail    : String(1000);
}

entity IntegrationLogs : cuid, managed {
  system    : String(20);
  operation : String(40);
  status    : String(10);
  records   : Integer;
  errors    : Integer;
  detail    : LargeString;
  actor     : String(60);
}
