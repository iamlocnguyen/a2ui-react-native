import type { A2uiPatchEnvelope, A2uiValues } from '../a2ui/types';
import { requestJson } from './http';

export type ChatMessageSender = 'USER' | 'ASSISTANT';
export type ChatMessageKind = 'TEXT' | 'UI' | 'ACTION';

export interface ChatMessage {
  id: string;
  sessionId: string;
  sender: ChatMessageSender;
  content: string;
  createdAt: string;
  kind?: ChatMessageKind;
  sourceMessageId?: string | null;
  uiPayload?: unknown;
  surfaceRevision?: number | null;
  surfaceState?: A2uiValues | null;
  patch?: A2uiPatchEnvelope | null;
}

export interface UiSurfaceSnapshot {
  surfaceMessageId: string;
  revision: number;
  document: unknown;
  state: A2uiValues;
}

export interface GenerateUiResponse {
  userMessage: ChatMessage;
  assistantMessage: ChatMessage;
}

export interface LlmProviderInfo {
  id: string;
  label: string;
  providerType: 'OPENAI_COMPATIBLE' | 'ANTHROPIC';
  model: string;
  configured: boolean;
  primary: boolean;
}

export interface ChatMessageRequestOptions {
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export const MAX_MESSAGE_LENGTH = 2000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isChatMessage(value: unknown): value is ChatMessage {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  const validSender = obj.sender === 'USER' || obj.sender === 'ASSISTANT';
  const validKind =
    obj.kind === undefined ||
    obj.kind === 'TEXT' ||
    obj.kind === 'UI' ||
    obj.kind === 'ACTION';

  return (
    typeof obj.id === 'string' &&
    UUID_RE.test(obj.id) &&
    typeof obj.sessionId === 'string' &&
    UUID_RE.test(obj.sessionId) &&
    validSender &&
    validKind &&
    typeof obj.content === 'string' &&
    obj.content.length > 0 &&
    typeof obj.createdAt === 'string'
  );
}

export function validateMessageContent(rawContent: string): string {
  if (typeof rawContent !== 'string') {
    throw new Error('Message content must be a string.');
  }
  const trimmed = rawContent.trim();
  if (trimmed.length === 0) {
    throw new Error('Message content must not be blank.');
  }
  if (trimmed.includes('\u0000')) {
    throw new Error('Message content must not contain null characters.');
  }
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    throw new Error(`Message content must be at most ${MAX_MESSAGE_LENGTH} characters.`);
  }
  return trimmed;
}

export function parseUiCommand(rawContent: string): { isUiCommand: boolean; prompt: string } {
  const trimmed = validateMessageContent(rawContent);
  if (/^\/ui(?:\s|$)/i.test(trimmed)) {
    const prompt = trimmed.slice(3).trim();
    if (prompt.length === 0) {
      throw new Error('Vui lòng nhập mô tả giao diện sau lệnh /ui.');
    }
    return { isUiCommand: true, prompt };
  }
  return { isUiCommand: false, prompt: trimmed };
}

export type ComposerMode = 'ui' | 'edit' | 'text';

export function parseComposerCommand(rawContent: string): { mode: ComposerMode; prompt: string } {
  const trimmed = validateMessageContent(rawContent);
  if (/^\/ui(?:\s|$)/i.test(trimmed)) {
    const prompt = trimmed.slice(3).trim();
    if (prompt.length === 0) {
      throw new Error('Vui lòng nhập mô tả giao diện sau lệnh /ui.');
    }
    return { mode: 'ui', prompt };
  }
  if (/^\/edit(?:\s|$)/i.test(trimmed)) {
    const prompt = trimmed.slice(5).trim();
    if (prompt.length === 0) {
      throw new Error('Vui lòng nhập mô tả chỉnh sửa sau lệnh /edit.');
    }
    return { mode: 'edit', prompt };
  }
  return { mode: 'text', prompt: trimmed };
}

