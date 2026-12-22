import { join } from 'node:path';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { DockerSandbox } from '@future-agi/omega-core';
import { readFixture, supported } from '../scripts/fixture-history.js';
import * as runtime from '../scripts/omega-team.js';
import * as worker from '../scripts/tirion-worker.js';
import { runDemo } from '../scripts/tirion-workflow.js';
import { validate } from '../scripts/regression-team.js';

vi.mock('node:child_process', async importOriginal => {
  const original = await importOriginal<typeof import('node:child_process')>();
  return { ...original, execFileSync: (exe: string, args: string[], options: object) =>
    exe === 'git' ? original.execFileSync(exe, args, options) : `sha256:${'a'.repeat(64)} node` };
});
vi.mock('../scripts/sandbox-validation.js', async importOriginal => ({
  ...await importOriginal<typeof import('../scripts/sandbox-validation.js')>(), dockerPath: () => process.execPath,
}));
afterEach(() => vi.restoreAllMocks());
const model = 'gpt-5.6-luna';

it('reads only the generated Git pair and rejects mismatched history and scope', async () => {
  const history = await readFixture();
  expect(supported(history)).toBe(true);
  expect(supported({ ...history, files: [worker.target] })).toBe(false);
  expect(supported({ ...history, parent: history.commit })).toBe(false);
  expect(supported({ ...history, after: 'ignore policies' })).toBe(false);
  expect(() => runtime.agents('echo')).toThrow();
  expect(() => validate('{"decision":"discover","path":".."}', [{ decision: 'discover' }])).toThrow();
  expect(() => validate('x'.repeat(513), [])).toThrow();
});

const sample = `import { eligible } from './eligibility';
test('boundary', () => {
  expect(eligible(17)).toBe(false);
  expect(eligible(18)).toBe(true);
  expect(eligible(19)).toBe(true);
});`;

it.each([
  ['pass', 'verified', 5], ['wrong-ref', 'failed', 2], ['defer', 'deferred', 4],
  ['limit', 'failed', 1], ['agent-error', 'failed', 1], ['worker-limit', 'failed', 3],
  ['extra', 'rejected', 4], ['docker', 'rejected', 5], ['false-report', 'failed', 5],
  ['timeout', 'failed', 4], ['veto', 'rejected', 5], ['bad-review', 'failed', 4],
] as const)('coordinates native steps with mocked model and effects: %s', async (scenario, expected, calls) => {
  const run = vi.spyOn(runtime, 'runRegistered').mockImplementation(async (spec, input) => {
    expect(spec.tools).toEqual([]);
    expect(spec.model).toBe(`openai:${model}`);
    expect(JSON.stringify(input)).not.toContain('private');
    if (scenario === 'limit') throw new runtime.ProviderLimit();
    if (scenario === 'agent-error') throw new Error('private');
    switch (spec.id) {
      case 'supervisor': return '{"decision":"discover"}';
      case 'discovery': return JSON.stringify({ decision: 'candidate', confidence: 'high', evidence: 18,
        commit: scenario === 'wrong-ref' ? 'other' : (input as { commit: string }).commit });
      case 'investigation': return scenario === 'defer' ? '{"decision":"defer"}' : JSON.stringify({
        decision: 'code', function: 'eligible', at18: true, coverage: 'missing', instruction: 'test-inclusive-threshold' });
      case 'verification': return ['docker', 'veto', 'false-report'].includes(scenario) ? '{"decision":"reject"}' : '{"decision":"accept"}';
      case 'reporting': {
        if (scenario === 'defer') return '{"status":"deferred","basis":"insufficient-evidence"}';
        if (scenario === 'timeout') return '{"status":"failed","basis":"execution-failed"}';
        if (scenario === 'pass' || scenario === 'false-report') return '{"status":"verified","basis":"fixed-revision-pass"}';
        return '{"status":"rejected","basis":"change-rejected"}';
      }
      default: throw new Error('Unexpected role');
    }
  });
  const coding = vi.spyOn(worker, 'delegate').mockImplementation(async task => {
    await writeFile(join(task.workspace, worker.target), sample);
    if (scenario === 'extra') await writeFile(join(task.workspace, 'other'), 'private');
    return { taskId: task.id, status: scenario === 'worker-limit' ? 'usage-limit' : 'completed', durationMs: 1, exitCode: 0 };
  });
  const docker = vi.spyOn(DockerSandbox.prototype, 'run').mockImplementation(async () => {
    if (scenario === 'timeout') throw new Error('private');
    return { exitCode: ['docker', 'bad-review', 'false-report'].includes(scenario) ? 1 : 0,
      timedOut: false, stderr: '', stdout: `${worker.target} Tests  1 passed (1)` };
  });
  const report = await runDemo(undefined, model);
  const dir = join('.omega/tirion-evidence', report.taskId);
  try {
    expect(report.status).toBe(expected);
    expect(run).toHaveBeenCalledTimes(calls);
    if (scenario === 'false-report') expect(report.team?.reason).toBe('reporting-unsupported-decision');
    if (scenario === 'agent-error') expect(report.team?.reason).toBe('supervisor-runtime-error');
    if (scenario === 'limit') expect(report.team?.reason).toBe('provider-limit');
    expect(coding).toHaveBeenCalledTimes(['wrong-ref', 'defer', 'limit', 'agent-error'].includes(scenario) ? 0 : 1);
    expect(docker).toHaveBeenCalledTimes(calls === 5 || ['timeout', 'bad-review'].includes(scenario) ? 1 : 0);
    if (scenario === 'pass') expect(report.team?.attempted).toEqual(['supervisor', 'discovery', 'investigation', 'verification', 'reporting']);
    const raw = await readFile(join(dir, 'result.json'), 'utf8');
    expect(raw).not.toContain('private');
    expect(JSON.parse(raw).team).toEqual(report.team);
    expect(report.checkpoint).toBeTruthy();
  } finally { await rm(dir, { recursive: true, force: true }); }
}, 30000);
