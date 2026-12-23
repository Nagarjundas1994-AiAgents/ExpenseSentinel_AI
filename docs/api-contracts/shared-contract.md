# ExpenseSentinel shared API contract (v1.0)

Both developers sign this file before writing code. Changing anything below needs a contract pull request that the maintainer approves.

## 1. Ownership

| Artifact | Owner | The other developer may |
|---|---|---|
| `db/schema.cds` (all 13 entities) | shared | propose changes by PR only |
| `ClaimService` (`srv/claim-*`) | Developer 1 | call its published functions and read its entities |
| `AuditService` (`srv/audit-*`) | Developer 2 | call its published functions |
| `ExpenseMcpService`, `ExpenseAssistant` | Developer 2 | review |
| `AuditLogs`, `IntegrationLogs` writers | each service writes its own rows | read |

## 2. Published cross-service calls (the only allowed coupling)

| Seam | Caller | Callee | Contract |
|---|---|---|---|
| 1 | Claim creation (D1) | the audit engine (D2) | `ClaimService` emits the event `ClaimSubmitted { claimNo }` after the claim is saved; the engine listens, runs in the same transaction and writes `PolicyViolations` and `ExpenseClaims.auditStatus` |
| 2 | Approval (D1) | `PolicyViolations` (D2) | read-only: a claim with a `BLOCK` violation whose status is `OPEN` or `CONFIRMED` cannot be approved (409) |
| 3 | MCP tools (D2) | `ClaimService.claimStatus / pendingApprovals / expenseSummary` | functions listed in `claim-service.cds` |
| 4 | Agent proposals (D2 writes, D1 executes) | `AIRecommendations` row with `kind = ACTION_PROPOSAL`, `status = PENDING`; `ClaimService.confirmProposal / dismissProposal` | payload JSON `{ decision, comment }` |
| 5 | Card feed (D1) | audit engine (D2) | read-only: `ExpenseItems.cardTxn` points to the card transaction; the engine compares the amounts |

## 3. Rules

1. Entity and field names never change without a contract PR.
2. New fields are optional or have defaults, so the other developer's tests keep passing.
3. Status values are the enums in `db/schema.cds` (`ClaimStatus`, `AuditState`, `Severity`, `ViolationState`, `RiskLevel`).
4. Error codes: 400 validation, 401 anonymous, 403 role / separation of duties, 404 not found or not yours, 409 wrong state / duplicate / blocked, 502 external system failed.
5. Every state change writes an `AuditLogs` row in the same transaction.
6. The AI agent and MCP tools never write business state; they call read functions or store a proposal.
