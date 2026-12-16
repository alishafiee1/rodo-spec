import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { writeAtomic } from './fs-atomic';

// note --- ADR: one decision per file in rodo/<project>/decisions/NNN-slug.md; MEMORY.md is generated from them ---

export interface Decision {
  number: string;
  file: string;
  title: string;
  date: string;
  category: string;
  status: 'accepted' | 'superseded';
  supersedes: string | null;
  supersededBy: string | null;
  cycle: string | null;
  reason: string;
}

export const GENERATED_MARK = '<!-- rodo:decisions generated; edit the files in decisions/ instead -->';
export const decisionsDir = (projectDir: string): string => join(projectDir, 'decisions');
export const hasDecisions = (projectDir: string): boolean => existsSync(decisionsDir(projectDir));

const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v).trim());

/** Reads every `NNN-*.md` of the folder, oldest number first. A broken file is reported, never skipped silently. */
export function readDecisions(projectDir: string): { decisions: Decision[]; problems: string[] } {
  const dir = decisionsDir(projectDir);
  const decisions: Decision[] = [];
  const problems: string[] = [];
  if (!existsSync(dir)) return { decisions, problems };
  for (const name of readdirSync(dir).filter((n) => /^\d{3,}-.*\.md$/.test(n)).sort()) {
    const text = readFileSync(join(dir, name), 'utf8');
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
    if (!m) { problems.push(`${name}: no front matter`); continue; }
    let fm: Record<string, unknown>;
    try { fm = (parseYaml(m[1]!) ?? {}) as Record<string, unknown>; } catch { problems.push(`${name}: front matter is not valid YAML`); continue; }
    const status = str(fm.status) || 'accepted';
    if (status !== 'accepted' && status !== 'superseded') { problems.push(`${name}: status must be accepted or superseded`); continue; }
    if (!str(fm.title)) { problems.push(`${name}: title is missing`); continue; }
    decisions.push({
      number: /^(\d+)/.exec(name)![1]!, file: name, title: str(fm.title), date: str(fm.date), category: str(fm.category) || 'general',
      status, supersedes: str(fm.supersedes) || null, supersededBy: str(fm.supersededBy) || null, cycle: str(fm.cycle) || null,
      reason: m[2]!.trim(),
    });
  }
  return { decisions, problems };
}

const q = (s: string): string => JSON.stringify(s);

export function decisionText(d: Omit<Decision, 'number' | 'file'>): string {
  const fm = [`title: ${q(d.title)}`, `date: ${d.date}`, `category: ${d.category}`, `status: ${d.status}`];
  if (d.supersedes) fm.push(`supersedes: ${q(d.supersedes)}`);
  if (d.supersededBy) fm.push(`supersededBy: ${q(d.supersededBy)}`);
  if (d.cycle) fm.push(`cycle: ${q(d.cycle)}`);
  return `---\n${fm.join('\n')}\n---\n\n${d.reason}\n`;
}

/** True when MEMORY.md was written by us, is missing, or has only the kit placeholder: safe to overwrite. */
export function memoryIsGenerated(projectDir: string): boolean {
  const p = join(projectDir, 'MEMORY.md');
  if (!existsSync(p)) return true;
  const text = readFileSync(p, 'utf8');
  if (text.includes(GENERATED_MARK)) return true;
  return !text.split(/\r?\n/).some((l) => l.startsWith('- ') && !l.includes('{{'));
}

/** Rewrites MEMORY.md: live decisions grouped by category, then the superseded ones. */
export function writeMemory(projectDir: string, lang: 'fa' | 'en'): void {
  const { decisions } = readDecisions(projectDir);
  const fa = lang === 'fa';
  const line = (d: Decision) => `- ${d.number} — ${d.date ? `${d.date} — ` : ''}${d.title}. ${fa ? 'چون' : 'Because'} ${d.reason.split(/\r?\n/)[0]}${d.cycle ? ` (cycle ${d.cycle})` : ''}`;
  const live = decisions.filter((d) => d.status === 'accepted');
  const old = decisions.filter((d) => d.status === 'superseded');
  const out = [fa ? '# حافظهٔ تصمیم‌ها' : '# Decision memory', '', GENERATED_MARK, '',
    fa ? '> از پوشهٔ `decisions/` ساخته می‌شود: `rodo decision add "<تصمیم>" --because "<چرا>"`. برای تغییر یک تصمیم، تصمیم تازه با `--supersedes NNN` بنویسید؛ قدیمی به بایگانی پایین می‌رود.'
       : '> Generated from `decisions/`: `rodo decision add "<decision>" --because "<why>"`. To change a decision, add a new one with `--supersedes NNN`; the old one moves to the archive below.', ''];
  for (const cat of [...new Set(live.map((d) => d.category))].sort()) {
    out.push(`## ${cat}`, '', ...live.filter((d) => d.category === cat).map(line), '');
  }
  if (!live.length) out.push(fa ? '_هنوز تصمیمی ثبت نشده._' : '_No decision yet._', '');
  if (old.length) {
    out.push(fa ? '## بایگانی (جایگزین‌شده)' : '## Archive (superseded)', '',
      ...old.map((d) => `${line(d)} → ${d.supersededBy ?? '?'}`), '');
  }
  writeAtomic(join(projectDir, 'MEMORY.md'), out.join('\n'));
}

/**
 * Legacy lines of a hand-written MEMORY.md: `- YYYY-MM-DD — decision. چون reason. (cycle NNN)`, also with a label
 * (`- D1 — date — …`) or a label and no date (`- G1 — …`, date stays empty). A plain bullet without date or label is not a decision.
 */
export function parseLegacyLines(text: string): { date: string; title: string; reason: string; cycle: string | null }[] {
  const out: { date: string; title: string; reason: string; cycle: string | null }[] = [];
  for (const l of text.split(/\r?\n/)) {
    const m = /^- (?:([A-Z]+\d+) — )?(?:(\d{4}-\d{2}-\d{2}) — )?(.+)$/.exec(l.trim());
    if (!m || (!m[1] && !m[2])) continue;
    let body = m[3]!;
    let cycle: string | null = null;
    const c = /\s*\(cycle (\d+)\)\s*$/.exec(body);
    if (c) { cycle = c[1]!; body = body.slice(0, c.index); }
    const r = /\.\s+(?:چون|Because)\s+(.+)$/.exec(body);
    const title = (r ? body.slice(0, r.index) : body).replace(/\.$/, '').trim();
    const reason = (r ? r[1]! : '').replace(/\.$/, '').trim();
    out.push({ date: m[2] ?? '', title, reason, cycle });
  }
  return out;
}

export function nextDecisionNumber(projectDir: string): string {
  const dir = decisionsDir(projectDir);
  const nums = existsSync(dir) ? readdirSync(dir).map((n) => /^(\d{3,})-/.exec(n)?.[1]).filter(Boolean).map(Number) : [];
  return String((nums.length ? Math.max(...nums) : 0) + 1).padStart(3, '0');
}

export function writeDecisionFile(projectDir: string, number: string, slug: string, d: Omit<Decision, 'number' | 'file'>): string {
  mkdirSync(decisionsDir(projectDir), { recursive: true });
  const name = `${number}-${slug}.md`;
  writeFileSync(join(decisionsDir(projectDir), name), decisionText(d));
  return name;
}
