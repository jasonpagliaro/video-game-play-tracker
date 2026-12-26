# Keep picking separate from editing

Date: 2026-12-26
Status: Accepted

## Context

Reopening the picker lost the current page. A Deck filter could override the selected device. Home and Rotation offered similar actions with different effects on game status.

## Decision

- Carry recognized board filters in links between Home and Queue and back from their tools. The advanced table and rotation suggestions continue to work on the full queue. Make the scope clear before changes.
- Keep device and session length in browser storage under an account-specific key. Use a separate key for Bedtime. Keep search, page and return context in the tab. If storage is unavailable, browsing and cancellation still work in the open view.
- Resolve the selected title against current eligible games on return from details. Fall back to a valid page if it disappears. Never persist a pending swap, edit or selection.
- Start moves the chosen game to Now playing and marks it In Progress. Add and Fill preserve status. A single rotation suggestion needs only its own Add action. Keep the active table available on demand.

## Consequences

Preferences do not travel between browsers. Clearing a chip changes the board and the suggestions together. Browsing makes no changes to saved ranks, user decisions or the recommendation algorithm. No migration is needed.
