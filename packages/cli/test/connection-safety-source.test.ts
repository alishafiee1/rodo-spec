/**
 * Source tree @2.7.0 — binding safeguards expected to match published npm 2.6.0+ behavior.
 * Complements S05–S07 and S11 in connection-audit.test.ts (see board-connect.test.ts too).
 */
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { readProject, writeProject } from '../src/core/project';
import { runInit } from '../src/commands/init';
import { runSync } from '../src/commands/sync';
import { CLI_VERSION } from '../src/commands/version';
import { exec, initProject, tempRepo } from './helpers/temp-repo';
import { installMockBoard, MOCK_ORIGIN } from './helpers/mock-board';

let mock: ReturnType<typeof installMockBoard>;

beforeEach(() => {
  mock = installMockBoard({
    connectCodes: {
      'RODO-TEST-AAAA': { boardId: 'b1', once: true },
      'RODO-TEST-BBBB': { boardId: 'b2', once: true },
    },
  });
});

afterEach(() => mock.uninstall());

async function connectInit(repo: ReturnType<typeof tempRepo>, slug: string, connect = 'RODO-TEST-AAAA') {
  await initProject(repo, slug);
  return exec(repo, (ctx) => runInit(ctx, { project: slug, server: MOCK_ORIGIN, connect, yesFiles: true }));
}

describe(`source binding safety @${CLI_VERSION}`, () => {
  it('S05: reject board change without --rebind (ALREADY_BOUND, exit 2)', async () => {
    const repo = tempRepo();
    await connectInit(repo, 'shop');
    await expect(
      exec(repo, (ctx) => runInit(ctx, { project: 'shop', server: MOCK_ORIGIN, board: 'b2', yesFiles: true })),
    ).rejects.toMatchObject({ exitCode: 2, message: expect.stringContaining('ALREADY_BOUND') });
    expect(JSON.parse(repo.read('rodo/shop/project.json')).boardId).toBe('b1');
  });

  it('S06: --rebind moves board and drops old .rodo/base (behavioral; also board-connect.test.ts)', async () => {
    const repo = tempRepo();
    await connectInit(repo, 'shop', 'RODO-TEST-AAAA');
    const baseDir = join(repo.root, 'rodo/shop/.rodo/base');
    repo.write('rodo/shop/.rodo/base/marker.txt', 'was-here');
    expect(existsSync(join(baseDir, 'marker.txt'))).toBe(true);
    const r = await exec(repo, (ctx) => runInit(ctx, { project: 'shop', server: MOCK_ORIGIN, board: 'b2', rebind: true, yesFiles: true }));
    expect(r.code).toBe(0);
    expect(JSON.parse(repo.read('rodo/shop/project.json')).boardId).toBe('b2');
    expect(JSON.parse(repo.read('rodo/shop/.rodo/state.json')).boardId).toBe('b2');
    expect(existsSync(join(baseDir, 'marker.txt'))).toBe(false);
  });

  it('S07: reject second folder binding same board (BOARD_ALREADY_USED)', async () => {
    const repo = tempRepo();
    await connectInit(repo, 'shop');
    await exec(repo, (ctx) => runInit(ctx, { project: 'back', methodOnly: true, yesFiles: true }));
    await expect(
      exec(repo, (ctx) => runInit(ctx, { project: 'back', server: MOCK_ORIGIN, board: 'b1', yesFiles: true })),
    ).rejects.toMatchObject({ exitCode: 2, message: expect.stringContaining('BOARD_ALREADY_USED') });
  });

  it('S11: sync notes BOARD_CHANGED after manual project.json edit', async () => {
    const repo = tempRepo();
    await connectInit(repo, 'shop');
    const dir = join(repo.root, 'rodo/shop');
    const cur = readProject(dir, 'shop').project!;
    writeProject(dir, { ...cur, boardId: 'b2' });
    mock.seedLogin();
    const r = await exec(repo, (ctx) => runSync(ctx, { check: true }));
    expect(r.stdout).toContain('BOARD_CHANGED');
  });
});