export async function sendChatMessage(
  sessionId: string,
  content: string,
  options: ChatMessageRequestOptions = {}
): Promise<ChatMessage> {
  if (!UUID_RE.test(sessionId)) {
    throw new Error('Invalid session ID: expected UUID.');
  }

  const trimmed = validateMessageContent(content);
  const { data } = await requestJson(`/api/chat-sessions/${sessionId}/messages`, {
    method: 'POST',
    body: JSON.stringify({ content: trimmed }),
    baseUrl: options.baseUrl,
    timeoutMs: options.timeoutMs ?? 8000,
    signal: options.signal,
  });

  if (!isChatMessage(data)) {
    throw new Error('Backend returned an invalid chat message payload.');
  }
  return data;
}

export async function listLlmProviders(
  options: ChatMessageRequestOptions = {}
): Promise<LlmProviderInfo[]> {
  const { data } = await requestJson('/api/a2ui/llms', {
    method: 'GET',
    baseUrl: options.baseUrl,
    timeoutMs: options.timeoutMs ?? 5000,
    signal: options.signal,
  });
  if (!Array.isArray(data)) {
    return [];
  }
  return data.filter(
    (item): item is LlmProviderInfo =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as Record<string, unknown>).id === 'string' &&
      typeof (item as Record<string, unknown>).model === 'string' &&
      (item as Record<string, unknown>).configured === true
  );
}

export async function generateUiMessage(
  sessionId: string,
  prompt: string,
  idempotencyKey: string,
  options: ChatMessageRequestOptions & { llmId?: string } = {}
): Promise<GenerateUiResponse> {
  if (!UUID_RE.test(sessionId)) {
    throw new Error('Invalid session ID: expected UUID.');
  }
  const trimmed = validateMessageContent(prompt);
  const { data } = await requestJson(`/api/chat-sessions/${sessionId}/ui-generations`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({
      prompt: trimmed,
      ...(options.llmId ? { llmId: options.llmId } : {}),
    }),
    baseUrl: options.baseUrl,
    timeoutMs: options.timeoutMs ?? 60000,
    signal: options.signal,
  });

  if (
    typeof data !== 'object' ||
    data === null ||
    !isChatMessage((data as Record<string, unknown>).userMessage) ||
    !isChatMessage((data as Record<string, unknown>).assistantMessage)
  ) {
    throw new Error('Backend returned an invalid UI generation payload.');
  }
  return data as GenerateUiResponse;
}

export async function executeSqlQuery(
  sessionId: string,
  sql: string,
  idempotencyKey: string,
  options: ChatMessageRequestOptions & { title?: string } = {}
): Promise<GenerateUiResponse> {
  if (!UUID_RE.test(sessionId)) {
    throw new Error('Invalid session ID: expected UUID.');
  }
  const trimmedSql = validateMessageContent(sql);
  const { data } = await requestJson(`/api/chat-sessions/${sessionId}/sql-queries`, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({
      sql: trimmedSql,
      ...(options.title ? { title: options.title } : {}),
    }),
    baseUrl: options.baseUrl,
    timeoutMs: options.timeoutMs ?? 15000,
    signal: options.signal,
  });

  if (
    typeof data !== 'object' ||
    data === null ||
    !isChatMessage((data as Record<string, unknown>).userMessage) ||
    !isChatMessage((data as Record<string, unknown>).assistantMessage)
  ) {
    throw new Error('Backend returned an invalid SQL query response.');
  }
  return data as GenerateUiResponse;
}

export async function submitUiAction(
  sessionId: string,
  messageId: string,
  buttonId: string,
  values: A2uiValues,
  idempotencyKey: string,
  options: ChatMessageRequestOptions & { baseRevision?: number } = {}
): Promise<ChatMessage> {
  if (!UUID_RE.test(sessionId) || !UUID_RE.test(messageId)) {
    throw new Error('Invalid session or message ID: expected UUID.');
  }
  const { data } = await requestJson(
    `/api/chat-sessions/${sessionId}/messages/${messageId}/actions`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({
        buttonId,
        values,
        ...(options.baseRevision !== undefined ? { baseRevision: options.baseRevision } : {}),
      }),
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs ?? 8000,
      signal: options.signal,
    }
  );

  if (!isChatMessage(data)) {
    throw new Error('Backend returned an invalid action message payload.');
  }
  return data;
}

