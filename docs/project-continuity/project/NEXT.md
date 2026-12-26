# Next

## Recommended Next Action

Review the [December 25 roadmap](PROPOSED_CHANGES.md#roadmap-for-review) with the owner. The first proposal is Undo for moves, swaps, pauses and deferrals. After selection, test a stale reversal against a second edit before building the control.

## Current Work Mode

The requested Home, queue and Steam refresh changes are implemented. Before the next change, check the next scheduled Steam result in `sync_runs` for a successful library run and compare its timing with the previous one. Keep this read-only. A manual sync inside the configured interval may make a scheduled run unnecessary. Further product changes remain proposals until selected.

## Boundaries

- Keep continuity updates factual and scoped to changed project knowledge.
- Do not add app AI functionality unless the user explicitly asks for it.
- Do not change secrets, credentials, Supabase configuration, production behavior, project goals, or destructive/archive rules without explicit user input.
- Keep the full reusable Project Continuity spec out of this repo unless the user asks for a broader install.
- Preserve the root `AGENTS.md` follow-through loop: relevant validation, commit, push, Vercel deployment status, and live page verification.

## Continue Prompt

Use this prompt to resume:

```text
Continue the Steam Backlog Tracker project. Read AGENTS.md first, then docs/project-continuity/project/project-continuity.yaml, PURPOSE.md, STATUS.md, NEXT.md, USER_INPUT.md, HANDOFF.md, DECISIONS/README.md and relevant decisions, docs/project-continuity/spec/SELF_IMPROVEMENT.md, and PROPOSED_CHANGES.md. Make the requested change, keep continuity updates factual, run relevant validation plus npm run continuity:check, then commit, push, and verify the Vercel deployment unless explicitly told not to.
```
