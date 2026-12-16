/* global Buffer */
import http from 'node:http';
import https from 'node:https';
import { performance } from 'node:perf_hooks';
import { DEFAULT_LIMITS, USER_AGENT } from './constants.js';
import { FetchLimitError, UrlSafetyError } from './errors.js';
import {
  normalizeIp,
  normalizeSubmittedUrl,
  resolvePublicAddresses,
} from './urlSafety.js';

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const HTML_CONTENT_TYPES = ['text/html', 'application/xhtml+xml'];

const createAbortError = (message = 'The request was aborted.') => {
  const error = new Error(message);
  error.name = 'AbortError';
  error.code = 'ABORT_ERR';
  return error;
};

const sameIp = (left, right) => normalizeIp(left) === normalizeIp(right);

const headersObject = (headers) => Object.fromEntries(
  Object.entries(headers || {}).map(([key, value]) => [key.toLowerCase(), Array.isArray(value) ? value.join(', ') : String(value ?? '')]),
);

function decoderFor(encoding) {
  const value = String(encoding || '').trim().toLowerCase();
  if (!value || value === 'identity') return;
  // Requests explicitly require identity encoding. Reject a server that ignores
  // that request: decompressing attacker-controlled streams expands both the
  // resource and error-propagation surface and is unnecessary for this crawler.
  throw new FetchLimitError('The website returned an unsupported content encoding.', 'unsupported_encoding');
}

async function readBoundedBody(response, {
  maxBytes,
  maxCompressedBytes = maxBytes,
  signal,
}) {
  try {
    decoderFor(response.headers['content-encoding']);
  } catch (error) {
    response.destroy();
    throw error;
  }
  const source = response;
  const output = Buffer.allocUnsafe(maxBytes);
  let rawBytes = 0;
  let decodedBytes = 0;

  const onAbort = () => {
    const reason = signal?.reason instanceof Error ? signal.reason : createAbortError();
    response.destroy(reason);
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    for await (const chunk of source) {
      if (signal?.aborted) throw signal.reason || createAbortError();
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      rawBytes += bytes.length;
      if (rawBytes > maxCompressedBytes || decodedBytes + bytes.length > maxBytes) {
        throw new FetchLimitError('The website response was too large.', 'response_too_large');
      }
      bytes.copy(output, decodedBytes);
      decodedBytes += bytes.length;
    }
  } catch (error) {
    response.destroy();
    throw error;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }

  return { buffer: output.subarray(0, decodedBytes), rawBytes, decodedBytes };
}

export class RequestBudget {
  constructor({ maxAttempts = DEFAULT_LIMITS.maxHttpAttempts, deadlineAt = Infinity } = {}) {
    this.maxAttempts = maxAttempts;
    this.deadlineAt = deadlineAt;
    this.attempts = 0;
  }

  claim() {
    if (Date.now() >= this.deadlineAt) {
      throw new FetchLimitError('The inspection reached its overall time limit.', 'inspection_deadline');
    }
    if (this.attempts >= this.maxAttempts) {
      throw new FetchLimitError('The inspection reached its website request limit.', 'request_budget_exhausted');
    }
    this.attempts += 1;
    return this.attempts;
  }

  get remaining() {
    return Math.max(0, this.maxAttempts - this.attempts);
  }
}

