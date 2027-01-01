// Calls to our own functions in api/. Sign-in travels by cookie, so there is
// nothing to attach.

export class ApiError extends Error {
  constructor(message, { status = 0, code = '', data = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

/**
 * GET `path`, or POST `body` to it as JSON, and return the answer. Anything else
 * throws an ApiError whose message can be shown to the person.
 */
export async function callApi(path, body, { signal, method = body === undefined ? 'GET' : 'POST' } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      signal,
      credentials: 'same-origin',
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError('We couldn’t reach CAIP. Check your connection and try again.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(data?.error || 'Something went wrong. Please try again in a moment.', { status: response.status, code: data?.code, data });
  }
  return data;
}
