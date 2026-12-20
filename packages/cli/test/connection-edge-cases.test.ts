import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInit } from '../src/commands/init';
import { runSync } from '../src/commands/sync';
import { runDoctor } from '../src/commands/doctor';
import { runStatus } from '../src/commands/status';
import { deleteToken, getToken, saveToken } from '../src/auth/token-store';
import { board, cardState, fakeServer, SERVER } from './helpers/fake-server';
import { cardText, exec, initProject, snapshotTree, tempRepo, type Repo } from './helpers/temp-repo';

// Connection edge cases: reconnects, user switches, boards the server refuses, server errors, dry runs and the lock.

const ID1 = 'cid00000000000000000card1';

beforeEach(() => { process.env.RODO_TOKEN = 'rodo_dev_test'; process.env.RODO_HOME = mkdtempSync(join(tmpdir(), 'rodo-home-')); });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.RODO_TOKEN; process.env.RODO_HOME = process.env.RODO_TEST_HOME; });

async function freshRepo(): Promise<Repo> {
  const repo = tempRepo();
  await initProject(repo, 'shop');
  return repo;
}
const connect = (repo: Repo, boardId: string, extra: Record<string, unknown> = {}) =>
  exec(repo, (ctx) => runInit(ctx, { project: 'shop', board: boardId, server: SERVER, yesFiles: true, ...extra }), { json: true, lang: 'fa' });
const sync = (repo: Repo, opts: Record<string, unknown> = {}) => exec(repo, (ctx) => runSync(ctx, opts));
const state = (repo: Repo) => JSON.parse(repo.read('rodo/shop/.rodo/state.json'));
const cardFilesWith = (repo: Repo, id: string) => Object.entries(snapshotTree(repo.root)).filter(([k, v]) => k.endsWith('.rodo.md') && v.includes(id)).map(([k]) => k);
const ops = (srv: ReturnType<typeof fakeServer>) => srv.pushes().flatMap((c) => c.body.ops);

/** Answers one path (regex) with a fixed reply; everything else goes to the fake server. */
function intercept(path: RegExp, status: number, body: unknown) {
  const inner = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
    path.test(new URL(url).pathname) ? new Response(JSON.stringify(body), { status }) : inner(url, init));
}
/** Uses a stored token (not RODO_TOKEN) so the device id is known. */
function loginAs(deviceId: string) {
  delete process.env.RODO_TOKEN;
  saveToken(SERVER, { token: `rodo_dev_${deviceId}`, deviceId, expiresAt: '' });
}

describe('a) reconnect / lost state', () => {
  it('init again on the same board keeps the cards and the sync position', async () => {
    fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    const before = state(repo);
    await connect(repo, 'b1');
    expect(state(repo).cards[ID1]).toBeDefined();
    expect(state(repo).lastSeq).toBe(before.lastSeq);
  });

  it('state.json deleted: the next sync re-records the card, then remote edits and local deletes are tracked', async () => {
    const srv = fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    rmSync(join(repo.root, 'rodo/shop/.rodo'), { recursive: true, force: true });
    expect((await sync(repo)).code).toBe(0);
    expect(state(repo).cards[ID1]).toBeDefined();
    expect(repo.exists(`rodo/shop/.rodo/base/${ID1}.json`)).toBe(true);

    // remote edit (the fake server lists a card again with a higher rev)
    const b = srv.boards.get('b1')!;
    b.cards.push({ ...b.cards[0]!, rev: '2', title: 'Edited on the web' });
    await sync(repo);
    const [path] = cardFilesWith(repo, ID1);
    expect(repo.read(path!)).toContain('Edited on the web');

    // local delete becomes an archive
    rmSync(join(repo.root, path!));
    srv.calls.length = 0;
    await sync(repo);
    expect(ops(srv).filter((o: any) => o.kind === 'ARCHIVE' && o.cardId === ID1)).toHaveLength(1);
  });
});

