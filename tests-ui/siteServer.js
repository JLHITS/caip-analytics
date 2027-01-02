import { afterEach, vi } from 'vitest';

/**
 * Answer a page's calls to our own functions. `replies` has one for each path: a
 * body, `{ status, body }`, or a function of what was asked, which is the query of
 * a GET and the body of anything else. `to(path)` lists the calls made to a path.
 */
export function siteServer(replies) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, { method = 'GET', body, signal } = {}) => {
    const { pathname, searchParams } = new URL(url, 'https://caip.test');
    const asked = method === 'GET' ? Object.fromEntries(searchParams) : JSON.parse(body);
    calls.push({ path: pathname, method, asked, signal });
    const given = replies[pathname] ?? { status: 404, body: {} };
    const reply = typeof given === 'function' ? await given(asked) : given;
    const { status = 200, body: answer = reply } = reply;
    return { ok: status < 400, status, json: async () => answer };
  }));
  return { to: (path) => calls.filter((call) => call.path === path) };
}

afterEach(() => vi.unstubAllGlobals());
