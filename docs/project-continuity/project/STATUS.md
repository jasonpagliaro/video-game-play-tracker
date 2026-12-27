# Status

Version: `0.1.0`

## Current State

Project Continuity System MVP files plus the self-improvement policy and proposal queue were installed on `2026-07-07`.

The continuity install is documentation and validation only. It does not change app behavior, dependencies, database schema, deployment configuration, Supabase configuration, Steam sync behavior, or Vercel Cron behavior.

## Known Facts

- The app is a Next.js `16.2.9` App Router project with React `19.2.4`, TypeScript, Tailwind CSS, shadcn/ui, Supabase, Drizzle, and Vitest.
- The project is deployed on Vercel. The reliable live production alias is `https://video-game-play-tracker.vercel.app`.
- Local setup uses Node.js 20 and npm 10 with `npm ci` as the preferred recovery path when dependencies are missing or corrupt.
- The normal app validation commands are `npm test`, `npm run lint`, and `npm run build`.
- Continuity validation is `npm run continuity:check`.
- Root `AGENTS.md` remains authoritative for Next.js docs, dependency recovery, validation, commit, push, and Vercel verification follow-through.
- The app currently avoids direct AI functionality; AI recommendations are deferred until explicitly requested.

## Recently Completed

### December 27, 2026

- Phase 5D compared 21 scenarios on a read-only snapshot of 678 games. Phases 6A and 6B revise session ranking and add Balanced, Continue, Something new and Surprise me. See [decision 0010](DECISIONS/0010-picker-intent.md).
- Before deployment, compared the new recommendations with `c309386` on identical inputs. All 84 scenario and intent combinations passed eligibility and paging checks across 19,028 returned positions. Balanced and Surprise me retained the full eligible pools. The same two-hour PC candidate ranked eighth with or without its 3.1-hour estimate. The most frequent winner led seven of ten PC and Deck presets, down from ten.
- All 323 tests, lint and production build passed. An isolated Edge session exercised desktop and 320 and 390 px layouts, including paging, shuffle, canceling a swap, filtered empty results and Bedtime. No database migration or write logic changed.

### December 26, 2026

- Phase 5C keeps Home and Queue filters through board navigation, labels Sort and separates Start from rotation management. The picker displays removable search and filter chips and returns to the selected title from game details. See [decision 0009](DECISIONS/0009-picker-context.md).
- All 309 tests, lint and the production build passed locally. Edge checks used synthetic games on desktop and at 320 and 390 CSS pixels, including reopening page two, cancelling a swap, clearing a filter, single-result search, Bedtime and a single rotation suggestion. No changes to recommendation scoring, persisted actions, database schema or sync schedule.

- Phase 5A adds scoped previews and stale checks for persisted sorts, protects hidden selections and invalidates CSV previews on file changes. The existing single-step Undo now covers table bulk edits, pinning, rotation management and sorting.
- Phase 5B separates Steam evidence from personal decisions. Library review is optional and read-only. Home distinguishes a first check-in from one already due. Stats identify queue share, distinct outcomes and the location of category clusters. [Decision 0008](DECISIONS/0008-queue-and-review.md) records the boundaries.
- Local validation passed all 305 unit and component tests, lint, the production build and all ten PostgreSQL suites. A synthetic 611-game queue exercised preview, cancellation, stale rejection, protected positions, atomic capacity checks and restoration of saved values after Undo. No migration, reclassification, backfill or scheduled job is part of this release.

