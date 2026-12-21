import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  createOmega, createWorkflowCheckpointer, defineWorkflow, DockerSandbox, FileTraceSink,
  jsonObjectSchema, parseAgentSpec, SqliteMemoryStore, SqliteOmegaDurableTaskJournalStore,
  SqliteWorkflowRunStore, tool, toolStep,
} from '@future-agi/omega-core';
import agent from '../omega.agent.json' with { type: 'json' };

import { command, dockerPath, verifiedPolicy, verifyReceipt, verifyTrace } from './sandbox-validation.js';

const policy = verifiedPolicy(parseAgentSpec(agent).sandbox);
const dockerExecutable = dockerPath();
const image = execFileSync(dockerExecutable, ['image', 'inspect', '--format', '{{.Id}} {{.Config.User}}', policy.image],
  { encoding: 'utf8' }).trim();
assert.match(image, /^sha256:[a-f0-9]{64} node$/, 'Build the non-root test image first');

const nonce = randomUUID();
const state = resolve('.omega', 'sandbox-evidence', nonce);
for (const path of ['.omega', policy.root, '.omega/sandbox-evidence']) {
  await mkdir(path, { recursive: true });
  assert((await lstat(path)).isDirectory(), `Refusing symlink or junction: ${path}`);
}
await mkdir(state);
const job = await mkdtemp(join(resolve(policy.root), 'smoke-'));
const workspace = join(job, 'workspace');
// Only a new, disposable leaf is mounted. Never expose sibling jobs, SQLite files or traces.
const sandbox = new DockerSandbox({ ...policy, dockerExecutable, image: image.split(' ')[0], root: workspace, memory: '512m', cpus: 1 });
const database = join(state, 'state.sqlite');
const traceFile = join(state, 'trace.json');
const startedAt = new Date().toISOString();
console.log({ startedAt, state });

async function probe() {
  const result = await sandbox.run({ command, args: ['probe'] });
  assert.equal(result.exitCode, 0, result.stderr);
  assert.equal(result.timedOut, false);
  assert.equal(result.timeoutMs, policy.timeoutMs);
  const receipt = verifyReceipt(result.stdout, nonce, await sandbox.readFile('receipt.txt'));
  console.log(receipt);
  return receipt;
}

async function checkpointProbe() {
  const store = await SqliteWorkflowRunStore.open(database);
  const memory = await SqliteMemoryStore.open(database);
  const journal = await SqliteOmegaDurableTaskJournalStore.open(database);
  try {
    const app = createOmega({ memory, trace: new FileTraceSink(traceFile), journal: { store: journal, runId: nonce } });
    const check = tool({ name: 'docker_probe', description: 'Run the fixed Docker isolation probe',
      inputSchema: jsonObjectSchema({}), execute: probe });
    const workflow = defineWorkflow({ name: 'Sandbox smoke', steps: [toolStep('probe', check, { arguments: {} })] });
    const run = await app.runWorkflow(workflow, { nonce }, {
      threadId: nonce, checkpointer: createWorkflowCheckpointer({ store, durability: 'sync' }),
    });
    assert.equal(run.status, 'succeeded', JSON.stringify(run.steps));
    const first = run.steps.find(step => step.nodeId === 'probe')?.toolResult?.content;
    assert(first && typeof first === 'object' && 'container' in first && typeof first.container === 'string');
    const record = await memory.put({ scope: 'workspace', workspaceId: nonce, kind: 'episodic',
      content: `Sandbox probe ${first.container}`, tags: ['smoke'], importance: 0.5 });
    return { runId: run.id, traceId: run.traceId, first: first.container, memoryId: record.id, checkpoint: run.checkpoints.at(-1)?.id };
  } finally {
    journal.close();
    memory.close();
    store.close();
  }
}

async function smoke() {
  process.env.NIGHTSHIELD_HOST_CANARY = nonce;
  await mkdir(workspace);
  await writeFile(join(job, 'host-only'), nonce);
  await sandbox.writeFile('input.txt', nonce);
  await assert.rejects(sandbox.run({ command: 'sh' }), /not in commandAllowlist/);
  await assert.rejects(sandbox.run({ command, cwd: '..' }), /escapes root/);
  await assert.rejects(sandbox.readFile('../host-only'), /escapes root/);
  const saved = await checkpointProbe();
  const denied = await sandbox.run({ command, args: ['unsupported'] });
  assert.equal(denied.exitCode, 64, denied.stderr);
  assert.match(denied.stderr, /Unsupported sandbox operation/);
  await sandbox.writeFile('smoke.test.mjs', `import { readFileSync } from 'node:fs';
    test('reads the first container receipt', () => {
      expect(readFileSync('receipt.txt', 'utf8')).toBe('${nonce}');
    });`);
  const tests = await sandbox.run({ command, args: ['test'] });
  console.log(tests.stdout);
  assert.equal(tests.exitCode, 0, tests.stderr);
  const second = await probe();
  assert.notEqual(second.container, saved.first);

  const store = await SqliteWorkflowRunStore.open(database);
  const memory = await SqliteMemoryStore.open(database);
  try {
    const run = await store.get(saved.runId);
    assert(run && saved.checkpoint && run.run.checkpoints.some(c => c.id === saved.checkpoint));
    assert.equal(run.status, 'succeeded');
    assert((await memory.list('workspace')).some(r => r.id === saved.memoryId && r.content.includes(saved.first)));
    const events = await new FileTraceSink(traceFile).list(saved.traceId);
    verifyTrace(events, saved);
    const report = { ...saved, second: second.container, image, startedAt, finishedAt: new Date().toISOString(),
      rejected: ['sh', 'cwd traversal', 'file traversal'], deniedExit: denied.exitCode, testExit: tests.exitCode, traceEvents: events.length };
    await writeFile(join(state, 'result.json'), JSON.stringify(report, null, 2));
    console.log('Sandbox and reopened stores verified', report);
    return report;
  } finally {
    memory.close();
    store.close();
  }
}

export const report = await smoke().finally(() => rm(job, { recursive: true, force: true }));
