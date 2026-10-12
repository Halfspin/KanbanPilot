# Project Plan for Future Work

## Persistence and AI

Single-tab edits being overwritten during AI requests are addressed by Part 2's save checkpoint and operation lock. Chat and logout wait for acknowledgement of the latest board; failed saves retain edits and offer manual retry. Part 5 applies the lock to keyboard movement too. Deterministic unit and browser regressions cover these flows; final integrated evidence is recorded in [PLAN_V2.md](PLAN_V2.md).

Concurrent tabs and direct API clients can still replace each other's whole-board updates. Backend revisions or AI operations applied to a current revision would require separate design and tests.

Structural validation cannot prove that AI output changes only the requested content. The prompt asks it to preserve unrelated content; stronger semantic guarantees remain future work.

Account management, multiple boards, offline fonts and changes to the AI board protocol are outside the MVP remediation.
