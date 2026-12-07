import { getApiBaseUrl } from '../config/api';

export type MessageRole = 'user' | 'ai';

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: MessageRole;
  content: string;
  createdAt: string;
}

export interface SendMessageResponse {
  userMessage: ChatMessage;
  aiMessage: ChatMessage;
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
