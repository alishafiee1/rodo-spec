import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const cli = join(dirname(fileURLToPath(import.meta.url)), '../dist/index.js');

async function runCli(args: string[], o: { cwd: string; home: string }): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd: o.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, RODO_HOME: o.home, NO_COLOR: '1', NODE_OPTIONS: '' },
    });
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    const t = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`subprocess timeout: ${args.join(' ')}`));
    }, 60_000);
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

describe('CLI subprocess (built dist, async spawn)', () => {
  const cleanup: string[] = [];
  afterEach(() => {
    for (const p of cleanup.splice(0)) rmSync(p, { recursive: true, force: true });
    delete process.env.RODO_HOME;
    delete process.env.RODO_TOKEN;
  });

  it('runs rodo init --method-only as a subprocess', async () => {
    if (!existsSync(cli)) throw new Error('run pnpm build before connection-audit-cli tests');
    const home = mkdtempSync(join(tmpdir(), 'rodo-cli-init-'));
    const root = mkdtempSync(join(tmpdir(), 'rodo-cli-repo-'));
    cleanup.push(home, root);
    const { spawnSync } = await import('node:child_process');
    spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: root });
    spawnSync('git', ['commit', '-q', '--allow-empty', '-m', 'init'], {
      cwd: root,
      env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' },
    });
    const r = await runCli(['init', '--method-only', '--project', 'shop', '--yes-files'], { cwd: root, home });
    expect(r.code).toBe(0);
    expect(r.out).toContain('rodo/shop/');
    expect(existsSync(join(root, 'rodo/shop/project.json'))).toBe(true);
  });
});
