import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import ts from 'typescript';
import type { DockerSandbox } from '@future-agi/omega-core';
import { source, target } from './tirion-worker.js';
import { command } from './sandbox-validation.js';

// Accept only a named fixture import and one literal test with the three direct boundary assertions.
function validateTest(text: string) {
  const file = ts.createSourceFile(target, text, ts.ScriptTarget.Latest);
  const [imp, statement] = file.statements;
  assert(file.statements.length === 2 && ts.isImportDeclaration(imp) && ts.isExpressionStatement(statement));
  assert(/^import\{eligible\}from['"]\.\/eligibility(?:\.ts)?['"];?$/.test(imp.getText(file).replaceAll(/\s/g, '')));
  const call = statement.expression;
  assert(ts.isCallExpression(call) && ['test', 'it'].includes(call.expression.getText(file)) && call.arguments.length === 2);
  const [title, callback] = call.arguments;
  assert(ts.isStringLiteral(title) && title.text.length > 0 && ts.isArrowFunction(callback) && !callback.parameters.length);
  assert(ts.isBlock(callback.body));
  const actual = callback.body.statements.map(s => s.getText(file).replaceAll(/\s/g, '').replace(/;$/, ''));
  assert.equal(actual.length, 3);
  for (const age of [17, 18, 19]) {
    assert(actual.includes(`expect(eligible(${age})).toBe(${age >= 18})`));
  }
  return actual;
}

export async function inspectChange(workspace: string) {
  assert(await realpath(workspace) === workspace && (await lstat(workspace)).isDirectory());
  assert.deepEqual(await readdir(workspace), [target]);
  const path = join(workspace, target);
  const stat = await lstat(path);
  assert(stat.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= 4096);
  const text = await readFile(path, 'utf8');
  const assertions = validateTest(text);
  return { text, assertions, sha256: createHash('sha256').update(text).digest('hex') };
}

export async function verifyChange(text: string, sandbox: DockerSandbox, signal?: AbortSignal) {
  // Stage checked bytes only. Never bind the writer directory or any host session files.
  await sandbox.writeFile(target, text);
  await sandbox.writeFile('eligibility.ts', source);
  const result = await sandbox.run({ command, args: ['test'], signal });
  const output = result.stdout.replaceAll(/\u001b\[[0-9;]*m/g, '');
  const passed = !result.timedOut && result.exitCode === 0 && output.includes(target) && /Tests\s+1 passed \(1\)/.test(output);
  return { passed, exitCode: result.exitCode, timedOut: result.timedOut };
}
