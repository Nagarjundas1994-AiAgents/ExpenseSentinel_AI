# ADR 0002 - The agent proposes, a person decides

**Status:** accepted · **Owner:** Developer 2 + Developer 1 · **Reviewer:** Maintainer

## Context
A confirmation dialog is a user-interface convenience; a model or a malicious prompt can skip it.

## Decision
The agent's only write tool, `proposeDecision`, stores an `AIRecommendations` row (`ACTION_PROPOSAL`, `PENDING`).
`ClaimService.confirmProposal` executes it with the **human's** identity through the same `decideClaim` function
as a manual approval (assigned approver, limit, separation of duties, blocking violations, state).

## Consequences
- The agent cannot approve, reject or pay anything.
- Every executed decision is attributed to a person in `AuditLogs`.