- Production checks on revision `6796680` verified preview and cancellation for 609 full-queue moves and two selected moves, hidden-selection blocking and 262 unique review records. Browser checks also exposed a date mismatch on table pages when an evening play session fell on the next UTC day. The shared date renderer uses UTC for the initial render and the player's local date after hydration. A UTC-to-Denver regression test covers the boundary.
- Phases 4A–4C add Steam shortcuts and explicit Start or Swap inside the picker, Mac discovery and batch additions inside Bedtime, and return navigation and a position jump for long queues. [Decision 0007](DECISIONS/0007-picker-and-queue-context.md) covers the behavior. No schema change.
- Windows and an isolated preview passed 298 unit and component tests, lint, the production build and continuity validation. All nine PostgreSQL suites passed with an isolated database. Chromium with synthetic games checked picker swap cancellation, jump and return to a deep row and adding two Mac suggestions at 320, 390 and 1280 px. Steam client launches were not exercised.

- Deck picks continue to require Verified or Playable. They can show a specific Steam warning or a conflicting Linux rating. Cards and details qualify sparse, pending, conflicting and older results. Steam and ProtonDB checks now have independent dates in the existing metadata, populated on future syncs. Within the existing Store batch the eight detailed checks prioritize unattempted and least recently attempted games.
- Before release, 73 games lacked an official category. Of the 32 with Gold or Platinum Linux summaries, 19 had low confidence, three good, nine moderate and one strong. Another 60 games rated Unsupported by Steam had Gold or Platinum Linux summaries. Mac support was known for 664 titles, with 277 listed and none in Bedtime.
- Validation passed 287 unit tests, nine disposable PostgreSQL suites, lint and a local production build with bundled Geist fonts. Headless Chrome exercised the real picker, ratings and detail components with synthetic evidence at 320, 390 and 1280 pixels. The tests checked caveats, eligibility and horizontal fit. No physical Deck was used.

- Successful Steam imports and automatic or manual refreshes can check up to 12 games for achievements. Game details distinguish CSV progress, the last accepted Steam counts and any later failed check. Settings shows coverage. Migration 0009 keeps Steam counts separate by account and app. Achievement checks leave status, manual choices and both queues untouched.
- The achievement release passed 269 unit tests, nine disposable PostgreSQL suites, lint and the local production build using bundled Geist fonts. Simulated Steam responses covered separate profiles, superseded refreshes, real zeroes, stronger CSV records, missing data, rate limits and privacy errors. The production baseline was 678 games, 611 ranked and no imported achievement counts. Verify the first live batch after a successful sync.

- Active-game check-ins are available from solo and co-op menus and game details. Dated decisions, optional milestones, notes and ratings persist on the detail page. Check-in Pause appends to the main queue. Undo also reverses the saved entry and its linked milestone. Migration 0008 keeps existing records and allows unrated sessions.
- The check-in release passed 245 unit tests, eight disposable PostgreSQL suites, lint and a local production build with bundled Geist fonts. Chrome on a temporary database verified saving, reloading history, completing a game, releasing its dependency and undoing both, plus mobile DNF validation and co-op pause and Undo. A Bedtime test now checks the two returned app IDs independently of database row order.

- Phase 3D adds **Pick for me** to Home, Queue and Bedtime. It explains up to three eligible games per page using interest, play history, queue position, device evidence and session budget. Bedtime stays Mac-only. Other views honor search and board filters. Picking and paging do not change game decisions or ranks. Selecting Mac can fill missing platform metadata through the existing Bedtime lookup.
- All 238 unit tests, lint and a local production build passed using bundled Geist fonts for the offline build. Chrome checks on a seeded board at 1280, 390 and 320 px covered changing devices and time, paging, keyboard selection, closing, focus return and unchanged board order. Mac support was unknown across 678 games before the first signed-in check.

