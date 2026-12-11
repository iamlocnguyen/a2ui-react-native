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
  version: number;
  ui: Record<string, unknown>;
  reactTree: ReactTree;
  updatedAt: string;
}

export interface StateResponse {
  messageId: string;
  version: number;
  state: Record<string, unknown>;
  updatedAt: string;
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
 * Checks whether an error indicates an optimistic-locking conflict (`409 VERSION_CONFLICT`).
 *
 * @param err - Caught error value from an API call.
 * @returns `true` if the server rejected the update due to a stale version.
 */
export function isVersionConflictError(err: unknown): boolean {
  return err instanceof ApiError && (err.code === 'VERSION_CONFLICT' || err.status === 409);
}

const REQUEST_TIMEOUT_MS = 10_000;
const SEND_MESSAGE_TIMEOUT_MS = 45_000;
const MAX_CONTENT_LENGTH = 2000;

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
      throw new ApiError(message, response.status, code, fieldErrors);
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

export function sendMessage(sessionId: string, content: string): Promise<SendMessageResponse> {
  if (content.includes('\u0000')) {
    return Promise.reject(new ApiError('Nội dung tin nhắn chứa ký tự không hợp lệ.', 400));
  }
  const trimmed = content.trim();
  if (trimmed.length === 0) {
    return Promise.reject(new ApiError('Nội dung tin nhắn không được để trống.', 400));
  }
  if (trimmed.length > MAX_CONTENT_LENGTH) {
    return Promise.reject(new ApiError(`Nội dung tin nhắn tối đa ${MAX_CONTENT_LENGTH} ký tự.`, 400));
  }
  return requestJson<SendMessageResponse>(
    `/api/chat-sessions/${encodeURIComponent(sessionId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ content: trimmed }),
    },
    SEND_MESSAGE_TIMEOUT_MS
  );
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
 * Replaces the full `chat_state` object for an AI message UI using optimistic locking (`baseVersion`).
 *
 * @param sessionId - Owning chat session UUID.
 * @param messageId - AI message UUID carrying the state.
 * @param baseVersion - Expected server version to guard against lost updates.
 * @param state - Full replacement state JSON object.
 * @returns Updated state payload with incremented version.
 */
export function replaceState(
  sessionId: string,
  messageId: string,
  baseVersion: number,
  state: Record<string, unknown>
): Promise<StateResponse> {
  return requestJson<StateResponse>(
    `/api/chat-sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/state`,
    {
      method: 'PUT',
      body: JSON.stringify({ baseVersion, state }),
    }
  );
}
