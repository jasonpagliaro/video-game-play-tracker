# Next

## Recommended Next Action

Review [achievement refresh](PROPOSED_CHANGES.md#refresh-achievements-without-losing-prior-evidence) with the owner before implementation. Preserve prior evidence when Steam returns a private or incomplete result.

## Current Work Mode

Phases 1 through 3D and active-game check-ins are implemented. PC pairing and the December 26 daily ownership check were verified. The next read-only follow-up is to check Mac listing coverage after the first signed-in Mac pick or Bedtime visit and confirm a subsequent scheduled PC report.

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
