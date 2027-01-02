/**
 * Temporary maintenance page for the whole of caip.app.
 *
 * Until REOPENS_AT every page and API answers with the maintenance page, unless
 * the visitor has entered the administrator password. The site then reopens by
 * itself. Delete this file (and tests/maintenanceGate.test.js) once it has.
 *
 * The password is fixed in the code, but only as a slow one-way fingerprint:
 * this repository is public, so the password itself must never appear here.
 */

// 06:00 UK time on Monday 4 January 2027. The UK is on GMT in January.
export const REOPENS_AT = Date.parse('2027-01-04T06:00:00Z');
const REOPENS_TEXT = 'Monday at 6am';

const ACCESS_PATH = '/maintenance-access';
const COOKIE_NAME = '__Host-caip-maintenance';
const COOKIE_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const KDF_SALT = 'caip-maintenance-gate/2027-01';
const KDF_ITERATIONS = 100_000;
// SHA-256 of the key derived from the password.
const ACCESS_FINGERPRINT = '47fd46397ab87b99b85d9e519afe50cd5df79e22ae81f571868d52925aa2e2c5';

// These keep working throughout: waiting-room displays that read the
// SurgeryScreen files, pictures inside emails already sent, the published NHS
// data the scheduler reads from the live site, and the scheduled jobs.
const OPEN_PREFIXES = ['/data/', '/surgeryscreen/', '/email/', '/fonts/'];
const OPEN_PATHS = new Set([
  '/api/caip-scheduler-tick',
  '/api/data-release-tick',
  '/api/health-tick',
  '/api/clinical-tick',
  '/api/email-image',
  '/api/unsubscribe',
  '/favicon.ico',
  '/favicon-16x16.png',
  '/favicon-32x32.png',
  '/apple-touch-icon.png',
  '/android-chrome-192x192.png',
  '/android-chrome-512x512.png',
  '/maskable-icon-512x512.png',
  '/site.webmanifest',
  '/email-logo.png',
]);

const toHex = buffer => Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
const encode = text => new TextEncoder().encode(text);

async function deriveKey(password) {
  const material = await crypto.subtle.importKey('raw', encode(password), 'PBKDF2', false, ['deriveBits']);
  return toHex(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encode(KDF_SALT), iterations: KDF_ITERATIONS },
    material,
    256,
  ));
}

async function isAccessKey(key) {
  if (!/^[0-9a-f]{64}$/.test(key || '')) return false;
  const actual = toHex(await crypto.subtle.digest('SHA-256', encode(key)));
  let difference = 0;
  for (let index = 0; index < ACCESS_FINGERPRINT.length; index += 1) {
    difference |= actual.charCodeAt(index) ^ ACCESS_FINGERPRINT.charCodeAt(index);
  }
  return difference === 0;
}

function readCookie(request, name) {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return '';
}

/** Only ever send someone back to a page on this site. */
function safeReturnPath(value) {
  const path = String(value || '/');
  return /^\/(?![/\\])[^\s\\]{0,500}$/.test(path) && !path.startsWith(ACCESS_PATH) ? path : '/';
}

function isOpen(url) {
  return OPEN_PATHS.has(url.pathname)
    || OPEN_PREFIXES.some(prefix => url.pathname.startsWith(prefix))
    // One-click "stop these emails" requests sent by mail clients.
    || (url.pathname === '/api/caip-schedule' && url.searchParams.has('unsubscribe'));
}

