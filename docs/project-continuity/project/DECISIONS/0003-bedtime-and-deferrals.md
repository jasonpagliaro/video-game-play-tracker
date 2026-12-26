# 0003. Bedtime and conditional deferrals

Date: 2026-12-26

Status: Accepted

## Context

The owner wants to try games on a MacBook Air without changing the main queue or taking a rotation slot. Some games should wait until the following weekend or until another game is complete.

## Decision

Keep one game record with a separate per-owner Bedtime rank, tried flag and short impression. Removing a title clears only the Bedtime rank. The Bedtime UI exposes a separate set of labeled main actions using the existing transaction lock, stale checks and conditional Undo. Include the Bedtime rank in those checks. Keep impressions out of undo records, like resume notes. Steam's Mac listing, past Mac play and PC installation are separate evidence.

Reserve a deferred title's queue rank. A deadline and a prerequisite are mutually exclusive. The weekend deadline is the next Saturday at midnight on the player's calendar. A prerequisite must be an unfinished game owned by the same user. Reject self-dependencies and cycles. Release each direct dependent in the completion transaction so Undo can restore those links. A later replay does not reapply a fulfilled condition. Keep manual early return available. Skip review is opt-in and never moves a title automatically.

## Consequences

Apply migration 0007 before the application update. It adds columns, owner-scoped constraints and an invoker-rights completion trigger on the existing games table. Bedtime starts empty. Mac listings fill on demand and during normal Steam refresh. No new credentials, Mac agent or scheduled tasks are required.
