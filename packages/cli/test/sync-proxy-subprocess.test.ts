/**
 * Reproduces backend E2E harness traps: `rodo sync` uses project.json `serverUrl` + discovery
 * `apiBaseUrl`, not `RODO_SERVER`. Misconfigured forwarders show OFFLINE with no proxy API traffic.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startLocalMock } from './helpers/local-mock-server';
import { BUILT_CLI, gitRepo, runRodoCli } from './helpers/rodo-subprocess';

const DEAD = 'http://127.0.0.1:1';

beforeAll(() => {
  if (!existsSync(BUILT_CLI)) throw new Error('run pnpm build before sync-proxy-subprocess tests');
});

describe('sync + forwarder harness (built CLI subprocess)', () => {
  const closers: Array<() => Promise<void>> = [];
  afterEach(async () => {
    for (const c of closers.splice(0)) await c();
  });

  async function bindRepo(origin: string, home: string, root: string) {
    const r = await runRodoCli(
      BUILT_CLI,
      ['init', '--project', 'shop', '--server', origin, '--connect', 'RODO-PRX-AAAA', '--yes-files'],
      { cwd: root, home },
    );
    expect(r.code).toBe(0);
    const pj = JSON.parse(readFileSync(join(root, 'rodo/shop/project.json'), 'utf8'));
    expect(pj.serverUrl).toBe(origin);
    return pj;
  }

  it('trap: well-known apiBaseUrl points away from proxy → OFFLINE, proxy sees only discovery', async () => {
    const good = await startLocalMock({ connectCodes: { 'RODO-PRX-AAAA': { boardId: 'b1', once: true } } });
    const bad = await startLocalMock({ connectCodes: {}, advertisedApiBase: DEAD });
    closers.push(() => good.close(), () => bad.close());
    const repo = gitRepo();
    try {
      await bindRepo(good.origin, repo.home, repo.root);
      const credPath = join(repo.home, 'credentials');
      const creds = JSON.parse(readFileSync(credPath, 'utf8'));
      creds[bad.origin] = creds[good.origin];
      writeFileSync(credPath, JSON.stringify(creds));
      const pjPath = join(repo.root, 'rodo/shop/project.json');
      const pj = JSON.parse(readFileSync(pjPath, 'utf8'));
      writeFileSync(pjPath, JSON.stringify({ ...pj, serverUrl: bad.origin }));
      bad.clearRequestLog();
      const t0 = Date.now();
      const r = await runRodoCli(BUILT_CLI, ['sync', '--check'], {
        cwd: repo.root,
        home: repo.home,
        env: { RODO_SERVER: bad.origin },
      });
      expect(Date.now() - t0).toBeLessThan(15_000);
      expect(r.out).toContain('OFFLINE');
      const apiOnProxy = bad.requestLog.filter((l) => l.includes('/v1/sync/'));
      expect(apiOnProxy).toHaveLength(0);
      expect(bad.requestLog.some((l) => l.includes('/.well-known/rodo.json'))).toBe(true);
    } finally {
      repo.cleanup();
    }
  });

  it('OK: apiBaseUrl is the proxy origin → sync reaches /v1/sync/time and /meta', async () => {
    const mock = await startLocalMock({
      connectCodes: { 'RODO-PRX-AAAA': { boardId: 'b1', once: true } },
      advertisedApiBase: 'self',
    });
    closers.push(() => mock.close());
    const repo = gitRepo();
    try {
      await bindRepo(mock.origin, repo.home, repo.root);
      mock.clearRequestLog();
      const r = await runRodoCli(BUILT_CLI, ['sync', '--check'], { cwd: repo.root, home: repo.home });
      expect(r.code).toBe(0);
      expect(r.out).not.toContain('OFFLINE: the server cannot be reached');
      expect(mock.requestLog.some((l) => l.includes('/v1/sync/time'))).toBe(true);
      expect(mock.requestLog.some((l) => l.includes('/meta'))).toBe(true);
    } finally {
      repo.cleanup();
    }
  });

  it('RODO_SERVER does not retarget sync (project.json serverUrl wins)', async () => {
    const mock = await startLocalMock({
      connectCodes: { 'RODO-PRX-AAAA': { boardId: 'b1', once: true } },
    });
    closers.push(() => mock.close());
    const repo = gitRepo();
    try {
      await bindRepo(mock.origin, repo.home, repo.root);
      mock.clearRequestLog();
      const r = await runRodoCli(BUILT_CLI, ['sync', '--check'], {
        cwd: repo.root,
        home: repo.home,
        env: { RODO_SERVER: DEAD },
      });
      expect(r.code).toBe(0);
      expect(mock.requestLog.some((l) => l.includes('/v1/sync/time'))).toBe(true);
    } finally {
      repo.cleanup();
    }
  });

  it('trap: credentials keyed by proxy but project.json still upstream → AUTH_REQUIRED, zero proxy API', async () => {
    const mock = await startLocalMock({
      connectCodes: { 'RODO-PRX-AAAA': { boardId: 'b1', once: true } },
    });
    closers.push(() => mock.close());
    const repo = gitRepo();
    try {
      await bindRepo(mock.origin, repo.home, repo.root);
      const pjPath = join(repo.root, 'rodo/shop/project.json');
      const pj = JSON.parse(readFileSync(pjPath, 'utf8'));
      writeFileSync(pjPath, JSON.stringify({ ...pj, serverUrl: DEAD }));
      mock.clearRequestLog();
      const r = await runRodoCli(BUILT_CLI, ['sync', '--check'], {
        cwd: repo.root,
        home: repo.home,
        env: { RODO_SERVER: mock.origin },
      });
      expect(r.out).toContain('AUTH_REQUIRED');
      expect(mock.requestLog.filter((l) => l.includes('/v1/sync/'))).toHaveLength(0);
    } finally {
      repo.cleanup();
    }
  });
});