const escapeHtml = value => String(value).replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`);

function maintenancePage({ returnTo = '/', failed = false } = {}) {
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#061226">
<title>CAIP.app is under maintenance</title>
<link rel="icon" href="/favicon.ico">
<style>
@font-face{font-family:"DM Sans Variable";font-weight:100 1000;font-display:swap;src:url("/fonts/dm-sans/dm-sans-latin-wght-normal.woff2") format("woff2")}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;background:#061226;color:#fff;font-family:"DM Sans Variable","Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
main{flex:1;display:flex;flex-direction:column;justify-content:center;width:min(88%,680px);margin:0 auto;padding:56px 0 40px}
svg{width:84px;height:auto;display:block;margin-bottom:34px}
h1{margin:0;font-size:clamp(32px,6.4vw,52px);line-height:1.08;letter-spacing:-.035em;font-weight:720;text-wrap:balance}
p{margin:20px 0 0;font-size:clamp(17px,2.4vw,20px);line-height:1.55;color:#c5d3e6;text-wrap:pretty}
p strong{color:#54eed2;font-weight:650}
footer{width:min(88%,680px);margin:0 auto;padding:0 0 32px}
details{font-size:15px;color:#9db0c9}
summary{cursor:pointer;width:max-content;padding:8px 0}
form{display:flex;flex-wrap:wrap;gap:10px;align-items:end;margin-top:10px}
label{flex:1 1 220px;display:grid;gap:6px;color:#c5d3e6}
input{width:100%;min-height:46px;padding:10px 14px;border:1px solid #4b6283;border-radius:10px;background:#0d1b34;color:#fff;font:inherit;font-size:16px}
button{min-height:46px;padding:10px 22px;border:0;border-radius:10px;background:#54eed2;color:#061226;font:inherit;font-weight:700;cursor:pointer}
:is(summary,input,button):focus-visible{outline:3px solid #32d6fc;outline-offset:3px;border-radius:10px}
.error{margin:12px 0 0;font-size:15px;color:#ffc9c9}
</style>
</head>
<body>
<main>
<svg viewBox="0 0 106 88" fill="none" aria-hidden="true"><defs><linearGradient id="s" x1="0" y1="1" x2=".85" y2=".2"><stop stop-color="#387aff"/><stop offset=".55" stop-color="#32d6fc"/><stop offset="1" stop-color="#61ffe0"/></linearGradient><linearGradient id="b" x1="0" y1="1" x2=".75" y2=".2"><stop stop-color="#6176ff"/><stop offset="1" stop-color="#39d5ff"/></linearGradient></defs><g fill="url(#b)"><rect x="57" y="56" width="12" height="26" rx="3"/><rect x="72" y="45" width="12" height="33" rx="3"/><rect x="87" y="29" width="12" height="41" rx="3"/><path d="M50 83Q77 77 99 66Q81 87 50 83"/></g><circle cx="86" cy="11" r="8" fill="#83fce5"/><path fill="url(#s)" d="M47 31Q69 15 81 21C89 25 93 15 103 22Q100 28 95 27Q87 26 81 29Q83 23 72 24Q64 24 47 31"/><path fill="url(#s)" d="M2 53C10 36 26 48 47 31Q65 23 77 25C62 33 48 75 40 77C22 79 23 48 2 53Z"/></svg>
<h1>CAIP.app is under maintenance</h1>
<p>It will be restored on <strong>${REOPENS_TEXT}</strong>.</p>
</main>
<footer>
<details${failed ? ' open' : ''}>
<summary>Administrator access</summary>
<form method="post" action="${ACCESS_PATH}">
<input type="hidden" name="returnTo" value="${escapeHtml(returnTo)}">
<label>Password<input type="password" name="password" autocomplete="current-password" required${failed ? ' autofocus aria-describedby="problem"' : ''}></label>
<button type="submit">Open the site</button>
</form>
${failed ? '<p class="error" id="problem" role="alert">That password isn’t right. Please try again.</p>' : ''}
</details>
</footer>
</body>
</html>`;
}

const closedHeaders = now => ({
  'Cache-Control': 'private, no-store',
  'Retry-After': String(Math.max(60, Math.ceil((REOPENS_AT - now) / 1000))),
  'X-Robots-Tag': 'noindex',
});

const pageResponse = (options, status, now) => new Response(maintenancePage(options), {
  status,
  headers: {
    ...closedHeaders(now),
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
  },
});

async function unlock(request, url, now) {
  // A cross-site form must not be able to drive this endpoint.
  const origin = request.headers.get('origin');
  if (origin && origin !== 'null' && new URL(origin).host !== url.host) return pageResponse({}, 403, now);

  const form = await request.formData().catch(() => null);
  const returnTo = safeReturnPath(form?.get('returnTo'));
  const key = await deriveKey(String(form?.get('password') || '').trim().slice(0, 200));
  if (!await isAccessKey(key)) return pageResponse({ returnTo, failed: true }, 401, now);

  return new Response(null, {
    status: 303,
    headers: {
      Location: returnTo,
      'Cache-Control': 'private, no-store',
      'Set-Cookie': `${COOKIE_NAME}=${key}; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; Secure; HttpOnly; SameSite=Lax`,
    },
  });
}

/** Returning nothing lets the request carry on to the site as normal. */
export default async function middleware(request, _context, now = Date.now()) {
  const url = new URL(request.url);
  if (now >= REOPENS_AT) {
    return url.pathname === ACCESS_PATH ? Response.redirect(new URL('/', url), 303) : undefined;
  }
  if (isOpen(url)) return undefined;
  if (url.pathname === ACCESS_PATH && request.method === 'POST') return unlock(request, url, now);
  if (await isAccessKey(readCookie(request, COOKIE_NAME))) {
    return url.pathname === ACCESS_PATH ? Response.redirect(new URL('/', url), 303) : undefined;
  }
  if (url.pathname.startsWith('/api/')) {
    return Response.json(
      { error: `CAIP.app is under maintenance. It will be restored on ${REOPENS_TEXT}.` },
      { status: 503, headers: closedHeaders(now) },
    );
  }
  return pageResponse({ returnTo: safeReturnPath(url.pathname + url.search) }, 503, now);
}

export const config = {
  matcher: ['/((?!data/|surgeryscreen/|email/|fonts/).*)'],
};
