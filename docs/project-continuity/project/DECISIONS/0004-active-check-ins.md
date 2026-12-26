# 0004. Active-game check-ins

Date: 2026-12-26

Status: Accepted

## Context

The owner wants a lightweight way to decide whether to continue playing, with a dated milestone visible after a refresh. The existing schema required all three ratings. Solo and co-op games share the same queue safeguards.

## Decision

Allow a check-in for either active rotation. Save the decision and a snapshot of recorded playtime. Keep milestone text, session notes and each rating optional and separate from general notes, resume notes and Bedtime impressions. Never populate missing ratings. A due indicator uses the configured time or playtime interval. Nothing moves on a schedule.

Keep playing leaves the board unchanged. Pause from a check-in appends the game after all main ranks including deferrals. The separate Pause and queue first command retains its existing behavior. Parking, completion and dropping follow the existing status rules. Only completion releases dependencies.

## Consequences

Apply migration 0008 before deployment. Keep writes inside the same per-owner transaction as the board change. Reject a stale rotation or prior check-in ID. Undo links to the check-in by ID and reverses both the decision and its linked milestone. A conflicting board edit cancels the reversal. No new scheduled job or credentials are needed.