function isPatchEnvelope(value: unknown): value is A2uiPatchEnvelope {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.surfaceMessageId === 'string' &&
    UUID_RE.test(obj.surfaceMessageId) &&
    typeof obj.fromRevision === 'number' &&
    typeof obj.toRevision === 'number'
  );
}

export async function editUiSurface(
  sessionId: string,
  messageId: string,
  payload: {
    prompt: string;
    baseRevision: number;
    targetId?: string;
    state?: A2uiValues;
  },
  idempotencyKey: string,
  options: ChatMessageRequestOptions = {}
): Promise<A2uiPatchEnvelope> {
  if (!UUID_RE.test(sessionId) || !UUID_RE.test(messageId)) {
    throw new Error('Invalid session or message ID: expected UUID.');
  }
  const prompt = validateMessageContent(payload.prompt);
  const { data } = await requestJson(
    `/api/chat-sessions/${sessionId}/messages/${messageId}/ui-edits`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({
        prompt,
        baseRevision: payload.baseRevision,
        ...(payload.targetId ? { targetId: payload.targetId } : {}),
        ...(payload.state ? { state: payload.state } : {}),
      }),
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs ?? 60000,
      signal: options.signal,
    }
  );
  if (!isPatchEnvelope(data)) {
    throw new Error('Backend returned an invalid UI patch envelope.');
  }
  return data;
}

export async function updateSurfaceState(
  sessionId: string,
  messageId: string,
  payload: {
    baseRevision: number;
    prompt?: string;
    statePatch?: Record<string, unknown>;
    state?: A2uiValues;
  },
  idempotencyKey: string,
  options: ChatMessageRequestOptions = {}
): Promise<A2uiPatchEnvelope> {
  if (!UUID_RE.test(sessionId) || !UUID_RE.test(messageId)) {
    throw new Error('Invalid session or message ID: expected UUID.');
  }
  const { data } = await requestJson(
    `/api/chat-sessions/${sessionId}/messages/${messageId}/state-updates`,
    {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({
        baseRevision: payload.baseRevision,
        ...(payload.prompt ? { prompt: validateMessageContent(payload.prompt) } : {}),
        ...(payload.statePatch ? { statePatch: payload.statePatch } : {}),
        ...(payload.state ? { state: payload.state } : {}),
      }),
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs ?? 60000,
      signal: options.signal,
    }
  );
  if (!isPatchEnvelope(data)) {
    throw new Error('Backend returned an invalid state patch envelope.');
  }
  return data;
}

export async function getSurfaceSnapshot(
  sessionId: string,
  messageId: string,
  options: ChatMessageRequestOptions = {}
): Promise<UiSurfaceSnapshot> {
  if (!UUID_RE.test(sessionId) || !UUID_RE.test(messageId)) {
    throw new Error('Invalid session or message ID: expected UUID.');
  }
  const { data } = await requestJson(
    `/api/chat-sessions/${sessionId}/messages/${messageId}/surface`,
    {
      method: 'GET',
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs ?? 8000,
      signal: options.signal,
    }
  );
  if (
    typeof data !== 'object' ||
    data === null ||
    typeof (data as Record<string, unknown>).surfaceMessageId !== 'string' ||
    typeof (data as Record<string, unknown>).revision !== 'number'
  ) {
    throw new Error('Backend returned an invalid surface snapshot.');
  }
  return data as UiSurfaceSnapshot;
}

export async function listChatMessages(
  sessionId: string,
  options: ChatMessageRequestOptions = {}
): Promise<ChatMessage[]> {
  if (!UUID_RE.test(sessionId)) {
    throw new Error('Invalid session ID: expected UUID.');
  }

  const { data } = await requestJson(`/api/chat-sessions/${sessionId}/messages`, {
    method: 'GET',
    baseUrl: options.baseUrl,
    timeoutMs: options.timeoutMs ?? 8000,
    signal: options.signal,
  });

  if (!Array.isArray(data) || !data.every(isChatMessage)) {
    throw new Error('Backend returned an invalid chat message list payload.');
  }
  return data;
}
