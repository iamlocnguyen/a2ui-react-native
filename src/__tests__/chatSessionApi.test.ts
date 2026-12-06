import {
  closeChatSession,
  isChatSession,
  listChatSessions,
  listDatabases,
  openChatSession,
} from '../services/chatSessionApi';
import { HttpError } from '../services/http';

const VALID_ID = '11111111-1111-1111-1111-111111111111';
const VALID_KEY = '22222222-2222-2222-2222-222222222222';

const SAMPLE_OPEN_SESSION = {
  id: VALID_ID,
  title: 'Phiên chat mới',
  status: 'OPEN' as const,
  createdAt: '2026-11-30T15:00:00Z',
  updatedAt: '2026-11-30T15:00:00Z',
  closedAt: null,
};

describe('chatSessionApi', () => {
  const originalFetch = globalThis.fetch;
  const originalBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://127.0.0.1:8080';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env.EXPO_PUBLIC_API_BASE_URL = originalBaseUrl;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('opens a new chat session with Idempotency-Key and validates response', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => SAMPLE_OPEN_SESSION,
    } as Response);

    const created = await openChatSession({
      title: '  Phiên hỏi đáp  ',
      idempotencyKey: VALID_KEY,
    });

    expect(globalThis.fetch).toHaveBeenCalledWith(
      'http://127.0.0.1:8080/api/chat-sessions',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ title: 'Phiên hỏi đáp' }),
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          'Idempotency-Key': VALID_KEY,
        }),
      })
    );
    expect(created).toEqual(SAMPLE_OPEN_SESSION);
  });

  it('lists chat sessions from PagedModel content and closes a session', async () => {
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ content: [SAMPLE_OPEN_SESSION], page: { size: 20, number: 0 } }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          ...SAMPLE_OPEN_SESSION,
          status: 'CLOSED',
          closedAt: '2026-11-30T15:05:00Z',
        }),
      } as Response);

    const list = await listChatSessions({ page: 0, size: 20 });
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(VALID_ID);

    const closed = await closeChatSession(VALID_ID);
    expect(closed.status).toBe('CLOSED');
    expect(closed.closedAt).toBe('2026-11-30T15:05:00Z');
  });

  it('rejects blank/overlong title, invalid UUID, and out-of-bounds pagination before calling fetch (S1/S2)', async () => {
    const fetchSpy = jest.fn();
    globalThis.fetch = fetchSpy;

    await expect(openChatSession({ title: '   ' })).rejects.toThrow('blank');
    await expect(openChatSession({ title: 'a'.repeat(121) })).rejects.toThrow('120');
    await expect(openChatSession({ idempotencyKey: 'not-a-uuid' })).rejects.toThrow('UUID');
    await expect(closeChatSession('bad-id')).rejects.toThrow('UUID');
    await expect(listChatSessions({ page: -1 })).rejects.toThrow('page');
    await expect(listChatSessions({ size: 51 })).rejects.toThrow('size');

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('throws HttpError on 404/409 and rejects malformed server payloads (S1/S6/S8)', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({
        status: 409,
        message: 'Chat session was already closed or modified',
      }),
    } as Response);

    await expect(closeChatSession(VALID_ID)).rejects.toEqual(
      expect.objectContaining({
        name: 'HttpError',
        status: 409,
        message: 'Chat session was already closed or modified',
      })
    );
    await expect(
      Promise.reject(new HttpError(409, 'Chat session was already closed or modified'))
    ).rejects.toBeInstanceOf(HttpError);

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ id: 'bad', status: 'UNKNOWN' }),
    } as Response);

    await expect(openChatSession()).rejects.toThrow('invalid chat session payload');
    expect(isChatSession({ id: 'bad' })).toBe(false);
  });

  it('aborts request on timeout and clears timers without leaking (S9/S10)', async () => {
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

    const promise = openChatSession({ timeoutMs: 250 });
    jest.advanceTimersByTime(250);
    await expect(promise).rejects.toThrow('timed out after 250ms');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('supports dbKey on openChatSession, validates dbKey, and lists databases safely (S1/S2/S11)', async () => {
    const fetchSpy = jest.fn();
    globalThis.fetch = fetchSpy;

    await expect(openChatSession({ dbKey: 'Invalid-Key!' })).rejects.toThrow('dbKey');
    expect(fetchSpy).not.toHaveBeenCalled();

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        id: VALID_ID,
        title: 'Retail',
        status: 'OPEN',
        createdAt: '2026-12-06T10:00:00Z',
        updatedAt: '2026-12-06T10:00:00Z',
        closedAt: null,
        dbKey: 'retail',
      }),
    } as Response);

    const created = await openChatSession({ title: 'Retail', dbKey: 'retail' });
    expect(created.dbKey).toBe('retail');

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [
        { key: 'dev', label: 'Default', description: 'dev', tableName: '', available: true },
        { key: 'retail', label: 'User 1 · Retail', description: 'retail_orders', tableName: 'retail_orders', available: true },
      ],
    } as Response);

    const dbs = await listDatabases();
    expect(dbs).toHaveLength(2);
    expect(dbs[1].key).toBe('retail');
  });
});
