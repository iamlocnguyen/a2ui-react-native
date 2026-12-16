import { fetch as expoFetch } from 'expo/fetch';
import { getApiBaseUrl } from '../config/api';

export type MessageRole = 'USER' | 'AI';

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
}

export type ReactUiNodeType =
  | 'column'
  | 'row'
  | 'card'
  | 'text'
  | 'textInput'
  | 'button'
  | 'switch'
  | 'select'
  | 'list'
  | 'image';

export type ReactUiComponentName =
  | 'View'
  | 'Text'
  | 'TextInput'
  | 'Pressable'
  | 'Switch'
  | 'Select'
  | 'Image';

export interface ReactUiSelectOption {
  label: string;
  value: string;
}

export interface ReactUiAction {
  name: string;
  payload?: unknown;
}

export interface ReactUiNode {
  id: string;
  type: ReactUiNodeType;
  component: ReactUiComponentName;
  props: Record<string, unknown>;
  bind?: string;
  action?: ReactUiAction;
  children: ReactUiNode[];
}

export interface ReactTree {
  schemaVersion: number;
  root: ReactUiNode;
}

export interface UiResponse {
  messageId: string;
  ui: Record<string, unknown>;
  reactTree: ReactTree;
  updatedAt: string;
}

export interface StateResponse {
  messageId: string;
  state: Record<string, unknown>;
  updatedAt: string;
}

export type ReactUiPatchOpKind = 'add' | 'upd' | 'del' | 'mov';

export interface ReactUiPatchOp {
  op: ReactUiPatchOpKind;
  parentId?: string | null;
  index?: number | null;
  targetId?: string | null;
  node?: ReactUiNode | null;
  props?: Record<string, unknown> | null;
  bind?: string | null;
  clearBind?: boolean;
  action?: ReactUiAction | null;
  clearAction?: boolean;
}

export interface UiPatchPayload {
  baseMessageId: string;
  messageId: string;
  ops: ReactUiPatchOp[];
}

export interface StatePatchPayload {
  messageId: string;
  patch: Record<string, unknown>;
}

export interface SavedUiResponse {
  id: string;
  sourceMessageId: string;
  prompt: string;
  normalizedPrompt: string;
  prompts: string[];
  hasLiveQuery: boolean;
  updatedAt: string;
}

export interface UiActionPayload {
  messageId: string;
  sourceComponentId: string;
  name: string;
  state: Record<string, unknown>;
  payload?: unknown;
}

export type StreamStatusPhase = 'building_ui' | 'repairing_ui' | 'ui_skipped';

export type ChatStreamEvent =
  | { event: 'userMessage'; data: ChatMessage }
  | { event: 'delta'; data: { text: string } }
  | { event: 'status'; data: { phase: StreamStatusPhase; message?: string } }
  | { event: 'createSurface'; data: { surfaceId: string; catalogId: string } }
  | { event: 'updateComponents'; data: { surfaceId: string; ui: UiResponse } }
  | { event: 'patchComponents'; data: { surfaceId: string; patch: UiPatchPayload } }
  | { event: 'updateDataModel'; data: { surfaceId: string; state: StateResponse } }
  | { event: 'patchDataModel'; data: { surfaceId: string; patch: StatePatchPayload } }
  | { event: 'done'; data: SendMessageResponse }
  | {
      event: 'error';
      data: { code?: string; message?: string; status?: number; fieldErrors?: ApiFieldError[] };
    };

export interface A2uiCatalogComponent {
  type: ReactUiNodeType;
  yamlTag: string;
  reactNativeComponent: ReactUiComponentName;
  container: boolean;
  supportsBind: boolean;
  supportsAction: boolean;
  allowedProps: string[];
}

export interface A2uiCatalogResponse {
  specVersion: string;
  schemaVersion: number;
  yamlAbbreviations: Record<string, string>;
  sseEvents: { event: string; phase: string; description: string }[];
  components: A2uiCatalogComponent[];
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: MessageRole;
  content: string;
  createdAt: string;
  hasUi?: boolean;
}

export interface SendMessageResponse {
  userMessage: ChatMessage;
  aiMessage: ChatMessage;
  ui?: UiResponse | null;
  state?: StateResponse | null;
  uiPatch?: UiPatchPayload | null;
  statePatch?: StatePatchPayload | null;
}

export interface ApiFieldError {
  field: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly fieldErrors?: ApiFieldError[];

