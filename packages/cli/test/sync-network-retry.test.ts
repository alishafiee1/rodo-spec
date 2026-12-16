import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runInit } from '../src/commands/init';
import { runSync } from '../src/commands/sync';
import { newState, writeBase, writeState } from '../src/sync/state';
import { addCycle, cardText, exec, initProject, tempRepo } from './helpers/temp-repo';
import { installMockBoard, MOCK_API, MOCK_ORIGIN, sampleCard } from './helpers/mock-board';

let mock: ReturnType<typeof installMockBoard>;

beforeEach(() => {
  mock = installMockBoard({
    connectCodes: { 'RODO-TEST-AAAA': { boardId: 'b1', once: true } },
    pushFailCount: 1,
  });
});

afterEach(() => mock.uninstall());

async function boundWithCard() {
  const repo = tempRepo();
  await initProject(repo, 'shop');
  await exec(repo, (ctx) => runInit(ctx, { project: 'shop', server: MOCK_ORIGIN, connect: 'RODO-TEST-AAAA', yesFiles: true }));
  addCycle(repo, 'shop', '004-a', cardText({ folder: '004-a', title: 'edited', extraFm: 'id: cid00000000000000000card1' }));
  const dir = join(repo.root, 'rodo/shop');
  const st = newState({ serverUrl: MOCK_ORIGIN, apiBaseUrl: MOCK_API, boardId: 'b1', deviceId: 'd1' });
  st.cards['cid00000000000000000card1'] = {
    path: 'cycles/004-a/card.rodo.md',
    baseRev: '5',
    baseHash: '',
    fileHash: '',
    simpleDocHash: null,
    simpleDocBranch: null,
    lastSyncAt: 1,
  };
  writeState(dir, st);
  writeBase(dir, sampleCard());
  mock.seedLogin();
  return repo;
}

describe('sync network retry + opId idempotency (source 2.7.0)', () => {
  it('503 on push is retried by Http (3 attempts) without extra duplicate opIds', async () => {
    const repo = await boundWithCard();
    await exec(repo, (ctx) => runSync(ctx, {}));
    expect(mock.pushAttempts).toBeGreaterThan(1);
    expect(mock.appliedOpIds.length).toBeGreaterThan(0);
    const uniq = new Set(mock.appliedOpIds);
    expect(uniq.size).toBe(mock.appliedOpIds.length);
  });

  it('re-applied opIds on mock return NOOP (committed-then-503 semantics)', async () => {
    mock.uninstall();
    mock = installMockBoard({
      connectCodes: { 'RODO-TEST-AAAA': { boardId: 'b1', once: true } },
      pushFailCount: 1,
    });
    const repo = await boundWithCard();
    const r = await exec(repo, (ctx) => runSync(ctx, {}));
    expect(r.code).toBe(0);
    expect(mock.pushAttempts).toBe(2);
    expect(mock.appliedOpIds.length).toBeGreaterThan(0);
  });
});
