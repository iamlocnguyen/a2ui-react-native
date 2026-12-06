import { HttpError } from '../services/http';
import {
  deleteUiTemplate,
  getPinnedUiTemplate,
  getUiTemplateView,
  listUiTemplates,
  pinUiTemplate,
  saveUiTemplate,
  submitTemplateAction,
  unpinUiTemplate,
} from '../services/templateApi';

const originalFetch = globalThis.fetch;
const originalEnv = process.env.EXPO_PUBLIC_API_BASE_URL;

function mockJsonResponse(status: number, body?: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (k: string) => (k.toLowerCase() === 'content-type' ? 'application/json' : null),
    },
    json: async () => {
      if (body === undefined) {
        throw new Error('No body');
      }
      return body;
    },
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  } as unknown as Response;
}

describe('templateApi REST client', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://127.0.0.1:8080';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env.EXPO_PUBLIC_API_BASE_URL = originalEnv;
  });

  it('saves, lists, loads pinned/view, executes actions, pins, unpins, and deletes templates', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(201, {
          id: 'tpl-1',
          dbKey: 'retail',
          name: 'Đơn hàng',
          pinned: true,
          createdAt: '2026-12-06T07:00:00Z',
          updatedAt: '2026-12-06T07:00:00Z',
        })
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, [
          {
            id: 'tpl-1',
            dbKey: 'retail',
            name: 'Đơn hàng',
            pinned: true,
            createdAt: '2026-12-06T07:00:00Z',
            updatedAt: '2026-12-06T07:00:00Z',
          },
        ])
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          id: 'tpl-1',
          dbKey: 'retail',
          name: 'Đơn hàng',
          pinned: true,
          uiPayload: { v: 1, r: { t: 'txt', x: 'OK' } },
          state: {},
          queryErrors: [],
          updatedAt: '2026-12-06T07:00:00Z',
        })
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          templateId: 'tpl-1',
          summary: 'Đã làm mới dữ liệu',
          uiPayload: { v: 1, r: { t: 'txt', x: 'Fresh' } },
          state: {},
          queryErrors: [],
        })
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          id: 'tpl-1',
          dbKey: 'retail',
          name: 'Đơn hàng',
          pinned: true,
          createdAt: '2026-12-06T07:00:00Z',
          updatedAt: '2026-12-06T07:00:00Z',
        })
      )
      .mockResolvedValueOnce(mockJsonResponse(204))
      .mockResolvedValueOnce(mockJsonResponse(204));

    globalThis.fetch = fetchMock;

    const saved = await saveUiTemplate('sess-1', { name: 'Đơn hàng' }, 'idem-1');
    expect(saved.id).toBe('tpl-1');
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://127.0.0.1:8080/api/chat-sessions/sess-1/templates',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Idempotency-Key': 'idem-1' }),
      })
    );

    const list = await listUiTemplates('retail');
    expect(list).toHaveLength(1);

    const view = await getUiTemplateView('tpl-1', 'retail');
    expect(view.name).toBe('Đơn hàng');

    const action = await submitTemplateAction('tpl-1', 'sql_refresh', {}, 'retail');
    expect(action.summary).toContain('làm mới');

    await pinUiTemplate('tpl-1');
    await unpinUiTemplate('tpl-1');
    await deleteUiTemplate('tpl-1');
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it('returns null when no pinned template exists (404) and surfaces 409/504 errors cleanly', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(404, { code: 'TEMPLATE_NOT_FOUND', message: 'No pinned template' })
      )
      .mockResolvedValueOnce(
        mockJsonResponse(409, { code: 'NO_UI_SURFACE', message: 'No UI surface' })
      )
      .mockResolvedValueOnce(
        mockJsonResponse(504, { code: 'SQL_TIMEOUT', message: 'SQL timed out' })
      );

    globalThis.fetch = fetchMock;

    const pinned = await getPinnedUiTemplate('dev');
    expect(pinned).toBeNull();

    await expect(saveUiTemplate('sess-1', {})).rejects.toMatchObject({
      status: 409,
      code: 'NO_UI_SURFACE',
    });

    await expect(submitTemplateAction('tpl-1', 'sql_refresh', {}, 'dev')).rejects.toBeInstanceOf(
      HttpError
    );
  });
});
