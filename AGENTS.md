<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Game Backlog Manager workspace

On Windows, if the Microsoft Store alias prevents the continuity script from starting through npm, run the same validator with `python scripts/validate_continuity_pack.py`.

Use the repository as the technical source of truth for the existing app. Use chats for requests, screenshots and discussion. Maintain product intent in PURPOSE, verified behavior and known issues in STATUS, ranked improvements in PROPOSED_CHANGES and accepted architectural decisions in DECISIONS. NEXT points to the first actionable proposal. Codex traces the relevant entry points and tests before implementing a selected change. Audit findings remain proposals until selected.

## Publish and Deployment Follow-Through

When implementation work is complete in this repository, automatically finish the loop unless the user explicitly says not to:
- Run the relevant local validation (`npm test`, `npm run lint`, and `npm run build` for app changes).
- Commit the scoped changes and push them to the GitHub remote.
- Confirm local HEAD, the tracking branch and GitHub agree. Check the working tree against its initial state so unrelated edits stay intact.
- Verify the Vercel deployment created from the push, including the deployment status and at least one live page load.

For Windows releases, handle local Git synchronization yourself. Before publishing, verify the checkout, branch, remote and ability to stage with a scoped Git dry run. If the native session cannot create `.git/index.lock`, check the authorized Remote Desktop Commander connection on the same host. Respect each connection's permissions and approval controls. When available, use Git in the original checkout through that connection for the scoped commit and ordinary push. See HANDOFF for verification and recovery. Avoid per-release scripts and routine terminal handoffs.

## Preferred Environment Recovery Path

Use the existing npm lockfile path before adding tools or dependencies:
- Confirm the local runtime first with `node -v` and `npm -v`; this repo is known to work on Node 20 with npm 10.
- If dependencies are missing or the install looks corrupt, run `npm ci` from the repository root. Do not add direct dependencies to fix an install problem unless a source change actually requires a new package.
- If `npm ci` cannot run because of local permissions, keychain prompts, or network restrictions, stop and ask the user to run that exact command, including the error that blocked Codex.
- After a clean install or dependency-related fix, run `npm test`, `npm run lint`, and `npm run build`.
- `npm ls --depth=0` may report a small set of WASM support packages as extraneous after a clean install. If `npm ci` and the validation commands pass, treat that as package-manager noise rather than a reason to add those packages directly.
- Do not run `npm audit fix --force` as an automatic cleanup step. If audit output requires forced breaking changes, inspect the dependency path and choose an intentional upgrade plan instead.

Repo-specific build gotchas:
- Quote shell paths that include App Router route groups, for example `src/app/(app)/import/page.tsx`.
- `tsconfig.json` targets ES2017, so avoid BigInt literals like `2n`; use `BigInt(2)` or `BigInt("76561198000000000")`.
- For App Router or server action work, read the matching local docs under `node_modules/next/dist/docs/01-app/01-getting-started/` before editing implementation code.

<!-- project-continuity:begin -->
## Project Continuity

This project uses the Project Continuity System MVP plus the opt-in self-improvement loop. Before nontrivial work, read:

1. `docs/project-continuity/project/project-continuity.yaml`
2. `docs/project-continuity/project/PURPOSE.md`
3. `docs/project-continuity/project/STATUS.md`
4. `docs/project-continuity/project/NEXT.md`
5. `docs/project-continuity/project/USER_INPUT.md`
6. `docs/project-continuity/project/HANDOFF.md`
7. `docs/project-continuity/project/DECISIONS/README.md` and relevant decisions
8. `docs/project-continuity/spec/SELF_IMPROVEMENT.md`
9. `docs/project-continuity/project/PROPOSED_CHANGES.md`

At the end of meaningful work, update only the continuity files whose facts changed and run `npm run continuity:check`. Record only evidence-backed, actionable project-improvement ideas in `PROPOSED_CHANGES.md`.

Keep existing project-specific instructions authoritative. This section only adds continuity entry points.
<!-- project-continuity:end -->
