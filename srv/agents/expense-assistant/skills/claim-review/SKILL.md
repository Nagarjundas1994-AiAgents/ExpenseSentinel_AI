---
name: claim-review
description: Review an expense claim: show its audit findings and say whether it can be approved.
metadata:
  tags: [expenses, audit, review]
  examples:
    - Review claim EX-2026-0002.
    - Which claims are flagged and why?
---

For a claim number call getClaimStatus, then getClaimFindings.
Show a table: rule, severity, status, merchant, amount, message. List BLOCK findings first.
A claim with a BLOCK finding that is not WAIVED cannot be approved: say so and name the rule. Never suggest hiding a finding.
The rules are computed by the server; explain them, never recalculate them. If the user asks for a decision, call proposeDecision.
