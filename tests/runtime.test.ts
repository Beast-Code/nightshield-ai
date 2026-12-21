import { expect, it, vi } from 'vitest';

it('runs the registered agent through the local Echo provider', { timeout: 30_000 }, async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    await import('../quickstart.js');
    expect(log).toHaveBeenCalledWith('Echo: hello from nightshield-ai');
  } finally {
    log.mockRestore();
  }
});

it('blocks packaging when scaffold tools are still present', async () => {
  const previous = process.exitCode;
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubEnv('OMEGA_ALLOW_SCAFFOLD_TOOLS', undefined);
  try {
    process.exitCode = 0;
    await import('../scripts/check-scaffold.js');
    expect(process.exitCode).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('tools.ts: replaceBeforeProduction'));
    expect(error).toHaveBeenCalledWith(expect.stringContaining('omega.capabilities.json: scaffoldStatus'));
  } finally {
    process.exitCode = previous;
    error.mockRestore();
    vi.unstubAllEnvs();
  }
});
