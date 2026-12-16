import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInit } from '../src/commands/init';
import { runSync } from '../src/commands/sync';
import { runDoctor } from '../src/commands/doctor';
import { repoFingerprint } from '../src/core/git';
import { board, cardState, fakeServer, SERVER } from './helpers/fake-server';
import { cardText, exec, initProject, snapshotTree, tempRepo, type Repo } from './helpers/temp-repo';

// Board connection scenarios: the same repo meets the wrong board, a new board, a renamed board, a renamed folder...
// Each test says the sentence it protects. The fake server remembers every call.

const ID1 = 'cid00000000000000000card1';
const ID2 = 'cid00000000000000000card2';
const ID3 = 'cid00000000000000000card3';

beforeEach(() => { process.env.RODO_TOKEN = 'rodo_dev_test'; process.env.RODO_HOME = mkdtempSync(join(tmpdir(), 'rodo-home-')); });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.RODO_TOKEN; process.env.RODO_HOME = process.env.RODO_TEST_HOME; });

const projectJson = (repo: Repo, slug = 'shop') => JSON.parse(repo.read(`rodo/${slug}/project.json`));
/** every file of the project folder except the sync bookkeeping */
const files = (repo: Repo, slug = 'shop') => Object.fromEntries(Object.entries(snapshotTree(repo.root)).filter(([k]) => k.startsWith(`rodo/${slug}/`) && !k.includes('/.rodo/')));
const cardFilesWith = (repo: Repo, id: string) => Object.entries(snapshotTree(repo.root)).filter(([k, v]) => k.endsWith('.rodo.md') && v.includes(id)).map(([k]) => k);

async function freshRepo(slug = 'shop'): Promise<Repo> {
  const repo = tempRepo();
  await initProject(repo, slug);
  repo.write(`rodo/${slug}/cycles/004-a/simple.md`, '# simple\n');
  return repo;
}
const connect = (repo: Repo, boardId: string, slug = 'shop', extra: Record<string, unknown> = {}) =>
  exec(repo, (ctx) => runInit(ctx, { project: slug, board: boardId, server: SERVER, yesFiles: true, ...extra }), { json: true, lang: 'fa' });
const sync = (repo: Repo, opts: Record<string, unknown> = {}) => exec(repo, (ctx) => runSync(ctx, opts));

