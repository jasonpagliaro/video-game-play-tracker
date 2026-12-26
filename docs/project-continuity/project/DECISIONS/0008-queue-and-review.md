# Review queue moves and keep Steam evidence separate

Date: 2026-12-26
Status: Accepted

## Context

A selected rebalance could change unrelated positions. Steam activity sometimes disagrees with the player's status. Both situations require the player to decide what should change.

## Decision

- Preview a persisted sort before applying it. Compute moves on the server and check the same scope, positions and moves again under the rotation lock. Only the chosen movable ranks participate. Protect locks, pins, deferrals, missing games and ineligible records.
- Keep the existing last-change Undo. Restore changed fields only after checking current values, slot ownership and capacity. Reject stale edits. Changing the import file discards the prior preview.
- Keep personal status and recorded time distinct. Show missing Steam evidence and conflicting observations in an optional Library review. Leave status, classification, priority and rank untouched on read.
- Use saved or main-story estimates for time filters and sorting. Label rough guesses and omit them from those decisions. Keep open-ended games open-ended.
- Distinguish first check-ins without a baseline from elapsed intervals. Never use lifetime minutes as recent play or fabricate a start date.

## Consequences

A new board change replaces the previous Undo. Cancelling a preview leaves it intact. A missing game can retain its queue position while remaining out of rotation suggestions. The player can leave any difference unresolved. No schema changes are required.
