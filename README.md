# Steam Backlog Tracker

A personal Steam backlog execution tool built with Next.js App Router, TypeScript, Tailwind CSS, shadcn/ui, Supabase Auth, Supabase Postgres, and Drizzle.

Phase 1 includes Steam library sync, scheduled Steam refresh, CSV import, backlog views, status transitions, active rotation limits, replacement workflow, queue ranking, drag-and-drop, category-aware queue insertion, settings, and core tests. Achievements sync, check-ins, milestones, and AI recommendations are intentionally deferred to later phases.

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
4. Apply the initial SQL migration in `src/db/migrations/0000_initial.sql` through Supabase SQL editor or `npm run db:migrate`.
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

In Up next on Home or Queue, drag the six-dot grip onto another unlocked row. The preview shows the new position. Hold near the screen edge to scroll, or press Escape to cancel. Click or tap the grip to enter any position. Use the arrow buttons or focus the grip and press Up or Down to move one available spot. Locked and deferred games stay in place.

The other actions include top, bottom, notes and parking. Skip offers 1, 7 or 30 days plus the configured skip duration. Timed deferrals return automatically when due. Open Later to bring a game back early or revisit parked games. Recently added covers 30 days.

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

**Sync now** checks saved, enabled Steam accounts on demand even when automatic checks are off. The authenticated `POST /api/import/steam/refresh` uses the signed-in user's saved profile and import preferences. Each refresh checks the entire owned library, processes up to 200 games per database batch and limits optional store and Deck requests to eight titles, prioritizing additions. Only new games qualify for automatic queue insertion. Existing choices and prior metadata survive a missing optional response.

## Deployment

Deploy on Vercel with the same env vars from `.env.example`. Configure Supabase Auth redirect URLs for the production domain and preview URLs. Run migrations before promoting a production deployment.
