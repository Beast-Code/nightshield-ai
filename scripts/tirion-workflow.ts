import { lstat, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import {
  createOmega, createWorkflowCheckpointer, defineWorkflow, DockerSandbox, jsonObjectSchema, type JsonObject,
  parseAgentSpec, SqliteMemoryStore, SqliteOmegaDurableTaskJournalStore, SqliteWorkflowRunStore, tool, toolStep,
} from '@future-agi/omega-core';
import agent from '../omega.agent.json' with { type: 'json' };
import { dockerPath, verifiedPolicy } from './sandbox-validation.js';
import { delegate, target, withTask, type Execution } from './tirion-worker.js';
import { inspectChange, verifyChange } from './regression-proof.js';

function dockerVerifier() {
  const policy = verifiedPolicy(parseAgentSpec(agent).sandbox);
  const dockerExecutable = dockerPath();
  const image = execFileSync(dockerExecutable, ['image', 'inspect', '--format', '{{.Id}} {{.Config.User}}', policy.image],
    { encoding: 'utf8', timeout: 30000, maxBuffer: 65536 }).trim();
  if (!/^sha256:[a-f0-9]{64} node$/.test(image)) throw new Error('Unverified image');
  return async (text: string, signal?: AbortSignal) => {
    const root = await mkdtemp(join(resolve(policy.root), 'verify-'));
    try {
      const sandbox = new DockerSandbox({ ...policy, dockerExecutable, root, image: image.split(' ')[0], memory: '512m', cpus: 1 });
      return await verifyChange(text, sandbox, signal);
    } finally { await rm(root, { recursive: true, force: true }); }
  };
}

export async function preflight() {
  for (const dir of ['.omega', '.omega/workspace', '.omega/tirion-evidence']) {
    await mkdir(dir, { recursive: true });
    if (!(await lstat(dir)).isDirectory()) throw new Error('Unsafe state directory');
  }
  return dockerVerifier();
}

export async function runDemo(signal?: AbortSignal) {
  const verify = await preflight();
  return withTask(120_000, async task => {
    const started = performance.now();
    const startedAt = new Date().toISOString();
    const state = resolve('.omega/tirion-evidence', task.id);
    await mkdir(state, { mode: 0o700 });
    const db = join(state, 'state.sqlite');
    const store = await SqliteWorkflowRunStore.open(db);
    const memory = await SqliteMemoryStore.open(db);
    const journal = await SqliteOmegaDurableTaskJournalStore.open(db);
    let coding: Execution | undefined;
    let change: Awaited<ReturnType<typeof inspectChange>> | undefined;
    let verification: Awaited<ReturnType<typeof verifyChange>> | undefined;
    let stage = 'coding';
    // Keep raw stdout, source text and absolute paths out of tool and checkpoint payloads.
    const inputSchema = jsonObjectSchema({});
    const worker = tool({ name: 'tirion_regression', description: 'Write the single fixture regression with Tirion', inputSchema,
      async execute(_, ctx) {
        coding = await delegate(task, signal ?? ctx.signal);
        return { ...coding };
      } });
    const verifier = tool({ name: 'verify_regression', description: 'Inspect the diff and run offline Vitest', inputSchema,
      async execute(_, ctx): Promise<JsonObject> {
        if (coding?.status !== 'completed' || signal?.aborted) return { skipped: true };
        stage = 'inspection';
        try { change = await inspectChange(task.workspace); }
        catch { return { rejected: true }; }
        stage = 'docker';
        try { verification = await verify(change.text, signal ?? ctx.signal); }
        catch { return { failed: true }; }
        return { ...verification, sha256: change.sha256, file: target };
      } });
    try {
      const app = createOmega({ memory, journal: { store: journal, runId: task.id } });
      const workflow = defineWorkflow({ name: 'Tirion regression proof', steps: [
        toolStep('code', worker, { arguments: {} }), toolStep('verify', verifier, { arguments: {} }),
      ] });
      const run = await app.runWorkflow(workflow, { taskId: task.id, instruction: task.instruction, file: target }, {
        threadId: task.id, checkpointer: createWorkflowCheckpointer({ store, durability: 'sync' }),
      });
      const checkpoint = run.checkpoints.at(-1)?.id;
      const persisted = await store.get(run.id);
      const passed = !signal?.aborted && run.status === 'succeeded' && verification?.passed && checkpoint &&
        persisted?.run.checkpoints.some(c => c.id === checkpoint);
      const report = {
        taskId: task.id, runId: run.id, traceId: run.traceId, checkpoint, startedAt,
        durationMs: Math.round(performance.now() - started), coding: coding ?? null,
        changedFiles: change ? [target] : [], sha256: change?.sha256 ?? null,
        verification: verification ?? null, status: passed ? 'verified' : 'failed', stage,
      };
      await writeFile(join(state, 'result.json'), JSON.stringify(report, null, 2), { flag: 'wx', mode: 0o600 });
      await memory.put({ scope: 'workspace', workspaceId: task.id, kind: 'episodic', tags: ['regression-proof'],
        content: `Task ${task.id}: ${report.status} (run ${run.id})`, importance: 0.5 });
      return report;
    } finally {
      journal.close();
      memory.close();
      store.close();
    }
  });
}
