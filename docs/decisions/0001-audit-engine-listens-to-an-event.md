# ADR 0001 - The audit engine listens to an event

**Status:** accepted · **Owner:** Developer 1 + Developer 2 · **Reviewer:** Maintainer

## Context
Every submitted claim must be audited, but the claim service (Developer 1) must not import the audit code (Developer 2).

## Decision
`ClaimService` declares `event ClaimSubmitted { claimNo }` in its contract and emits it after a claim is saved.
`AuditService` subscribes in `init()` (`cds.once('served', ...)`) and runs the rules in the same transaction.

## Consequences
- Developer 1 can finish and test claims without the audit engine; without a listener the event is a no-op.
- A failing rule rolls back the claim too: a claim is never saved without its audit.
- With a message broker later, the same event can become asynchronous; the contract does not change.
