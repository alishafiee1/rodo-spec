import { describe, expect, it } from 'vitest';
import { runDecisionAdd, runDecisionImport, runDecisionList } from '../src/commands/decision';
import { runDoctor } from '../src/commands/doctor';
import { runResume } from '../src/commands/resume';
import { parseLegacyLines } from '../src/core/decisions';
import { addCycle, cardText, exec, initProject, tempRepo, type Repo } from './helpers/temp-repo';

// ADR: one decision per file in rodo/<project>/decisions/, MEMORY.md generated from them, old decisions archived, never lost.

const add = (repo: Repo, title: string, o: Record<string, unknown> = {}) =>
  exec(repo, (ctx) => runDecisionAdd(ctx, title, { because: 'reason', ...o }), { json: true });
const list = (repo: Repo, o: Record<string, unknown> = {}) => exec(repo, (ctx) => runDecisionList(ctx, o));
const files = (repo: Repo) => require('node:fs').readdirSync(`${repo.root}/rodo/shop/decisions`).sort() as string[];

async function fresh(): Promise<Repo> {
  const repo = tempRepo();
  await initProject(repo);
  return repo;
}

describe('rodo decision add', () => {
  it('writes one file and regenerates MEMORY.md grouped by category', async () => {
    const repo = await fresh();
    const r = await add(repo, 'Use Postgres', { category: 'database', cycle: '003' });
    expect(r.code).toBe(0);
    expect(files(repo)).toEqual(['000-imported-memory.md', '001-rodo.md', '002-use-postgres.md']); // the kit seed line became 001
    const f = repo.read('rodo/shop/decisions/002-use-postgres.md');
    expect(f).toContain('title: "Use Postgres"');
    expect(f).toContain('category: database');
    expect(f).toContain('status: accepted');
    expect(f).toContain('cycle: "003"');
    const mem = repo.read('rodo/shop/MEMORY.md');
    expect(mem).toContain('## database');
    expect(mem).toContain('- 002 — ');
    expect(mem).toContain('Use Postgres. چون reason (cycle 003)');
    expect(mem).not.toContain('{{');
  });

  it('--supersedes archives the old decision: it leaves the live list but stays in the file and the archive', async () => {
    const repo = await fresh();
    await add(repo, 'Use MySQL', { category: 'database' });
    const r = await add(repo, 'Use Postgres', { category: 'database', supersedes: '2' });
    expect(r.json().supersedes).toBe('002');
    expect(repo.read('rodo/shop/decisions/002-use-mysql.md')).toContain('status: superseded');
    expect(repo.read('rodo/shop/decisions/002-use-mysql.md')).toContain('supersededBy: "003"');
    expect(repo.read('rodo/shop/decisions/003-use-postgres.md')).toContain('supersedes: "002"');
    const mem = repo.read('rodo/shop/MEMORY.md');
    const archive = mem.slice(mem.indexOf('## بایگانی'));
    expect(archive).toContain('Use MySQL');
    expect(archive).toContain('→ 003');
    expect(mem.slice(0, mem.indexOf('## بایگانی'))).not.toContain('Use MySQL');
    const live = await list(repo);
    expect(live.stdout).toContain('003');
    expect(live.stdout).not.toContain('Use MySQL');
    const all = await list(repo, { all: true });
    expect(all.stdout).toContain('002  [→ 003]');
  });

  it('refuses a missing or already superseded target, and an empty reason', async () => {
    const repo = await fresh();
    await add(repo, 'A');
    await expect(add(repo, 'B', { supersedes: '9' })).rejects.toMatchObject({ code: 'USAGE' });
    await add(repo, 'B', { supersedes: '2' });
    await expect(add(repo, 'C', { supersedes: '2' })).rejects.toMatchObject({ code: 'USAGE' });
    await expect(exec(repo, (ctx) => runDecisionAdd(ctx, 'D', { because: ' ' }))).rejects.toMatchObject({ code: 'USAGE' });
    expect(files(repo)).toHaveLength(4); // 000 archive, 001 seed, A, B
  });

  it('a non-latin title needs --slug', async () => {
    const repo = await fresh();
    await expect(add(repo, 'استفاده از پستگرس')).resolves.toMatchObject({ code: 0 });
    expect(files(repo)).toContain('002-decision.md');
    await add(repo, 'استفاده از ردیس', { slug: 'use-redis' });
    expect(files(repo)).toContain('003-use-redis.md');
  });

  it('a hand-written MEMORY.md is imported by the first add; the old text is kept as decision 000', async () => {
    const repo = await fresh();
    repo.write('rodo/shop/MEMORY.md', '# m\n\n- 2026-01-01 — Old decision. چون old reason. (cycle 001)\n- not a decision line\n');
    const r = await exec(repo, (ctx) => runDecisionAdd(ctx, 'New', { because: 'reason' }));
    expect(r.stdout).toContain('imported 1 hand-written');
    expect(r.stdout).toContain('1 line(s) did not match');
    expect(files(repo)).toEqual(['000-imported-memory.md', '001-old-decision.md', '002-new.md']);
    expect(repo.read('rodo/shop/decisions/000-imported-memory.md')).toContain('not a decision line');
    expect(repo.read('rodo/shop/MEMORY.md')).toContain('Old decision');
    expect(repo.read('rodo/shop/MEMORY.md')).toContain('New');
  });
});

