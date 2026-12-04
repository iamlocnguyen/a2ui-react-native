import {
  isChatMessage,
  listChatMessages,
  sendChatMessage,
} from '../services/chatMessageApi';
import { mergeMessagesById } from '../hooks/useChatMessages';

const SESSION_ID = '11111111-1111-1111-1111-111111111111';
const MSG_ID = '22222222-2222-2222-2222-222222222222';

const SAMPLE_MESSAGE = {
  id: MSG_ID,
  sessionId: SESSION_ID,
  sender: 'USER' as const,
  content: 'Xin chào',
  createdAt: '2026-12-01T04:00:00Z',
};

describe('chatMessageApi', () => {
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

  it('sends trimmed content and lists messages', async () => {
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => SAMPLE_MESSAGE,
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [SAMPLE_MESSAGE],
      } as Response);

    const created = await sendChatMessage(SESSION_ID, '  Xin chào  ');
    expect(created).toEqual(SAMPLE_MESSAGE);

    const list = await listChatMessages(SESSION_ID);
    expect(list).toEqual([SAMPLE_MESSAGE]);
  });

  it('rejects invalid UUID, blank, null char, and >2000 chars before fetch', async () => {
    const fetchSpy = jest.fn();
    globalThis.fetch = fetchSpy;

    await expect(sendChatMessage('bad-id', 'hi')).rejects.toThrow('UUID');
    await expect(sendChatMessage(SESSION_ID, '   ')).rejects.toThrow('blank');
    await expect(sendChatMessage(SESSION_ID, 'bad\u0000null')).rejects.toThrow('null');
    await expect(sendChatMessage(SESSION_ID, 'a'.repeat(2001))).rejects.toThrow('2000');
    await expect(listChatMessages('bad-id')).rejects.toThrow('UUID');

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('throws HttpError on 409 and rejects malformed payloads', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({
        status: 409,
        message: 'Chat session was already closed or modified',
      }),
    } as Response);

    await expect(sendChatMessage(SESSION_ID, 'hello')).rejects.toEqual(
      expect.objectContaining({
        name: 'HttpError',
        status: 409,
      })
    );

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [{ id: 'bad' }],
    } as Response);

    await expect(listChatMessages(SESSION_ID)).rejects.toThrow('invalid chat message list');
    expect(isChatMessage({ id: 'bad' })).toBe(false);
  });

  it('clears timeout timers cleanly when request aborts', async () => {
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

    const promise = sendChatMessage(SESSION_ID, 'hello', { timeoutMs: 250 });
    jest.advanceTimersByTime(250);
    await expect(promise).rejects.toThrow('timed out after 250ms');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('maps empty 404/409 and Spring Boot default /error JSON without message field cleanly', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => {
        throw new Error('empty body');
      },
    } as unknown as Response);

    await expect(sendChatMessage(SESSION_ID, 'hello')).rejects.toEqual(
      expect.objectContaining({
        name: 'HttpError',
        status: 409,
        message: 'Chat session was already closed or conflicted (HTTP 409).',
      })
    );

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({
        timestamp: '2026-12-02T03:00:00Z',
        status: 404,
        error: 'Not Found',
        path: `/api/chat-sessions/${SESSION_ID}/messages`,
      }),
    } as Response);

    await expect(listChatMessages(SESSION_ID)).rejects.toEqual(
      expect.objectContaining({
        name: 'HttpError',
        status: 404,
        message: 'Resource not found (HTTP 404).',
      })
    );
  });

  it('deduplicates messages by id and sorts chronologically', () => {
    const m1 = { ...SAMPLE_MESSAGE, id: '00000000-0000-0000-0000-000000000001', createdAt: '2026-12-01T04:00:00Z', content: 'First' };
    const m2 = { ...SAMPLE_MESSAGE, id: '00000000-0000-0000-0000-000000000002', createdAt: '2026-12-01T04:00:01Z', content: 'Second' };
    const merged = mergeMessagesById([m2], [m1, m2]);
    expect(merged.map((m) => m.content)).toEqual(['First', 'Second']);
  });
});
