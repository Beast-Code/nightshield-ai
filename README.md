# NightShield AI

**Your repository remembers. Your tests should too.**

NightShield AI aims to find historical bugs that were fixed without a regression test. The intended workflow will connect GitHub issues and pull requests to Git revisions, investigate missing coverage, and ask Sonar Tirion to write a regression test. An independent verifier will run the **same test** against the buggy and corrected revisions. Only an expected assertion failure before the fix and a pass after it count as evidence. A broken build or timeout does not.

## What works today

This repository contains the TypeScript and Future AGI Omega 1.8.3 foundation, not an autonomous regression service. There are four runnable paths:

- `npm start` runs the generated local Echo agent in `quickstart.ts`. Its three tools in `tools.ts` and their CLI declarations in `omega.capabilities.json` are placeholders. This path does not run Docker or persist memory.
- `npm run sandbox:smoke` runs a separate Omega workflow over a synthetic fixture. It validates isolated Linux execution, command rejection, Vitest and recovery of stored evidence after replacing containers. It does not call a hosted model or modify an external repository.

- `npm run tirion:demo` is **opt-in and uses provider quota**. A deterministic Omega workflow delegates one test to an authenticated Tirion CLI, then independently checks the file and runs it in Docker. This proves a single controlled fixture, not historical differential testing or an LLM supervisor.

- `npm run team:demo` is **opt-in and uses Omega and Tirion quota**. Five registered Omega agents assess one generated two-commit Git fixture, delegate to the same worker and independently verify the fixed revision. It accepts no repository, branch, prompt or output path.

## Run locally

Use Node.js 22.18 or newer in the 22.x line, npm, Git, and a trusted local Docker Engine running Linux containers. The tested Windows setup uses Docker Desktop with WSL2. Run as a non-root user with Docker access. The Echo and Docker smoke commands need no model or GitHub credentials.

```sh
npm ci --ignore-scripts
npm start
npm run sandbox:build
npm run sandbox:smoke
```

The image build uses only `docker/` as its context. The digest-pinned Node 22 Bookworm base supplies Git and npm. A separate lockfile pins Vitest and its dependencies; `npm ci --ignore-scripts` installs them at build time. Installation and build need registry access; test containers run offline. Rebuild the image after changing its inputs. Do not pass secrets to the build.

### Validation

```sh
npm run typecheck
npm run validate
npm run validate:workflow
npm run framework
npm test
npm run coverage
```

`npm run workflow` runs the **generated** Echo workflow with an approval step. The starter eval and simulation check Echo responses, not regression accuracy. `npm run check:scaffold` intentionally fails while tool stubs remain; it also guards packaging. A valid framework bundle is not a production release.

## Execution and security boundaries

- **Omega on the host** owns the workflow, Docker connection, SQLite memory, tool journal, synchronous checkpoints and trace. `omega.agent.json` is the portable source of truth. Keep the workflow, Builder blueprint and `.omega/framework/` bundle synchronized with it.
- **Docker** runs the `localhost/nightshield-sandbox:1` image as a non-root user. The policy permits only `nightshield-check` (`probe` or `test`), with network disabled, no host environment inheritance, a 60-second timeout and a 64 KiB limit per output stream. Omega uses a read-only root, temporary `/tmp`, dropped capabilities, no new privileges and a 256 PID limit.
- **Workspace**: Omega mounts the configured root read/write at `/workspace`. The smoke harness narrows `.omega/workspace` to a fresh job directory, resolves the local image ID and sets 512 MiB and one CPU on `DockerSandbox`. Only the synthetic fixture belongs there. Never mount a home directory, Docker socket, `.git`, credentials or runtime state. Do not run untrusted projects with this demonstration harness.
- **Tirion** is the development tool and opt-in coding worker. After building the image, `npm run tirion:demo -- --preflight` checks Docker and local state without invoking a model. The real command expects an authenticated CLI in the per-user Windows installation or `/usr/local/bin/tirion` on Unix. Only Windows has been verified. Run once per intended provider request; there is no automatic worker retry.

### Bounded coding proof

`npm run tirion:demo` gives the worker an empty disposable directory and the TypeScript fixture as prompt data. It permits only `write_file`, requires sandboxing, uses `fail-on-ask`, and caps the worker at four model requests, 120 seconds and 128 KiB of combined output. The worker is never pointed at the project. Only one regular `eligibility.test.ts` file is accepted. The verifier checks the import and literal assertions for ages 17, 18 and 19 before copying inspected bytes and the trusted function into a separate offline Docker workspace.

