import { cpSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import type { Ctx } from '../core/context';
import { kitDir } from './install';

export const EXTRAS = ['graphify', 'project-map'] as const;
export type Extra = (typeof EXTRAS)[number];

const ASK: Record<Extra, string> = {
  graphify: 'Install Graphify (code map: the AI reads a summary instead of every file, so it uses fewer tokens)?',
  'project-map': 'Install project-map (a colourful one-page map of the project for non-technical readers)?',
};

const run = (cmd: string, args: string[]) => spawnSync(cmd, args, { encoding: 'utf8', shell: process.platform === 'win32' });

function installGraphify(): string {
  if (run('graphify', ['--help']).status !== 0) return 'graphify is not installed on this computer; install it first (uv tool install graphifyy), then run rodo init again';
  return run('graphify', ['install']).status === 0 ? 'graphify skill installed' : 'graphify install failed; run it yourself: graphify install';
}

function installProjectMap(root: string): string {
  const dest = join(root, '.agents/skills/project-map');
  if (existsSync(dest)) return 'project-map already there, left alone';
  cpSync(join(kitDir(), 'optional/project-map'), dest, { recursive: true });
  return 'project-map installed in .agents/skills/project-map (ask your AI: "build the project map")';
}

/** `--extras graphify,project-map|all|none`; undefined = ask (only in a terminal, Enter = yes, n = no). */
export function parseExtras(v: string | undefined): Extra[] | undefined {
  if (v === undefined) return undefined;
  if (v === 'none') return [];
  if (v === 'all') return [...EXTRAS];
  return v.split(',').map((s) => s.trim()).filter((s): s is Extra => (EXTRAS as readonly string[]).includes(s));
}

export async function offerExtras(ctx: Ctx, root: string, chosen: Extra[] | undefined, dryRun?: boolean): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  if (dryRun || (chosen === undefined && !ctx.prompt.interactive)) return result;
  for (const x of EXTRAS) {
    if (!(chosen ? chosen.includes(x) : await ctx.prompt.confirm(ASK[x], true))) continue;
    result[x] = x === 'graphify' ? installGraphify() : installProjectMap(root);
    ctx.out.line(`${x}: ${result[x]}`);
  }
  return result;
}
