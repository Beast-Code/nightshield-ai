# NightShield AI — development checkpoint (Phase 05)

**Your repository remembers. Your tests should too.**

A fix can close a bug without preventing its return. NightShield aims to investigate GitHub issues, PRs and Git history overnight, find missing regression tests, delegate coding to Tirion, independently prove each test against buggy and corrected revisions, and prepare evidence-backed reports and approval-gated draft PRs. **Today only a controlled fixture completes the coding and verification loop.**

## Resume here

- [Repository](https://github.com/Beast-Code/nightshield-ai): Phase 05 builds on published `94844882e5e9cd73fbf227073201ec9a59af899c`. Check `git status -sb` and match hosted results to the exact revision before relying on them.
- **Last confirmed Phase 04 gate:** [GitHub Actions run 50997191381](https://github.com/Beast-Code/nightshield-ai/actions/runs/50997191381) failed at the required SonarQube step. [Sonar way](https://sonarcloud.io/dashboard?id=Beast-Code_nightshield-ai&branch=main) analysis `37dff278-4bf8-4185-872c-61f94226f8aa` matched `9484488`. New reliability D (A required); security and maintainability A, coverage 86.9%, duplication 0%, hotspots reviewed 100% on new code. One open bug: `typescript:S2871`, `scripts/regression-proof.ts:22`, default `actual.sort()` comparator. Phase 05 replaces sorting with an exact count and membership checks for all three assertions. Reordering is accepted, a duplicate replacing a boundary is rejected. Local remediation is not a hosted pass. The SonarQube MCP server was unavailable during implementation.
- Read `AGENTS.md` and `README.md`. Preserve the verified worker/verifier boundary. Do not rerun the live demo just to regain context.

## Completed milestones

| Phase | Delivered and verified |
|---|---|
| 01 | Inspected Omega scaffold and SDK. Echo is a local demonstration, not an autonomous supervisor. |
| 01.1 | Native DockerSandbox replaced unenforceable Windows local network confinement. Verified non-root offline Vitest, refusal of unauthorized operations, and state recovery across disposable containers. |
| 02 | Published sanitized repository (`2144f4f`); retained portable framework configuration, excluded local state. |
| 03 | Ubuntu GitHub Actions, Vitest/V8 LCOV, SonarQube Cloud. Fixed shared temporary filenames, executable lookup, npm lifecycle scripts and duplicated tool stubs. [Run 50796271007](https://github.com/Beast-Code/nightshield-ai/actions/runs/50796271007) passed at `e3363d7`, zero open issues. That pass does not apply to Phase 04. |
| 04 | Real headless coding, independent Docker verification and persisted Omega receipts succeeded locally. Published `9484488`; hosted gate failed as above. |
| 05 | Five registered Omega agents coordinated a real Tirion task and verified the fixed Git fixture after one approved retry. No differential claim. |

## Working architecture and files

TypeScript ESM, Node.js 22.24.0 (Omega minimum 22.18), npm, Future AGI Omega Core/CLI 1.8.3, Sonar Tirion as primary coding tool and runtime worker, Git/GitHub, Linux Docker (Windows Desktop/WSL2 locally), Vitest/V8 5.1.2 and SonarQube Cloud.

- `omega.agent.json` is the portable source of truth. Keep `omega.blueprint.json`, the embedded agent in `omega.workflow.json` and `.omega/framework/` artifacts/fingerprints consistent. `quickstart.ts`, `tools.ts`, `skills.ts`, `omega.capabilities.json` implement/register the Echo scaffold. `omega.eval.json` and `omega.simulation.json` are starter rehearsals, not product proofs.
- `scripts/sandbox-smoke.ts` and `scripts/sandbox-validation.ts` enforce the reviewed policy, Docker location, receipts and traces. `docker/` holds the pinned image, separate npm lock and `nightshield-check.cjs` probe/test entrypoint.
- `.github/workflows/quality.yml` and `sonar-project.properties` validate main pushes and PRs targeting main. The scanner waits up to 300 seconds. Fork and Dependabot PRs skip the secret-bearing scan. Branch protection was off when last checked; live PR decoration remains unverified.

## Phase 04: real execution path

1. `scripts/tirion-demo.ts` calls `runDemo` in `scripts/tirion-workflow.ts`. After `parseAgentSpec`, reviewed policy and local image checks, `withTask` issues a single-use task for a fresh empty directory. `createOmega`, `tool`, `jsonObjectSchema`, `defineWorkflow`, `toolStep` and `app.runWorkflow` execute two deterministic native tool steps, not the generated JSON workflow.
2. `tirion_regression` calls `scripts/tirion-worker.ts`. Node `spawn` uses an explicit executable, argument array, `shell: false` and structured stdin containing the trusted `eligible(age) => age >= 18` fixture. Verified CLI `0.5.0.983+a793bae22837` arguments:

   ```text
   tirion --cd <disposable-dir> --mode build --access workspace --shell-sandbox required
     --allow-tool write_file --no-subagents --no-memory-auto-save --prompt-permission-mode fail-on-ask
     --max-model-requests 4 --timeout 120 --format result-json --prompt -
   ```

3. Parse schema v1, process and task status, tool counts and permission decisions. Reject incomplete, malformed, denied, degraded or interrupted runs. Combined output cap 128 KiB; cancellation, timeout and usage/rate limits fail closed. No automatic worker retry. A `completed` worker alone is not proof.
4. `verify_regression` uses `scripts/regression-proof.ts` to accept only one regular, single-link `eligibility.test.ts` (≤4 KiB), check its TypeScript structure and literal assertions for ages 17/18/19, and hash the bytes. `DockerSandbox.writeFile` stages only those bytes and trusted source in a separate workspace. `DockerSandbox.run` executes `nightshield-check test`; require successful, non-timeout Vitest output for the target. Only then can the task be `verified`.
5. Host-side `SqliteWorkflowRunStore`, `SqliteOmegaDurableTaskJournalStore`, `SqliteMemoryStore` and `createWorkflowCheckpointer({ store, durability: 'sync' })` retain workflow state, journal, episodic memory and checkpoints. The JSON receipt is separate from SQLite. The standalone sandbox smoke also uses `FileTraceSink`.

**Real receipt:** 2026-12-22 07:05:04 UTC; coding exit 0 in 11.734 s, Docker exit 0 without timeout, total 14.052 s. Only `eligibility.test.ts` changed; SHA-256 `63f2a3eead3a27dff15b48a65adc0d9854f7786ab571f0ea8bdded612f940a4e`. A separate process reopened both tool receipts, memory and checkpoint. Local lookup: `.omega/first-run-evidence.json` → Phase 04 note → ignored `.omega/tirion-evidence/<task-id>/{result.json,state.sqlite}`. Disposable source was removed. No private session or trace content belongs in Git.

## Phase 05: native Omega team

`npm run team:demo` is opt-in. `scripts/fixture-history.ts` creates and reads two commits in an isolated local Git repository. Only the trusted source pair and file tree are eligible. `scripts/omega-team.ts` defines five tool-free Omega specs. `scripts/regression-team.ts` registers them and validates decisions against the supplied evidence. `scripts/tirion-workflow.ts` shares the Phase 04 worker, verifier and persistent stores. The registered specs execute via Omega 1.8.3 `run --backend openai` with the existing OAuth login, not Echo or a copied credential. `NIGHTSHIELD_MODEL` defaults to `gpt-5.6-luna`. Each role can dispatch once with a 90-second CLI timeout. No model-selected paths, commands, retries or publication.

The first live run on 2026-12-22 reached all five roles. Supervisor delegated; discovery cited the changed age 18; investigation identified `eligible` and missing coverage. Tirion completed, Docker passed and verification accepted. Reporting did not return a validated record, so the overall receipt is **failed**. The original diagnostic did not distinguish malformed output from runtime failure. Reporting now receives explicit report choices, and diagnostics distinguish invalid JSON, unsupported decisions and runtime failures without saving raw replies.

**Approved second live run: verified**, 2026-12-22 07:47:38 UTC, 35.861 s. All five OpenAI `gpt-5.6-luna` decisions validated. Discovery nominated synthetic fix `f3993b1` with high confidence; investigation selected the inclusive threshold test for `eligible(18)`. Tirion exited 0 in 13.371 s, writing only `eligibility.test.ts` (SHA-256 `63f2a3eead3a27dff15b48a65adc0d9854f7786ab571f0ea8bdded612f940a4e`). Docker exited 0 without timeout, verification accepted and reporting returned `verified / fixed-revision-pass`. The host checked the persisted checkpoint. See the private Phase 05 references in `.omega/first-run-evidence.json`. Do not rerun for context. Phase 06 still needs to demonstrate the intended failure on the parent revision.

## Commands and validation

| Command | Purpose |
|---|---|
| `npm ci --ignore-scripts` | Reproduce locked dependencies on a fresh checkout only. |
| `npm start` / `npm run workflow` | Local Echo / generated approval workflow. |
| `npm run typecheck` / `npm test` | TypeScript / credential-free suite (59 passed). |
| `npm run coverage` | V8 and `coverage/lcov.info`; set `NIGHTSHIELD_DOCKER_TEST=1` to include the native smoke (60 passed, 87.61% local line coverage with `--maxWorkers=1`). Model and coding responses are mocked in unit tests, never in live receipts. |
| `npm run validate` / `npm run validate:workflow` / `npm run framework` | Agent, workflow and six framework artifacts passed locally. |
| `npm run sandbox:build` / `npm run sandbox:smoke` | Build image / exercise native isolation and persistence. |
| `npm run tirion:demo -- --preflight` / `npm run tirion:demo` | Docker/state checks only / opt-in live worker using provider quota. |
| `npm run team:demo` | Live OAuth-backed team, one generated Git pair and fixed-side Docker verification. Not a CI test. |
| `npm run check:scaffold` / `npm run prepack` | Intentionally block packaging while placeholders remain. |

The first live workflow launch stopped before dispatch; the cause was not retained. Sanitized diagnostics and preflight were added; an approved retry succeeded. Shared headless/interactive quotas are unknown. Windows live execution only was verified. Reopening stores does not prove crash-safe resumption: the demo still passes intermediate values in process memory.

Keep Docker offline, non-root, read-only outside designated writable areas, without host credentials, repository root or socket mounts. Never substitute unrestricted host execution. The fixture validator is not a general untrusted-code security boundary. Keep learning reviewable, enforce external actions through explicit approval (the generated warning alone is unenforced), and require approval before publishing. Preserve real timestamps and private receipt references; run eval, simulation, workflow and framework checks before release.

## Remaining roadmap — not implemented

- **06 — Historical regression discovery and differential Proof Gate:** correlate issues, PRs and revisions; require the identical test to fail for the intended assertion before the fix and pass after it.
- **07 — SonarQube feedback and remediation:** Omega consumes findings and delegates bounded corrections to Tirion, then independently rechecks.
- **08 — Durable execution, persistent memory and crash recovery:** reconcile interrupted effects, resume from checkpoints and prove completed work is not repeated.
- **09 — Autonomous scheduling and morning report:** bounded queues, budgets, evidence-backed reports and approval-gated draft PRs.
- **10 — Mandatory six-hour unattended execution:** demonstrate six consecutive hours of real activity with timestamped logs and recovery evidence.
- **11 — Final documentation, demo and submission:** sanitized proof, passing public quality gate and release checks.
