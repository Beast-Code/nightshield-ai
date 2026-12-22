import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { join } from 'node:path';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { DockerSandbox, SqliteWorkflowRunStore } from '@future-agi/omega-core';
import { delegate, parseExecution, target, withTask } from '../scripts/tirion-worker.js';
import { inspectChange } from '../scripts/regression-proof.js';
import { runDemo } from '../scripts/tirion-workflow.js';

const launch = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async importOriginal => ({
  ...await importOriginal<typeof import('node:child_process')>(), spawn: launch,
  execFileSync: () => `sha256:${'a'.repeat(64)} node`,
}));
vi.mock('../scripts/sandbox-validation.js', async importOriginal => ({
  ...await importOriginal<typeof import('../scripts/sandbox-validation.js')>(), dockerPath: () => process.execPath,
}));
afterEach(() => { vi.restoreAllMocks(); launch.mockReset(); });

const success = {
  schema_version: 1, session_id: 'sess_abc123', exit_code: 0, outcome: { status: 'completed' },
  exit_classification: 'success', stop_reason: 'end_turn', sandbox_degraded: false, approval_bypass: false,
  permissions: { mode: 'fail-on-ask', denied: 0, auto_approved: 0 },
  tools: { calls: 1, successes: 1, errors: 0, denials: 0 }, final_text: 'private response',
};
const testSource = `import { eligible } from './eligibility';
test('age boundary', () => {
  expect(eligible(17)).toBe(false);
  expect(eligible(18)).toBe(true);
  expect(eligible(19)).toBe(true);
});`;

it.each([
  [{}, 0, 'completed'], [{ exit_code: 1 }, 1, 'failed'], [{ incomplete: { reason: 'step_limit' } }, 0, 'incomplete'],
  [{ approval_bypass: true }, 0, 'permission'], [{ sandbox_degraded: true }, 0, 'permission'],
  [{ permissions: { denied: 1 } }, 0, 'permission'], [{ error: 'usage limit reached' }, 1, 'usage-limit'],
  [{ error: 'HTTP 429' }, 75, 'rate-limit'], [{}, 143, 'timeout'], [{}, null, 'cancelled'],
  [{ tools: {} }, 0, 'incomplete'], [{ schema_version: 2 }, 0, 'malformed'],
] as const)('classifies %j and process exit %s', (fields, code, status) => {
  expect(parseExecution(JSON.stringify({ ...success, ...fields }), '', code).status).toBe(status);
});

it('rejects invalid JSON and never returns raw provider messages', () => {
  expect(parseExecution('{', '', 0)).toEqual({ status: 'malformed' });
  expect(parseExecution('', 'quota exhausted: private', 1)).toEqual({ status: 'usage-limit' });
});

it('rejects a forged path or a contaminated job before spawn', async () => {
  await withTask(1500, async task => {
    expect((await delegate({ ...task, workspace: process.cwd() })).status).toBe('unauthorized');
    await writeFile(join(task.workspace, 'unexpected'), 'x');
    expect((await delegate(task)).status).toBe('unauthorized');
    await writeFile(join(task.workspace, target), testSource);
    await expect(inspectChange(task.workspace)).rejects.toThrow();
    expect(launch).not.toHaveBeenCalled();
  });
});

it('accepts reordered assertions but not a duplicate replacing a boundary', async () => {
  await withTask(1000, async task => {
    const path = join(task.workspace, target);
    const reordered = testSource.replace('18', '20').replace('19', '18').replace('20', '19');
    await writeFile(path, reordered);
    expect((await inspectChange(task.workspace)).text).toBe(reordered);
    await writeFile(path, reordered.replace('19', '18'));
    await expect(inspectChange(task.workspace)).rejects.toThrow();
  });
});

it('rejects extra executable statements even within the permitted file', async () => {
  await withTask(1000, async task => {
    await writeFile(join(task.workspace, target), testSource + '\nprocess.exit(0);');
    await expect(inspectChange(task.workspace)).rejects.toThrow();
  });
});

function childProcess() {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
    kill: vi.fn(() => queueMicrotask(() => child.emit('close', null))),
  });
  return child;
}

it.each(['timeout', 'cancelled', 'output-limit'])('terminates a mocked child on %s', async reason => {
  const controller = new AbortController();
  const child = childProcess();
  launch.mockImplementationOnce(() => {
    queueMicrotask(() => {
      if (reason === 'cancelled') controller.abort();
      if (reason === 'output-limit') child.stderr.write('x'.repeat(131073));
    });
    return child;
  });
  const execution = await withTask(1000, task => delegate(task, controller.signal));
  expect(execution.status).toBe(reason);
  expect(child.kill).toHaveBeenCalledOnce();
});

it.each([true, false])('persists native Omega checkpoints with mocked CLI and Docker, coding success=%s', async ok => {
  launch.mockImplementationOnce((_exe, args, options) => {
    expect(options.shell).toBe(false);
    expect(args).toContain('fail-on-ask');
    const child = childProcess();
    child.stdin.on('finish', async () => {
      if (ok) await writeFile(join(options.cwd, target), testSource);
      child.stdout.write(JSON.stringify(ok ? success : { ...success, error: 'quota' }));
      child.emit('close', ok ? 0 : 1);
    });
    return child;
  });
  const docker = vi.spyOn(DockerSandbox.prototype, 'run').mockResolvedValue({
    stdout: `${target} Tests  1 passed (1)`, stderr: '', exitCode: 0, timedOut: false,
  });
  const report = await runDemo();
  const state = join('.omega/tirion-evidence', report.taskId);
  try {
    expect(report.status).toBe(ok ? 'verified' : 'failed');
    expect(report.coding?.status).toBe(ok ? 'completed' : 'usage-limit');
    expect(docker).toHaveBeenCalledTimes(ok ? 1 : 0);
    const raw = await readFile(join(state, 'result.json'), 'utf8');
    expect(raw).not.toContain('private response');
    expect(JSON.parse(raw)).toEqual(report);
    const store = await SqliteWorkflowRunStore.open(join(state, 'state.sqlite'));
    try {
      const saved = await store.get(report.runId);
      expect(saved?.run.checkpoints.at(-1)?.id).toBe(report.checkpoint);
    } finally { store.close(); }
  } finally { await rm(state, { recursive: true, force: true }); }
}, 30000);
