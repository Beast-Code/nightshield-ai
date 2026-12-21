import { describe, expect, it } from 'vitest';
import { parseAgentSpec } from '@future-agi/omega-core';
import agent from '../omega.agent.json' with { type: 'json' };
import { dockerPath, verifiedPolicy, verifyReceipt, verifyTrace } from '../scripts/sandbox-validation.js';

const policy = parseAgentSpec(agent).sandbox;

describe('sandbox authorization', () => {
  it('accepts the reviewed portable policy', () => {
    expect(verifiedPolicy(policy)).toEqual(agent.sandbox);
  });
  it.each([
    { network: 'full' }, { inheritEnv: true }, { root: '.' }, { secretEnv: ['MODEL'] },
    { commandAllowlist: ['nightshield-check', 'sh'] }, { image: 'other:latest' }, { timeoutMs: 0 },
  ])('refuses policy drift %j', change => {
    expect(() => verifiedPolicy(Object.assign({}, verifiedPolicy(policy), change))).toThrow();
  });
  it('never falls back to an executable from PATH', () => {
    expect(() => dockerPath('linux', '', () => false)).toThrow(/Docker CLI not found/);
    expect(dockerPath('linux', '', () => true)).toBe('/usr/bin/docker');
    expect(dockerPath('win32', 'C:\\Profile', p => String(p).includes('AppData'))).toBe(
      'C:\\Profile\\AppData\\Local\\Programs\\DockerDesktop\\resources\\bin\\docker.exe');
  });
});

const receipt = { nonce: 'job', container: '123456abcdef', uid: 1001 };
it('correlates stdout with the workspace receipt for a non-root Linux runner', () => {
  expect(verifyReceipt(JSON.stringify(receipt), 'job', 'job')).toEqual(receipt);
  expect(() => verifyReceipt(JSON.stringify(receipt), 'job', 'old')).toThrow();
  expect(() => verifyReceipt('invalid', 'job', 'job')).toThrow(SyntaxError);
});
it.each([{ nonce: 'other' }, { container: 'invalid' }, { uid: 0 }, { uid: '0' }])('rejects invalid receipt %j', change => {
  expect(() => verifyReceipt(JSON.stringify({ ...receipt, ...change }), 'job', 'job')).toThrow();
});

it('requires a timestamped completion from the saved trace and run', () => {
  const saved = { traceId: 'trace', runId: 'run' };
  const event = { ...saved, kind: 'workflow.finished', timestamp: '2026-04-12T12:00:00Z' } as const;
  expect(() => verifyTrace([event], saved)).not.toThrow();
  for (const change of [{ timestamp: 'bad' }, { traceId: 'other' }, { runId: 'other' }, { kind: 'workflow.started' }] as const) {
    expect(() => verifyTrace([{ ...event, ...change }], saved)).toThrow(/completion/);
  }
});
