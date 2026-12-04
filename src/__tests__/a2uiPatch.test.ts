import {
  collectInputMetadata,
  sanitizeA2uiValues,
  surfaceValuesReducer,
  type SurfaceValuesState,
} from '../a2ui/A2uiRenderer';
import { applyStatePatch, applyUiPatches } from '../a2ui/patch';
import { defaultA2uiRegistry } from '../a2ui/registry';
import type { A2uiBadgeNode, A2uiDocument, A2uiTextNode } from '../a2ui/types';
import { validateA2uiDocument } from '../a2ui/validate';
import { applyPatchEnvelopeToMessage, shouldReconcileAfterSendError } from '../hooks/useChatMessages';
import {
  ChatMessage,
  editUiSurface,
  getSurfaceSnapshot,
  parseComposerCommand,
  updateSurfaceState,
} from '../services/chatMessageApi';
import { HttpError, RequestCancelledError } from '../services/http';

const SESSION_ID = '11111111-1111-1111-1111-111111111111';
const UI_MSG_ID = '33333333-3333-3333-3333-333333333333';

describe('A2UI two-layer state & UI patching', () => {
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

  const sampleCompactDoc = {
    v: 1,
    st: { lamp: 'on' },
    r: {
      t: 'card',
      id: 'root_card',
      c: [
        { t: 'txt', id: 'title_txt', vr: 't', x: 'Room' },
        { t: 'tag', id: 'lamp_tag', b: 'lamp', m: { on: 'ON', off: 'OFF' }, tn: 's' },
        { t: 'sw', id: 'lamp_sw', l: 'Lamp', val: true, k: 'lamp' },
        { t: 'btn', id: 'save_btn', l: 'Save', act: 'save_cfg', onc: true },
      ],
    },
  };

  it('validates bind/map, stateKey, and optional node ids on compact v:1 documents', () => {
    const doc = validateA2uiDocument(sampleCompactDoc);
    expect(doc).not.toBeNull();
    expect(doc?.state).toEqual({ lamp: 'on' });
    expect(doc?.root.id).toBe('root_card');
    const badge = doc?.root.children?.[1] as A2uiBadgeNode;
    expect(badge.bind).toBe('lamp');
    expect(badge.map).toEqual({ on: 'ON', off: 'OFF' });
  });

  it('applies STATE_PATCH and UI_PATCH independently while preserving untouched layer', () => {
    const doc = validateA2uiDocument(sampleCompactDoc)!;

    // 1. State-only patch flips lamp on -> off without touching document tree
    const stateRes = applyStatePatch(doc.state ?? {}, { set: { lamp: 'off' } });
    expect(stateRes.ok).toBe(true);
    if (stateRes.ok) {
      expect(stateRes.state).toEqual({ lamp: 'off' });
    }

    // 2. UI patch edits targeted node only
    const uiRes = applyUiPatches(
      doc,
      [
        { op: 'updateProps', id: 'title_txt', props: { x: 'Bedroom' } },
        { op: 'insertChild', parentId: 'root_card', index: 1, node: { t: 'txt', id: 'sub_txt', x: '22C' } },
        { op: 'updateProps', id: 'save_btn', props: { dis: true } },
      ],
      defaultA2uiRegistry
    );
    expect(uiRes.ok).toBe(true);
    if (uiRes.ok) {
      const children = uiRes.document.root.children ?? [];
      expect(children).toHaveLength(5);
      expect((children[0] as A2uiTextNode).text).toBe('Bedroom');
      expect((children[1] as A2uiTextNode).text).toBe('22C');
      expect(uiRes.document.state).toEqual({ lamp: 'on' });
    }
  });

  it('rejects S1-S10 invalid patches and prototype pollution safely', () => {
    const doc: A2uiDocument = validateA2uiDocument(sampleCompactDoc)!;

    // Prototype pollution in statePatch & uiPatch
    const evilState = JSON.parse('{"set":{"__proto__":"bad"}}');
    expect(applyStatePatch({ lamp: 'on' }, evilState).ok).toBe(false);

    const evilUi = JSON.parse('[{"op":"updateProps","id":"title_txt","props":{"constructor":"bad"}}]');
    expect(applyUiPatches(doc, evilUi).ok).toBe(false);

    // Missing targetId, remove root, insert into non-container, duplicate id
    expect(applyUiPatches(doc, [{ op: 'updateProps', id: 'missing', props: { x: 'A' } }]).ok).toBe(false);
    expect(applyUiPatches(doc, [{ op: 'removeNode', id: 'root_card' }]).ok).toBe(false);
    expect(
      applyUiPatches(doc, [{ op: 'insertChild', parentId: 'title_txt', node: { t: 'hr' } }]).ok
    ).toBe(false);
    expect(
      applyUiPatches(doc, [
        { op: 'insertChild', parentId: 'root_card', node: { t: 'txt', id: 'title_txt', x: 'Dup' } },
      ]).ok
    ).toBe(false);
  });

  it('routes /ui, /edit, and normal text commands and applies returned patches onto message state', async () => {
    expect(parseComposerCommand('/ui Tạo card')).toEqual({ mode: 'ui', prompt: 'Tạo card' });
    expect(parseComposerCommand('/edit Đổi tiêu đề')).toEqual({ mode: 'edit', prompt: 'Đổi tiêu đề' });
    expect(parseComposerCommand('tắt đèn')).toEqual({ mode: 'text', prompt: 'tắt đèn' });
    expect(() => parseComposerCommand('/edit   ')).toThrow();

    // Verify updateSurfaceState sends NO ui document, only baseRevision + state/prompt
    globalThis.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        surfaceMessageId: UI_MSG_ID,
        fromRevision: 0,
        toRevision: 1,
        statePatch: { set: { lamp: 'off' }, unset: [] },
      }),
    }) as typeof fetch;

    const stateEnv = await updateSurfaceState(
      SESSION_ID,
      UI_MSG_ID,
      { baseRevision: 0, prompt: 'tắt đèn', state: { lamp: 'on' } },
      'st-key-1'
    );
    const sentStateBody = JSON.parse((globalThis.fetch as jest.Mock).mock.calls[0][1].body as string);
    expect(sentStateBody.document).toBeUndefined();
    expect(sentStateBody.uiPayload).toBeUndefined();
    expect(sentStateBody.baseRevision).toBe(0);

    // Verify editUiSurface calls /ui-edits and applies returned patch to message
    globalThis.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        surfaceMessageId: UI_MSG_ID,
        fromRevision: 1,
        toRevision: 2,
        uiPatch: [{ op: 'updateProps', id: 'title_txt', props: { x: 'Living Room' } }],
      }),
    }) as typeof fetch;

    const editEnv = await editUiSurface(
      SESSION_ID,
      UI_MSG_ID,
      { baseRevision: 1, prompt: 'Đổi tên phòng', targetId: 'title_txt' },
      'ed-key-1'
    );
    const sentEditBody = JSON.parse((globalThis.fetch as jest.Mock).mock.calls[0][1].body as string);
    expect(sentEditBody.document).toBeUndefined();
    expect(sentEditBody.targetId).toBe('title_txt');

    const msg0: ChatMessage = {
      id: UI_MSG_ID,
      sessionId: SESSION_ID,
      sender: 'ASSISTANT',
      content: 'Room',
      createdAt: '2026-12-04T09:00:00Z',
      kind: 'UI',
      uiPayload: sampleCompactDoc,
      surfaceRevision: 0,
      surfaceState: { lamp: 'on' },
    };
    const msg1 = applyPatchEnvelopeToMessage(msg0, stateEnv)!;
    expect(msg1.surfaceRevision).toBe(1);
    expect(msg1.surfaceState).toEqual({ lamp: 'off' });

    const msg2 = applyPatchEnvelopeToMessage(msg1, editEnv)!;
    expect(msg2.surfaceRevision).toBe(2);
    expect(msg2.surfaceState).toEqual({ lamp: 'off' });
    const doc2 = msg2.uiPayload as A2uiDocument;
    expect((doc2.root.children?.[0] as A2uiTextNode).text).toBe('Living Room');

    // Snapshot recovery call
    globalThis.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        surfaceMessageId: UI_MSG_ID,
        revision: 2,
        document: sampleCompactDoc,
        state: { lamp: 'off' },
      }),
    }) as typeof fetch;
    const snap = await getSurfaceSnapshot(SESSION_ID, UI_MSG_ID);
    expect(snap.revision).toBe(2);
    expect(snap.state.lamp).toBe('off');
  });

  it('separates input keys from display-only bind keys and drops unset server keys on SYNC_SERVER', () => {
    const flightDoc = validateA2uiDocument({
      v: 1,
      r: {
        t: 'card',
        c: [
          { t: 'inp', id: 'passenger_name', l: 'Passenger' },
          { t: 'sel', id: 'cabin_class', l: 'Cabin', opt: ['Economy', 'Business'], val: 'Economy' },
          { t: 'sw', id: 'express_check_in', l: 'Express', val: false },
          { t: 'tag', b: 'booking_status', l: 'Pending', tn: 'w' },
          { t: 'btn', id: 'submit_booking', l: 'Book', act: 'book' },
        ],
      },
    })!;

    // Root without id can still be patched via "r"/"root" fallback on client
    const patchedNoId = applyUiPatches(flightDoc, [
      { op: 'insertChild', parentId: 'r', index: 1, node: { t: 'inp', id: 'promo_code', l: 'Promo' } },
    ]);
    expect(patchedNoId.ok).toBe(true);
    expect(applyUiPatches(flightDoc, [{ op: 'removeNode', id: 'r' }]).ok).toBe(false);

    const defaults: Record<string, string | boolean | number> = {};
    const inputKeys = new Set<string>();
    collectInputMetadata(flightDoc.root, defaults, inputKeys);
    expect(Array.from(inputKeys).sort()).toEqual(['cabin_class', 'express_check_in', 'passenger_name']);
    expect(inputKeys.has('booking_status')).toBe(false);

    let state: SurfaceValuesState = {
      inputs: { ...defaults, passenger_name: '' },
      bound: { passenger_name: '', cabin_class: 'Economy', express_check_in: false },
      dirtyKeys: new Set<string>(),
    };
    // User types passenger name locally
    state = surfaceValuesReducer(state, { type: 'SET', id: 'passenger_name', value: 'Nguyen Van A' });
    // Prototype pollution key is ignored
    state = surfaceValuesReducer(state, { type: 'SET', id: '__proto__', value: 'evil' });
    expect(Object.prototype.hasOwnProperty.call(state.inputs, '__proto__')).toBe(false);

    // Server State update changes cabin_class, express_check_in, and booking_status while passenger_name stays "" on server
    state = surfaceValuesReducer(state, {
      type: 'SYNC_SERVER',
      serverState: sanitizeA2uiValues(
        JSON.parse(
          '{"passenger_name":"","cabin_class":"Business","express_check_in":true,"booking_status":"Confirmed","__proto__":"evil"}'
        )
      ),
      inputKeys,
      defaults,
    });
    expect(state.inputs).toEqual({
      passenger_name: 'Nguyen Van A',
      cabin_class: 'Business',
      express_check_in: true,
    });
    expect(state.inputs.booking_status).toBeUndefined();
    expect(state.bound).toEqual({
      passenger_name: '',
      cabin_class: 'Business',
      express_check_in: true,
      booking_status: 'Confirmed',
    });

    // Server unsets booking_status in next revision -> removed cleanly from bound
    state = surfaceValuesReducer(state, {
      type: 'SYNC_SERVER',
      serverState: { cabin_class: 'Economy', express_check_in: false },
      inputKeys,
      defaults,
    });
    expect(state.bound.booking_status).toBeUndefined();
  });

  it('reconciles message list only on post-TX1 or unknown errors', () => {
    expect(shouldReconcileAfterSendError('edit', new HttpError(502, 'LLM invalid'))).toBe(true);
    expect(shouldReconcileAfterSendError('ui', new HttpError(504, 'Timeout'))).toBe(true);
    expect(shouldReconcileAfterSendError('state', new HttpError(409, 'Conflict', 'SURFACE_REVISION_CONFLICT'))).toBe(true);
    expect(shouldReconcileAfterSendError('edit', new Error('Network error'))).toBe(true);

    expect(shouldReconcileAfterSendError('edit', new HttpError(400, 'Bad request'))).toBe(false);
    expect(shouldReconcileAfterSendError('edit', new HttpError(409, 'Closed', 'SESSION_CLOSED'))).toBe(false);
    expect(shouldReconcileAfterSendError('ui', new RequestCancelledError())).toBe(false);
    expect(shouldReconcileAfterSendError('text', new HttpError(502, 'Err'))).toBe(false);
  });
});