describe('rodo decision import', () => {
  const legacy = [
    '# حافظه', '', '> note', '',
    '- 2026-01-01 — Use MySQL. چون it was there. (cycle 001)',
    '- D7 — 2026-02-02 — Five statuses only. Because fewer states are clearer.',
    '- 2026-03-03 — No reason given',
    '- G1 — Labelled, no date. چون labels were used before dates.',
    '- this line is not a decision',
    '',
  ].join('\n');

  it('parses the kit format, the D-numbered format, and a line without a reason', () => {
    const p = parseLegacyLines(legacy);
    expect(p).toEqual([
      { date: '2026-01-01', title: 'Use MySQL', reason: 'it was there', cycle: '001' },
      { date: '2026-02-02', title: 'Five statuses only', reason: 'fewer states are clearer', cycle: null },
      { date: '2026-03-03', title: 'No reason given', reason: '', cycle: null },
      { date: '', title: 'Labelled, no date', reason: 'labels were used before dates', cycle: null },
    ]);
  });

  it('turns each line into a file, keeps the old text as archived 000, reports the unmatched line, then add works', async () => {
    const repo = await fresh();
    repo.write('rodo/shop/MEMORY.md', legacy);
    const dry = await exec(repo, (ctx) => runDecisionImport(ctx, { dryRun: true }));
    expect(dry.stdout).toContain('would import 4');
    expect(repo.exists('rodo/shop/decisions')).toBe(false);
    const r = await exec(repo, (ctx) => runDecisionImport(ctx, {}), { json: true });
    expect(r.json()).toMatchObject({ imported: 4, skipped: 1 });
    expect(files(repo)).toEqual(['000-imported-memory.md', '001-use-mysql.md', '002-five-statuses-only.md', '003-no-reason-given.md', '004-labelled-no-date.md']);
    expect(repo.read('rodo/shop/decisions/000-imported-memory.md')).toContain('this line is not a decision');
    expect(repo.read('rodo/shop/decisions/003-no-reason-given.md')).toContain('نامعلوم');
    const mem = repo.read('rodo/shop/MEMORY.md');
    expect(mem).toContain('rodo:decisions generated');
    expect(mem).toContain('Use MySQL');
    await expect(exec(repo, (ctx) => runDecisionImport(ctx, {}))).resolves.toMatchObject({ code: 0 }); // second run: nothing to import
    const r2 = await add(repo, 'Use Postgres', { supersedes: '001' });
    expect(r2.code).toBe(0);
    expect(files(repo)).toContain('005-use-postgres.md');
  });

  it('refuses a MEMORY.md with lines but none in the known format', async () => {
    const repo = await fresh();
    repo.write('rodo/shop/MEMORY.md', '# m\n\n- just a note\n');
    await expect(exec(repo, (ctx) => runDecisionImport(ctx, {}))).rejects.toMatchObject({ code: 'MEMORY_UNREADABLE' });
  });
});

describe('decisions in resume and doctor', () => {
  it('resume shows the newest live decisions, not the archived ones', async () => {
    const repo = await fresh();
    addCycle(repo, 'shop', '004-order-cancel', cardText());
    await add(repo, 'Use MySQL', { category: 'database' });
    await add(repo, 'Use Postgres', { category: 'database', supersedes: '2' });
    const r = await exec(repo, (ctx) => runResume(ctx, undefined, {}));
    expect(r.stdout).toMatch(/- 003 database: Use Postgres\. reason/);
    expect(r.stdout).not.toContain('Use MySQL');
  });

  it('doctor warns on a long MEMORY.md and fails on a broken decision file', async () => {
    const repo = await fresh();
    repo.write('rodo/shop/MEMORY.md', '# m\n' + '- 2026-01-01 — x. چون y.\n'.repeat(160));
    repo.write('rodo/shop/decisions/001-bad.md', 'no front matter here\n');
    const r = await exec(repo, (ctx) => runDoctor(ctx), { json: true });
    const checks = r.json().checks as { id: string; level: string; message: string }[];
    expect(checks.find((c) => c.id === 'memory')).toMatchObject({ level: 'WARN' });
    expect(checks.find((c) => c.id === 'decisions')).toMatchObject({ level: 'FAIL', message: expect.stringContaining('001-bad.md') });
  });

  it('doctor is quiet for a short memory without decisions/', async () => {
    const repo = await fresh();
    const r = await exec(repo, (ctx) => runDoctor(ctx), { json: true });
    const ids = (r.json().checks as { id: string }[]).map((c) => c.id);
    expect(ids).not.toContain('memory');
    expect(ids).not.toContain('decisions');
  });
});