Only `status: verified` indicates independent success. `coding.status: completed` alone does not. The ignored `.omega/tirion-evidence/<task-id>/` contains `result.json` and host-side Omega SQLite state. Workspaces are discarded; the receipt retains the file hash, not the source or raw CLI transcript. Treat all local evidence and Tirion session storage as private. CI mocks the worker and never requires its provider credentials.

The smoke test checks host-canary isolation, traversal refusals, nonzero exit and stderr capture, and loopback-only networking. Vitest reads the first container's receipt. A new probe must have a different hostname and no old `/tmp` marker. The harness reopens the host stores and checks memory, checkpoint and trace IDs. It removes the temporary job and retains local evidence under `.omega/sandbox-evidence/<uuid>/` (`state.sqlite`, `trace.json`, and `result.json` on success).

### Native regression team

Use the locked development CLI and an existing `omega setup` OpenAI OAuth login (`omega auth status`), plus the worker prerequisites above. `NIGHTSHIELD_MODEL` defaults to `gpt-5.6-luna`; only the installed Codex model allowlist is accepted. The runtime checks for OAuth before each dispatch and removes `OPENAI_API_KEY` from the Omega child environment. It never imports tokens. Do not put secrets in prompts or fixtures.

The host registers five `agent()` specs. Native workflow tool steps run those specs using `omega run --backend openai` in disposable directories, with no tools, MCP, learning or cross-agent asks. Supervisor authorizes discovery; discovery cites the Git fix and changed age; investigation checks the tree and selects the fixed instruction; Tirion writes the test. Verification reviews only inspected assertions and actual Docker results. Reporting must agree with the evidence. Each role gets at most one dispatch (90-second CLI timeout), one worker and one Docker check per workflow, no application retries. Provider limits stop dispatch. The receipt includes validated decisions, fixture history and the final classification alongside private checkpoint state. A failed report cannot promote a passing test. No patch is published or merged.

## Local evidence and release checks

Start with `.omega/first-run.json`. On a new checkout, copy `.omega/first-run-evidence.example.json` to `.omega/first-run-evidence.json` **only if the latter does not exist**. Keep the working copy private. Use `omega first-run status --json` to inspect readiness. Record only receipt references and variable names, never credential values. `.env.example` contains optional placeholders, not working credentials.

Before release, run the eval, simulation, workflow and framework checks and review the evidence. The generated external-action warning is not itself an enforced approval policy. External publication needs explicit approval.

## Continuous integration and SonarQube Cloud

`npm ci --ignore-scripts` installs the pinned Omega CLI, Vitest and V8 provider without running dependency lifecycle scripts. `npm test` needs no Docker daemon or credentials. `npm run coverage` writes `coverage/lcov.info`. After building the image, set `NIGHTSHIELD_DOCKER_TEST=1` for the coverage command to include the native smoke test as CI does. The host report does not instrument code executing inside Linux containers. The smoke test expects Docker in `/usr/bin` or `/usr/local/bin` on Unix, or the standard system or per-user Docker Desktop location on Windows.

`.github/workflows/quality.yml` validates pushes and pull requests targeting `main` on Ubuntu. Only main pushes and trusted same-repository PRs (not Dependabot) use the repository Actions secret `SONAR_TOKEN` in the pinned scan step. Fork and Dependabot PRs run validation without a Cloud verdict; review them on a trusted branch before merging. Do not use `pull_request_target` to execute contributions. Keep automatic analysis off. The scanner waits up to 300 seconds for the project's Sonar way gate. A failed gate fails CI; a failed push check does not roll back a branch.

After the first run, configure **Settings → Branches → Add branch protection rule** for `main`. Require pull requests and the **NightShield validation** status check. To require a Cloud verdict even for contributions lacking secrets, also require the SonarQube Cloud check after verifying its exact name on a trusted PR; fork PRs without that check will need a reviewed internal branch. No workflow merges or deploys code.

## Planned work

- Differential verification across real Git revisions, recovery from supervisor crashes without repeating completed work, and a timestamped six-hour unattended run.
- An Omega feedback loop that routes SonarQube findings to Tirion for bounded remediation and reverification.
- Evidence-backed morning reports and approval-gated draft pull requests. No automated publishing is implemented.
