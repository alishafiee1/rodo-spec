import type { CardState, ChangesResponse, MetaResponse } from '@rodo/protocol';
import { getToken } from '../auth/token-store';
import { discover } from '../net/discovery';
import { ApiError } from '../net/errors';
import { Http } from '../net/http';
import type { SyncState } from './state';

export type BoardProblem = 'unauthenticated' | 'forbidden' | 'not found' | 'archived';

export interface BoardView { cards: Map<string, CardState>; seq: string; problem: BoardProblem | null }

const problemOf = (e: unknown): BoardProblem | null => {
  if (!(e instanceof ApiError)) return null;
  if (e.status === 401) return 'unauthenticated';
  if (e.status === 403) return 'forbidden';
  if (e.status === 404) return 'not found';
  if (e.code === 'BOARD_ARCHIVED') return 'archived';
  return null;
};

/**
 * `rodo status` looks at the board without applying anything. Null = no server (offline, no token, not bound).
 * A board the server refuses comes back with `problem` set (401, 403, 404, archived) and no cards.
 */
export async function boardChanges(serverUrl: string | null, boardId: string | null, state: SyncState | null, cliVersion: string): Promise<BoardView | null> {
  if (!serverUrl || !boardId) return null;
  const tok = getToken(serverUrl);
  if (!tok) return null;
  const since0 = state?.lastSeq ?? '0';
  try {
    const d = await discover(serverUrl);
    const http = new Http({ baseUrl: d.apiBaseUrl, token: tok.token, cliVersion, timeoutMs: 10_000 });
    try {
      const meta = await http.get<MetaResponse>(`/v1/sync/boards/${boardId}/meta`);
      if (meta.board.archived) return { cards: new Map(), seq: since0, problem: 'archived' };
    } catch (e) {
      // A server without /meta (404) is not a verdict: /changes below decides "not found".
      if (!(e instanceof ApiError && e.status === 404)) throw e;
    }
    const cards = new Map<string, CardState>();
    let since = since0;
    let seq = since;
    for (let i = 0; i < 1000; i++) {
      const page = await http.get<ChangesResponse>(`/v1/sync/boards/${boardId}/changes`, { since, limit: 200 });
      for (const c of page.cards) cards.set(c.id, c);
      since = seq = page.toSeq;
      if (!page.hasMore) break;
    }
    return { cards, seq, problem: null };
  } catch (e) {
    const problem = problemOf(e);
    return problem ? { cards: new Map(), seq: since0, problem } : null;
  }
}
