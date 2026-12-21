#!/usr/local/bin/node
// The SDK allowlist matches programs, not arguments. Never forward user options to a shell or npm.
const { execFileSync } = require('node:child_process');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { hostname, networkInterfaces } = require('node:os');
const assert = require('node:assert/strict');

const [operation, ...extra] = process.argv.slice(2);
if (process.getuid() === 0 || process.cwd() !== '/workspace' || extra.length) {
  throw new Error('Expected a non-root workspace and one operation');
}

if (operation === 'probe') {
  const version = command => execFileSync(command, ['--version'], { encoding: 'utf8' }).trim();
  const status = readFileSync('/proc/self/status', 'utf8');
  assert.match(status, /^CapEff:\s+0+$/m);
  assert.match(status, /^NoNewPrivs:\s+1$/m);
  assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
  assert.equal(process.env.NIGHTSHIELD_HOST_CANARY, undefined);
  for (const path of ['/var/run/docker.sock', '/workspace/.git', '/workspace/.env', '/workspace/.omega', '/workspace/../host-only']) {
    assert.equal(existsSync(path), false, `Unexpected mount: ${path}`);
  }
  assert.throws(() => writeFileSync('/opt/nightshield/forbidden', ''), { code: 'EROFS' });
  assert.equal(existsSync('/tmp/previous-container'), false);
  writeFileSync('/tmp/previous-container', 'ephemeral');
  const nonce = readFileSync('input.txt', 'utf8');
  writeFileSync('receipt.txt', nonce);
  console.log(JSON.stringify({ container: hostname(), nonce, uid: process.getuid(), node: process.version,
    npm: version('npm'), git: version('git'), vitest: version('/opt/nightshield/node_modules/.bin/vitest') }));
} else if (operation === 'test') {
  execFileSync('/opt/nightshield/node_modules/.bin/vitest', ['run', '--globals', '--maxWorkers=1'], { stdio: 'inherit' });
} else {
  console.error('Unsupported sandbox operation');
  process.exitCode = 64;
}