- Phase 3B adds next Saturday and completion-based deferrals. The optional Queue review appears for games skipped at least twice. Bedtime has separate ranks, trial marks, impressions and explicit actions for the main queue. Mac support uses Steam platform evidence and can fill on the first signed-in visit. Migration 0007 was applied to production. Before and after checks matched all 611 queue ranks and locks and the saved player state across 678 titles. The supplemental list started empty.
- Validation passed 226 unit tests, seven disposable PostgreSQL suites, lint and a local build using cached Geist fonts. Seeded browser tests exercised Bedtime on desktop and mobile widths down to 320 px, including drag, trial notes, main moves, starting a game, release on completion, early return and Undo. A simulated Steam response verified bounded Mac updates isolated by account. Production recorded a library check on December 26 at 09:30 UTC.
- Phase 3A adds a single Filters button to Home and Queue. Combine effective PC installation, explicit co-op support, official Steam Deck status and estimated total length. The limits are 3, 5, 10 and 20 hours. The board retains the original queue numbers and hides reorder actions while filtered. Filter changes clear bulk selection and update the URL without a server action. No migration or new background task was needed.
- A read-only check of 611 production queue entries found 12 installed, 215 with co-op support, 197 Verified and 28 Verified with a total estimate of five hours or less. PC pairing was confirmed with 26 matched installations. Browser checks on disposable data covered combined filters, sparse positions, search, clearing, reload, navigation and widths from 320 to 1440 pixels.
- Phase 2.5 replaces failed multi-app Store details calls with Store Browse, maps Steam tags and features, separates Steam review percentages from Metacritic, protects established Deck results and prioritizes new and overdue entries. Migration `0006_steam_enrichment.sql` adds attempt dates, independent community estimates, per-account PC snapshots and explicit installation overrides.
- The production backfill matched 676 of 678 games using exact Steam IDs. It found 671 tag lists, 670 genre lists, 670 review scores, 656 release years, 605 official Deck results and 481 community main-story estimates. Seven queued titles still needed classification. Checksums of all 611 ranks and locks, saved player choices and play history matched before and after. The scan matched 26 installations, including 12 queued games. A snapshot alone does not indicate an active Windows task.
- Steam Store refresh now requests at most 32 entries, including up to eight individual compatibility checks. The existing daily cron can stream a monthly community duration update. The Settings page shows coverage, last PC report and pairing controls.
- Validation included a disposable PostgreSQL backfill with a repeat run and zero protected changes, per-owner permissions, installation overrides, key rotation and revocation, throttled retries and independent duration refresh. Windows scanner tests used synthetic manifests and a read-only local scan.

### December 25, 2026

- Phase 1 adds cross-section swaps, start and targeted pause, group edits up to 100 games, keyboard navigation and a 15-second Undo on Home and Queue. Undo checks affected fields against the latest state, preserves unrelated changes and expires on the server.
- Phase 2 adds a separate co-op rotation, resume notes and a persistent Inbox for new imports and recent Steam activity. Suggestions use existing Steam responses. Opening the dashboard makes no additional Steam request for detection. Existing libraries start reviewed. Migration `0005_play_board.sql` adds four game fields and one owner-scoped undo row per user.
- The five native PostgreSQL suites covered capacity, undo, swaps, group edits and Steam changes including a manual refresh with automatic sync off. Headless Chrome exercised local Next.js actions and database writes for moving, swapping, bulk parking, reversing changes, reviewing the inbox and saving a note through reload. Separate emulated touch checks covered cross-section drag and selection.
- Up next on Home and Queue supports drag-and-drop with a destination number, edge scrolling and Escape to cancel. The grip also opens position entry and supports arrow keys. Browser checks used seeded data, a mouse and emulated touch at widths down to 320 px. An isolated 614-game PostgreSQL test confirmed that drops in both directions preserved locked and deferred ranks and that a stale destination was rejected.
- Home now shows the current games, an available queue, Later and the last 30 days of additions. Search includes games outside the queue. Notes are editable in place. Stats and bulk sorting have separate views.
- Manual rank changes skip locked games and, in the compact list, deferred games. New Steam titles can append without rearranging existing picks. Swaps preserve notes, playtime, installation and start dates. Pause uses the first available queue spot. A timed deferral keeps a queued game's slot and supports early return. Parking uses the player's existing installation preference.
- Production history before the change showed a one-day interval and successful checks every other day from December 17 through 25. The daily cron now compares whole hours, Home catches up when overdue and Sync now checks a saved Steam profile on demand. Optional enrichment is limited to eight titles per check. The next production cron result remains to be observed.
- Validation included an isolated 614-game queue, concurrent swaps and stale requests, a 677-game Steam library plus a new title, and seeded desktop and mobile browser checks with simulated actions. No production records were edited for testing.

