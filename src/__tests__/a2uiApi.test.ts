import { validateA2uiDocument } from '../a2ui/validate';
import {
  executeSqlQuery,
  generateUiMessage,
  listLlmProviders,
  parseUiCommand,
  submitUiAction,
} from '../services/chatMessageApi';
import { HttpError } from '../services/http';

const SESSION_ID = '11111111-1111-1111-1111-111111111111';
const USER_MSG_ID = '22222222-2222-2222-2222-222222222222';
const UI_MSG_ID = '33333333-3333-3333-3333-333333333333';
const ACTION_MSG_ID = '44444444-4444-4444-4444-444444444444';

describe('A2UI command routing & API', () => {
  const originalFetch = globalThis.fetch;
  const originalBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;

  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://127.0.0.1:8080';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env.EXPO_PUBLIC_API_BASE_URL = originalBaseUrl;
    jest.restoreAllMocks();
  });

  it('routes /ui commands and leaves regular messages unchanged', () => {
    expect(parseUiCommand('Xin chào')).toEqual({ isUiCommand: false, prompt: 'Xin chào' });
    expect(parseUiCommand('/ui Tạo form đăng nhập')).toEqual({
      isUiCommand: true,
      prompt: 'Tạo form đăng nhập',
    });
    expect(parseUiCommand('  /UI   Tạo thẻ thông tin  ')).toEqual({
      isUiCommand: true,
      prompt: 'Tạo thẻ thông tin',
    });
    expect(() => parseUiCommand('/ui   ')).toThrow('Vui lòng nhập mô tả giao diện sau lệnh /ui.');
  });

  it('calls ui-generations with Idempotency-Key and returns user+assistant pair', async () => {
    globalThis.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({
        userMessage: {
          id: USER_MSG_ID,
          sessionId: SESSION_ID,
          sender: 'USER',
          content: 'Tạo form',
          createdAt: '2026-12-03T08:00:00Z',
          kind: 'TEXT',
        },
        assistantMessage: {
          id: UI_MSG_ID,
          sessionId: SESSION_ID,
          sender: 'ASSISTANT',
          content: 'Form đăng nhập',
          createdAt: '2026-12-03T08:00:01Z',
          kind: 'UI',
          sourceMessageId: USER_MSG_ID,
          uiPayload: {
            version: '0.1',
            root: { type: 'Text', variant: 'title', text: 'Form đăng nhập' },
          },
        },
      }),
    }) as typeof fetch;

    const res = await generateUiMessage(SESSION_ID, 'Tạo form', 'key-123');
    expect(res.userMessage.id).toBe(USER_MSG_ID);
    expect(res.assistantMessage.kind).toBe('UI');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      `http://127.0.0.1:8080/api/chat-sessions/${SESSION_ID}/ui-generations`,
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Idempotency-Key': 'key-123' }),
      })
    );
  });

  it('maps 503 LLM_NOT_CONFIGURED and 504 timeout cleanly', async () => {
    globalThis.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 503,
      json: async () => ({ code: 'LLM_NOT_CONFIGURED' }),
    }) as typeof fetch;

    await expect(generateUiMessage(SESSION_ID, 'Tạo form', 'key-1')).rejects.toMatchObject({
      name: 'HttpError',
      status: 503,
      code: 'LLM_NOT_CONFIGURED',
    });

    globalThis.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 504,
      json: async () => ({ code: 'LLM_TIMEOUT' }),
    }) as typeof fetch;

    await expect(generateUiMessage(SESSION_ID, 'Tạo form', 'key-2')).rejects.toBeInstanceOf(
      HttpError
    );
  });

  it('submits UI surface actions with Idempotency-Key', async () => {
    globalThis.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({
        id: ACTION_MSG_ID,
        sessionId: SESSION_ID,
        sender: 'USER',
        content: 'Action: submit_login (1 fields)',
        createdAt: '2026-12-03T08:00:05Z',
        kind: 'ACTION',
        sourceMessageId: UI_MSG_ID,
      }),
    }) as typeof fetch;

    const actionMsg = await submitUiAction(
      SESSION_ID,
      UI_MSG_ID,
      'submit_btn',
      { email: 'a@b.com' },
      'act-key-1'
    );
    expect(actionMsg.kind).toBe('ACTION');
    expect(actionMsg.sourceMessageId).toBe(UI_MSG_ID);
  });

  it('expands compact v:1 uiPayload returned by /ui-generations into a valid A2uiDocument', async () => {
    globalThis.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({
        userMessage: {
          id: USER_MSG_ID,
          sessionId: SESSION_ID,
          sender: 'USER',
          content: 'Tạo form',
          createdAt: '2026-12-04T08:00:00Z',
          kind: 'TEXT',
        },
        assistantMessage: {
          id: UI_MSG_ID,
          sessionId: SESSION_ID,
          sender: 'ASSISTANT',
          content: 'Đăng nhập',
          createdAt: '2026-12-04T08:00:01Z',
          kind: 'UI',
          sourceMessageId: USER_MSG_ID,
          uiPayload: {
            v: 1,
            r: {
              t: 'col',
              c: [
                { t: 'txt', vr: 't', x: 'Đăng nhập' },
                { t: 'btn', id: 'login_btn', l: 'Vào', act: 'submit_login', onc: true },
              ],
            },
          },
        },
      }),
    }) as typeof fetch;

    const res = await generateUiMessage(SESSION_ID, 'Tạo form', 'key-compact');
    const expandedDoc = validateA2uiDocument(res.assistantMessage.uiPayload);
    expect(expandedDoc).not.toBeNull();
    expect(expandedDoc?.version).toBe('0.1');
    expect(expandedDoc?.root.type).toBe('Column');
    expect(expandedDoc?.root.children?.[0]).toMatchObject({
      type: 'Text',
      variant: 'title',
      text: 'Đăng nhập',
    });
    expect(expandedDoc?.root.children?.[1]).toMatchObject({
      type: 'Button',
      id: 'login_btn',
      label: 'Vào',
      action: 'submit_login',
      once: true,
    });
  });

  it('calls /sql-queries with Idempotency-Key and maps INVALID_SQL_QUERY and SQL_TIMEOUT safely', async () => {
    globalThis.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => ({
        userMessage: {
          id: USER_MSG_ID,
          sessionId: SESSION_ID,
          sender: 'USER',
          content: 'SELECT 1',
          createdAt: '2026-12-05T08:00:00Z',
          kind: 'TEXT',
        },
        assistantMessage: {
          id: UI_MSG_ID,
          sessionId: SESSION_ID,
          sender: 'ASSISTANT',
          content: 'Kết quả truy vấn SQL',
          createdAt: '2026-12-05T08:00:01Z',
          kind: 'UI',
          sourceMessageId: USER_MSG_ID,
          uiPayload: {
            v: 1,
            r: { t: 'tbl', cols: [['col', 'n']], rw: [[1]] },
          },
        },
      }),
    }) as typeof fetch;

    const res = await executeSqlQuery(SESSION_ID, '  SELECT 1  ', 'sql-key-1');
    expect(res.assistantMessage.kind).toBe('UI');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      `http://127.0.0.1:8080/api/chat-sessions/${SESSION_ID}/sql-queries`,
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Idempotency-Key': 'sql-key-1' }),
      })
    );

    globalThis.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ code: 'INVALID_SQL_QUERY', message: 'Only SELECT allowed' }),
    }) as typeof fetch;
    await expect(executeSqlQuery(SESSION_ID, 'DROP TABLE x', 'sql-key-2')).rejects.toMatchObject({
      name: 'HttpError',
      status: 400,
      code: 'INVALID_SQL_QUERY',
    });

    globalThis.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 504,
      json: async () => ({ code: 'SQL_TIMEOUT', message: 'Timed out' }),
    }) as typeof fetch;
    await expect(executeSqlQuery(SESSION_ID, 'SELECT 1', 'sql-key-3')).rejects.toMatchObject({
      name: 'HttpError',
      status: 504,
      code: 'SQL_TIMEOUT',
    });
  });

  it('lists configured LLM providers and sends optional llmId in generateUiMessage', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [
          {
            id: 'gemini',
            label: 'Gemini 2.5',
            providerType: 'OPENAI_COMPATIBLE',
            model: 'gemini-2.5-flash',
            configured: true,
            primary: true,
          },
          {
            id: 'claude',
            label: 'Claude Sonnet',
            providerType: 'ANTHROPIC',
            model: 'claude-3-7-sonnet',
            configured: true,
            primary: false,
          },
          {
            id: 'disabled_local',
            label: 'Local Ollama',
            providerType: 'OPENAI_COMPATIBLE',
            model: 'qwen2.5',
            configured: false,
            primary: false,
          },
        ],
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({
          userMessage: {
            id: USER_MSG_ID,
            sessionId: SESSION_ID,
            sender: 'USER',
            content: 'Tạo form',
            createdAt: '2026-01-01T00:00:00Z',
            kind: 'TEXT',
          },
          assistantMessage: {
            id: UI_MSG_ID,
            sessionId: SESSION_ID,
            sender: 'ASSISTANT',
            content: 'Form',
            createdAt: '2026-01-01T00:00:01Z',
            kind: 'UI',
            sourceMessageId: USER_MSG_ID,
            uiPayload: { v: 1, r: { t: 'txt', x: 'ok' } },
          },
        }),
      });
    globalThis.fetch = fetchMock as typeof fetch;

    const providers = await listLlmProviders();
    expect(providers).toHaveLength(2);
    expect(providers.map((p) => p.id)).toEqual(['gemini', 'claude']);

    await generateUiMessage(SESSION_ID, 'Tạo form', 'llm-sel-key-1', { llmId: 'claude' });
    const postCall = fetchMock.mock.calls[1];
    expect(postCall[0]).toBe(`http://127.0.0.1:8080/api/chat-sessions/${SESSION_ID}/ui-generations`);
    expect(JSON.parse(postCall[1].body as string)).toEqual({
      prompt: 'Tạo form',
      llmId: 'claude',
    });
  });
});
