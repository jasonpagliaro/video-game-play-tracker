# Next

## Recommended Next Action

Verify PC pairing and the next daily Steam check in Settings and the database. Then review [Phase 3](PROPOSED_CHANGES.md#roadmap-for-review) with the owner. Start with filters for installed, co-op and verified Deck titles that preserve queue order. Main-story hours do not measure session length.

## Current Work Mode

Phases 1, 2 and 2.5 are implemented. The December 26 metadata backfill and first scan were separate from ownership sync. When due, verify the next successful library run in `sync_runs` read-only. A manual sync inside the configured interval may make a scheduled run unnecessary. For PC detection, confirm a new report from the scheduled task. Phase 3 is queued for review.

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