### Earlier work

- App requests that can increase rotation membership or change the cap now take a per-user Postgres transaction lock before checking capacity. An isolated database test overlapped two requests for the last slot and verified one addition, rejection of a stale swap, a valid swap and the limit-lowering guard.
- Cards identify game-specific and rough category estimates and label the percentage as estimated time used. Open-ended games remain ongoing even when saved hours exist.
- Brief playtime no longer assigns Short. Existing automatically inferred categories refresh through sync or reclassification. Fill considers the active mix and earlier picks, breaking ties by queue order and honoring locked positions and explicit Force Next selections.

- Steam handoff actions reflect the tracker's installed state. The Library metric now lives on Stats.
- Installed the Project Continuity System MVP file set.
- Added the controlled self-improvement policy and `PROPOSED_CHANGES.md` queue.
- Added a local continuity validator and package script.
- Captured the adoption decision in `DECISIONS/0001-adopt-project-continuity-system.md`.

## Active Improvement Queue

See [ranked proposals](PROPOSED_CHANGES.md).

## Requirements audit

The table below records the pre-change baseline. The implemented follow-up is recorded under Recently Completed.

On December 6, 2026, Vercel reported the audited application revision `ad57bf5` READY in production. The public root redirected to a working login page. Private account data, scheduled job execution and physical Deck behavior were not observed live.

| Area | What exists | Finding |
| --- | --- | --- |
| Queue balance | `queue.ts` ranks the full movable queue using category shares, recent repeats, interest and priority. Tests cover skew, forced runs and locked positions. | Target proportions exclude locked games while placed counts include them. Rotation fill takes the next eligible ranks without evaluating the mix already active. |
| Rotation cap | Default five, configurable. Application checks and a Postgres trigger enforce ordinary additions. Settings guard against lowering the limit below the active count. Full rotations support manual swaps. The screenshot contains three members and two suggestions. | The trigger counts active rows without per-user serialization. Competing transactions can both observe the last slot as available. This risk was identified in code. Adding a game can also mark it installed before any device confirms installation. |
| Steam sync | Manual and scheduled refresh import ownership, new titles, playtime and store metadata. An empty library result preserves existing ownership. Manual classification flags survive refresh. | Achievement data can come from CSV, but Steam refresh does not fetch it. Production cron configuration is daily even when the selected interval is shorter. |
| Completion time | Saved hours take precedence over fixed slot/type estimates. Death Stranding showed 1.2h played and 8.8h remaining, consistent with the ten-hour narrative default. | No title-specific duration import was found. A category fallback can look like a precise game-specific prediction. |
| Progress | Status history, skip limits and parked reassessment exist. Valheim showed 732h and Ongoing. | Numeric progress divides lifetime hours by estimated duration and can exceed 100%. A saved estimate takes precedence even for an open-ended type. Milestones and check-ins have database tables but no complete player workflow. |
| Classification | Titles, store tags, genres and overrides feed type and slot inference. Players can correct either field. Against the Storm showed Needs Type and Short after 17 minutes. | When genre rules miss, brief playtime alone can select Short. A multiplayer tag can outweigh campaign evidence, affecting parking and queue balance. |
| Steam Deck | Official category and criteria plus ProtonDB tier, confidence, reports and freshness are available. The screenshot highlights community evidence. | ProtonDB supplies general per-title summaries. A high tier can produce a strong community label even at weak confidence. |

The original test configuration failed to resolve imports on this Windows checkout and omitted the existing TSX suites. After correcting the configuration, all 132 tests across 24 files passed on Node 24 and npm 11.
