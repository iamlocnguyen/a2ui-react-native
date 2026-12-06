import { requestJson } from './http';

export type ChatSessionStatus = 'OPEN' | 'CLOSED';

export interface ChatSession {
  id: string;
  title: string;
  status: ChatSessionStatus;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  dbKey?: string;
}

export interface UserDatabaseInfo {
  key: string;
  label: string;
  description: string;
  tableName: string;
  available: boolean;
}

export interface OpenChatSessionOptions {
  title?: string;
  dbKey?: string;
  idempotencyKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ListChatSessionsOptions {
  page?: number;
  size?: number;
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface CloseChatSessionOptions {
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DB_KEY_RE = /^[a-z][a-z0-9_]{1,31}$/;

export function isUserDatabaseInfo(value: unknown): value is UserDatabaseInfo {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.key === 'string' &&
    DB_KEY_RE.test(obj.key) &&
    typeof obj.label === 'string' &&
    obj.label.length > 0 &&
    typeof obj.description === 'string' &&
    typeof obj.tableName === 'string' &&
    typeof obj.available === 'boolean'
  );
}

export function isChatSession(value: unknown): value is ChatSession {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    UUID_RE.test(obj.id) &&
    typeof obj.title === 'string' &&
    obj.title.length > 0 &&
    (obj.status === 'OPEN' || obj.status === 'CLOSED') &&
    typeof obj.createdAt === 'string' &&
    typeof obj.updatedAt === 'string' &&
    (obj.closedAt === null || obj.closedAt === undefined || typeof obj.closedAt === 'string')
  );
}

export async function openChatSession(
  options: OpenChatSessionOptions = {}
): Promise<ChatSession> {
  const headers: Record<string, string> = {};
  if (options.idempotencyKey !== undefined) {
    if (!UUID_RE.test(options.idempotencyKey)) {
      throw new Error('Invalid Idempotency-Key: expected UUID.');
    }
    headers['Idempotency-Key'] = options.idempotencyKey;
  }

  const trimmedTitle = options.title !== undefined ? options.title.trim() : undefined;
  if (options.title !== undefined && trimmedTitle === '') {
    throw new Error('Session title must not be blank.');
  }
  if (trimmedTitle !== undefined && trimmedTitle.length > 120) {
    throw new Error('Session title must be at most 120 characters.');
  }

  const payload: Record<string, string> = {};
  if (trimmedTitle !== undefined) {
    payload.title = trimmedTitle;
  }
  if (options.dbKey !== undefined) {
    const trimmedDbKey = options.dbKey.trim();
    if (!DB_KEY_RE.test(trimmedDbKey)) {
      throw new Error('Invalid dbKey: expected 2-32 lowercase alphanumeric/underscore chars.');
    }
    payload.dbKey = trimmedDbKey;
  }
  const { data } = await requestJson('/api/chat-sessions', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    baseUrl: options.baseUrl,
    timeoutMs: options.timeoutMs ?? 8000,
    signal: options.signal,
  });

  if (!isChatSession(data)) {
    throw new Error('Backend returned an invalid chat session payload.');
  }
  return {
    ...data,
    closedAt: data.closedAt ?? null,
    ...(typeof data.dbKey === 'string' ? { dbKey: data.dbKey } : {}),
  };
}

export async function listChatSessions(
  options: ListChatSessionsOptions = {}
): Promise<ChatSession[]> {
  const page = options.page ?? 0;
  const size = options.size ?? 20;
  if (!Number.isInteger(page) || page < 0) {
    throw new Error('Invalid page: must be a non-negative integer.');
  }
  if (!Number.isInteger(size) || size < 1 || size > 50) {
    throw new Error('Invalid size: must be an integer between 1 and 50.');
  }

  const { data } = await requestJson(`/api/chat-sessions?page=${page}&size=${size}`, {
    method: 'GET',
    baseUrl: options.baseUrl,
    timeoutMs: options.timeoutMs ?? 8000,
    signal: options.signal,
  });

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new Error('Backend returned an invalid chat session list payload.');
  }
  const content = (data as Record<string, unknown>).content;
  if (!Array.isArray(content) || !content.every(isChatSession)) {
    throw new Error('Backend returned an invalid chat session list payload.');
  }

  return content.map((item) => ({
    ...item,
    closedAt: item.closedAt ?? null,
  }));
}

export async function closeChatSession(
  id: string,
  options: CloseChatSessionOptions = {}
): Promise<ChatSession> {
  if (!UUID_RE.test(id)) {
    throw new Error('Invalid session ID: expected UUID.');
  }

  const { data } = await requestJson(`/api/chat-sessions/${id}/close`, {
    method: 'PATCH',
    baseUrl: options.baseUrl,
    timeoutMs: options.timeoutMs ?? 8000,
    signal: options.signal,
  });

  if (!isChatSession(data)) {
    throw new Error('Backend returned an invalid chat session payload.');
  }
  return {
    ...data,
    closedAt: data.closedAt ?? null,
    ...(typeof data.dbKey === 'string' ? { dbKey: data.dbKey } : {}),
  };
}

export async function listDatabases(
  options: { baseUrl?: string; timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<UserDatabaseInfo[]> {
  const { data } = await requestJson('/api/a2ui/databases', {
    method: 'GET',
    baseUrl: options.baseUrl,
    timeoutMs: options.timeoutMs ?? 6000,
    signal: options.signal,
  });

  if (!Array.isArray(data)) {
    throw new Error('Backend returned an invalid databases list.');
  }
  return data.filter(isUserDatabaseInfo);
}
