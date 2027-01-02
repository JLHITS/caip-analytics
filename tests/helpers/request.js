// Calls a function in api/ the way Vercel does, and keeps cookies like a browser.

/** One browser. `call(handler, { method, body, query, headers })` returns `{ status, body, headers }`. */
export function createBrowser({ address = '10.0.0.1', agent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/130 Safari/537 Edg/130' } = {}) {
  const cookies = new Map();
  const keepCookie = (line) => {
    const [pair, ...attributes] = line.split('; ');
    const split = pair.indexOf('=');
    if (attributes.includes('Max-Age=0')) cookies.delete(pair.slice(0, split));
    else cookies.set(pair.slice(0, split), pair.slice(split + 1));
  };

  const call = async (handler, { method = 'GET', body, query = {}, headers = {} } = {}) => {
    const response = { status: 200, body: undefined, headers: {}, cookies: [] };
    const res = {
      headersSent: false,
      setHeader(name, value) {
        response.headers[name.toLowerCase()] = value;
        if (name.toLowerCase() === 'set-cookie') {
          response.cookies = [value].flat();
          response.cookies.forEach(keepCookie);
        }
        return res;
      },
      getHeader: (name) => response.headers[name.toLowerCase()],
      status(code) { response.status = code; return res; },
      json(value) { response.body = JSON.parse(JSON.stringify(value)); return res; },
      send(value) { response.body = value; return res; },
      end(value) { response.body = value; return res; },
      redirect(code, location) { response.status = code; response.headers.location = location; return res; },
    };
    await handler({
      method,
      body,
      query,
      headers: {
        host: 'caip.app',
        'user-agent': agent,
        'x-real-ip': address,
        'sec-fetch-site': 'same-origin',
        ...(cookies.size ? { cookie: [...cookies].map((pair) => pair.join('=')).join('; ') } : {}),
        ...headers,
      },
    }, res);
    return response;
  };
  return { call, cookies };
}

/** A browser already signed in as `email`, which is given `role` if it has no account yet. */
export async function signedInBrowser(db, email, role = 'user') {
  const { startSession } = await import('../../api/_lib/auth/sessions.js');
  const { rows: [person] } = await db.query(
    `INSERT INTO app.users AS person (email, role) VALUES ($1, $2)
     ON CONFLICT (email) DO UPDATE SET email = person.email RETURNING id`,
    [email, role],
  );
  const browser = createBrowser();
  await browser.call(async (req, res) => { await startSession(db, req, res, person.id); });
  return Object.assign(browser, { userId: person.id });
}

/** A browser signed in as someone who has registered, so may use the practice tools. */
export async function registeredBrowser(db, email) {
  const { saveProfile } = await import('../../api/_lib/auth/accounts.js');
  const browser = await signedInBrowser(db, email);
  await saveProfile(db, browser.userId, { name: 'Test Person', organisation: { type: 'practice', code: 'A00001', name: 'A00001 SURGERY' } });
  return browser;
}
