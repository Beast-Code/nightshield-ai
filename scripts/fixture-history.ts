import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { source } from './tirion-worker.js';

const original = source.replace('>=', '>');
const subject = 'Fix eligibility at the inclusive age threshold';
export type History = {
  parent: string; commit: string; subject: string; before: string; after: string; files: string[];
};

export function supported(h: History) {
  return [h.parent, h.commit].every(id => /^[a-f0-9]{40}$/.test(id)) && h.parent !== h.commit &&
    h.subject === subject && h.before === original && h.after === source &&
    h.files.length === 1 && h.files[0] === 'eligibility.ts';
}

// Only this disposable repository is authorized. No caller-supplied path, ref, Git config or hooks.
export async function readFixture(): Promise<History> {
  const cwd = await mkdtemp(join(tmpdir(), 'nightshield-history-'));
  const git = (...args: string[]) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], {
    cwd, encoding: 'utf8', timeout: 10000, maxBuffer: 16384,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: cwd,
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(cwd, 'no-config'), GIT_TERMINAL_PROMPT: '0' },
  });
  try {
    git('init', '-q', '--template=', '--object-format=sha1');
    for (const [text, message] of [[original, 'Add eligibility'], [source, subject]]) {
      await writeFile(join(cwd, 'eligibility.ts'), text);
      git('add', '--', 'eligibility.ts');
      git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', message);
    }
    const [commit, parent, title] = git('log', '-1', '--format=%H%n%P%n%s').trim().split(/\r?\n/);
    return { commit, parent, subject: title, before: git('show', 'HEAD^:eligibility.ts'),
      after: git('show', 'HEAD:eligibility.ts'), files: git('ls-tree', '-r', '--name-only', 'HEAD').trim().split(/\r?\n/) };
  } finally { await rm(cwd, { recursive: true, force: true }); }
}
