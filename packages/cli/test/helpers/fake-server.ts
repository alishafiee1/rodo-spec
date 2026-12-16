import { vi } from 'vitest';
import type { CardState } from '@rodo/protocol';

export const SERVER = 'http://rodo.test';

export const cardState = (over: Partial<CardState> = {}): CardState => ({
  id: 'cid00000000000000000card1', rev: '5', updatedAt: 1, archived: false, deleted: false, rodoPath: 'cycles/004-a/card.rodo.md',
  title: 'Order cancel', description: 'x', status: 'todo', list: 'برنامه‌ریزی', statusReason: null, blockerType: null,
  priority: 'medium', coverColor: null, startAt: null, dueAt: null, hours: null,
  financial: { type: 'none', amount: 0, category: 'general', date: null }, scope: { allowed: [], forbidden: [] }, test: { adapter: null, command: null },
  members: [], labels: [], locked: false, refs: [], decisions: [], checklists: [], simpleDoc: null, fieldRevs: {}, ...over,
});

export interface FakeBoard {
  id: string;
  title: string;
  workspace: string;
  /** false: the device may not see this board at all (404 on every board route) */
  visible: boolean;
  canWrite: boolean;
  archived: boolean;
  repoFingerprint: string | null;
  cards: CardState[];
}

export const board = (id: string, over: Partial<FakeBoard> = {}): FakeBoard => ({
  id, title: `Board ${id}`, workspace: 'WS', visible: true, canWrite: true, archived: false, repoFingerprint: null, cards: [], ...over,
});

const meta = (b: FakeBoard) => ({
  board: { id: b.id, title: b.title, syncSeq: String(b.cards.length * 10), archived: b.archived, repoFingerprint: b.repoFingerprint, repoBrowseUrl: null },
  lists: [{ id: 'l1', title: 'برنامه‌ریزی', workflowRole: 'START', position: 'a' }, { id: 'l2', title: 'در حال انجام', workflowRole: 'ACTIVE', position: 'b' }, { id: 'l3', title: 'انجام‌شده', workflowRole: 'END', position: 'c' }],
  labels: [], members: [],
  capabilities: { formatVersions: [2], cardStatuses: ['todo', 'in_progress', 'blocked', 'cancelled', 'done'], blockerTypes: ['decision', 'requirement', 'technical', 'test', 'environment', 'external', 'permission'], decisions: true, simpleDoc: true, approval: true },
  limits: { pushOps: 100, pushBytes: 1000000, changesPage: 200, simpleDocBytes: 100000, descriptionChars: 8000 },
  serverTimeMs: Date.now(), minCliVersion: '0.0.0',
});

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) => reply(status, { code, message, ...extra });

/** A small board server that remembers what it was asked. Mutate `boards` between calls to play a scenario. */
export function fakeServer(initial: FakeBoard[]) {
  const boards = new Map(initial.map((b) => [b.id, b]));
  const calls: { method: string; path: string; body: any }[] = [];
  const state = { bindError: null as null | { status: number; code: string; message: string; extra?: Record<string, unknown> } };

  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path: u.pathname, body });
    const p = u.pathname;
    if (p === '/v1/devices/me') return reply(200, { deviceId: 'd1', name: 'pc', scopes: [], boardIds: [...boards.keys()] });
    if (p === '/v1/sync/time') return reply(200, { serverTimeMs: Date.now() });
    if (p === '/v1/sync/boards') return reply(200, [...boards.values()].filter((b) => b.visible).map((b) => ({ id: b.id, title: b.title, workspace: { name: b.workspace }, canWrite: b.canWrite })));
    const m = /^\/v1\/sync\/boards\/([^/]+)\/(bind|meta|changes|manifest|push)$/.exec(p);
    if (!m) return fail(404, 'NOT_FOUND', 'no such route');
    const b = boards.get(m[1]!);
    if (!b || !b.visible) return fail(404, 'BOARD_NOT_FOUND', 'board not found or no access');
    switch (m[2]) {
      case 'bind':
        if (state.bindError) return fail(state.bindError.status, state.bindError.code, state.bindError.message, state.bindError.extra);
        if (body?.repoFingerprint && b.repoFingerprint && body.repoFingerprint !== b.repoFingerprint) return fail(409, 'REPOSITORY_MISMATCH', 'another repository', { expected: b.repoFingerprint, got: body.repoFingerprint });
        b.repoFingerprint ??= body?.repoFingerprint ?? null;
        return reply(200, { meta: meta(b), warnings: [] });
      case 'meta':
        return reply(200, meta(b));
      case 'changes': {
        const since = Number(u.searchParams.get('since') ?? '0');
        const toSeq = String(b.cards.length * 10);
        return reply(200, { fromSeq: String(since), toSeq, hasMore: false, serverTimeMs: Date.now(), cards: b.cards.slice(since / 10), tombstones: [] });
      }
      case 'manifest':
        return reply(200, { stale: [], unknown: [], archived: [], deleted: [], syncSeq: String(b.cards.length * 10) });
      default: {
        if (!b.canWrite && body?.ops?.length) return fail(403, 'BOARD_READ_ONLY', 'you cannot write to this board');
        // every op is accepted as it is: an update keeps the card, a create makes a card, an archive archives it
        const results = (body?.ops ?? []).map((o: any) => {
          const known = b.cards.find((c) => c.id === o.cardId);
          const card = o.kind === 'CREATE' ? cardState({ id: `cid${String(b.cards.length + 100).padStart(22, '0')}`, rev: '1', title: o.title ?? 'new', rodoPath: o.rodoPath }) : known ? { ...known, rodoPath: o.rodoPath ?? known.rodoPath, archived: o.kind === 'ARCHIVE' } : undefined;
          return { opId: o.opId, status: card ? 'APPLIED' : 'REJECTED', errors: [], conflicts: [], ...(card ? { card } : {}) };
        });
        return reply(200, { toSeq: String(b.cards.length * 10), serverTimeMs: Date.now(), results });
      }
    }
  });

  return {
    boards,
    calls,
    state,
    pushes: () => calls.filter((c) => c.path.endsWith('/push') && c.body?.ops?.length),
  };
}
