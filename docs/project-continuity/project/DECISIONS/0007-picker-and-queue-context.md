# Keep browsing separate from saved game choices

Date: 2026-12-26
Status: Accepted

## Context

The player wants to act directly on a recommendation, try several Mac games independently and resume browsing a long queue after reading details.

## Decision

- Steam links have no tracker side effects. Use PC install evidence for PC alone. For unknown installations, Deck and Mac, open the game's Steam library page.
- Use the existing rotation transaction for Start and Swap. Check eligibility and locks again on submit. At capacity the player chooses which solo game leaves. Preserve any Bedtime membership.
- Discover games from known Mac listings on request. Append only the selected games to Bedtime in a single reversible edit. Leave the main queue, locks, deferrals and rotations alone.
- Keep return context in the current browser tab, scoped to the account and view. Locate the same game by ID when possible. Never restore selections or pending actions.

## Consequences

Browsing, jumping and handing off to Steam leave the previous Undo available. Starting, swapping and adding a group each produce one undoable change. Returning to a list can fall back to ordinary navigation when browser storage is unavailable. No migration or background job is needed.
