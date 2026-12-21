# NightShield AI

**Your repository remembers. Your tests should too.**

NightShield AI aims to find historical bugs that were fixed without a regression test. The intended workflow will connect GitHub issues and pull requests to Git revisions, investigate missing coverage, and ask Sonar Tirion to write a regression test. An independent verifier will run the **same test** against the buggy and corrected revisions. Only an expected assertion failure before the fix and a pass after it count as evidence. A broken build or timeout does not.

## What works today

This repository contains the TypeScript and Future AGI Omega 1.8.3 foundation, not an autonomous regression service. There are two runnable paths:

- `npm start` runs the generated local Echo agent in `quickstart.ts`. Its three tools in `tools.ts` and their CLI declarations in `omega.capabilities.json` are placeholders. This path does not run Docker or persist memory.
- `npm run sandbox:smoke` runs a separate Omega workflow over a synthetic fixture. It validates isolated Linux execution, command rejection, Vitest and recovery of stored evidence after replacing containers. It does not call a hosted model or modify an external repository.

## Run locally

Use Node.js 22.18 or newer in the 22.x line, npm, Git, the Omega CLI 1.8.3 (`@future-agi/omega`), and a trusted local Docker Engine running Linux containers. The tested Windows setup uses Docker Desktop with WSL2. Run as a non-root user with Docker access. No model or GitHub credentials are required for the demo.

```sh
npm ci
npm start
npm run sandbox:build
npm run sandbox:smoke
```

The image build uses only `docker/` as its context. The digest-pinned Node 22 Bookworm base supplies Git and npm. A separate lockfile pins Vitest and its dependencies; `npm ci --ignore-scripts` installs them at build time. Installation and build need registry access; test containers run offline. Rebuild the image after changing its inputs. Do not pass secrets to the build.

### Validation

```sh
npm run typecheck
npm run validate
omega workflow validate omega.workflow.json --json
npm run framework
```

`npm run workflow` runs the **generated** Echo workflow with an approval step. The starter eval and simulation check Echo responses, not regression accuracy. `npm run check:scaffold` intentionally fails while tool stubs remain; it also guards packaging. A valid framework bundle is not a production release.

## Execution and security boundaries

- **Omega on the host** owns the workflow, Docker connection, SQLite memory, tool journal, synchronous checkpoints and trace. `omega.agent.json` is the portable source of truth. Keep the workflow, Builder blueprint and `.omega/framework/` bundle synchronized with it.
- **Docker** runs the `localhost/nightshield-sandbox:1` image as a non-root user. The policy permits only `nightshield-check` (`probe` or `test`), with network disabled, no host environment inheritance, a 60-second timeout and a 64 KiB limit per output stream. Omega uses a read-only root, temporary `/tmp`, dropped capabilities, no new privileges and a 256 PID limit.
- **Workspace**: Omega mounts the configured root read/write at `/workspace`. The smoke harness narrows `.omega/workspace` to a fresh job directory, resolves the local image ID and sets 512 MiB and one CPU on `DockerSandbox`. Only the synthetic fixture belongs there. Never mount a home directory, Docker socket, `.git`, credentials or runtime state. Do not run untrusted projects with this demonstration harness.
- **Tirion** is the primary development tool. Runtime delegation to a headless coding worker is planned, not implemented. The worker should use a separate restricted checkout and transfer only reviewed test inputs to the independent verifier. Keep provider authentication out of test containers.

The smoke test checks host-canary isolation, traversal refusals, nonzero exit and stderr capture, and loopback-only networking. Vitest reads the first container's receipt. A new probe must have a different hostname and no old `/tmp` marker. The harness reopens the host stores and checks memory, checkpoint and trace IDs. It removes the temporary job and retains local evidence under `.omega/sandbox-evidence/<uuid>/` (`state.sqlite`, `trace.json`, and `result.json` on success).

## Local evidence and release checks

Start with `.omega/first-run.json`. On a new checkout, copy `.omega/first-run-evidence.example.json` to `.omega/first-run-evidence.json` **only if the latter does not exist**. Keep the working copy private. Use `omega first-run status --json` to inspect readiness. Record only receipt references and variable names, never credential values. `.env.example` contains optional placeholders, not working credentials.

Before release, run the eval, simulation, workflow and framework checks and review the evidence. The generated external-action warning is not itself an enforced approval policy. External publication needs explicit approval.

## Planned work

- Omega supervisor, historical discovery, investigation, independent verification and reporting agents, with Tirion performing runtime coding.
- Differential verification across real Git revisions, recovery from supervisor crashes without repeating completed work, and a timestamped six-hour unattended run.
- GitHub Actions and **SonarQube Cloud** analysis with Vitest coverage, gate enforcement and an Omega feedback loop that routes findings to Tirion for bounded remediation and reverification. No CI or SonarQube project is configured here yet.
- Evidence-backed morning reports and approval-gated draft pull requests. No automated publishing is implemented.
