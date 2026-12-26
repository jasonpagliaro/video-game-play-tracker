# Proposed Changes

Actionable project-improvement ideas belong here.

Record only evidence-backed items with a rank and a practical next step. Use the required fields from `docs/project-continuity/spec/SELF_IMPROVEMENT.md`.

When an accepted item does not need a decision record, state that in the `decision` field with the reason.

## Roadmap for review

Updated December 26, 2026. The owner selected Phases 1, 2 and 2.5. Phase 3 is queued for review.

| Phase | State | Scope |
| --- | --- | --- |
| 1 | Implemented | [Undo](#undo-the-last-change), drag across sections, multi-select and keyboard shortcuts |
| 2 | Implemented | [Inbox](#review-new-games-once), Steam activity detection, resume notes and separate co-op rotation |
| 2.5 | Implemented | Steam metadata repair and backfill, ongoing enrichment, community duration estimates and Windows installation detection |
| 3A | Proposed first | [Filter for tonight](#filter-for-tonight) by installed status, device, time and group |
| 3B | Proposed | [Smarter deferrals and queue health](#smarter-deferrals-and-queue-health) |
| 3C | Proposed | [Personalized suggestions](#personalized-suggestions) using explicit preferences |

## Proposed

### Filter for tonight

- title: Filter for tonight
- date: 2026-12-25
- proposer: AI
- problem: Finding a game for a particular device or group requires browsing individual entries or a wide table.
- evidence: The December 26 backfill found 12 installed and 197 officially Deck Verified games in a 611-game queue. Use co-op support from Steam features independently of the player's co-op rotation and backlog category.
- proposed change: Begin with installed, co-op and official Deck Verified filters. Add session length, controller preference and mood when coverage is reliable. Keep filters local to the current view.
- affected files: src/lib/backlog/play-library.ts, src/components/dashboard/play-board.tsx
- risk level: low
- rank: P2
- input level: user required
- acceptance criteria: Combined filters narrow the list without writing ranks. Clearing them restores every game in its original spot. Unknown Deck status never counts as verified.
- decision: Proposed third. Validate whether these are the filters the player would use.

### Smarter deferrals and queue health

- title: Smarter deferrals and queue health
- date: 2026-12-25
- proposer: AI
- problem: A fixed number of days may expire before another game is finished.
- evidence: Skip offers fixed durations. The tracker already has skip counts, completion dates and parked review dates.
- proposed change: Start with next weekend and after a chosen game is finished. Offer an optional review of repeatedly skipped titles. Wait for a reliable release source before adding patch-based deferrals.
- affected files: src/components/dashboard/game-controls.tsx, src/lib/backlog/rotation-fill.ts, src/lib/db/repository.ts
- risk level: medium
- rank: P2
- input level: user required
- acceptance criteria: Return only when the selected condition is met. Preserve early return. Never park, remove or demote a game silently.
- decision: Queued for Phase 3 review.

### Personalized suggestions

- title: Personalized suggestions
- date: 2026-12-25
- proposer: AI
- problem: Even a filtered queue can leave too many choices.
- evidence: The library already stores interest, status, duration estimates and device information of varying confidence.
- proposed change: After filters, offer a short list on demand with one reason per suggestion. Use explicit preferences and deterministic rules.
- affected files: src/lib/backlog/play-library.ts, src/components/dashboard/play-board.tsx
- risk level: low
- rank: P3
- input level: user required
- acceptance criteria: Explain each pick, respect deferrals, distinguish estimates from confirmed facts and leave ranks unchanged.
- decision: Queued for Phase 3 review. No AI integration or background job is proposed.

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

### Undo the last change

- title: Undo the last change
- date: 2026-12-25
- proposer: AI
- problem: A mistaken move to the bottom or an unintended swap took multiple actions to unwind.
- evidence: Home can move any game to the bottom in one selection. The feedback banner confirms the action but stores no prior position.
- proposed change: Offer Undo for 15 seconds after a reorder, pause, swap or deferral. Save only the changed fields and validate the current state before restoring them.
- affected files: src/server/actions/game-actions.ts, src/lib/db/repository.ts, src/components/ui/action-feedback-announcer.tsx
- risk level: medium
- rank: P2
- input level: user required
- acceptance criteria: Undo restores the exact affected queue and rotation positions on desktop and mobile. A later conflicting edit cancels the reversal. Notes, playtime and unrelated changes survive.
- decision: Implemented in Phase 1 with a 15-second button and server-side conflict checks. See decision 0002.

### Review new games once

- title: Review new games once
- date: 2026-12-25
- proposer: AI
- problem: A time-based list cannot distinguish a new game that still needs a decision from one already reviewed.
- evidence: Recently added covers 30 days. The current Steam settings leave automatic queue insertion off.
- proposed change: Keep a separate unreviewed list. Offer Play, Queue, Later and Keep in library. Start with future imports and allow the player to opt into older additions.
- affected files: src/db/schema.ts, src/lib/db/repository.ts, src/components/dashboard/play-board.tsx
- risk level: medium
- rank: P2
- input level: user required
- acceptance criteria: A purchase appears once, survives later syncs and stays visible until handled. A reviewed game stays reviewed across devices. Existing libraries are not turned into a new task list.
- decision: Implemented in Phase 2 for new imports. Older games remain accessible via Recently added and library search. No historical review tasks were created. See decision 0002.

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
