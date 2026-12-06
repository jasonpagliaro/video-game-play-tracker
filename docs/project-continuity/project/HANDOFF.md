# Handoff

## Current Handoff

The Game Backlog Manager workspace tracks the existing GitHub repository. Resume at the [latest implementation results](STATUS.md#recently-completed) and [next action](NEXT.md). PURPOSE links to the original chat and screenshot.

Active dashboard Steam handoff actions now reflect each game's installed flag: uninstalled games keep Install available while Launch is disabled, and installed games show Installed while Launch is available.

The dashboard Library metric now renders active queue count over total library count, with a compact progress meter that fills as games are removed from the queue.

The Project Continuity System MVP files, self-improvement policy, proposal queue, and local continuity validator are installed.

Before changing the project, read `AGENTS.md`, the continuity YAML, purpose, status, next action, user-input gates, handoff notes, decisions, self-improvement policy, and proposal queue.

## How To Resume

1. Read `AGENTS.md`.
2. Read `docs/project-continuity/project/project-continuity.yaml`.
3. Read purpose, status, next action, user-input gates, handoff notes, decisions, self-improvement policy, and proposed changes.
4. Work only inside approved scope and preserve the repo-specific validation/deploy follow-through rules.
5. End by updating changed continuity files and running `npm run continuity:check`.

## Session-End Updates

Update only facts that changed:

- `STATUS.md` for current state.
- `NEXT.md` for the next recommended action.
- `HANDOFF.md` for resume notes.
- `USER_INPUT.md` for open or resolved gates.
- `DECISIONS/` for durable accepted decisions.
- `PROPOSED_CHANGES.md` for evidence-backed, actionable improvement ideas.

## Current Blockers

None.
