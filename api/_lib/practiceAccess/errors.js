export class InspectorError extends Error {
  constructor(message, {
    code = 'inspection_failed',
    status = 500,
    retryable = false,
    publicMessage = null,
    details = null,
  } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.status = status;
    this.retryable = retryable;
    this.publicMessage = publicMessage || message;
    this.details = details;
  }
}

export class UrlSafetyError extends InspectorError {
  constructor(message, code = 'unsafe_url') {
    super(message, { code, status: 400, publicMessage: message });
  }
}

export class FetchLimitError extends InspectorError {
  constructor(message, code = 'fetch_limit') {
    super(message, { code, status: 422, retryable: code === 'request_timeout' });
  }
}

export class OdsUnavailableError extends InspectorError {
  constructor(message = 'The NHS organisation directory could not be reached.') {
    super(message, {
      code: 'ods_unavailable',
      status: 503,
      retryable: true,
      publicMessage: 'We could not verify the practice with NHS organisation data at the moment. Please try again shortly.',
    });
  }
}

export class StoreUnavailableError extends InspectorError {
  constructor(message = 'Durable inspection controls are unavailable.') {
    super(message, {
      code: 'inspector_temporarily_unavailable',
      status: 503,
      retryable: true,
      publicMessage: 'The inspection service is temporarily unavailable. Please try again shortly.',
    });
  }
}

export const isAbortError = (error) => (
  error?.name === 'AbortError'
  || error?.code === 'ABORT_ERR'
  || error?.code === 'inspection_deadline'
  || /aborted|deadline exceeded/i.test(String(error?.message || ''))
);
