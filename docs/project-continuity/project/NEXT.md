# Next

## Recommended Next Action

Review [4A, Act on a pick](PROPOSED_CHANGES.md#act-on-a-pick) first. Keep Steam handoff separate from changing the rotation. The other two proposals cover starting a Bedtime list and returning to a deep queue result. Wait for selection before implementing them.

## Current Work Mode

Phases 1 through 3D, active-game check-ins, Steam achievement refresh and Deck accuracy are implemented. After the next scheduled refresh, check the first achievement batch, independent Deck dates and the latest PC report. Mac listing coverage has been checked.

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
