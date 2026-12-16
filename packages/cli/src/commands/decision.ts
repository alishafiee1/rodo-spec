import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Ctx } from '../core/context';
import type { ProjectRef } from '../core/discovery';
import { CliError, usage } from '../core/errors';
import { decisionText, hasDecisions, memoryIsGenerated, nextDecisionNumber, parseLegacyLines, readDecisions, writeDecisionFile, writeMemory, type Decision } from '../core/decisions';
import { slugify } from './new';
import { oneProject } from './select';

export interface DecisionAddOpts { because?: string; category?: string; supersedes?: string; cycle?: string; slug?: string; date?: string }

const today = () => new Date().toISOString().slice(0, 10);
const langOf = (ref: ProjectRef): 'fa' | 'en' => ref.project?.language.simple ?? 'fa';

/**
 * A hand-written MEMORY.md becomes decision files, once: each known line is one file, the whole old text is kept as
 * decision 000 (archived), so nothing is lost even when a line did not match. Returns null when there is nothing to import.
 */
function importMemory(ref: ProjectRef, dryRun: boolean, out: (l: string) => void): { created: string[]; skipped: number } | null {
  if (memoryIsGenerated(ref.dir)) return null;
  const text = readFileSync(join(ref.dir, 'MEMORY.md'), 'utf8');
  const lines = parseLegacyLines(text);
  const skipped = text.split(/\r?\n/).filter((l) => l.startsWith('- ') && !l.includes('{{')).length - lines.length;
  if (!lines.length) throw new CliError('MEMORY_UNREADABLE', 'MEMORY_UNREADABLE: MEMORY.md has lines but none matches "- YYYY-MM-DD — decision. چون reason."; fix the lines, or write the files in decisions/ by hand', 2);
  if (readDecisions(ref.dir).decisions.length) throw new CliError('DECISIONS_EXIST', 'DECISIONS_EXIST: decisions/ already has files but MEMORY.md is still hand-written; delete the hand-written lines (they are in decisions/) or move them into files', 2);
  const unknown = langOf(ref) === 'en' ? 'unknown' : 'نامعلوم';
  const created: string[] = [];
  lines.forEach((l, i) => {
    const d: Omit<Decision, 'number' | 'file'> = { title: l.title, date: l.date, category: 'general', status: 'accepted', supersedes: null, supersededBy: null, cycle: l.cycle, reason: l.reason || unknown };
    const number = String(i + 1).padStart(3, '0');
    const slug = slugify(l.title) || 'decision';
    if (dryRun) { created.push(`${number}-${slug}.md`); out(`  ${number}  ${l.date}  ${l.title}`); }
    else created.push(writeDecisionFile(ref.dir, number, slug, d));
  });
  if (!dryRun) {
    writeDecisionFile(ref.dir, '000', 'imported-memory', { title: 'Original MEMORY.md before the import', date: today(), category: 'general', status: 'superseded', supersedes: null, supersededBy: '001', cycle: null, reason: text.trim() });
    writeMemory(ref.dir, langOf(ref));
  }
  out(`${dryRun ? 'would import' : 'imported'} ${created.length} hand-written decision line(s) of MEMORY.md into rodo/${ref.slug}/decisions/${skipped ? `; ${skipped} line(s) did not match the format and stay only in decisions/000-imported-memory.md` : ''}`);
  return { created, skipped };
}

/** `rodo decision add "<title>" --because "<why>"`: one ADR file, then MEMORY.md is regenerated. */
export async function runDecisionAdd(ctx: Ctx, title: string | undefined, o: DecisionAddOpts): Promise<number> {
  const t = (title ?? '').trim();
  const because = (o.because ?? '').trim();
  if (!t || !because) throw usage('usage: rodo decision add "<decision>" --because "<why>" [--category <name>] [--supersedes NNN] [--cycle NNN] [--slug <kebab>]');
  const { d, ref } = oneProject(ctx);
  importMemory(ref, false, (l) => ctx.out.line(l)); // the first add on an old project converts MEMORY.md; nothing is lost
  const slug = slugify(o.slug ?? t) || 'decision';
  const { decisions, problems } = readDecisions(ref.dir);
  if (problems.length) throw new CliError('DECISION_INVALID', `DECISION_INVALID: ${problems.join('; ')}`, 2);
  let supersedes: string | null = null;
  if (o.supersedes) {
    const old = decisions.find((x) => x.number === o.supersedes!.padStart(3, '0'));
    if (!old) throw usage(`--supersedes ${o.supersedes}: no such decision in decisions/`);
    if (old.status === 'superseded') throw usage(`decision ${old.number} is already superseded by ${old.supersededBy ?? '?'}`);
    supersedes = old.number;
  }
  const number = nextDecisionNumber(ref.dir);
  const file = writeDecisionFile(ref.dir, number, slug, {
    title: t, date: o.date ?? today(), category: (o.category ?? 'general').trim() || 'general', status: 'accepted',
    supersedes, supersededBy: null, cycle: o.cycle ?? null, reason: because,
  });
  if (supersedes) {
    const old = decisions.find((x) => x.number === supersedes)!;
    const body = readFileSync(join(ref.dir, 'decisions', old.file), 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
    writeDecisionFile(ref.dir, old.number, old.file.replace(/^\d+-/, '').replace(/\.md$/, ''), { ...old, status: 'superseded', supersededBy: number, reason: body.trim() });
  }
  writeMemory(ref.dir, langOf(ref));
  ctx.out.line(`decision ${number}: rodo/${ref.slug}/decisions/${file}${supersedes ? ` (supersedes ${supersedes})` : ''}`);
  ctx.out.line('MEMORY.md regenerated');
  ctx.out.flush({ version: 1, number, file: `rodo/${ref.slug}/decisions/${file}`, supersedes, root: d.root });
  return 0;
}

/** `rodo decision list [--all] [--category <name>]`: the live decisions (with --all, the archive too). */
export async function runDecisionList(ctx: Ctx, o: { all?: boolean; category?: string }): Promise<number> {
  const { ref } = oneProject(ctx);
  if (!hasDecisions(ref.dir)) {
    ctx.out.line(`rodo/${ref.slug}/decisions/ does not exist yet: rodo decision add "<decision>" --because "<why>"`);
    ctx.out.flush({ version: 1, decisions: [] });
    return 0;
  }
  const { decisions, problems } = readDecisions(ref.dir);
  for (const p of problems) ctx.out.line(`DECISION_INVALID: ${p}`);
  const shown = decisions.filter((x) => (o.all || x.status === 'accepted') && (!o.category || x.category === o.category));
  for (const x of shown) ctx.out.line(`${x.number}  ${x.status === 'superseded' ? `[→ ${x.supersededBy ?? '?'}] ` : ''}${x.date}  ${x.category}  ${x.title}`);
  if (!shown.length) ctx.out.line('no decision');
  ctx.out.flush({ version: 1, decisions: shown, problems });
  return problems.length ? 1 : 0;
}

/** `rodo decision import [--dry-run]`: the conversion of a hand-written MEMORY.md, on its own (add does it too). */
export async function runDecisionImport(ctx: Ctx, o: { dryRun?: boolean }): Promise<number> {
  const { ref } = oneProject(ctx);
  const r = importMemory(ref, !!o.dryRun, (l) => ctx.out.line(l));
  if (!r) ctx.out.line('nothing to import: MEMORY.md has no hand-written decision lines');
  ctx.out.flush({ version: 1, imported: r?.created.length ?? 0, skipped: r?.skipped ?? 0, files: r?.created ?? [] });
  return 0;
}
