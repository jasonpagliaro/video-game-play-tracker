# 0002. Play board and review workflow

Date: 2026-12-25

Status: Accepted

## Context

The owner selected Phases 1 and 2. A game session with friends should leave the solo cap alone. A Steam update should surface purchases and recent play without taking over the player's rotation.

## Decision

Keep `current_rotation` for solo play. A separate `coop_rotation` flag is mutually exclusive with solo membership and queue rank. Co-op has no configured cap. Store the resume note independently of general notes. Review flags live on games, start false for existing rows and change only with new evidence or player decisions. Reuse the scheduled and manual Steam library requests.

Under the existing per-user transaction lock, save one short-lived change per owner in `board_undo`. Show the Undo button for 15 seconds and accept the token for 30 seconds to allow for latency. Restore only affected fields after checking for newer edits and conflicting ranks or capacity.

## Consequences

Apply migration 0005 before deploying. The app needs no extra credentials or background jobs. A subsequent board change replaces the previous Undo opportunity. An expired row cannot be replayed and is overwritten on the next recorded change. Keep notes and playtime out of change records.
