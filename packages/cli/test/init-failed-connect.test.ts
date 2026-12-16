/**
 * Failed `rodo init --connect` (invalid / expired / replayed codes): safety contract.
 * Does NOT test live ~10min browser expiry (pending manual).
 */
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { credentialsPath } from '../src/auth/credentials-file';
import { saveToken } from '../src/auth/token-store';
import { runInit } from '../src/commands/init';
import { CARDS_LINE } from '../src/kit/project-scaffold';
import { credKeys } from './helpers/mock-board';
import { installMockBoard, MOCK_ORIGIN } from './helpers/mock-board';
import { exec, initProject, snapshotTree, tempRepo } from './helpers/temp-repo';

let mock: ReturnType<typeof installMockBoard>;

beforeEach(() => {
  mock = installMockBoard({
    connectCodes: {
      'RODO-INIT-OKAA': { boardId: 'b1', once: true },
      'RODO-INIT-EXPIRED': { boardId: 'b1', expired: true },
    },
  });
});

afterEach(() => mock.uninstall());

const credSnapshot = () => (existsSync(credentialsPath()) ? readFileSync(credentialsPath(), 'utf8') : '{}');

async function initConnect(repo: ReturnType<typeof tempRepo>, slug: string, connect: string, extra: Partial<Parameters<typeof runInit>[1]> = {}) {
  return exec(repo, (ctx) =>
    runInit(ctx, { project: slug, server: MOCK_ORIGIN, connect, yesFiles: true, noKitUpdate: true, ...extra }),
  );
}

describe('init failed connect — scaffold & safety contract', () => {
  it('invalid code: exit 4, no credentials, unbound scaffold kept (no rollback)', async () => {
    const repo = tempRepo();
    const credBefore = credSnapshot();
    await expect(initConnect(repo, 'audit-replay', 'RODO-NOT-A-CODE')).rejects.toMatchObject({
      exitCode: 4,
      message: expect.stringMatching(/CONNECT_CODE_INVALID|invalid/i),
    });
    expect(credSnapshot()).toBe(credBefore);
    expect(credKeys()).not.toContain(MOCK_ORIGIN);
    expect(repo.exists('rodo/audit-replay/project.json')).toBe(true);
    const pj = JSON.parse(repo.read('rodo/audit-replay/project.json'));
    expect(pj.boardId).toBeNull();
    expect(pj.serverUrl).toBeNull();
    const gi = repo.exists('.gitignore') ? repo.read('.gitignore') : '';
    expect(gi).not.toContain(CARDS_LINE);
  });

  it('expired code: exit 4, disk unchanged except new scaffold tree', async () => {
    const repo = tempRepo();
    const beforeKeys = Object.keys(JSON.parse(credSnapshot() || '{}'));
    await expect(initConnect(repo, 'audit-expire', 'RODO-INIT-EXPIRED')).rejects.toMatchObject({
      exitCode: 4,
      message: expect.stringContaining('EXPIRED'),
    });
    expect(credKeys()).toEqual(beforeKeys);
    expect(JSON.parse(repo.read('rodo/audit-expire/project.json')).boardId).toBeNull();
  });

  it('replayed code: exit 4 on second use, first bind unchanged', async () => {
    const repo = tempRepo();
    const r1 = await initConnect(repo, 'shop', 'RODO-INIT-OKAA');
    expect(r1.code).toBe(0);
    const pj1 = JSON.parse(repo.read('rodo/shop/project.json'));
    expect(pj1.boardId).toBe('b1');
    const treeAfterOk = snapshotTree(repo.root);
    await expect(initConnect(repo, 'audit-replay', 'RODO-INIT-OKAA')).rejects.toMatchObject({ exitCode: 4 });
    expect(JSON.parse(repo.read('rodo/shop/project.json'))).toEqual(pj1);
    expect(snapshotTree(repo.root)['rodo/shop/project.json']).toBe(treeAfterOk['rodo/shop/project.json']);
    expect(JSON.parse(repo.read('rodo/audit-replay/project.json')).boardId).toBeNull();
  });

  it('pre-existing bound project: invalid connect does not overwrite binding or user edits', async () => {
    const repo = tempRepo();
    await initProject(repo, 'shop');
    await initConnect(repo, 'shop', 'RODO-INIT-OKAA');
    const customName = 'My Custom Shop Name';
    repo.write('rodo/shop/project.json', JSON.stringify({
      ...JSON.parse(repo.read('rodo/shop/project.json')),
      name: customName,
    }, null, 2));
    saveToken(MOCK_ORIGIN, { token: 'rodo_dev_premain', deviceId: 'd0', expiresAt: '2099-01-01' });
    const credBefore = credSnapshot();
    await expect(initConnect(repo, 'shop', 'RODO-NOT-A-CODE')).rejects.toMatchObject({ exitCode: 4 });
    const pj = JSON.parse(repo.read('rodo/shop/project.json'));
    expect(pj.boardId).toBe('b1');
    expect(pj.name).toBe(customName);
    expect(credSnapshot()).toBe(credBefore);
  });

  it('pre-existing unbound project: invalid connect leaves prior project.json bytes', async () => {
    const repo = tempRepo();
    await exec(repo, (ctx) => runInit(ctx, { project: 'shop', methodOnly: true, yesFiles: true, noKitUpdate: true }));
    const custom = JSON.stringify({ ...JSON.parse(repo.read('rodo/shop/project.json')), name: 'Frozen' }, null, 2);
    repo.write('rodo/shop/project.json', custom);
    await expect(initConnect(repo, 'shop', 'RODO-INVALID-X')).rejects.toMatchObject({ exitCode: 4 });
    expect(repo.read('rodo/shop/project.json')).toBe(custom);
  });
});
