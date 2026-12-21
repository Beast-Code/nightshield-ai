import { expect, it } from 'vitest';

// Run the same assertion-rich integration path as npm run sandbox:smoke, under V8 coverage.
it('recovers persisted Omega evidence after replacing offline containers', { timeout: 300_000 }, async () => {
  const { report } = await import('../scripts/sandbox-smoke.js');
  expect(report.first).not.toBe(report.second);
  expect(report.traceEvents).toBeGreaterThan(0);
  expect(report.finishedAt >= report.startedAt).toBe(true);
});
