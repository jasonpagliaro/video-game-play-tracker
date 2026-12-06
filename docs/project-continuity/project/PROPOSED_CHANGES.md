# Proposed Changes

Actionable project-improvement ideas belong here.

Record only evidence-backed items with a rank and a practical next step. Use the required fields from `docs/project-continuity/spec/SELF_IMPROVEMENT.md`.

When an accepted item does not need a decision record, state that in the `decision` field with the reason.

## Proposed

### Refresh achievements without losing prior evidence

- title: Refresh achievements without losing prior evidence
- date: 2026-12-06
- proposer: AI
- problem: Imported achievement totals can become stale.
- evidence: CSV supports achievement fields. Steam sync retrieves owned games without per-title achievement updates.
- proposed change: Add bounded achievement refresh with freshness and unavailable states.
- affected files: src/lib/steam/, src/lib/db/repository.ts
- risk level: low to medium
- rank: P2
- input level: user required
- acceptance criteria: New purchases appear once. A retry or private achievement response preserves previous data and manual decisions.
- decision: Proposed for prioritization.

### Add active-game check-ins

- title: Add active-game check-ins
- date: 2026-12-06
- proposer: AI
- problem: Players can skip suggestions but cannot record a milestone decision during play.
- evidence: Status history and reassessment exist. Phase 1 defers check-ins and milestones.
- proposed change: Use the existing schema for a lightweight continue, pause, finish or abandon check-in.
- affected files: src/db/schema.ts, src/components/backlog/, src/lib/db/repository.ts
- risk level: low to medium
- rank: P2
- input level: user required
- acceptance criteria: A dated milestone and decision remain visible after refresh. Completed and abandoned games leave active rotation.
- decision: Proposed for prioritization.

### Qualify Deck recommendations

- title: Qualify Deck recommendations
- date: 2026-12-06
- proposer: AI
- problem: A strong-sounding verdict can rely solely on a general Linux tier.
- evidence: The community-only high-tier branch ignores weak confidence.
- proposed change: Keep official and community assessments visible separately and qualify weak or stale evidence.
- affected files: src/lib/steam/deck-playability.ts, src/components/dashboard/deck-playability.tsx
- risk level: low to medium
- rank: P3
- input level: user required
- acceptance criteria: Unknown official status, weak community evidence and conflicting sources have distinct card labels.
- decision: Proposed for prioritization.

## Implemented

### Protect the last rotation slot

- title: Protect the last rotation slot
- date: 2026-12-06
- proposer: AI
- problem: Concurrent adds can both see capacity.
- evidence: The SQL trigger and application count before writing. The queue lock is acquired later.
- proposed change: Exercise concurrent add, fill, replacement and limit edits in isolated Postgres, then serialize cap-changing operations per user.
- affected files: src/db/migrations/, src/lib/db/repository.ts
- risk level: medium
- rank: P1
- input level: user required
- acceptance criteria: Two independent requests for the last slot leave exactly one new active game. A stale replacement cannot remove another selection or exceed the cap.
- decision: Implemented for the selected scope.

### Distinguish time estimates from progress

- title: Distinguish time estimates from progress
- date: 2026-12-06
- proposer: AI
- problem: Cards imply measured campaign progress.
- evidence: The narrative fallback is ten hours and lifetime hours drive the percentage.
- proposed change: Display the basis for the existing per-game and fallback durations and label the percentage as estimated time used. A title-duration provider and player milestones remain separate work.
- affected files: src/lib/backlog/playtime-metrics.ts, src/components/dashboard/, src/components/backlog/
- risk level: medium
- rank: P1
- input level: user required
- acceptance criteria: Unknown or category-only duration is identifiable at a glance. Exceeding it never implies completion. An ongoing game can remain open-ended.
- decision: Implemented for the selected scope.

### Correct classification before tuning queue balance

- title: Correct classification before tuning queue balance
- date: 2026-12-06
- proposer: AI
- problem: Short sessions and optional multiplayer can distort recommendations.
- evidence: Inference checks multiplayer before campaign genres and can infer Short from under three played hours. Fill uses queue rank.
- proposed change: Remove short-session inference and account for categories in the current rotation, respecting locked and forced choices.
- affected files: src/lib/backlog/inference.ts, src/lib/backlog/queue.ts, src/lib/backlog/rotation-fill.ts
- risk level: low to medium
- rank: P2
- input level: user required
- acceptance criteria: Brief play alone cannot establish duration. Manual overrides survive sync. Verify a varied fill when alternatives exist. Campaign inference and queue-tail distribution remain open audit questions.
- decision: Implemented for the selected scope.

## Accepted

None.

## Rejected

None.

## Deferred

None.
