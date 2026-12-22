import { preflight, runDemo } from './tirion-workflow.js';

const controller = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => controller.abort());
try {
  if (process.argv.includes('--preflight')) {
    await preflight();
    console.log('Docker image and state roots verified; worker not invoked.');
  } else {
    const report = await runDemo(controller.signal);
    console.log(JSON.stringify(report, null, 2));
    if (report.status !== 'verified') process.exitCode = 1;
  }
} catch (error) {
  const code = error instanceof Error && 'code' in error ? String(error.code) : '';
  const location = error instanceof Error ? error.stack?.match(/tirion-(?:demo|workflow|worker)\.ts:\d+:\d+/)?.[0] : undefined;
  console.error('Demo failed', /^[A-Z_]{2,40}$/.test(code) ? code : 'runtime', location);
  process.exitCode = 1;
}
