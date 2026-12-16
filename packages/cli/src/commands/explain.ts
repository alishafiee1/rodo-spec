import type { Ctx } from '../core/context';
import { pickLang, type Lang } from '../core/i18n';
import { cardLabel } from '../core/cards';
import { pickCard, projectCards } from './select';

const L: Record<string, { fa: string; en: string }> = {
  status_todo: { fa: 'برنامه‌ریزی شده، هنوز شروع نشده', en: 'planned, not started yet' },
  status_in_progress: { fa: 'در حال انجام', en: 'in progress' },
  status_blocked: { fa: 'متوقف شده', en: 'stopped' },
  status_cancelled: { fa: 'لغو شده', en: 'cancelled' },
  status_done: { fa: 'تمام شده', en: 'finished' },
  what: { fa: 'چه چیزی می‌گیرید', en: 'What you get' },
  state: { fa: 'وضعیت', en: 'State' },
  steps: { fa: 'قدم‌ها', en: 'Steps' },
  left: { fa: 'باقی‌مانده', en: 'Still to do' },
  why: { fa: 'دلیل توقف', en: 'Why it stopped' },
  noText: { fa: 'هنوز توضیح ساده‌ای برای این کارت نوشته نشده', en: 'no plain description has been written for this card yet' },
};

/** Plain lines at the top of the card body, before the first `##` heading; template placeholders are skipped. */
function intro(body: string): string[] {
  const out: string[] = [];
  for (const raw of body.split(/\r?\n/)) {
    if (raw.startsWith('## ')) break;
    const l = raw.trim();
    if (l && !/\{\{.*\}\}/.test(l)) out.push(l);
  }
  return out;
}

/** `rodo explain [card]`: the card in plain words for the user (read-only). */
export async function runExplain(ctx: Ctx, query: string | undefined): Promise<number> {
  const { ref, cards } = projectCards(ctx);
  const card = pickCard(cards, query);
  const m = card.model;
  if (!m) {
    ctx.out.line(`${card.path} is not a readable card:`);
    for (const e of card.errors) ctx.out.line(`  ${e.message}`);
    ctx.out.flush({ version: 1, card: card.key, errors: card.errors });
    return 2;
  }
  const lang: Lang = pickLang(ctx.opts.lang, ref.project?.language.simple);
  const tr = (k: string) => L[k]![lang];
  const items = m.checklists.flatMap((c) => c.items);
  const done = items.filter((i) => i.isDone).length;
  const left = items.filter((i) => !i.isDone).map((i) => i.title).slice(0, 5);
  const text = intro(m.description);
  const title = card.number ? cardLabel(card.number, m.title, ' — ') : m.title;

  ctx.out.line(title);
  ctx.out.line(`${tr('state')}: ${tr(`status_${m.status}`)}`);
  if (m.statusReason) ctx.out.line(`${tr('why')}: ${m.statusReason}`);
  ctx.out.line('');
  ctx.out.line(`${tr('what')}:`);
  (text.length ? text : [tr('noText')]).forEach((l) => ctx.out.line(`  ${l}`));
  if (items.length) {
    ctx.out.line('');
    ctx.out.line(`${tr('steps')}: ${done}/${items.length}`);
    if (left.length) { ctx.out.line(`${tr('left')}:`); left.forEach((l) => ctx.out.line(`  - ${l}`)); }
  }
  ctx.out.flush({ version: 1, card: card.key, title: m.title, status: m.status, statusReason: m.statusReason ?? null, plain: text, steps: { done, total: items.length }, remaining: left });
  return 0;
}
