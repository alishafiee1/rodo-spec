/** Built-in board server (Nykya, the main site). Pick another site, e.g. the test server, with `--server` or `RODO_SERVER`. */
export const BUILTIN_SERVER = 'https://nykya.com';

/** `RODO_SERVER` env (trimmed, no trailing slash), else the built-in address. */
export function defaultServer(env: NodeJS.ProcessEnv = process.env): string {
  const v = env.RODO_SERVER?.trim();
  return (v ? v : BUILTIN_SERVER).replace(/\/+$/, '');
}

/** @deprecated kept for callers that read it as a constant; prefer defaultServer(). */
export const DEFAULT_SERVER = BUILTIN_SERVER;
