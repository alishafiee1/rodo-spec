import { describe, expect, it } from 'vitest';
import { runExplain } from '../src/commands/explain';
import { addCycle, cardText, exec, initProject, tempRepo } from './helpers/temp-repo';

describe('rodo explain', () => {
  it('prints the title, state and plain description', async () => {
    const repo = tempRepo();
    await initProject(repo);
    addCycle(repo, 'shop', '004-order-cancel', cardText({}));
    const r = await exec(repo, (ctx) => runExplain(ctx, undefined));
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('004');
    expect(r.stdout).toContain('The user cancels an unpaid order.');
  });
});
