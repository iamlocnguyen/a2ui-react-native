import { shouldReconcileAfterSendError } from '../hooks/useChatMessages';
import { MAX_MESSAGE_LENGTH } from '../services/chatMessageApi';
import {
  parseSaveCommand,
  resolveComposerPresentation,
  resolveComposerRoute,
  resolvePendingIdempotencyKey,
  resolveTargetMessageForRoute,
  shouldClearPendingKeyOnError,
} from '../services/composerRouting';
import { HttpError, RequestCancelledError } from '../services/http';

describe('composerRouting (Option A1 default-UI chat & S1-S11)', () => {
  it('routes freeform prompts directly to UI by default and switches cleanly to text mode', () => {
    expect(
      resolveComposerRoute({
        rawContent: 'Tạo form đặt vé máy bay gồm họ tên và nút xác nhận',
        composerMode: 'ui',
        surfaceTarget: null,
      })
    ).toEqual({
      mode: 'ui',
      prompt: 'Tạo form đặt vé máy bay gồm họ tên và nút xác nhận',
      source: 'composer',
    });

    expect(
      resolveComposerRoute({
        rawContent: 'Chào bạn, hôm nay thế nào?',
        composerMode: 'text',
        surfaceTarget: null,
      })
    ).toEqual({
      mode: 'text',
      prompt: 'Chào bạn, hôm nay thế nào?',
      source: 'composer',
    });
  });

  it('respects precedence: /chat > /ui | /edit > surfaceTarget > composerMode', () => {
    const stateTarget = { messageId: 'msg-1', mode: 'state' as const };
    const editTarget = { messageId: 'msg-1', mode: 'edit' as const, targetId: 'btn_1' };

    expect(
      resolveComposerRoute({
        rawContent: '/chat /ui giữ nguyên chữ này',
        composerMode: 'ui',
        surfaceTarget: editTarget,
      })
    ).toEqual({
      mode: 'text',
      prompt: '/ui giữ nguyên chữ này',
      source: 'slash',
    });

    for (const composerMode of ['ui', 'text'] as const) {
      expect(
        resolveComposerRoute({
          rawContent: '/ui Tạo card mới',
          composerMode,
          surfaceTarget: stateTarget,
        })
      ).toEqual({
        mode: 'ui',
        prompt: 'Tạo card mới',
        source: 'slash',
      });

      expect(
        resolveComposerRoute({
          rawContent: '/edit Đổi nút thành màu xanh',
          composerMode,
          surfaceTarget: stateTarget,
        })
      ).toEqual({
        mode: 'edit',
        prompt: 'Đổi nút thành màu xanh',
        source: 'slash',
      });
    }

    expect(
      resolveComposerRoute({
        rawContent: 'Đặt tên là Minh',
        composerMode: 'ui',
        surfaceTarget: stateTarget,
      })
    ).toEqual({
      mode: 'state',
      prompt: 'Đặt tên là Minh',
      source: 'target',
    });

    expect(
      resolveComposerRoute({
        rawContent: 'Thêm ô ghi chú',
        composerMode: 'text',
        surfaceTarget: editTarget,
      })
    ).toEqual({
      mode: 'edit',
      prompt: 'Thêm ô ghi chú',
      source: 'target',
    });
  });

  it('handles S1 empty, whitespace, slash-only, case, and non-command prefix boundaries', () => {
    for (const invalid of ['', '   ', '\n\t  ', '/ui', '/ui   ', '/edit', '/edit  ', '/chat', '/chat   ']) {
      expect(() =>
        resolveComposerRoute({
          rawContent: invalid,
          composerMode: 'ui',
          surfaceTarget: null,
        })
      ).toThrow();
    }

    expect(() =>
      resolveComposerRoute({
        rawContent: 123 as unknown as string,
        composerMode: 'ui',
        surfaceTarget: null,
      })
    ).toThrow('string');

    expect(
      resolveComposerRoute({
        rawContent: '  /UI\n  Tạo bảng giá  ',
        composerMode: 'text',
        surfaceTarget: null,
      })
    ).toEqual({
      mode: 'ui',
      prompt: 'Tạo bảng giá',
      source: 'slash',
    });

    expect(
      resolveComposerRoute({
        rawContent: '/uix không phải lệnh',
        composerMode: 'ui',
        surfaceTarget: null,
      })
    ).toEqual({
      mode: 'ui',
      prompt: '/uix không phải lệnh',
      source: 'composer',
    });
  });

  it('handles S2 length boundaries and forbidden null characters before fetch', () => {
    const exactMax = 'a'.repeat(MAX_MESSAGE_LENGTH);
    expect(
      resolveComposerRoute({
        rawContent: exactMax,
        composerMode: 'ui',
        surfaceTarget: null,
      })
    ).toEqual({
      mode: 'ui',
      prompt: exactMax,
      source: 'composer',
    });

    expect(() =>
      resolveComposerRoute({
        rawContent: 'a'.repeat(MAX_MESSAGE_LENGTH + 1),
        composerMode: 'ui',
        surfaceTarget: null,
      })
    ).toThrow('2000');

    expect(() =>
      resolveComposerRoute({
        rawContent: `/chat ${'a'.repeat(MAX_MESSAGE_LENGTH - 5)}`,
        composerMode: 'ui',
        surfaceTarget: null,
      })
    ).toThrow('2000');

    expect(() =>
      resolveComposerRoute({
        rawContent: 'Form\u0000lỗi',
        composerMode: 'ui',
        surfaceTarget: null,
      })
    ).toThrow('null');
  });

  it('handles S10 orphaned surfaceTarget and /edit fallback safely without misrouting', () => {
    const items = [
      { id: 'txt-1', kind: 'TEXT' },
      { id: 'ui-1', kind: 'UI' },
      { id: 'ui-2', kind: 'UI' },
    ];

    expect(
      resolveTargetMessageForRoute(items, 'state', { messageId: 'missing-id', mode: 'state' })
    ).toEqual({
      ok: false,
      orphanedTarget: true,
      error: 'Thẻ giao diện đang chọn không còn tồn tại trong phiên này.',
    });

    expect(
      resolveTargetMessageForRoute(items, 'edit', { messageId: 'txt-1', mode: 'edit' })
    ).toEqual({
      ok: false,
      orphanedTarget: true,
      error: 'Thẻ giao diện đang chọn không còn tồn tại trong phiên này.',
    });

    expect(resolveTargetMessageForRoute(items, 'edit', null)).toEqual({
      ok: true,
      target: { id: 'ui-2', kind: 'UI' },
    });

    expect(resolveTargetMessageForRoute([{ id: 'txt-1', kind: 'TEXT' }], 'edit', null)).toEqual({
      ok: false,
      orphanedTarget: false,
      error: 'Chưa có giao diện A2UI nào để chỉnh sửa.',
    });

    expect(resolveTargetMessageForRoute(items, 'ui', null)).toEqual({
      ok: true,
      target: null,
    });
  });

  it('computes S4/S9 composer presentation states consistently with routing rules', () => {
    const uiIdle = resolveComposerPresentation({
      value: 'Tạo card hồ sơ',
      composerMode: 'ui',
      surfaceTarget: null,
      sending: false,
      sessionStatus: 'OPEN',
      maxLength: MAX_MESSAGE_LENGTH,
    });
    expect(uiIdle).toMatchObject({
      isClosed: false,
      toggleDisabled: false,
      sendDisabled: false,
      sendLabel: 'Tạo UI',
      placeholder: 'Mô tả giao diện hoặc nhập SELECT ... để truy vấn SQL...',
    });

    const slashOnly = resolveComposerPresentation({
      value: '/ui   ',
      composerMode: 'ui',
      surfaceTarget: null,
      sending: false,
      sessionStatus: 'OPEN',
      maxLength: MAX_MESSAGE_LENGTH,
    });
    expect(slashOnly.sendDisabled).toBe(true);

    const closed = resolveComposerPresentation({
      value: 'Tạo card hồ sơ',
      composerMode: 'ui',
      surfaceTarget: null,
      sending: false,
      sessionStatus: 'CLOSED',
      maxLength: MAX_MESSAGE_LENGTH,
    });
    expect(closed.isClosed).toBe(true);
    expect(closed.toggleDisabled).toBe(true);
    expect(closed.sendDisabled).toBe(true);

    const sendingState = resolveComposerPresentation({
      value: 'Đổi tên',
      composerMode: 'text',
      surfaceTarget: { messageId: 'ui-1', mode: 'state' },
      sending: true,
      sessionStatus: 'OPEN',
      maxLength: MAX_MESSAGE_LENGTH,
    });
    expect(sendingState).toMatchObject({
      isStateMode: true,
      toggleDisabled: true,
      sendDisabled: true,
      sendLabel: 'Đang gửi...',
    });

    const overLimit = resolveComposerPresentation({
      value: 'x'.repeat(MAX_MESSAGE_LENGTH + 1),
      composerMode: 'text',
      surfaceTarget: null,
      sending: false,
      sessionStatus: 'OPEN',
      maxLength: MAX_MESSAGE_LENGTH,
    });
    expect(overLimit.overLimit).toBe(true);
    expect(overLimit.showCounter).toBe(true);
    expect(overLimit.sendDisabled).toBe(true);
  });

  it('handles S5/S6/S7/S9/S11 Idempotency-Key reuse, clearing, and error reconciliation', () => {
    let counter = 0;
    const nextKey = () => `key-${++counter}`;

    const pending = { sessionId: 's1', prompt: 'Tạo form', key: 'key-existing' };
    expect(
      resolvePendingIdempotencyKey(
        pending,
        (e) => e.sessionId === 's1' && e.prompt === 'Tạo form',
        nextKey
      )
    ).toBe('key-existing');

    expect(
      resolvePendingIdempotencyKey(
        pending,
        (e) => e.sessionId === 's2' && e.prompt === 'Tạo form',
        nextKey
      )
    ).toBe('key-1');

    const inFlightErr = new HttpError(409, 'Busy', 'GENERATION_IN_PROGRESS');
    expect(shouldClearPendingKeyOnError(inFlightErr)).toBe(false);
    expect(shouldReconcileAfterSendError('ui', inFlightErr)).toBe(false);

    const revConflictErr = new HttpError(409, 'Conflict', 'SURFACE_REVISION_CONFLICT');
    expect(shouldClearPendingKeyOnError(revConflictErr)).toBe(true);
    expect(shouldReconcileAfterSendError('edit', revConflictErr)).toBe(true);

    const closedErr = new HttpError(409, 'Closed');
    expect(shouldClearPendingKeyOnError(closedErr)).toBe(true);
    expect(shouldReconcileAfterSendError('ui', closedErr)).toBe(false);

    for (const status of [400, 404, 415, 422]) {
      expect(shouldClearPendingKeyOnError(new HttpError(status, 'Bad'))).toBe(true);
    }

    for (const status of [429, 502, 503, 504]) {
      const transientErr = new HttpError(status, 'Transient');
      expect(shouldClearPendingKeyOnError(transientErr)).toBe(false);
      expect(shouldReconcileAfterSendError('ui', transientErr)).toBe(true);
    }

    const cancelled = new RequestCancelledError();
    expect(shouldClearPendingKeyOnError(cancelled)).toBe(false);
    expect(shouldReconcileAfterSendError('ui', cancelled)).toBe(false);
  });

  it('computes edit mode banner and toggle override presentation accurately', () => {
    const editWithNode = resolveComposerPresentation({
      value: 'Đổi nhãn nút',
      composerMode: 'ui',
      surfaceTarget: { messageId: 'ui-1', mode: 'edit', targetId: 'submit_btn' },
      sending: false,
      sessionStatus: 'OPEN',
      maxLength: MAX_MESSAGE_LENGTH,
    });

    expect(editWithNode).toMatchObject({
      isClosed: false,
      isEditMode: true,
      isStateMode: false,
      toggleDisabled: false,
      sendDisabled: false,
      sendLabel: 'Sửa UI',
      placeholder: 'Mô tả chỉnh sửa giao diện (#submit_btn)...',
    });
  });

  it('routes SELECT/WITH in ui mode and /sql slash commands cleanly while keeping text mode safe', () => {
    expect(
      resolveComposerRoute({
        rawContent: 'SELECT id, title FROM chat_session',
        composerMode: 'ui',
        surfaceTarget: null,
      })
    ).toEqual({
      mode: 'sql',
      prompt: 'SELECT id, title FROM chat_session',
      source: 'composer',
    });

    expect(
      resolveComposerRoute({
        rawContent: 'WITH x AS (SELECT 1) SELECT * FROM x',
        composerMode: 'ui',
        surfaceTarget: null,
      })
    ).toEqual({
      mode: 'sql',
      prompt: 'WITH x AS (SELECT 1) SELECT * FROM x',
      source: 'composer',
    });

    // Plain text mode must NOT hijack ordinary prose starting with "select"
    expect(
      resolveComposerRoute({
        rawContent: 'select one option please',
        composerMode: 'text',
        surfaceTarget: null,
      })
    ).toEqual({
      mode: 'text',
      prompt: 'select one option please',
      source: 'composer',
    });

    // Explicit /sql works in any mode; /chat escapes SQL literal to plain text
    expect(
      resolveComposerRoute({
        rawContent: '  /SQL  SELECT 1 ',
        composerMode: 'text',
        surfaceTarget: null,
      })
    ).toEqual({
      mode: 'sql',
      prompt: 'SELECT 1',
      source: 'slash',
    });

    expect(
      resolveComposerRoute({
        rawContent: '/chat SELECT 1',
        composerMode: 'ui',
        surfaceTarget: null,
      })
    ).toEqual({
      mode: 'text',
      prompt: 'SELECT 1',
      source: 'slash',
    });

    expect(() =>
      resolveComposerRoute({
        rawContent: '/sql   ',
        composerMode: 'ui',
        surfaceTarget: null,
      })
    ).toThrow('SQL');

    const sqlPresentation = resolveComposerPresentation({
      value: 'SELECT * FROM chat_session',
      composerMode: 'ui',
      surfaceTarget: null,
      sending: false,
      sessionStatus: 'OPEN',
      maxLength: MAX_MESSAGE_LENGTH,
    });
    expect(sqlPresentation.sendDisabled).toBe(false);
    expect(sqlPresentation.sendLabel).toBe('Chạy SQL');
  });

  it('parses /save commands cleanly while rejecting /saved, /savex, null bytes, and oversized input (S1/S2/S11)', () => {
    expect(parseSaveCommand('/save')).toEqual({ isSave: true });
    expect(parseSaveCommand('  /SAVE   ')).toEqual({ isSave: true });
    expect(parseSaveCommand('/save Quản lý đơn hàng')).toEqual({
      isSave: true,
      name: 'Quản lý đơn hàng',
    });
    expect(parseSaveCommand('/saved')).toEqual({ isSave: false });
    expect(parseSaveCommand('/savex demo')).toEqual({ isSave: false });
    expect(parseSaveCommand('Tạo form /save')).toEqual({ isSave: false });

    expect(() => parseSaveCommand('/save bad\u0000name')).toThrow('null');
    expect(() => parseSaveCommand(`/save ${'a'.repeat(MAX_MESSAGE_LENGTH)}`)).toThrow('2000');
  });
});
