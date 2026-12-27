# Handoff

## Current Handoff

The Game Backlog Manager workspace tracks the existing GitHub repository. Resume at the [latest implementation results](STATUS.md#recently-completed) and [next action](NEXT.md). PURPOSE links to the original chat and screenshot.

Home and Queue share `PlayBoard` and `buildPlayLibrary`. Start and Resume change the rotation. Launch and Install hand off to Steam. The active game overflow menu contains notes, pause, deferred return and completion. Detailed metrics moved to `/stats` and the bulk queue editor is at `/queue?view=table`.

The daily refresh and signed-in Sync now endpoint use the same scheduler. The owner accepts lower frequency when a manual check is available. Preserve that option and avoid unnecessary background polling. Use the [roadmap](PROPOSED_CHANGES.md#roadmap-for-review) for the next review.

Phases 1 and 2 use migration `0005_play_board.sql`. See [decision 0002](DECISIONS/0002-play-board.md) for separate co-op membership, review flags and conditional Undo. Phase 2.5 uses `0006_steam_enrichment.sql`. Start with `src/lib/steam/enrichment.ts`, `store-browse.ts`, `durations.ts` and `src/lib/db/installations.ts`. Keep observation and manual flags separate. See README for Windows setup, credential rotation, checks and removal.

Phase 3A filters are view-only. Trace `src/lib/backlog/play-filters.ts`, `play-library.ts` and the dashboard's `play-filters.tsx` and `play-board.tsx`. Compute positions before filtering and apply pagination after it. Use `tests/unit/play-filters.test.ts` and `play-board.test.tsx` for coverage.

For phases 6A and 6B see [decision 0010](DECISIONS/0010-picker-intent.md). Start with `play-suggestions.ts` for eligibility, scoring and ordering, `play-filters.ts` for setup hints, and `picker-context.ts` for per-tab state. Run `picker-intent.test.ts`, `play-suggestions.test.ts` and `play-board.test.tsx`. Repeat the 5D comparison on the same read-only library snapshot for both versions. Use all five session lengths on PC, Deck and Mac, Mac discovery at 30 minutes, PC co-op at two hours with and without Installed, PC Installed at 30 minutes and two hours, and Deck Verified at one hour. Check every page for duplicates and exclusions. Use a fixed seed for reproducible comparisons. Do not commit player data. In production, test Surprise me, page two, details and Back to picks, then compare saved decisions, ranks and history before and after.

For Phase 5C see [decision 0009](DECISIONS/0009-picker-context.md). Trace `game-picker.tsx`, `picker-context.ts`, `board-navigation.tsx` and `play-filters.tsx`. The navigation tests move a synthetic game between pages before returning from details. On production, open a pick from page two and follow Back to picks. Verify the same game and the original filters. Avoid launching Steam, starting games, filling rotation or applying edits during verification.

For Phases 5A and 5B see [decision 0008](DECISIONS/0008-queue-and-review.md). Inspect `planQueueSort` and `sortUserQueue` in `src/lib/db/repository.ts` with `src/lib/db/board-undo.ts`. Use `tests/integration/phase-five.ts` only on the isolated localhost test database. The UI tests in `tests/unit/phase-five.test.tsx` cover cancelled previews, hidden selections, CSV replacement, check-in baselines and record review. For a production smoke test, cancel the preview and compare the saved queue and decision snapshots. Do not run live write tests.

For Phase 4 see [decision 0007](DECISIONS/0007-picker-and-queue-context.md). Trace picker commands from `game-picker.tsx` through `PlayBoard` to `applyRotationCommand`. Check stale locks, capacity, swap cancellation and Undo with the board workflow tests. Bedtime discovery uses the same eligibility and ranking as the picker with a wider source list. Exercise the batch and its rollback in `bedtime-deferrals.ts`. The return link and tab-local restoration live in `board-navigation.tsx`. Verify deep, moved and missing rows with `board-navigation.test.tsx`.

For Phase 3B and Bedtime see [decision 0003](DECISIONS/0003-bedtime-and-deferrals.md). Follow `src/lib/backlog/deferrals.ts`, `src/lib/db/bedtime.ts`, `board-undo.ts` and migration 0007. The dedicated view is `/queue?view=bedtime`. Keep PC installation separate from Mac listing evidence. Test on a disposable PostgreSQL database with all migrations, including `tests/integration/bedtime-deferrals.ts`.

Phase 3D uses `src/lib/backlog/play-suggestions.ts` and the dashboard's `game-picker.tsx`. Compute suggestions only while open. Keep ordinary board filters, eligibility and device evidence separate from ranking. The Mac picker and Bedtime share `use-mac-listings.ts`. See `tests/unit/play-suggestions.test.ts`, `play-board.test.tsx` and `bedtime-queue.test.tsx`.

Active-game check-ins use migration 0008 and [decision 0004](DECISIONS/0004-active-check-ins.md). Trace `src/lib/backlog/check-ins.ts`, `src/lib/db/check-ins.ts`, `board-undo.ts` and `tests/integration/check-ins.ts`. Keep full journal entries on the game detail page. The board needs only the latest decision summary for each active game.

Steam achievement refresh uses migration `0009_steam_achievements.sql` and [decision 0005](DECISIONS/0005-steam-achievements.md). Trace `src/lib/steam/achievements.ts` for responses and request limits and `src/lib/db/achievements.ts` for selection and storage. Run all ten scripts under `tests/integration`, including `steam-achievements.ts`, against disposable local PostgreSQL with all migrations applied.

For Deck ratings see [decision 0006](DECISIONS/0006-deck-evidence.md). Follow `deck-playability-fetch.ts`, `deck-playability.ts`, `play-library.ts` and `game-picker.tsx`. The picker receives a short caveat. Full criteria stay on the detail page. Check `tests/unit/deck-data.test.ts` and `tests/integration/steam-enrichment.ts` for partial updates.

On December 26 the desktop disconnected during Phase 4. While it was offline, isolated GitHub revisions and Vercel previews allowed validation without advancing main. Set `NODE_ENV=test` for Vitest inside a preview build. The original checkout was reconciled by inspecting the partial changes against the verified parent and the tested files. When the native session returned but Desktop Commander was still offline, starting the existing signed DC Launcher with its normal `--background` startup option restored the saved session. Confirm a fresh device heartbeat and repeat the staging and push dry runs before publishing.

### Windows Git follow-through

On December 26 the native session could edit project files but its staging dry run failed creating `.git/index.lock`. The independently authorized Remote Desktop Commander session on the same Windows host passed the dry run, fetched GitHub main and matched all 249 files at `92e1001d`. The two sessions used different temporary directories.

1. Check the host, account, checkout root, branch, fetch and push URLs, current GitHub commit and existing edits. Test staging with `git add --dry-run -- <scoped-path>`. If native access is limited, check the device connection and repeat the preflight there. Leave permissions and security controls intact.
2. Use the working connection to stage only reviewed changes in the original checkout, verify the staged diff and push normally. Read any background process through completion. Independently compare HEAD, origin/main, GitHub and local changes, then verify the corresponding Vercel deployment and live page.
3. If a release was already pushed through GitHub, fetch and compare first. A clean checkout can fast-forward. When local files already contain the published edits, verify the expected commit, parent, branch, empty staging area and every file before reconciling local Git metadata. Stop on conflicting work. Ask only for the specific missing access or decision if no authorized route can finish.

The Project Continuity System MVP files, self-improvement policy, proposal queue, and local continuity validator are installed.

Before changing the project, read `AGENTS.md`, the continuity YAML, purpose, status, next action, user-input gates, handoff notes, decisions, self-improvement policy, and proposal queue.

## How To Resume

1. Read `AGENTS.md`.
2. Read `docs/project-continuity/project/project-continuity.yaml`.
3. Read purpose, status, next action, user-input gates, handoff notes, decisions, self-improvement policy, and proposed changes.
4. Work only inside approved scope and preserve the repo-specific validation/deploy follow-through rules.
5. End by updating changed continuity files and running `npm run continuity:check`.

## Session-End Updates

Update only facts that changed:

- `STATUS.md` for current state.
- `NEXT.md` for the next recommended action.
- `HANDOFF.md` for resume notes.
- `USER_INPUT.md` for open or resolved gates.
- `DECISIONS/` for durable accepted decisions.
- `PROPOSED_CHANGES.md` for evidence-backed, actionable improvement ideas.

## Current Blockers

None.
