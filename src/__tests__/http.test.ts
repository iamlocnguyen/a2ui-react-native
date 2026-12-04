import { ApiConfigError, parseApiBaseUrl } from '../config/env';
import {
  HttpError,
  NetworkError,
  RequestCancelledError,
  requestJson,
  RequestTimeoutError,
} from '../services/http';

describe('parseApiBaseUrl', () => {
  it('normalizes valid http/https URLs and strips trailing slashes', () => {
    expect(parseApiBaseUrl('http://localhost:8080/')).toBe('http://localhost:8080');
    expect(parseApiBaseUrl('  https://api.example.com/v1///  ')).toBe(
      'https://api.example.com/v1'
    );
  });

  it('rejects missing, empty, or whitespace-only URLs (S1)', () => {
    expect(() => parseApiBaseUrl(undefined)).toThrow(ApiConfigError);
    expect(() => parseApiBaseUrl('')).toThrow(ApiConfigError);
    expect(() => parseApiBaseUrl('   ')).toThrow(ApiConfigError);
  });

  it('rejects malformed URLs, unsafe schemes, and embedded credentials (S2/S3)', () => {
    expect(() => parseApiBaseUrl('not-a-url')).toThrow(ApiConfigError);
    expect(() => parseApiBaseUrl('javascript:alert(1)')).toThrow(ApiConfigError);
    expect(() => parseApiBaseUrl('ftp://127.0.0.1:8080')).toThrow(ApiConfigError);
    expect(() => parseApiBaseUrl('http://user:pass@localhost:8080')).toThrow(ApiConfigError);
  });
});

describe('requestJson', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('sends normalized URL with JSON headers and returns parsed payload', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ content: [], page: { size: 1, number: 0 } }),
    } as Response);

    const res = await requestJson('/api/chat-sessions?page=0&size=1', {
      baseUrl: 'http://127.0.0.1:8080/',
    });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'http://127.0.0.1:8080/api/chat-sessions?page=0&size=1',
      expect.objectContaining({ method: 'GET' })
    );
    expect(res).toEqual({
      status: 200,
      data: { content: [], page: { size: 1, number: 0 } },
    });
  });

  it('rejects invalid URL or timeoutMs before calling fetch (S1/S2)', async () => {
    const fetchSpy = jest.fn();
    globalThis.fetch = fetchSpy;

    await expect(
      requestJson('/api/chat-sessions', { baseUrl: 'javascript:alert(1)' })
    ).rejects.toBeInstanceOf(ApiConfigError);

    await expect(
      requestJson('/api/chat-sessions', { baseUrl: 'http://localhost:8080', timeoutMs: 0 })
    ).rejects.toThrow('Invalid timeoutMs');

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('maps HTTP errors and non-JSON 2xx responses cleanly (S6/S8)', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ status: 500, error: 'Internal Server Error' }),
    } as Response);

    await expect(
      requestJson('/api/chat-sessions', { baseUrl: 'http://localhost:8080' })
    ).rejects.toEqual(
      expect.objectContaining({
        name: 'HttpError',
        status: 500,
        message: 'Backend error (HTTP 500).',
      })
    );

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected token');
      },
    } as unknown as Response);

    await expect(
      requestJson('/api/chat-sessions', { baseUrl: 'http://localhost:8080' })
    ).rejects.toBeInstanceOf(HttpError);
  });

  it('handles external AbortController cancellation and network error without leaking credentials (S7/S9/S11)', async () => {
    const controller = new AbortController();
    controller.abort();

    const fetchSpy = jest.fn();
    globalThis.fetch = fetchSpy;
    await expect(
      requestJson('/api/chat-sessions', {
        baseUrl: 'http://localhost:8080',
        signal: controller.signal,
      })
    ).rejects.toBeInstanceOf(RequestCancelledError);
    expect(fetchSpy).not.toHaveBeenCalled();

    globalThis.fetch = jest.fn().mockRejectedValue(new Error('ECONNREFUSED http://secret@host'));
    await expect(
      requestJson('/api/chat-sessions', { baseUrl: 'http://localhost:8080' })
    ).rejects.toEqual(new NetworkError());
  });

  it('aborts fetch on timeout and clears timer without leaking (S9/S10)', async () => {
    jest.useFakeTimers();

    globalThis.fetch = jest.fn((_url: string, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    }) as typeof fetch;

    const promise = requestJson('/api/chat-sessions', {
      baseUrl: 'http://localhost:8080',
      timeoutMs: 100,
    });

    jest.advanceTimersByTime(100);
    await expect(promise).rejects.toEqual(new RequestTimeoutError(100));
    expect(jest.getTimerCount()).toBe(0);
  });
});
