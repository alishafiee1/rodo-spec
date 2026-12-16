import { describe, expect, it } from 'vitest';
import { runInit } from '../src/commands/init';
import { parseExtras } from '../src/kit/extras';
import { exec, tempRepo } from './helpers/temp-repo';

const MAP = '.agents/skills/project-map/build.py';
const init = (repo: ReturnType<typeof tempRepo>, extras?: string) =>
  exec(repo, (ctx) => runInit(ctx, { project: 'shop', methodOnly: true, yesFiles: true, extras }));

describe('optional extras at init', () => {
  it('parses the flag', () => {
    expect(parseExtras(undefined)).toBeUndefined();
    expect(parseExtras('none')).toEqual([]);
    expect(parseExtras('all')).toEqual(['graphify', 'project-map']);
    expect(parseExtras('project-map,bogus')).toEqual(['project-map']);
  });

  it('installs project-map when asked, and leaves it alone the second time', async () => {
    const repo = tempRepo();
    await init(repo, 'project-map');
    expect(repo.exists(MAP)).toBe(true);
    const r = await init(repo, 'project-map');
    expect(r.stdout).toContain('already there');
  });

  it('asks nothing outside a terminal and installs nothing', async () => {
    const repo = tempRepo();
    await init(repo);
    expect(repo.exists(MAP)).toBe(false);
  });
});