  constructor(message: string, status: number, code?: string, fieldErrors?: ApiFieldError[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export function isLlmPostSaveError(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    typeof err.code === 'string' &&
    err.code.startsWith('LLM_') &&
    err.code !== 'LLM_NOT_CONFIGURED'
  );
}

export function isSessionNotFoundError(err: unknown): boolean {
  return err instanceof ApiError && err.code === 'SESSION_NOT_FOUND';
}

/**
 * Checks whether an error indicates the tapped UI is no longer the latest active UI (`409 STALE_UI`).
 *
 * @param err - Caught error value from an API call.
 * @returns `true` if the server rejected the action because a newer UI exists.
 */
export function isStaleUiError(err: unknown): boolean {
  return err instanceof ApiError && err.code === 'STALE_UI';
}

const REQUEST_TIMEOUT_MS = 10_000;
const SEND_MESSAGE_TIMEOUT_MS = 60_000;
const STREAM_IDLE_TIMEOUT_MS = 180_000;
const MAX_CONTENT_LENGTH = 2000;

async function parseErrorResponse(response: Response): Promise<ApiError> {
  let message = `Lỗi máy chủ (${response.status})`;
  let code: string | undefined;
  let fieldErrors: ApiFieldError[] | undefined;
  try {
    const body = (await response.json()) as {
      code?: string;
      message?: string;
      error?: string;
      fieldErrors?: ApiFieldError[];
    };
    if (typeof body.code === 'string' && body.code.trim().length > 0) {
      code = body.code;
    }
    if (Array.isArray(body.fieldErrors) && body.fieldErrors.length > 0) {
      fieldErrors = body.fieldErrors;
    }
    if (typeof body.message === 'string' && body.message.trim().length > 0) {
      message = body.message;
    } else if (
      fieldErrors &&
      typeof fieldErrors[0]?.message === 'string' &&
      fieldErrors[0].message.trim().length > 0
    ) {
      message = fieldErrors[0].message;
    } else if (typeof body.error === 'string' && body.error.trim().length > 0) {
      message = body.error;
    }
  } catch {
    // Ignore non-JSON error bodies
  }
  return new ApiError(message, response.status, code, fieldErrors);
}

async function requestJson<T>(
  path: string,
  init?: RequestInit,
  timeoutMs: number = REQUEST_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${getApiBaseUrl()}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError('Yêu cầu quá thời gian chờ. Vui lòng thử lại.', 0);
    }
    throw new ApiError('Không thể kết nối tới máy chủ.', 0);
  } finally {
    clearTimeout(timer);
  }
}

export function listSessions(): Promise<ChatSession[]> {
  return requestJson<ChatSession[]>('/api/chat-sessions');
}

export function createSession(title?: string): Promise<ChatSession> {
  const trimmed = title?.trim();
  return requestJson<ChatSession>('/api/chat-sessions', {
    method: 'POST',
    body: JSON.stringify(trimmed ? { title: trimmed } : {}),
  });
}

