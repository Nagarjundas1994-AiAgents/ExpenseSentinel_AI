# ExpenseSentinel

Employee expense claims with automatic policy audit, read-only MCP tools and an AI audit assistant, on SAP CAP (Node.js, CDS 10).
Two developers, one repository: claims (Developer 1) and audit and intelligence (Developer 2).

```bash
npm ci
npm test
npm run mock:cards   # terminal 1: card provider mock on :4010
npm run watch        # terminal 2: http://localhost:4004
```

Mocked users (password = name): alice, erin (Employee) · bob, frank (Employee + Manager) · carol (FinanceOfficer) · dave (Auditor) · admin.

Read `docs/api-contracts/shared-contract.md` first, then `CONTRIBUTING.md`.
