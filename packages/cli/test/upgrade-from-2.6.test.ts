import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runInit } from '../src/commands/init';
import { exec, KIT, tempRepo } from './helpers/temp-repo';
import { join } from 'node:path';

const OLD_BLOCK = '<!-- rodo:start -->\nThis repo uses the RODO method (kit 2.6.0). Old text.\n<!-- rodo:end -->';

describe('upgrade from a kit 2.6.0 repo', () => {
  it('replaces only the marked block, keeps custom rules and project files, installs new kit files', async () => {
    const repo = tempRepo();
    const wrap = (n: string) => `# ${n} rules BEFORE\nmy-before-rule\n\n${OLD_BLOCK}\n\n## AFTER\nmy-after-rule\n`;
    repo.write('AGENTS.md', wrap('agents'));
    repo.write('CLAUDE.md', wrap('claude'));
    repo.write('src/app.ts', 'export const mine = 1;\n');
    repo.write('rodo/kit.json', JSON.stringify({ kitVersion: '2.6.0', files: {} }));
    repo.commit('old kit');

    await exec(repo, (ctx) => runInit(ctx, { project: 'shop', methodOnly: true, yesFiles: true }));

    const block = readFileSync(join(KIT, 'agents-block.md'), 'utf8').replace(/\r\n/g, '\n').trimEnd();
    for (const [f, n] of [['AGENTS.md', 'agents'], ['CLAUDE.md', 'claude']] as const) {
      const t = repo.read(f);
      expect(t).toBe(`# ${n} rules BEFORE\nmy-before-rule\n\n${block}\n\n## AFTER\nmy-after-rule\n`);
      expect(t).not.toContain('kit 2.6.0');
    }
    expect(repo.read('src/app.ts')).toBe('export const mine = 1;\n');
    expect(repo.exists('.agents/skills/rodo/templates/work-card.md')).toBe(true);
    expect(repo.exists('.agents/skills/rodo/SKILL.md')).toBe(true);
  });
});
