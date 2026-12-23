# ADR 0003 - Audit rules are deterministic code, not an LLM

**Status:** accepted · **Owner:** Developer 2 · **Reviewer:** Maintainer

## Decision
Policy and anomaly rules (`srv/lib/policy-rules.js`, `anomaly-rules.js`) and the risk score (`risk.js`) are pure functions with unit tests.
The LLM only explains their result; it never calculates a finding, a score or a limit.

## Consequences
- The same claim always gets the same findings; auditors can reproduce them.
- Changing a weight or a rule is a normal pull request with a test.