export class SafeHttpClient {
  constructor({
    limits = {},
    budget = null,
    lookup,
    requestImpl,
    now = () => Date.now(),
  } = {}) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.budget = budget || new RequestBudget({ maxAttempts: this.limits.maxHttpAttempts });
    this.lookup = lookup;
    this.requestImpl = requestImpl;
    this.now = now;
  }

  async request(rawUrl, options = {}) {
    const startUrl = rawUrl instanceof URL
      ? normalizeSubmittedUrl(rawUrl.toString(), { allowDocumentPath: options.allowDocumentPath === true })
      : normalizeSubmittedUrl(rawUrl, { allowDocumentPath: options.allowDocumentPath === true });
    const allowedRedirectOrigins = options.allowedRedirectOrigins
      ? new Set(options.allowedRedirectOrigins.map((value) => new URL(String(value)).origin))
      : null;
    return this.#requestHop(startUrl, {
      method: options.method || 'GET',
      htmlRequired: options.htmlRequired === true,
      maxBytes: options.maxBytes || this.limits.maxHtmlBytes,
      timeoutMs: options.timeoutMs || this.limits.requestTimeoutMs,
      maxRedirects: options.maxRedirects ?? this.limits.maxRedirects,
      accept: options.accept || (options.htmlRequired ? 'text/html,application/xhtml+xml;q=0.9' : '*/*'),
      signal: options.signal,
      allowDocumentPath: options.allowDocumentPath === true,
      allowedRedirectOrigins,
      redirectChain: [],
      visited: new Set(),
      startedAt: performance.now(),
    });
  }

  async #requestHop(url, context) {
    if (context.signal?.aborted) throw context.signal.reason || createAbortError();
    // Compare exact addresses: redirecting `/page` to `/page/` is a normal
    // trailing-slash correction, not a loop.
    const key = url.toString();
    if (context.visited.has(key)) throw new FetchLimitError('The website entered a redirect loop.', 'redirect_loop');
    context.visited.add(key);

    this.budget.claim();
    const addresses = await resolvePublicAddresses(url.hostname, {
      lookup: this.lookup,
      signal: context.signal,
      timeoutMs: this.limits.dnsTimeoutMs,
    });

    const response = await this.#performRequest(url, addresses, context);
    try {
      const responseHeaders = headersObject(response.headers);
      const status = Number(response.statusCode || 0);

      if (REDIRECT_STATUSES.has(status)) {
        const location = responseHeaders.location;
        if (!location) throw new FetchLimitError('The website returned an incomplete redirect.', 'invalid_redirect');
        if (context.redirectChain.length >= context.maxRedirects) {
          throw new FetchLimitError('The website redirected too many times.', 'too_many_redirects');
        }

        let redirected;
        try {
          redirected = normalizeSubmittedUrl(new URL(location, url).toString(), {
            allowDocumentPath: context.allowDocumentPath,
          });
        } catch (error) {
          if (error instanceof UrlSafetyError) throw error;
          throw new FetchLimitError('The website returned an invalid redirect destination.', 'invalid_redirect');
        }
        if (context.allowedRedirectOrigins && !context.allowedRedirectOrigins.has(redirected.origin)) {
          throw new FetchLimitError('The response redirected outside its approved origin.', 'redirect_not_allowed');
        }

        const nextMethod = status === 303 && context.method !== 'HEAD' ? 'GET' : context.method;
        // Redirect bodies are untrusted and unnecessary. Close this socket before
        // resolving and pinning the next hop so it cannot slow-drip in parallel.
        response.destroy();
        response.caipCleanup?.();
        return this.#requestHop(redirected, {
          ...context,
          method: nextMethod,
          redirectChain: [...context.redirectChain, { status, from: url.toString(), to: redirected.toString() }],
        });
      }

      const contentType = String(responseHeaders['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (context.htmlRequired && !HTML_CONTENT_TYPES.includes(contentType)) {
        response.destroy();
        throw new FetchLimitError('The submitted address did not return an HTML webpage.', 'non_html_response');
      }

      const declaredLength = Number.parseInt(responseHeaders['content-length'] || '', 10);
      if (context.method !== 'HEAD' && Number.isFinite(declaredLength) && declaredLength > context.maxBytes) {
        response.destroy();
        throw Object.assign(new FetchLimitError('The website response was too large.', 'response_too_large'), { httpStatus: status });
      }

      let body = Buffer.alloc(0);
      let bytes = 0;
      let rawBytes = 0;
      if (context.method !== 'HEAD' && status !== 204 && status !== 304) {
        const read = await readBoundedBody(response, {
          maxBytes: context.maxBytes,
          maxCompressedBytes: context.maxBytes,
          signal: context.signal,
        }).catch((error) => {
          if (error?.code === 'response_too_large') error.httpStatus = status;
          throw error;
        });
        body = read.buffer;
        bytes = read.decodedBytes;
        rawBytes = read.rawBytes;
      } else {
        response.destroy();
      }

      return {
        requestedUrl: context.redirectChain[0]?.from || url.toString(),
        finalUrl: url.toString(),
        status,
        ok: status >= 200 && status < 400,
        headers: responseHeaders,
        contentType,
        body: body.toString('utf8'),
        bytes,
        rawBytes,
        redirectChain: context.redirectChain,
        durationMs: Math.max(0, Math.round(performance.now() - context.startedAt)),
        tls: response.caipTls || null,
        remoteAddress: response.caipRemoteAddress || null,
      };
    } finally {
      if (!response.complete && !response.destroyed) response.destroy();
      response.caipCleanup?.();
    }
  }

  #performRequest(url, addresses, context) {
    return new Promise((resolve, reject) => {
      const transport = url.protocol === 'https:' ? https : http;
      const selected = addresses[0];
      let settled = false;
      let activeResponse = null;

      const pinnedLookup = (_hostname, options, callback) => {
        const cb = typeof options === 'function' ? options : callback;
        const opts = typeof options === 'object' ? options : {};
        if (opts.all) cb(null, [{ address: selected.address, family: selected.family }]);
        else cb(null, selected.address, selected.family);
      };

      const requestOptions = {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || undefined,
        path: `${url.pathname}${url.search}`,
        method: context.method,
        agent: false,
        lookup: pinnedLookup,
        servername: url.protocol === 'https:' && !isIPLiteral(url.hostname) ? url.hostname : undefined,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: context.accept,
          'Accept-Encoding': 'identity',
          Connection: 'close',
        },
      };

      let request;
      const onAbort = () => {
        const reason = context.signal?.reason || createAbortError();
        activeResponse?.destroy(reason);
        request?.destroy(reason);
      };
      const timeout = setTimeout(() => {
        const error = new FetchLimitError('The website took too long to respond.', 'request_timeout');
        activeResponse?.destroy(error);
        request?.destroy(error);
      }, Math.max(1, Math.min(context.timeoutMs, Math.max(1, this.budget.deadlineAt - this.now()))));
      const cleanup = () => {
        clearTimeout(timeout);
        context.signal?.removeEventListener('abort', onAbort);
      };
      const fail = (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };

      const requestFactory = this.requestImpl || ((options, callback) => transport.request(options, callback));
      try {
        request = requestFactory(requestOptions, (response) => {
          if (settled) {
            response.destroy();
            return;
          }
          activeResponse = response;
          settled = true;
          response.caipCleanup = cleanup;
          resolve(response);
        });
      } catch (error) {
        cleanup();
        reject(error);
        return;
      }

      request.on('socket', (socket) => {
        const verifyRemote = () => {
          const remote = socket.remoteAddress;
          if (!remote || !sameIp(remote, selected.address)) {
            request.destroy(new UrlSafetyError('The website connection changed to an unapproved network address.', 'dns_rebinding'));
            return;
          }
          request.caipRemoteAddress = normalizeIp(remote);
        };
        socket.once(url.protocol === 'https:' ? 'secureConnect' : 'connect', verifyRemote);
        if (url.protocol === 'https:') {
          socket.once('secureConnect', () => {
            try {
              const certificate = socket.getPeerCertificate?.();
              request.caipTls = certificate ? {
                validTo: certificate.valid_to || null,
                authorised: socket.authorized === true,
                authorizationError: socket.authorizationError || null,
              } : null;
            } catch {
              request.caipTls = null;
            }
          });
        }
      });

      request.on('response', (response) => {
        response.caipRemoteAddress = request.caipRemoteAddress || selected.address;
        response.caipTls = request.caipTls || null;
      });
      request.once('error', fail);
      context.signal?.addEventListener('abort', onAbort, { once: true });
      request.end();
    });
  }
}

function isIPLiteral(hostname) {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':');
}

export async function checkExternalReachability(client, url, { signal } = {}) {
  const response = await client.request(url, {
    method: 'HEAD',
    htmlRequired: false,
    maxBytes: 1,
    signal,
  });
  if (response.status < 400) return response;
  // Several NHS suppliers answer a HEAD request with an error for pages that
  // open normally, so a failure only counts once an ordinary GET agrees.
  try {
    return await client.request(url, {
      method: 'GET',
      htmlRequired: false,
      maxBytes: client.limits.maxExternalBytes,
      signal,
    });
  } catch (error) {
    if (error?.code === 'response_too_large' && error.httpStatus) return { ...response, status: error.httpStatus };
    throw error;
  }
}