describe('connecting a project to a board', () => {
  it('the right board: project.json, the sync state and the cards all line up', async () => {
    const srv = fakeServer([board('b1', { title: 'Shop board', cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    const r = await connect(repo, 'b1');
    expect(r.code).toBe(0);
    expect(projectJson(repo).boardId).toBe('b1');
    expect(JSON.parse(repo.read('rodo/shop/.rodo/state.json')).boardId).toBe('b1');
    expect(cardFilesWith(repo, ID1)).toHaveLength(1);
    expect(srv.calls.some((c) => c.path === '/v1/sync/boards/b1/bind')).toBe(true);
  });

  it('a board id that does not exist (typo): nothing is written, the error is clear', async () => {
    fakeServer([board('b1')]);
    const repo = await freshRepo();
    const before = files(repo);
    await expect(connect(repo, 'b-typo')).rejects.toMatchObject({ code: 'BOARD_NOT_FOUND' });
    expect(projectJson(repo).boardId).toBeNull();
    expect(repo.exists('rodo/shop/.rodo/state.json')).toBe(false);
    expect(files(repo)).toEqual(before);
  });

  it('a board the device cannot see (someone else\'s): same as a typo, nothing is written', async () => {
    fakeServer([board('b-other', { visible: false })]);
    const repo = await freshRepo();
    await expect(connect(repo, 'b-other')).rejects.toMatchObject({ code: 'BOARD_NOT_FOUND' });
    expect(projectJson(repo).boardId).toBeNull();
  });

  it('a board that belongs to another repository: exit 6 and the project stays unbound', async () => {
    fakeServer([board('b1', { repoFingerprint: 'sha256:' + 'a'.repeat(64), cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await expect(connect(repo, 'b1')).rejects.toMatchObject({ code: 'REPOSITORY_MISMATCH', exitCode: 6 });
    expect(projectJson(repo).boardId).toBeNull();
    expect(cardFilesWith(repo, ID1)).toHaveLength(0);
  });

  it('running init again on the same board changes nothing', async () => {
    fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    const before = files(repo);
    const r = await connect(repo, 'b1');
    expect(r.code).toBe(0);
    expect(files(repo)).toEqual(before);
    expect(cardFilesWith(repo, ID1)).toHaveLength(1);
  });

  it('a project that is already bound is not silently moved to another board', async () => {
    fakeServer([board('b1', { cards: [cardState({ id: ID1 })] }), board('b2', { cards: [cardState({ id: ID2 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    await expect(connect(repo, 'b2')).rejects.toMatchObject({ code: 'ALREADY_BOUND' });
    expect(projectJson(repo).boardId).toBe('b1');
    expect(JSON.parse(repo.read('rodo/shop/.rodo/state.json')).boardId).toBe('b1');
  });

  it('moving to another board on purpose (--rebind) starts a clean sync state for the new board', async () => {
    fakeServer([board('b1', { cards: [cardState({ id: ID1 })] }), board('b2', { cards: [cardState({ id: ID2 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    const r = await connect(repo, 'b2', 'shop', { rebind: true });
    expect(r.code).toBe(0);
    const st = JSON.parse(repo.read('rodo/shop/.rodo/state.json'));
    expect(st.boardId).toBe('b2');
    expect(Object.keys(st.cards)).toEqual([ID2]);
  });

  it('two projects in one repo cannot share one board', async () => {
    fakeServer([board('b1')]);
    const repo = await freshRepo('shop');
    await initProject(repo, 'blog');
    await connect(repo, 'b1', 'shop');
    await expect(connect(repo, 'b1', 'blog')).rejects.toMatchObject({ code: 'BOARD_ALREADY_USED' });
    expect(projectJson(repo, 'blog').boardId).toBeNull();
  });
});

describe('the board changes on the server', () => {
  it('a renamed board: sync keeps working and the new title is remembered', async () => {
    const srv = fakeServer([board('b1', { title: 'Old name', cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    srv.boards.get('b1')!.title = 'New name';
    const r = await sync(repo);
    expect(r.code).toBe(0);
    expect(JSON.parse(repo.read('rodo/shop/.rodo/state.json')).meta.board.title).toBe('New name');
    expect(projectJson(repo).boardId).toBe('b1');
  });

  it('a new card on the board arrives on the next sync, once', async () => {
    const srv = fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    srv.boards.get('b1')!.cards.push(cardState({ id: ID2, title: 'Second', rodoPath: 'cycles/005-b/card.rodo.md' }));
    await sync(repo);
    await sync(repo);
    expect(cardFilesWith(repo, ID1)).toHaveLength(1);
    expect(cardFilesWith(repo, ID2)).toHaveLength(1);
  });

  it('the board is archived: nothing is pushed and the user is told', async () => {
    const srv = fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    srv.boards.get('b1')!.archived = true;
    repo.write('rodo/shop/cycles/004-a/card.rodo.md', cardText({ title: 'Brand new', folder: '004-a' }));
    srv.calls.length = 0;
    const r = await sync(repo);
    expect(srv.pushes()).toHaveLength(0);
    expect(r.stdout).toContain('BOARD_ARCHIVED');
    expect(r.code).not.toBe(0);
  });

  it('the board is deleted or access is removed: exit 1, the local files stay as they are', async () => {
    const srv = fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    const before = files(repo);
    srv.boards.get('b1')!.visible = false;
    const r = await sync(repo);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('BOARD_NOT_FOUND');
    expect(files(repo)).toEqual(before);
  });

  it('a read-only board: the push is refused, the file is not lost, exit 1', async () => {
    const srv = fakeServer([board('b1', { canWrite: false })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    repo.write('rodo/shop/cycles/004-a/card.rodo.md', cardText({ title: 'Mine', folder: '004-a' }));
    const r = await sync(repo);
    expect(srv.pushes().length).toBeGreaterThan(0);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('BOARD_READ_ONLY');
    expect(repo.read('rodo/shop/cycles/004-a/card.rodo.md')).toContain('title: Mine');
  });
});

describe('the other side of the connection changes', () => {
  it('project.json points to another board (a teammate rebound it, git pulled it): the old sync position is not reused', async () => {
    fakeServer([
      board('b1', { cards: [cardState({ id: ID1 })] }),
      board('b2', { cards: [cardState({ id: ID2, rodoPath: 'cycles/004-a/two.rodo.md' }), cardState({ id: ID3, rodoPath: 'cycles/004-a/three.rodo.md' })] }),
    ]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    repo.write('rodo/shop/project.json', JSON.stringify({ ...projectJson(repo), boardId: 'b2' }, null, 2));
    await sync(repo);
    expect(cardFilesWith(repo, ID2)).toHaveLength(1);
    expect(cardFilesWith(repo, ID3)).toHaveLength(1);
    expect(JSON.parse(repo.read('rodo/shop/.rodo/state.json')).boardId).toBe('b2');
  });

  it('a card file with an id from another board is reported, never pushed or dropped silently', async () => {
    const srv = fakeServer([board('b1', { cards: [cardState({ id: ID1 })] }), board('b2')]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    const [path] = cardFilesWith(repo, ID1);
    repo.write('rodo/shop/project.json', JSON.stringify({ ...projectJson(repo), boardId: 'b2' }, null, 2));
    const before = repo.read(path!);
    const r = await sync(repo);
    expect(repo.read(path!)).toBe(before);
    expect(srv.pushes().flatMap((c) => c.body.ops).filter((o: any) => o.kind === 'ARCHIVE')).toHaveLength(0);
    expect(r.stdout).toContain('CARD_NOT_ON_BOARD');
  });

  it('the state file is gone (fresh clone): cards are matched by id, no duplicates, no create or archive', async () => {
    const srv = fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    rmSync(join(repo.root, 'rodo/shop/.rodo'), { recursive: true, force: true });
    srv.calls.length = 0;
    const r = await sync(repo);
    expect(r.code).toBe(0);
    expect(cardFilesWith(repo, ID1)).toHaveLength(1);
    // simple.md may be sent once more (its hash was in the lost state); the card itself must not change
    const ops = srv.pushes().flatMap((c) => c.body.ops);
    expect(ops.filter((o: any) => o.kind !== 'UPDATE' || o.title !== undefined || o.status !== undefined)).toHaveLength(0);
  });

  it('a cycle folder renamed on disk: the same card is moved, not created again', async () => {
    const srv = fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    renameSync(join(repo.root, 'rodo/shop/cycles/004-a'), join(repo.root, 'rodo/shop/cycles/004-renamed'));
    srv.calls.length = 0;
    await sync(repo);
    const ops = srv.pushes().flatMap((c) => c.body.ops);
    expect(ops.filter((o: any) => o.kind === 'CREATE')).toHaveLength(0);
    expect(ops.filter((o: any) => o.kind === 'ARCHIVE')).toHaveLength(0);
    expect(ops.find((o: any) => o.cardId === ID1)?.rodoPath).toBe('cycles/004-renamed/card.rodo.md');
  });
});

describe('the project folder is renamed on the client', () => {
  it('rodo/shop renamed to rodo/store: sync stops with a message that says how to fix it', async () => {
    fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    renameSync(join(repo.root, 'rodo/shop'), join(repo.root, 'rodo/store'));
    await expect(sync(repo)).rejects.toMatchObject({ code: 'PROJECT_INVALID', exitCode: 3, message: expect.stringContaining('projectSlug') });
  });

  it('after the slug in project.json is fixed, the renamed folder syncs with its history, no duplicates', async () => {
    const srv = fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    renameSync(join(repo.root, 'rodo/shop'), join(repo.root, 'rodo/store'));
    repo.write('rodo/store/project.json', JSON.stringify({ ...projectJson(repo, 'store'), projectSlug: 'store' }, null, 2));
    srv.calls.length = 0;
    const r = await sync(repo);
    expect(r.code).toBe(0);
    expect(cardFilesWith(repo, ID1)).toHaveLength(1);
    expect(srv.pushes()).toHaveLength(0);
  });

  it('doctor names the broken folder instead of passing it', async () => {
    fakeServer([board('b1')]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    renameSync(join(repo.root, 'rodo/shop'), join(repo.root, 'rodo/store'));
    const r = await exec(repo, (ctx) => runDoctor(ctx), { json: true });
    const bad = r.json().checks.find((c: any) => c.project === 'store');
    expect(bad).toMatchObject({ level: 'FAIL' });
  });
});

describe('the repository changes', () => {
  it('the rodo folder copied into a different repository: sync refuses (exit 6) and writes nothing', async () => {
    const srv = fakeServer([board('b1', { cards: [cardState({ id: ID1 })] })]);
    const repo = await freshRepo();
    await connect(repo, 'b1');
    const other = tempRepo();
    for (const [k, v] of Object.entries(files(repo))) other.write(k, v);
    other.write('rodo/shop/.rodo/state.json', repo.read('rodo/shop/.rodo/state.json'));
    expect(repoFingerprint(other.root)).not.toBe(repoFingerprint(repo.root));
    const before = files(other);
    srv.calls.length = 0;
    const r = await sync(other);
    expect(r.code).toBe(6);
    expect(srv.pushes()).toHaveLength(0);
    expect(files(other)).toEqual(before);
  });
});
