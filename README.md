# Steam Backlog Tracker

A personal Steam backlog execution tool built with Next.js App Router, TypeScript, Tailwind CSS, shadcn/ui, Supabase Auth, Supabase Postgres, and Drizzle.

Track your Steam library, playtime and achievements, import CSV records and manage solo and co-op rotations. The main queue supports drag-and-drop, deferrals and Undo. Bedtime keeps a separate list for Mac sessions.

## Setup

Prerequisites:

- Node.js 20
- npm 10
- A Supabase project
- A Steam Web API key for Steam library sync

1. Install dependencies from the lockfile:

```bash
npm ci
```

Use `npm install` only when intentionally changing dependencies. If the local install gets into a bad state, delete `node_modules` and run `npm ci` again rather than adding packages manually.

2. Copy `.env.example` to `.env.local`.
3. Create a Supabase project and fill:
   - `DATABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - `APP_ALLOWED_EMAILS`
   - `STEAM_API_KEY`
   - `CRON_SECRET`
4. Apply the SQL files in `src/db/migrations` in numeric order through `0009_steam_achievements.sql` in the Supabase SQL editor before deploying this version.
5. Run the app:

```bash
npm run dev
```

Without Supabase env vars, local development renders with a placeholder user and empty data so the UI can be inspected.

## Scripts

```bash
npm run dev
npm run continuity:check
npm run lint
npm test
npm run build
npm run db:generate
npm run db:migrate
```

For environment validation after dependency or toolchain changes, run:

```bash
npm test
npm run lint
npm run build
```

For project-continuity documentation changes, run:

```bash
npm run continuity:check
```

Known local environment notes:

- The app is built against the Next.js version installed in this repo. For App Router implementation changes, prefer the local guides in `node_modules/next/dist/docs/01-app/01-getting-started/`.
- The TypeScript target is ES2017, so use `BigInt(...)` instead of BigInt literal syntax.
- Shell paths under App Router route groups, such as `src/app/(app)/import/page.tsx`, should be quoted.
- npm audit can suggest forced breaking changes for framework transitive dependencies. Do not apply `npm audit fix --force` without an intentional upgrade and validation pass.

## Using the tracker

Home shows Now playing and the first games in Up next. Press `/` to search the whole library by name or Steam ID. Use Start or Resume to change the tracker and Launch or Install to open Steam. Swap works even with empty slots. The outgoing game keeps its notes and play history and takes the incoming game's queue position, or the first available spot for an unqueued or deferred replacement.

Open **Filters** beside Up next on Home or Queue. Combine Installed, Co-op, Steam Deck and a total time limit. Installed respects your PC overrides. Co-op looks for explicit Steam co-op features or tags. Playable+ includes Verified. Time limits use your estimate first, then the community main-story estimate. Games with unknown lengths or open-ended play are excluded when you set a limit.

Filters apply to the whole selected list or search before it is split into pages. Now playing and the co-op rotation stay visible when browsing. Your current filters travel with the Full queue link and survive reloads. Each match retains its original queue number. Choose **Clear filters** to see the full order and reorder games again.

In Up next on Home or Queue, drag the six-dot grip onto another unlocked row. The preview shows the new position. Hold near the screen edge to scroll, or press Escape to cancel. Click or tap the grip to enter any position. Use the arrow buttons or focus the grip and press Up or Down to move one available spot. Locked and deferred games stay in place.

The other actions include top, bottom, notes and parking. Skip offers 1, 7 or 30 days plus the configured skip duration. Timed deferrals return automatically when due. Open Later to bring a game back early or revisit parked games. Recently added covers 30 days.

On Home, drag a queued game onto a playing card to swap, or onto Add game to start it in a free slot. Drag a playing card to a queue position to pause it there. Use Select for group moves, deferrals, parking and returns from Later. A group can contain up to 100 unlocked games. Press `?` for shortcuts, `J` and `K` to move between rows and `X` to select.

Use **Undo** within 15 seconds of a board change. Only the latest saved change is reversible. The tracker checks the affected fields before restoring them. General notes, resume notes and Steam progress stay intact.

Use **Add co-op** or the two-person button to maintain a separate co-op rotation. The solo cap still applies to solo games. Each game can be in one rotation at a time. Use **Where I left off** in a game's menu to save a short reminder for the next session.

### Pick a game for this session

Choose **Pick for me** on Home or Queue. Choose PC, Steam Deck or Mac, then set the time you have. Search and filters still apply across the whole queue. **Installed** always refers to the Windows PC. The separate co-op rotation is included only with the co-op filter. From Bedtime, the picker stays within that list.

Each pick explains why it surfaced. Quick sessions favor familiar games, recent play, resume notes and ready PC installs. Longer sessions make room for a fresh start. Estimates cover the whole game. The tracker has no measured session lengths or remaining-time estimates. Deck picks require Steam Verified or Playable status. Mac picks require a Steam Mac listing.

Open a title for details or choose **Next three** to see more. Steam links leave the tracker unchanged. For PC picks, **Launch** or **Install** uses the paired PC's install status. For unknown installs, Deck and Mac, **Open in Steam** opens the library entry.

**Start** moves a game to Now playing. At capacity, **Swap in** asks which solo game to send back to the queue. **Back to picks** cancels without losing the page. Locked titles keep their positions. Starting a Bedtime pick keeps it in Bedtime too.

On an empty Bedtime list choose **Suggest three**, or find it in **Add game** on an existing list. Select Mac picks for a 30-minute session, or use **Select several** in search. Add up to 20 in selection order. Undo reverses the batch without moving the main queue.

In the unfiltered full queue, **Jump to position** skips directly to a numbered row on long lists. Return from a game or reload in the same browser tab to resume your view. When browser storage is available the tracker remembers the tab, search, filters and range, then looks for the same game. Bulk selections are never restored.

### Check in while playing

Open **More actions** on a Now playing or Co-op game and choose **Check in**. You can also start from the game's details. Save **Keep playing** for a quick dated entry. A milestone, thoughts on the session and any of the three ratings are optional. Game details show the latest check-in with the earlier entries collapsed. Your resume note stays separate.

**Pause** in a check-in sends that one game to the end of the main queue. **Park for later** sends it to Later. **Completed** releases games waiting on this one. **Did not finish** requires a reason and keeps those games deferred. Undo reverses the check-in and any linked board changes together.

A dot in the menu marks a check-in due after the configured days or hours of play. The first interval uses the recorded start date. Playtime comparisons start with the first check-in. These cues never change a game's status.

### Defer a game

Open **Skip** on a queued game or **Defer** in a playing game's menu. **Next weekend** means the next Saturday at local midnight, including a full week if today is Saturday. **After I finish** lets you choose another unfinished game. Marking it completed releases the waiting game at its reserved rank. Done for now, parking and Steam activity do not count as completion. In **Later**, change the deferral or choose **Back to queue** to return early.

**Review skips** appears on Queue when a queued game has been skipped at least twice. Clear the skip count to give it a fresh start without changing its rank or wait condition. Short deferrals do not spend the regular skip budget.

### Try games on a MacBook

Go to **Queue → Bedtime** or choose **Add to Bedtime** in a game's menu. Search the library by name or Steam ID. **Mac listed** uses Steam's platform information. Older releases may still be incompatible with your Mac. Past Mac play is shown separately. You can add any title, even if its listing is unknown.

Use the grip, arrow buttons or position picker to arrange Bedtime. Launch opens Steam. **Tried** and the short impression are independent of status and resume notes. Removing a game from Bedtime keeps those details for next time. The **Main queue** menu and explicit **Start** or **Swap in** actions in the picker can change the main plan. Undo is available for 15 seconds after board changes. Impressions are edited directly.

Opening Bedtime or selecting Mac in the picker checks missing Mac listings in up to six batches of 128 IDs. Each Steam request covers at most 32 games. Missing evidence stays unknown and can retry after a day. Regular Steam enrichment also refreshes these listings.

**Inbox** appears when there are games to review. It combines new Steam imports and recent play outside both rotations. The regular Steam sync compares consecutive observations from the same account. A new session timestamp or a recent increase of at least ten minutes can trigger a suggestion. It never starts a game for you. Keep or Dismiss clears the suggestion, and the other actions let you play, queue or park the game. Existing libraries start reviewed.

## Routes

- `/` dashboard
- `/rotation`
- `/backlog`
- `/queue` with 25 games initially, or `/queue?view=table` for sorting and bulk edits
- `/stats` for the detailed library, rotation, Deck and queue metrics
- `/completed`
- `/dnf`
- `/ongoing`
- `/parking-lot` redirects to `/ongoing`
- `/import`
- `/settings`
- `/games/[id]`
- `/login`

## CSV Import

The importer supports flexible column names and maps the discovered Steam export shape:

- `game` -> title
- `id` -> Steam app id
- `hours` -> playtime minutes
- `last_played`
- `release_date` -> release year
- review score columns into Steam review metadata
- `steam_deck` -> Steam Deck compatibility category

Imports upsert by Steam app id when present, otherwise normalized title. Manual status, notes, DNF decisions, queue position, and manually edited category/finish-style decisions are preserved on update.

## Steam Library Sync

The Steam sync accepts a SteamID64, `steamcommunity.com/profiles/:id` URL, `steamcommunity.com/id/:vanity` URL, SteamID2, SteamID3, or raw vanity name. It uses `STEAM_API_KEY` server-side to resolve vanity profiles, read the player summary, and pull owned games.

This sync imports library-level data plus best-effort Steam Store metadata: app id, title, total and platform playtime, last played, owner SteamID64, Store genres/categories, release year, review score, Steam Deck compatibility category/criteria, ProtonDB community tier/confidence/report count, and sync timestamps. Store metadata and Deck playability failures do not block library sync, and the app does not use AI.

Steam libraries must be visible to the API. Empty/private-library results are safe: applying one will not mark existing owned games as missing from the latest sync.

## Scheduled Steam Refresh

The app includes a secured Vercel Cron route at `/api/cron/steam-refresh`. It refreshes saved Steam accounts when their per-user Settings cadence is due. The cadence is configured as days plus hours, defaults to 1 day, and is enabled by default after a Steam account has been synced.

Set `CRON_SECRET` in Vercel. The cron route requires `Authorization: Bearer $CRON_SECRET`. The schedule in `vercel.json` runs once daily in the 09:00 UTC hour. For intervals of at least 24 hours the daily job compares whole hours so a slight shift in start time cannot cost an extra day. Opening Home can catch up an overdue check, including shorter intervals. There is no background timer in the browser.

**Sync now** checks saved, enabled Steam accounts on demand even when automatic checks are off. The authenticated `POST /api/import/steam/refresh` uses the signed-in user's saved profile and import preferences. Each refresh checks the entire owned library and processes up to 200 games per database batch. Only new titles qualify for automatic queue insertion.

### Steam Deck picks

**Pick for me** on Steam Deck includes only Verified or Playable games. Playable picks highlight a Steam warning when available, such as small text or controller setup. Game details separate the Steam Deck rating from ProtonDB's general Linux summary. A high Linux rating alone cannot establish Deck support or a working workaround.

The tracker dates each source separately as it receives new ratings. A check at least 90 days old gets an age warning. A previous combined update date cannot establish a recent check for either source. Weak or missing confidence, a missing count or fewer than two reports limits how much weight to give a Linux summary.

### Achievements

Open a game's **Steam and progress** section to see its unlocked count, total, percentage and source. The Steam date is the last successful achievement check. If Steam returns private, incomplete or unavailable data or a request fails, the previous result stays visible alongside the latest check status. CSV progress stays available until Steam supplies a usable result. Even 100% leaves completion, rotations and queue order up to you.

After a successful Steam import, automatic refresh or **Sync now**, the tracker checks up to 12 games. Current games and games with new activity get priority. Background checks favor games you've played. **Sync now** reports the batch result. See **Settings** under **Steam library** for overall coverage and the latest update.

Previewing a profile skips achievement checks. Each Steam account can start one batch every five minutes. Up to three requests run at once within a shared six-second budget. Library sync can still succeed when Steam statistics are unavailable.

### Metadata and estimates

Scheduled and manual refreshes request up to 32 Store Browse records at once, starting with new titles. At most eight get individual ProtonDB or fallback Deck requests. Persisted attempt and success dates give untried, failed and stale games a turn. Failed records become eligible after a day, incomplete records after seven days and complete records after 21 days. The batch limit can extend those intervals. Review scores are the Steam positive percentage. Steam's ranked tags provide broad genre hints where published genres are absent. Unknown compatibility never replaces an official verdict. Check Settings for coverage.

The existing protected cron also streams the [Game Gauntlets catalog](https://github.com/leinstay/steamdb) about once a month for enabled accounts. The compressed download was about 59 MB in December 2026, shared across due accounts, outside the ownership transaction. It sends no library data. It accepts positive HowLongToBeat main-story hours for single-player entries with matching Steam IDs and URLs, dropping duplicate Steam IDs and ambiguous Steam-to-HowLongToBeat links. These community estimates can be wrong. Saved hours take precedence, open-ended games remain ongoing, and failures retain the previous estimate. The catalog is never downloaded while opening the board or using Sync now.

### Windows installation detection

From the project folder on the PC that runs Steam, use Windows PowerShell as the player. The script targets the production tracker. Forks must change its destination first.

1. Preview the IDs with `./scripts/steam-installations.ps1 -ScanOnly`.
2. In Settings, open the PC connection under Steam library. Create a key and paste it at the hidden prompt after running `./scripts/steam-installations.ps1 -Install`. Keep the key private. Replacing it invalidates the old key.
3. Check Settings for the last report and matched count. Use `./scripts/steam-installations.ps1 -SyncNow` to force a report. Steam library Sync now is separate.

The per-user Windows task checks Steam manifests every 30 minutes while signed in. It reports app IDs on changes and daily. It skips incomplete or empty scans. It keeps its script, local state and Windows-protected key under `%LOCALAPPDATA%\GameBacklogManager\SteamInstallations`. Server-side storage contains a digest and the latest matched app IDs for the paired Steam profile. The upload endpoint cannot edit games. Manual installed and uninstalled choices win until you choose **Use PC detection** in the game's menu. Before detection, the tracker could distinguish only positive flags from the default false, so existing positive flags are pinned.

To disconnect, choose Disconnect in Settings and run `./scripts/steam-installations.ps1 -Uninstall` on Windows. To update the task, rerun setup with a replacement key. The synthetic scanner checks run with `./scripts/steam-installations.test.ps1`.

## Deployment

Deploy on Vercel with the same env vars from `.env.example`. Configure Supabase Auth redirect URLs for the production domain and preview URLs. Run migrations before promoting a production deployment.