export function deleteSession(sessionId: string): Promise<void> {
  return requestJson<void>(`/api/chat-sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}

export function listMessages(sessionId: string): Promise<ChatMessage[]> {
  return requestJson<ChatMessage[]>(`/api/chat-sessions/${encodeURIComponent(sessionId)}/messages`);
}

function validateAndBuildMessageBody(
  content: string,
  action?: UiActionPayload
): { content?: string; action?: UiActionPayload } {
  if (content.includes('\u0000')) {
    throw new ApiError('Nội dung tin nhắn chứa ký tự không hợp lệ.', 400);
  }
  const trimmed = content.trim();
  if (!action && trimmed.length === 0) {
    throw new ApiError('Nội dung tin nhắn không được để trống.', 400);
  }
  if (trimmed.length > MAX_CONTENT_LENGTH) {
    throw new ApiError(`Nội dung tin nhắn tối đa ${MAX_CONTENT_LENGTH} ký tự.`, 400);
  }
  return {
    ...(trimmed.length > 0 ? { content: trimmed } : {}),
    ...(action ? { action } : {}),
  };
}

export function sendMessage(
  sessionId: string,
  content: string,
  action?: UiActionPayload
): Promise<SendMessageResponse> {
  let body: { content?: string; action?: UiActionPayload };
  try {
    body = validateAndBuildMessageBody(content, action);
  } catch (err) {
    return Promise.reject(err);
  }
  return requestJson<SendMessageResponse>(
    `/api/chat-sessions/${encodeURIComponent(sessionId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
    SEND_MESSAGE_TIMEOUT_MS
  );
}

/**
 * Opens an SSE stream via `POST /api/chat-sessions/{sessionId}/messages/stream` using `expo/fetch`
 * (`ReadableStream`) and delivers parsed A2UI/text events incrementally.
 *
 * Pre-stream HTTP errors (`400`/`404`/`409`/`503`) reject with {@link ApiError}. Once streaming
 * begins, mid-stream backend errors arrive as `error` events; if the socket drops before a `done`
 * or `error` event arrives, rejects with `ApiError(..., 0, 'STREAM_INTERRUPTED')` so callers
 * resync history instead of re-POSTing.
 *
 * @param sessionId - Owning chat session UUID.
 * @param content - Trimmed message text (optional when `action` is supplied).
 * @param action - Optional UI action metadata and latest client state.
 * @param onEvent - Callback invoked for each parsed SSE frame.
 * @param externalSignal - Optional `AbortSignal` to cancel the stream on session switch/unmount.
 */
export async function streamMessage(
  sessionId: string,
  content: string,
  action: UiActionPayload | undefined,
  onEvent: (event: ChatStreamEvent) => void,
  externalSignal?: AbortSignal
): Promise<void> {
  const body = validateAndBuildMessageBody(content, action);
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), STREAM_IDLE_TIMEOUT_MS);

  try {
    const response = await expoFetch(
      `${getApiBaseUrl()}/api/chat-sessions/${encodeURIComponent(sessionId)}/messages/stream`,
      {
        method: 'POST',
        headers: {
          Accept: 'text/event-stream, application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      }
    );

    if (!response.ok) {
      throw await parseErrorResponse(response as unknown as Response);
    }
    if (!response.body) {
      throw new ApiError('Trình duyệt hoặc thiết bị chưa hỗ trợ streaming.', 0, 'STREAM_UNSUPPORTED');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let terminalSeen = false;

    const dispatchBlock = (rawBlock: string) => {
      const lines = rawBlock.split('\n');
      let eventName = '';
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          const val = line.slice(5);
          dataLines.push(val.startsWith(' ') ? val.slice(1) : val);
        }
      }
      if (!eventName || dataLines.length === 0) return;
      const parsed = JSON.parse(dataLines.join('\n')) as unknown;
      if (eventName === 'done' || eventName === 'error') {
        terminalSeen = true;
      }
      onEvent({ event: eventName, data: parsed } as ChatStreamEvent);
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
      let boundaryIndex: number;
      while ((boundaryIndex = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, boundaryIndex);
        buffer = buffer.slice(boundaryIndex + 2);
        if (block.trim().length > 0) {
          dispatchBlock(block);
        }
      }
    }

    // Flush any trailing block if the server closed without a final blank line.
    const remaining = (buffer + decoder.decode()).replace(/\r\n/g, '\n').trim();
    if (remaining.length > 0) {
      dispatchBlock(remaining);
    }

    if (!terminalSeen) {
      throw new ApiError('Kết nối stream bị gián đoạn trước khi hoàn tất.', 0, 'STREAM_INTERRUPTED');
    }
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError('Kết nối stream đã bị huỷ.', 0, 'STREAM_ABORTED');
    }
    throw new ApiError('Không thể kết nối tới máy chủ.', 0, 'STREAM_INTERRUPTED');
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Fetches the public A2UI component catalog and SSE event schema from `GET /api/a2ui/catalog`.
 *
 * @returns Supported component specifications and YAML abbreviations.
 */
export function getCatalog(): Promise<A2uiCatalogResponse> {
  return requestJson<A2uiCatalogResponse>('/api/a2ui/catalog');
}

/**
 * Fetches the `chat_ui` payload (including `reactTree`) attached to a specific AI message.
 *
 * @param sessionId - Owning chat session UUID.
 * @param messageId - AI message UUID carrying the UI.
 * @returns Persisted UI contract and React Native element tree.
 */
export function getUi(sessionId: string, messageId: string): Promise<UiResponse> {
  return requestJson<UiResponse>(
    `/api/chat-sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/ui`
  );
}

/**
 * Fetches the `chat_state` JSON object and version paired with a specific AI message UI.
 *
 * @param sessionId - Owning chat session UUID.
 * @param messageId - AI message UUID carrying the state.
 * @returns Current state object and optimistic-lock version.
 */
export function getState(sessionId: string, messageId: string): Promise<StateResponse> {
  return requestJson<StateResponse>(
    `/api/chat-sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/state`
  );
}

/**
 * Replaces the full `chat_state` object for an AI message UI using Last-Write-Wins semantics.
 *
 * @param sessionId - Owning chat session UUID.
 * @param messageId - AI message UUID carrying the state.
 * @param state - Full replacement state JSON object.
 * @returns Updated state payload.
 */
export function replaceState(
  sessionId: string,
  messageId: string,
  state: Record<string, unknown>
): Promise<StateResponse> {
  return requestJson<StateResponse>(
    `/api/chat-sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/state`,
    {
      method: 'PUT',
      body: JSON.stringify({ state }),
    }
  );
}

/**
 * Saves the variable-bound UI template attached to an AI message so future identical prompts
 * replay the layout with live database variables.
 *
 * @param sessionId - Owning chat session UUID.
 * @param messageId - AI message UUID carrying the UI.
 * @returns Saved UI template metadata.
 */
export function saveUiTemplate(
  sessionId: string,
  messageId: string
): Promise<SavedUiResponse> {
  return requestJson<SavedUiResponse>(
    `/api/chat-sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/save-ui`,
    {
      method: 'POST',
    }
  );
}
