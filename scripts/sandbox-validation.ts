import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { win32 } from 'node:path';
import type { SandboxPolicy, TraceEvent } from '@future-agi/omega-core';

export const command = 'nightshield-check';

export function dockerPath(platform = process.platform, home = homedir(), exists = existsSync) {
  const candidates = platform === 'win32' ? [
    String.raw`C:\Program Files\Docker\Docker\resources\bin\docker.exe`,
    win32.join(home, 'AppData', 'Local', 'Programs', 'DockerDesktop', 'resources', 'bin', 'docker.exe'),
  ] : ['/usr/bin/docker', '/usr/local/bin/docker'];
  const executable = candidates.find(path => exists(path));
  assert(executable, 'Docker CLI not found in a supported installation directory');
  return executable;
}

export function verifiedPolicy(policy: SandboxPolicy | undefined) {
  assert.deepEqual(policy, {
    mode: 'docker', image: 'localhost/nightshield-sandbox:1', root: '.omega/workspace',
    network: 'none', timeoutMs: 60000, maxOutputBytes: 65536, inheritEnv: false,
    commandAllowlist: [command],
  });
  assert(policy?.image && policy.root);
  return { ...policy, image: policy.image, root: policy.root };
}

export function verifyReceipt(stdout: string, nonce: string, workspaceReceipt: string) {
  const receipt = JSON.parse(stdout);
  assert.equal(receipt.nonce, nonce);
  assert.match(receipt.container, /^[0-9a-f]{12}$/);
  assert(Number.isSafeInteger(receipt.uid) && receipt.uid > 0, 'Expected a non-root container user');
  assert.equal(workspaceReceipt, nonce);
  return receipt;
}

export function verifyTrace(events: readonly Pick<TraceEvent, 'kind' | 'traceId' | 'runId' | 'timestamp'>[],
  saved: { runId: string; traceId: string }) {
  assert(events.some(e => e.kind === 'workflow.finished' && e.runId === saved.runId &&
    e.traceId === saved.traceId && Number.isFinite(Date.parse(e.timestamp))), 'Missing matching workflow completion');
}
