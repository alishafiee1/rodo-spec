import { afterEach, describe, expect, it } from 'vitest';
import { BUILTIN_SERVER, defaultServer } from '../src/commands/server';
import { resolveServer } from '../src/commands/auth';
import type { Ctx } from '../src/core/context';

const ctx = { cwd: '/nonexistent-rodo-dir' } as unknown as Ctx;

describe('server URL', () => {
  afterEach(() => { delete process.env.RODO_SERVER; });
  it('defaults to the built-in address', () => {
    expect(defaultServer({})).toBe(BUILTIN_SERVER);
  });
  it('built-in address is Nykya', () => {
    expect(BUILTIN_SERVER).toBe('https://nykya.com');
  });
  it('test server stays selectable with RODO_SERVER or --server', () => {
    expect(defaultServer({ RODO_SERVER: 'https://rodo.n3xus.ir/' })).toBe('https://rodo.n3xus.ir');
    process.env.RODO_SERVER = 'https://rodo.n3xus.ir';
    expect(resolveServer(ctx)).toBe('https://rodo.n3xus.ir');
    delete process.env.RODO_SERVER;
    expect(resolveServer(ctx, 'https://rodo.n3xus.ir')).toBe('https://rodo.n3xus.ir');
    expect(resolveServer(ctx)).toBe('https://nykya.com');
  });
  it('RODO_SERVER overrides the default and drops trailing slashes', () => {
    expect(defaultServer({ RODO_SERVER: ' https://boards.example.com// ' })).toBe('https://boards.example.com');
  });
  it('resolveServer: flag > RODO_SERVER > default', () => {
    process.env.RODO_SERVER = 'https://env.example.com';
    expect(resolveServer(ctx, 'https://flag.example.com/')).toBe('https://flag.example.com');
    expect(resolveServer(ctx)).toBe('https://env.example.com');
    delete process.env.RODO_SERVER;
    expect(resolveServer(ctx)).toBe(BUILTIN_SERVER);
  });
});
