import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';

export const target = 'eligibility.test.ts';
export const source = 'export function eligible(age: number): boolean { return age >= 18; }\n';
export type CodingTask = Readonly<{
  id: string; workspace: string; timeoutMs: number;
  instruction: 'test-inclusive-threshold'; file: typeof target;
}>;
const authorized = new WeakSet<CodingTask>();

// Only issue capabilities for fresh empty directories, never accept caller-supplied repositories.
export async function withTask<T>(timeoutMs: number, run: (task: CodingTask) => Promise<T>) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 180_000) throw new Error('Invalid deadline');
  const workspace = await mkdtemp(join(await realpath(tmpdir()), 'nightshield-coding-'));
  const task = Object.freeze({ id: randomUUID(), workspace, timeoutMs, instruction: 'test-inclusive-threshold', file: target });
  authorized.add(task);
  try { return await run(task); }
  finally {
    authorized.delete(task);
    await rm(workspace, { recursive: true, force: true });
  }
}

type Status = 'completed' | 'permission' | 'usage-limit' | 'rate-limit' | 'failed' | 'malformed' |
  'incomplete' | 'timeout' | 'cancelled' | 'output-limit' | 'unavailable' | 'unauthorized';
type Outcome = { status: Status; sessionId?: string };
export type Execution = Outcome & { taskId: string; exitCode: number | null; durationMs: number };

function failure(text: string): Status | undefined {
  if (/usage[_ -]?limit|quota|budget_cap|insufficient_quota/i.test(text)) return 'usage-limit';
  if (/rate[_ -]?limit|too many requests|\b429\b/i.test(text)) return 'rate-limit';
  if (/permission_fail|fail_on_ask|permission denied/i.test(text)) return 'permission';
  if (/timed?[_ -]?out|timeout/i.test(text)) return 'timeout';
}

export function parseExecution(stdout: string, stderr: string, code: number | null): Outcome {
  let r;
  try { r = JSON.parse(stdout); }
  catch { return { status: failure(stderr) ?? 'malformed' }; }
  if (r?.schema_version !== 1) return { status: 'malformed' };
  const sessionId = typeof r.session_id === 'string' && /^sess_[a-z0-9]{1,64}$/i.test(r.session_id) ? r.session_id : undefined;
  const result = (status: Status): Outcome => sessionId ? { status, sessionId } : { status };
  const problem = failure(`${stderr} ${r.exit_classification} ${JSON.stringify(r.error)} ${r.incomplete?.reason} ${r.final_text}`);
  if (problem) return result(problem);
  if (r.permissions?.denied || r.tools?.denials || r.approval_bypass) return result('permission');
  if (code === 143) return result('timeout');
  if (code === null || code === 130 || r.outcome?.status === 'cancelled') return result('cancelled');
  if (code !== 0 || r.exit_code !== code || r.error || r.exit_classification !== 'success') return result('failed');
  if (r.outcome?.status !== 'completed' || r.incomplete || r.structured_output_error || r.stop_reason === 'max_tokens' ||
      r.stop_reason === 'refusal' || r.tools?.calls !== 1 || r.tools.successes !== 1 || r.tools.errors !== 0) return result('incomplete');
  if (r.permissions?.mode !== 'fail-on-ask' || r.permissions.denied !== 0 || r.permissions.auto_approved !== 0 ||
      r.tools.denials !== 0 || r.approval_bypass !== false || r.sandbox_degraded !== false) return result('permission');
  return result('completed');
}

export async function delegate(task: CodingTask, signal?: AbortSignal): Promise<Execution> {
  const start = performance.now();
  const receipt = (outcome: Outcome, exitCode: number | null = null): Execution => ({
    ...outcome, exitCode, taskId: task.id, durationMs: Math.round(performance.now() - start),
  });
  if (!authorized.delete(task) || !(await lstat(task.workspace)).isDirectory() ||
      await realpath(task.workspace) !== task.workspace || (await readdir(task.workspace)).length) {
    return receipt({ status: 'unauthorized' });
  }
  if (signal?.aborted) return receipt({ status: 'cancelled' });
  const executable = process.platform === 'win32'
    ? join(homedir(), 'AppData', 'Local', 'Programs', 'tirion', 'tirion.exe') : '/usr/local/bin/tirion';
  const args = ['--cd', task.workspace, '--mode', 'build', '--access', 'workspace', '--shell-sandbox', 'required',
    '--allow-tool', 'write_file', '--no-subagents', '--no-memory-auto-save', '--prompt-permission-mode', 'fail-on-ask',
    '--max-model-requests', '4', '--timeout', String(Math.floor(task.timeoutMs / 1000)), '--format', 'result-json', '--prompt', '-'];
  const input = JSON.stringify({ taskId: task.id, instruction: task.instruction, source,
    request: `Use write_file exactly once to create only ${task.file} in this empty workspace. ` +
      `The verifier supplies eligibility.ts separately. Import { eligible } from './eligibility'. ` +
      `Write one Vitest test using global test and expect, no Vitest import. Use a quoted title and a zero-argument arrow function with a block. Check ages 17, 18 and 19 with exactly three direct expect(eligible(number)).toBe(boolean) assertions using literals. No other code, files, commands or tests. Reply done.` });
  return new Promise(resolve => {
    const child = spawn(executable, args, { cwd: task.workspace, shell: false, windowsHide: true });
    let stdout = '', stderr = '', bytes = 0;
    let stopped: Status | undefined;
    function stop(reason: Status) {
      if (stopped) return;
      stopped = reason;
      child.kill('SIGKILL');
    }
    const cancel = () => stop('cancelled');
    signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => stop('timeout'), task.timeoutMs);
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (chunk: string) => {
        bytes += Buffer.byteLength(chunk);
        if (bytes > 131072) return stop('output-limit');
        if (stream === child.stdout) stdout += chunk;
        else stderr += chunk;
      });
      stream.on('error', () => stop('failed'));
    }
    child.on('error', () => { stopped ??= 'unavailable'; });
    child.stdin.on('error', () => stop('failed'));
    child.once('close', code => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      resolve(receipt(stopped ? { status: stopped } : parseExecution(stdout, stderr, code), code));
    });
    child.stdin.end(input);
  });
}