describe('b) user switch on the same repo', () => {
  it('user A then user B: the sync state carries B\'s device; a 403 is reported cleanly', async () => {
    fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    loginAs('devA');
    await connect(repo, 'b1');
    await sync(repo);
    expect(state(repo).deviceId).toBe('devA');

    deleteToken(SERVER);
    loginAs('devB');
    await sync(repo);
    expect(state(repo).deviceId).toBe('devB');

    intercept(/\/v1\/sync\/boards\/b1\/meta$/, 403, { code: 'BOARD_FORBIDDEN', message: 'no access for this user' });
    const r = await sync(repo);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('BOARD_FORBIDDEN');
    expect(repo.exists('rodo/shop/.rodo/sync.lock')).toBe(false);
  });
});

describe('c) doctor and status on boards the server refuses', () => {
  const doctorBinding = async (repo: Repo) => (await exec(repo, (ctx) => runDoctor(ctx), { json: true })).json().checks.find((c: any) => c.id === 'binding');
  const statusProject = async (repo: Repo) => (await exec(repo, (ctx) => runStatus(ctx, {}), { json: true })).json().projects[0];

  it('archived board', async () => {
    const srv = fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    srv.boards.get('b1')!.archived = true;
    const bind = await doctorBinding(repo);
    expect(bind).toMatchObject({ level: 'FAIL' });
    expect(bind.message).toContain('BOARD_ARCHIVED');
    expect(bind.fix).toContain('rodo init --rebind --board');
    expect((await statusProject(repo)).boardProblem).toBe('archived');
  });

  it('deleted board (404)', async () => {
    const srv = fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    srv.boards.delete('b1');
    const bind = await doctorBinding(repo);
    expect(bind).toMatchObject({ level: 'FAIL' });
    expect(bind.fix).toContain('--rebind');
    expect((await statusProject(repo)).boardProblem).toBe('not found');
  });

  it('forbidden board (403)', async () => {
    fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    intercept(/\/v1\/sync\/boards\/b1\/(meta|changes)$/, 403, { code: 'BOARD_FORBIDDEN', message: 'no access' });
    expect(await doctorBinding(repo)).toMatchObject({ level: 'FAIL' });
    expect((await statusProject(repo)).boardProblem).toBe('forbidden');
  });

  it('unauthenticated (401) is told apart in status', async () => {
    fakeServer([board('b1')]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    intercept(/\/v1\/sync\/boards\/b1\/meta$/, 401, { code: 'DEVICE_TOKEN_INVALID', message: 'bad token' });
    expect((await statusProject(repo)).boardProblem).toBe('unauthenticated');
  });

  it('all cards done: round trip stays clean in doctor and status', async () => {
    const srv = fakeServer([board('b1', { cards: [cardState({ id: ID1, status: 'done' } as any)] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    srv.calls.length = 0;
    await sync(repo);
    expect(srv.pushes()).toHaveLength(0);
    expect(await doctorBinding(repo)).toMatchObject({ level: 'OK' });
    const p = await statusProject(repo);
    expect(p.boardProblem).toBeNull();
    expect(p.cards.every((c: any) => c.sync === 'clean')).toBe(true);
  });
});

describe('d) server errors, dry run, lock', () => {
  it('a 500 on /v1/devices/me does not wipe the stored token', async () => {
    fakeServer([board('b1')]);
    const repo = await freshRepo();
    loginAs('devA');
    await connect(repo, 'b1');
    intercept(/^\/v1\/devices\/me$/, 500, { code: 'INTERNAL', message: 'boom' });
    await expect(connect(repo, 'b1')).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(getToken(SERVER)?.deviceId).toBe('devA');
  });

  it('--dry-run does not write a tempId into the file', async () => {
    fakeServer([board('b1')]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    repo.write('rodo/shop/cycles/004-a/card.rodo.md', cardText({ title: 'New one', folder: '004-a' }));
    const before = repo.read('rodo/shop/cycles/004-a/card.rodo.md');
    await sync(repo, { dryRun: true });
    expect(repo.read('rodo/shop/cycles/004-a/card.rodo.md')).toBe(before);
    expect(before).not.toContain('tempId');
  });

  it('an unexpected throw still releases sync.lock', async () => {
    fakeServer([board('b1')]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    intercept(/\/v1\/sync\/boards\/b1\/meta$/, 200, null); // broken body: meta.board is missing -> TypeError
    await expect(sync(repo)).rejects.toBeTruthy();
    expect(existsSync(join(repo.root, 'rodo/shop/.rodo/sync.lock'))).toBe(false);
  });
});
