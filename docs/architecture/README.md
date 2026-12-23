# Architecture in one page

```
Fiori apps (claims-ui, audit-ui) ──OData V4──► ClaimService (D1) ◄── ClaimSubmitted event ──► AuditService (D2)
AI clients ──MCP──► ExpenseMcpService (D2) ──► read functions of both services (same user, same rules)
ExpenseAssistant (D2) ──proposal row──► ClaimService.confirmProposal (a person confirms)
Card provider (REST mock) ──► ClaimService.syncCardFeed (D1)
SQLite locally · SAP HANA Cloud + XSUAA + Destination on BTP
```

See `docs/api-contracts/shared-contract.md` for the five seams and `docs/decisions/` for the reasons.
