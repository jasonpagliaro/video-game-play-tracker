# Proposed Changes

Actionable project-improvement ideas belong here.

Record only evidence-backed items with a rank and a practical next step. Use the required fields from `docs/project-continuity/spec/SELF_IMPROVEMENT.md`.

When an accepted item does not need a decision record, state that in the `decision` field with the reason.

## Roadmap for review

Updated December 27, 2026. Phase 5D evaluated recommendation quality. Phases 6A and 6B correct the ranking and introduce four picker modes.

| Phase | State | Scope |
| --- | --- | --- |
| 1 | Implemented | [Undo](#undo-the-last-change), drag across sections, multi-select and keyboard shortcuts |
| 2 | Implemented | [Inbox](#review-new-games-once), Steam activity detection, resume notes and separate co-op rotation |
| 2.5 | Implemented | Steam metadata repair and backfill, ongoing enrichment, community duration estimates and Windows installation detection |
| 3A | Implemented | [Filter for tonight](#filter-for-tonight) by installation, co-op, Steam Deck and total length |
| 3B | Implemented | [Smarter deferrals and queue health](#smarter-deferrals-and-queue-health) |
| 3C | Implemented | [MacBook Air bedtime queue](#macbook-air-bedtime-queue) for trying games independently |
| 3D | Implemented | [Personalized suggestions](#personalized-suggestions) on demand by device and available time |
| Follow-up | Implemented | [Active-game check-ins](#add-active-game-check-ins) with optional milestones and ratings |
| Follow-up | Implemented | [Steam achievements](#refresh-achievements-without-losing-prior-evidence) with dated progress and coverage |
| Follow-up | Implemented | [Deck ratings](#qualify-deck-recommendations) with separate Steam and Linux evidence |
| 4A | Implemented | [Act on a pick](#act-on-a-pick) without losing the other suggestions |
| 4B | Implemented | [Try a few games at bedtime](#try-a-few-games-at-bedtime) starting from an empty list |
| 4C | Implemented | [Return to the same queue position](#return-to-the-same-queue-position) after viewing details |
| 5A | Implemented | [Preview and undo queue changes](#preview-and-undo-queue-changes) |
| 5B | Implemented | [Review differences without changing games](#review-differences-without-changing-games) |
| 5C | Implemented | [Simplify duplicated workflows and picker context](#simplify-duplicated-workflows-and-picker-context) |
| 5D | Completed | [Review recommendation quality](#review-recommendation-quality) |
| 6A | Implemented | [Correct ranking defects](#correct-ranking-defects) |
| 6B | Implemented | [Choose a picker intent](#choose-a-picker-intent) |

## Proposed

No open proposals.

## Implemented

### Choose a picker intent

- title: Choose a picker intent
- date: 2026-12-27
- proposer: User
- problem: One mixed list could not express whether the player wanted to resume a game or try something new.
- evidence: In the audit snapshot the 30-minute PC pool of 613 contained seven Continue matches and 351 unplayed matches.
- proposed change: Add Balanced, Continue, Something new and Surprise me with stable pages and explicit reshuffling.
- affected files: game-picker.tsx, picker-context.ts, play-suggestions.ts, play-board.test.tsx
- risk level: medium
- rank: P2
- input level: user required
- acceptance criteria: Preserve filters and eligible pins, show honest empty results and restore intent and order after browsing.
- decision: Implemented with owner approval. See [decision 0010](DECISIONS/0010-picker-intent.md).

### Correct ranking defects

- title: Correct ranking defects
- date: 2026-12-27
- proposer: User
- problem: Total length, old play and forced variety distorted session recommendations.
- evidence: Removing the estimate for the same game raised its two-hour PC rank from 336 to 47.
- proposed change: Use independent session evidence, qualify setup assumptions and limit variety to close matches.
- affected files: play-suggestions.ts, play-filters.ts, play-library.ts, types.ts, repository.ts, picker-intent.test.ts
- risk level: medium
- rank: P1
- input level: user required
- acceptance criteria: Compare against Phase 5D on the same inputs before release. No excluded games, duplicate picks or edits to saved decisions and order.
- decision: Implemented with owner approval. See [decision 0010](DECISIONS/0010-picker-intent.md).

### Review recommendation quality

- title: Review recommendation quality
- date: 2026-12-26
- proposer: AI
- problem: Multiple sources of evidence can disagree when ranking recommendations.
- evidence: Main-story estimates, personal choices, device support and recorded playtime have independent coverage.
- proposed change: Review a fixed set of picks and their explanations with the player before revising ranking.
- affected files: src/lib/backlog/play-suggestions.ts, tests/unit/play-suggestions.test.ts
- risk level: medium
- rank: P3
- input level: user required
- acceptance criteria: Explain the shortlist, respect explicit exclusions and leave ranks and personal choices unchanged.
- decision: Review completed on December 27, 2026. The owner requested phases 6A and 6B.

### Simplify duplicated workflows and picker context

- title: Simplify duplicated workflows and picker context
- date: 2026-12-26
- proposer: AI
- problem: Choosing a game can require switching between the board, advanced table and picker.
- evidence: Home and Queue share PlayBoard, while advanced actions use a separate table. The picker has its own device and time controls.
- proposed change: Walk through choosing and editing the same title across these views. Remove repeated choices and keep relevant filters visible.
- affected files: src/components/dashboard/play-board.tsx, src/components/dashboard/game-picker.tsx, src/components/dashboard/board-navigation.tsx, src/lib/backlog/picker-context.ts, src/components/rotation/rotation-fill-panel.tsx
- risk level: medium
- rank: P2
- input level: user required
- acceptance criteria: Verify clear entry points and preserved filters, return position and cancellation on desktop and mobile.
- decision: Implemented at the owner's request in 5C. See [decision 0009](DECISIONS/0009-picker-context.md).

### Preview and undo queue changes

- title: Preview and undo queue changes
- date: 2026-12-26
- proposer: AI
- problem: Selected rebalance could change the full queue. Hidden selections and stale CSV previews made the affected scope unclear.
- evidence: The table passed a bulk selection into a full queue operation and retained its previous preview after a new file selection.
- proposed change: Require an exact preview before sorting, reject hidden edits, clear replaced previews and reuse conditional Undo.
- affected files: src/components/backlog/game-table.tsx, src/lib/backlog/queue.ts, src/lib/db/repository.ts, src/lib/db/board-undo.ts, src/components/import/csv-import-panel.tsx
- risk level: high
- rank: P1
- input level: user required
- acceptance criteria: Test a two-game rebalance in 611 positions, stale previews, protected slots, replaced files and exact restoration.
- decision: Implemented at the owner's request in 5A. See [decision 0008](DECISIONS/0008-queue-and-review.md).

### Review differences without changing games

- title: Review differences without changing games
- date: 2026-12-26
- proposer: AI
- problem: Status, elapsed time and achievement evidence can be mistaken for one another. Active games can lack a first check-in baseline.
- evidence: The audit found active games without a start date, Steam playtime on Not Started records and a missing Steam game still offered for play.
- proposed change: Label each source, surface check-ins, flag missing evidence, clarify statistics and offer an optional review.
- affected files: src/lib/backlog/record-review.ts, src/lib/backlog/check-ins.ts, src/lib/backlog/play-library.ts, src/lib/backlog/dashboard.ts
- risk level: medium
- rank: P1
- input level: user required
- acceptance criteria: Leave differences intact, distinguish a missing baseline from a due check-in, verify warning scope and align estimates.
- decision: Implemented at the owner's request in 5B. See [decision 0008](DECISIONS/0008-queue-and-review.md).

### Act on a pick

- title: Act on a pick
- date: 2026-12-26
- proposer: AI
- problem: Choosing a suggestion means leaving the picker to take action. Returning to the previous group takes more navigation.
- evidence: GamePicker renders a detail link for each suggestion and resets the page on open. PlayBoard already has Steam handoff, rotation and swap controls.
- proposed change: Offer a Steam shortcut beside each suggestion and a separate Start or Swap action using the existing rotation controls. Prefer a device-neutral Steam link outside the paired PC.
- affected files: src/components/dashboard/game-picker.tsx, src/components/dashboard/play-board.tsx, tests/unit/play-board.test.tsx
- risk level: medium
- rank: P2
- input level: user required
- acceptance criteria: Launch and Install leave both queues and rotations untouched. Cancel preserves device, time, page and focus. Starting at capacity requires an explicit swap. Existing stale checks and Undo work at mobile and desktop widths.
- decision: Implemented in Phase 4A at the owner's request. See [decision 0007](DECISIONS/0007-picker-and-queue-context.md).

### Try a few games at bedtime

- title: Try a few games at bedtime
- date: 2026-12-26
- proposer: AI
- problem: An empty Bedtime list has no suggestions. Adding several games means reopening the dialog for each title.
- evidence: BedtimeQueue only renders GamePicker for a nonempty list. The December 26 library had 277 Steam Mac listings and no Bedtime entries.
- proposed change: Offer three Mac-listed suggestions from the eligible library on request. Let the player select one or more to add to Bedtime together. Keep manual search and the Apple silicon caveat.
- affected files: src/components/dashboard/bedtime-queue.tsx, src/components/dashboard/game-picker.tsx, src/lib/backlog/play-suggestions.ts, tests/unit/bedtime-queue.test.tsx
- risk level: medium
- rank: P2
- input level: user required
- acceptance criteria: Empty Bedtime works without setup. Exclude existing picks, deferred games and unknown Mac support from suggestions. Only selected titles enter Bedtime. No main ranks, locks, deferrals or rotation slots change. Undo removes only the new picks.
- decision: Implemented in Phase 4B at the owner's request. See [decision 0007](DECISIONS/0007-picker-and-queue-context.md).

### Return to the same queue position

- title: Return to the same queue position
- date: 2026-12-26
- proposer: AI
- problem: A long queue is awkward to browse after a detail visit or reload.
- evidence: Queue shows 25 games at a time. The tab, query and number of rows shown live in component state. Reaching the end of a 611-game unfiltered list can take 24 clicks. Filters already use the URL.
- proposed change: Restore the originating tab, search, filters, visible range and keyboard focus using a game ID. Add a jump-to-position control for the full queue.
- affected files: src/components/dashboard/play-board.tsx, src/components/dashboard/play-filters.tsx, src/app/(app)/games/[id]/page.tsx, tests/unit/play-board.test.tsx
- risk level: low
- rank: P3
- input level: user required
- acceptance criteria: Return from a deep result on desktop or mobile without repeatedly loading rows. A moved or missing game falls back safely. Never restore bulk selections, issue a reorder or alter saved ranks.
- decision: Implemented in Phase 4C at the owner's request. See [decision 0007](DECISIONS/0007-picker-and-queue-context.md).

### Qualify Deck recommendations

- title: Qualify Deck recommendations
- date: 2026-12-06
- proposer: AI
- problem: A strong-sounding verdict can rely solely on a general Linux tier.
- evidence: The December 26 library included 19 low-confidence Gold or Platinum summaries with unknown Deck status, 38 pending summaries and 60 Unsupported games with Gold or Platinum Linux ratings.
- proposed change: Keep official and community assessments visible separately and qualify weak or stale evidence.
- affected files: src/lib/steam/deck-playability.ts, src/lib/steam/deck-playability-fetch.ts, src/lib/db/repository.ts, src/components/dashboard/deck-playability.tsx, src/components/dashboard/game-picker.tsx
- risk level: low to medium
- rank: P3
- input level: user required
- acceptance criteria: Unknown official status, weak community evidence and conflicting sources have distinct card labels.
- decision: Implemented December 26 at the owner's request. See decision 0006 for source dates, caveats and the existing eligibility rule.

### Refresh achievements without losing prior evidence

- title: Refresh achievements without losing prior evidence
- date: 2026-12-06
- proposer: AI
- problem: Imported achievement totals can become stale.
- evidence: CSV supports achievement fields. Steam's owned games response omits per-title achievement counts.
- proposed change: Add bounded achievement refresh with freshness and unavailable states.
- affected files: src/db/migrations/0009_steam_achievements.sql, src/lib/steam/achievements.ts, src/lib/db/achievements.ts, src/lib/db/repository.ts, src/components/backlog/game-progress-evidence.tsx, src/components/settings/steam-coverage.tsx
- risk level: low to medium
- rank: P2
- input level: user required
- acceptance criteria: New purchases appear once. Private, incomplete or failed responses preserve previous counts, both queues and manual decisions.
- decision: Implemented with per-account progress and bounded checks during Steam sync. See decision 0005.

### Add active-game check-ins

- title: Add active-game check-ins
- date: 2026-12-06
- proposer: AI
- problem: Players can skip suggestions but cannot record a milestone decision during play.
- evidence: Status history and reassessment exist. Phase 1 defers check-ins and milestones.
- proposed change: Use the existing schema for a lightweight continue, pause, finish or abandon check-in.
- affected files: src/db/migrations/0008_active_check_ins.sql, src/lib/db/check-ins.ts, src/lib/db/board-undo.ts, src/components/dashboard/check-in-dialog.tsx, src/components/backlog/check-in-history.tsx
- risk level: low to medium
- rank: P2
- input level: user required
- acceptance criteria: A dated milestone and decision remain visible after refresh. Completed and abandoned games leave active rotation.
- decision: Implemented at the owner’s request. See decision 0004.

### Personalized suggestions

- title: Personalized suggestions
- date: 2026-12-25
- proposer: AI
- problem: Even a filtered queue can leave too many choices.
- evidence: The library already stores interest, status, duration estimates and device information of varying confidence.
- proposed change: Offer three explained picks on demand based on device, session budget, board filters, explicit preferences and play history.
- affected files: src/lib/backlog/play-suggestions.ts, src/lib/backlog/play-library.ts, src/components/dashboard/game-picker.tsx
- risk level: low
- rank: P3
- input level: user required
- acceptance criteria: Explain each pick, respect deferrals, distinguish estimates from confirmed facts and leave ranks unchanged.
- decision: Implemented in Phase 3D at the owner’s request. No separate decision record is needed because this view uses existing board and Mac evidence rules without new persistent state.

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
- decision: Implemented in Phase 3B. See decision 0003.

### MacBook Air bedtime queue

- title: MacBook Air bedtime queue
- date: 2026-12-26
- proposer: human
- problem: The player wants to sample several games at night on a MacBook Air without disturbing the main plan.
- evidence: The owner requested an independent supplemental queue with a way to act on the main queue. Existing installation data comes from a Windows PC.
- proposed change: Offer an optional Bedtime list under Queue with its own order. Reuse each library entry and let the player add or remove it from the list, mark it tried and save a brief impression. Offer explicit actions such as Start, Move up in main queue or Defer. Show Mac compatibility when known and allow manual picks.
- affected files: src/app/(app)/queue/page.tsx, src/components/dashboard/play-board.tsx, src/lib/db/repository.ts, src/db/schema.ts
- risk level: medium
- rank: P2
- input level: user required
- acceptance criteria: Adding, trying, reordering or removing a bedtime pick preserves main ranks, locks, deferrals and rotation slots. Steam activity can update play history. Only a deliberate main-queue action changes the plan, with existing safeguards and Undo. Windows installation data never implies Mac availability. Keep Home free of a new permanent panel.
- decision: Implemented alongside Phase 3B. Main actions are explicit and support Undo. See decision 0003.

### Filter for tonight

- title: Filter for tonight
- date: 2026-12-25
- proposer: AI
- problem: Finding a game for a particular device or group requires browsing individual entries or a wide table.
- evidence: The December 26 backfill found 12 installed and 197 officially Deck Verified games in a 611-game queue.
- proposed change: Combine installed, co-op, official Steam Deck status and estimated total length in one optional menu on Home and Queue.
- affected files: src/lib/backlog/play-library.ts, src/lib/backlog/play-filters.ts, src/components/dashboard/play-board.tsx, src/components/dashboard/play-filters.tsx
- risk level: low
- rank: P2
- input level: user required
- acceptance criteria: Combined filters narrow the list without writing ranks. Clearing them restores every game in its original spot. Unknown Deck status never counts as verified.
- decision: Implemented in Phase 3A. No new decision record was needed because filtering only changes the view and retains the existing queue and rotation rules. Session length, controller preference and mood remain outside this release.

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
