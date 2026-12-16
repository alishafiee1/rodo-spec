import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BUILT_CLI = join(dirname(fileURLToPath(import.meta.url)), '../../dist/index.js');

export function freshHome(): string {
  return mkdtempSync(join(tmpdir(), 'rodo-home-spawn-'));
}

export function gitRepo(): { root: string; home: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), 'rodo-spawn-repo-'));
  const home = freshHome();
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: root });
  spawnSync('git', ['commit', '-q', '--allow-empty', '-m', 'init'], {
    cwd: root,
    env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' },
  });
  return {
    root,
    home,
    cleanup: () => {
      rmSync(root, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    },
  };
}

/** Async subprocess wrapper (no global fetch stub). */
export function runRodoCli(
  bin: string,
  args: string[],
  o: { cwd: string; home: string; env?: Record<string, string | undefined> },
): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin, ...args], {
      cwd: o.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        ...o.env,
        RODO_HOME: o.home,
        NO_COLOR: '1',
        NODE_OPTIONS: '',
      },
    });
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const t = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`rodo subprocess timeout (${args.join(' ')})`));
    }, 45_000);
    child.on('close', (code) => {
      clearTimeout(t);
      resolve({ code: code ?? 1, out });
    });
    child.on('error', (e) => {
      clearTimeout(t);
      reject(e);
    });
  });
}
