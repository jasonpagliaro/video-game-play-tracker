# Purpose

## Project

Steam Backlog Tracker is a personal Steam backlog execution tool built with Next.js App Router, TypeScript, Tailwind CSS, shadcn/ui, Supabase Auth, Supabase Postgres, and Drizzle.

This repository uses Project Continuity System `0.1.0` for durable local project memory and a controlled self-improvement loop.

## Intended Users

- The project owner returning to backlog-tracker work after time away.
- AI agents starting without chat history.
- Maintainers handing work between sessions.

## Product Purpose

The app helps execute a Steam backlog rather than only catalog it. It supports Steam library sync, scheduled refresh, CSV import, backlog views, status transitions, active rotation limits, replacement workflow, queue ranking, category-aware queue insertion, settings, and core tests.

AI recommendations are intentionally deferred. Current product behavior should stay deterministic unless the user explicitly asks to add AI functionality.

## Product requirements

The original CSV tracker grew into a request for a reusable Steam profile-based web application. The product should help players decide what to play and when to finish, pause, abandon or revisit it. See the original requirements and dashboard screenshot in [Game Backlog Tracker Setup](https://chatgpt.com/c/6a36ce96-3ee0-83e8-b845-9ac1beac5174).

- Default to five active games with a configurable cap. Track installations separately. A purchase may replace an active game by choice.
- Keep co-op sessions separate from the solo limit. Preserve a short return note across rotations, make board decisions reversible, and let players review new games or Steam activity without automatically switching what they play.
- Account for category abundance across the whole eligible queue, including its tail. Keep the current rotation varied and respect manual selections, interest and existing progress.
- Refresh ownership, additions, playtime and achievements for a selected Steam profile while preserving player decisions.
- Track status, milestones and check-ins. Represent open-ended games separately. Make duration estimates, progress evidence and Steam Deck compatibility understandable.

## Success

A new session can answer:

- What is this project?
- What is true now?
- What should happen next?
- What is blocked on user input?
- What decisions should not be re-litigated?
- Which improvement ideas are evidence-backed and actionable?

## Continuity Success

Continuity succeeds when future work starts from the canonical files in `docs/project-continuity/project/`, preserves the repo-specific `AGENTS.md` deploy and validation loop, and ends with changed continuity facts updated.
