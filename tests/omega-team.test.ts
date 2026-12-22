import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { agents, ProviderLimit, runRegistered } from '../scripts/omega-team.js';

const execute = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async importOriginal => ({
  ...await importOriginal<typeof import('node:child_process')>(), execFile: execute,
}));
afterEach(() => execute.mockReset());
const supervisor = agents('gpt-5.6-luna')[0].spec;

it('runs only the registered spec through the isolated OAuth CLI with retries disabled', async () => {
  execute.mockImplementationOnce((_exe, _args, _options, callback) => callback(null, { stdout: '  openai: oauth (login)' }));
  let path = '';
  let saved;
  execute.mockImplementationOnce((_exe, _args, options, callback) => {
    path = join(options.cwd, 'agent.json');
    saved = JSON.parse(readFileSync(path, 'utf8'));
    callback(null, { stdout: ' {"decision":"discover"}\n' });
  });
  expect(await runRegistered(supervisor, { scope: 'fixture' })).toBe('{"decision":"discover"}');
  expect(saved).toMatchObject({ id: 'supervisor', tools: [], model: 'openai:gpt-5.6-luna' });
  const [, args, options] = execute.mock.calls[1];
  expect(args).toEqual(expect.arrayContaining(['--backend', 'openai', '--model', 'gpt-5.6-luna', '--no-mcp', '--no-learning']));
  expect(options.env.OPENAI_API_KEY).toBeUndefined();
  expect(options.env.OMEGA_MODEL_RETRY).toBe('off');
  await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('refuses a non-OAuth backend before sending the input', async () => {
  execute.mockImplementationOnce((_exe, _args, _options, callback) => callback(null, { stdout: 'openai: api-key' }));
  await expect(runRegistered(supervisor, {})).rejects.toThrow('Omega runtime unavailable');
  expect(execute).toHaveBeenCalledOnce();
});

it('classifies quota errors without retry or returning raw diagnostics', async () => {
  execute.mockImplementationOnce((_exe, _args, _options, callback) => callback(null, { stdout: 'openai: oauth' }));
  execute.mockImplementationOnce((_exe, _args, _options, callback) => callback(Object.assign(new Error('CLI failed'), { stderr: 'HTTP 429 private' })));
  await expect(runRegistered(supervisor, {})).rejects.toBeInstanceOf(ProviderLimit);
  expect(execute).toHaveBeenCalledTimes(2);
});
