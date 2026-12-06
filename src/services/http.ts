import { ApiConfigError, getApiBaseUrl, parseApiBaseUrl } from '../config/env';

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export class RequestTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Request timed out after ${timeoutMs}ms.`);
    this.name = 'RequestTimeoutError';
  }
}

export class RequestCancelledError extends Error {
  constructor() {
    super('Request was cancelled.');
    this.name = 'RequestCancelledError';
  }
}

export class NetworkError extends Error {
  constructor() {
    super('Unable to reach backend server.');
    this.name = 'NetworkError';
  }
}

export interface RequestJsonOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

function extractErrorMessage(body: unknown): string | null {
  if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
    const msg = (body as Record<string, unknown>).message;
    if (typeof msg === 'string' && msg.trim().length > 0) {
      return msg;
    }
  }
  return null;
}

function extractErrorCode(body: unknown): string | undefined {
  if (typeof body === 'object' && body !== null && !Array.isArray(body)) {
    const code = (body as Record<string, unknown>).code;
    if (typeof code === 'string' && code.trim().length > 0) {
      return code;
    }
  }
  return undefined;
}

function defaultHttpErrorMessage(status: number, code?: string): string {
  if (status === 503 && code === 'LLM_NOT_CONFIGURED') {
    return 'Dịch vụ LLM chưa được cấu hình API key hoặc model.';
  }
  if (status === 429) {
    return 'Quá nhiều yêu cầu, vui lòng chờ một lát rồi thử lại.';
  }
  if (status === 502 || status === 504) {
    return 'Lỗi tạm thời từ dịch vụ LLM, vui lòng thử lại.';
  }
  switch (status) {
    case 400:
      return 'Invalid request (HTTP 400).';
    case 404:
      return 'Resource not found (HTTP 404).';
    case 409:
      return 'Chat session was already closed or conflicted (HTTP 409).';
    case 415:
      return 'Unsupported media type (HTTP 415).';
    default:
      return `Backend error (HTTP ${status}).`;
  }
}

export async function requestJson(
  path: string,
  options: RequestJsonOptions = {}
): Promise<{ status: number; data: unknown }> {
  const timeoutMs = options.timeoutMs ?? 5000;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('Invalid timeoutMs: must be a positive number.');
  }

  let resolvedBaseUrl: string;
  try {
    resolvedBaseUrl =
      options.baseUrl !== undefined ? parseApiBaseUrl(options.baseUrl) : getApiBaseUrl();
  } catch (err) {
    if (err instanceof ApiConfigError) {
      throw err;
    }
    throw new ApiConfigError('Failed to resolve API base URL.');
  }

  if (options.signal?.aborted) {
    throw new RequestCancelledError();
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };
  if (options.signal) {
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const url = `${resolvedBaseUrl}${path}`;
  try {
    const response = await fetch(url, {
      method: options.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers ?? {}),
      },
      body: options.body,
      signal: controller.signal,
    });

    if (response.status === 204) {
      return { status: 204, data: undefined };
    }

    let jsonBody: unknown;
    try {
      jsonBody = await response.json();
    } catch {
      if (!response.ok) {
        throw new HttpError(response.status, defaultHttpErrorMessage(response.status));
      }
      throw new HttpError(
        response.status,
        `Backend returned non-JSON response (HTTP ${response.status}).`
      );
    }

    if (!response.ok) {
      const code = extractErrorCode(jsonBody);
      throw new HttpError(
        response.status,
        extractErrorMessage(jsonBody) ?? defaultHttpErrorMessage(response.status, code),
        code
      );
    }

    return { status: response.status, data: jsonBody };
  } catch (err) {
    if (err instanceof HttpError) {
      throw err;
    }
    if (timedOut) {
      throw new RequestTimeoutError(timeoutMs);
    }
    if (options.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw new RequestCancelledError();
    }
    throw new NetworkError();
  } finally {
    clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}
