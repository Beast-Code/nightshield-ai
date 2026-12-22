import { runDemo } from './tirion-workflow.js';

const controller = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => controller.abort());
try {
  const report = await runDemo(controller.signal, process.env.NIGHTSHIELD_MODEL ?? 'gpt-5.6-luna');
  console.log(JSON.stringify({ status: report.status, model: report.team?.model, attempted: report.team?.attempted,
    decisions: report.team?.decisions, reason: report.team?.reason, worker: report.coding?.status,
    verification: report.verification, sha256: report.sha256, checkpoint: Boolean(report.checkpoint) }, null, 2));
  if (report.status !== 'verified') process.exitCode = 1;
} catch {
  console.error('Team setup or persistence failed; no verified result.');
  process.exitCode = 1;
}
