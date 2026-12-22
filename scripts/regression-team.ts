import { isDeepStrictEqual } from 'node:util';
import { tool, toolStep, type OmegaApp, type JsonObject } from '@future-agi/omega-core';
import { readFixture, supported, type History } from './fixture-history.js';
import { agents, ProviderLimit, runRegistered, type Role } from './omega-team.js';
import { target, type CodingTask, type Execution } from './tirion-worker.js';
import type { verifyChange } from './regression-proof.js';

const defer = { decision: 'defer' } as const;
const discover = { decision: 'discover' } as const;
const code = { decision: 'code', function: 'eligible', at18: true, coverage: 'missing', instruction: 'test-inclusive-threshold' } as const;
const accept = { decision: 'accept' } as const;
const reject = { decision: 'reject' } as const;
const reports = {
  verified: { status: 'verified', basis: 'fixed-revision-pass' },
  rejected: { status: 'rejected', basis: 'change-rejected' },
  failed: { status: 'failed', basis: 'execution-failed' },
  deferred: { status: 'deferred', basis: 'insufficient-evidence' },
} as const;
type Status = keyof typeof reports;
type FinalRecord = typeof reports[Status];
type Candidate = { decision: 'candidate'; commit: string; confidence: 'high'; evidence: 18 };
type Investigation = typeof code | typeof defer;
type Decision = Candidate | Investigation | typeof discover | typeof accept | typeof reject | FinalRecord;
type Verification = Awaited<ReturnType<typeof verifyChange>>;
type WorkflowState = {
  next: Role | 'worker' | 'done'; status: Status; decisions: Partial<Record<Role, Decision>>;
  history?: History; reason?: string; worker?: Execution['status']; verification?: Verification; sha256?: string;
};

class InvalidDecision extends Error {}
function failureReason(role: Role, error: unknown) {
  if (error instanceof ProviderLimit) return 'provider-limit';
  if (error instanceof SyntaxError) return `${role}-invalid-json`;
  if (error instanceof InvalidDecision) return `${role}-unsupported-decision`;
  return `${role}-runtime-error`;
}

export function validate<T extends Decision>(raw: string, choices: T[]): T {
  if (raw.length > 512) throw new InvalidDecision('Oversize decision');
  const parsed: unknown = JSON.parse(raw);
  const match = choices.find(choice => isDeepStrictEqual(parsed, choice));
  if (!match) throw new InvalidDecision('Unsupported decision');
  return match; // Only locally constructed data can cross a stage boundary.
}

export function coordinate(app: OmegaApp, task: CodingTask, model: string, signal?: AbortSignal) {
  for (const spec of agents(model)) app.registerAgent(spec);
  const state: WorkflowState = { next: 'supervisor', status: 'failed', decisions: {} };
  const attempted = new Set<Role>();
  function stop(status: Status, reason: string, halt = false) {
    state.status = status;
    state.reason = reason;
    state.next = halt ? 'done' : 'reporting';
  }
  async function ask<T extends Decision>(role: Role, input: object, choices: T[]) {
    signal?.throwIfAborted();
    if (state.next !== role || attempted.has(role)) throw new Error('Invalid delegation');
    attempted.add(role);
    const decision = validate(await runRegistered(app.getAgent(role), input, signal), choices);
    state.decisions[role] = decision;
    return decision;
  }
  function step(role: Role, act: () => Promise<void>) {
    return toolStep(role, tool({ name: `run_${role}`, description: `Run the registered ${role} and validate its decision`,
      async execute(): Promise<JsonObject> {
        if (state.next !== role) return { skipped: true };
        try { await act(); }
        catch (error) { stop('failed', failureReason(role, error), true); }
        return { role, decision: state.decisions[role] ?? null, next: state.next, reason: state.reason ?? null };
      } }), { arguments: {} });
  }
  const supervisor = step('supervisor', async () => {
    if (task.file !== target || task.timeoutMs !== 120000 || task.instruction !== code.instruction) return stop('rejected', 'scope', true);
    const result = await ask('supervisor', { authorized: 'isolated eligibility Git fixture only', file: task.file,
      agents: 5, worker: 1, verification: 1, retries: 0, publish: false }, [discover, defer]);
    if (result === defer) return stop('deferred', 'scope');
    state.next = 'discovery';
  });
  const discovery = step('discovery', async () => {
    const history = await readFixture();
    if (!supported(history)) return stop('deferred', 'history');
    state.history = history;
    const candidate: Candidate = { decision: 'candidate', commit: history.commit, confidence: 'high', evidence: 18 };
    if (await ask('discovery', history, [candidate, defer]) === defer) return stop('deferred', 'candidate');
    state.next = 'investigation';
  });
  const investigation = step('investigation', async () => {
    const result = await ask('investigation', { history: state.history, candidate: state.decisions.discovery }, [code, defer]);
    if (result === defer) return stop('deferred', 'coverage');
    state.next = 'worker';
  });
  function worker(result: Execution) {
    state.worker = result.status;
    if (result.status === 'completed' && result.taskId === task.id && result.exitCode === 0) state.next = 'verification';
    else stop(result.status === 'unauthorized' ? 'rejected' : 'failed', 'worker', ['usage-limit', 'rate-limit'].includes(result.status));
  }
  async function review(assertions: string[], sha256: string, verification: Verification) {
    state.verification = verification;
    state.sha256 = sha256;
    const passed = verification.passed && verification.exitCode === 0 && !verification.timedOut;
    let result;
    try {
      result = await ask('verification', { investigation: state.decisions.investigation, file: target, assertions, verification }, passed ? [accept, reject] : [reject]);
    } catch (error) {
      return stop('failed', failureReason('verification', error), true);
    }
    if (!passed || result === reject) return stop('rejected', 'verification');
    state.status = 'verified';
    state.next = 'reporting';
  }
  const reporting = step('reporting', async () => {
    const { decisions, worker, verification, reason } = state;
    await ask('reporting', { evidence: { decisions, worker, docker: verification, reason },
      reports: Object.values(reports) }, [reports[state.status]]);
    state.next = 'done';
  });
  return { state, before: [supervisor, discovery, investigation], reporting, worker, review, stop,
    receipt: () => ({ model, attempted: [...attempted], ...state }) };
}
