# Next

## Recommended Next Action

Review [Deck recommendation wording](PROPOSED_CHANGES.md#qualify-deck-recommendations) with the owner. Compare a weak community report, an unknown official rating and a conflict between sources before changing labels.

## Current Work Mode

Phases 1 through 3D, active-game check-ins and Steam achievement refresh are implemented. Check achievement coverage in Settings after the next successful sync. Other read-only follow-ups are Mac listing coverage after a signed-in Mac pick or Bedtime visit and confirmation of a subsequent scheduled PC report.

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
