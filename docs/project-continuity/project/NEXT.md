# Next

## Recommended Next Action

Review [Phase 3B](PROPOSED_CHANGES.md#smarter-deferrals-and-queue-health) with the owner. The [MacBook Air bedtime queue](PROPOSED_CHANGES.md#macbook-air-bedtime-queue) is a separate proposal to consider alongside it. Confirm which explicit actions should affect the main queue before implementing that proposal.

## Current Work Mode

Phases 1, 2, 2.5 and 3A are implemented. PC pairing was verified. The December 26 metadata backfill and first scan were separate from ownership sync. When due, verify the next successful library run in `sync_runs` read-only and a subsequent scheduled PC report. A manual sync inside the configured interval may make a scheduled run unnecessary.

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
