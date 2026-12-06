import type { A2uiValues } from '../a2ui/types';
import { HttpError, requestJson } from './http';

export interface UiTemplateSummary {
  id: string;
  dbKey: string;
  name: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UiTemplateView {
  id: string;
  dbKey: string;
  name: string;
  pinned: boolean;
  uiPayload: unknown;
  state: A2uiValues;
  queryErrors: string[];
  updatedAt: string;
}

export interface TemplateActionResult {
  templateId: string;
  summary: string;
  uiPayload: unknown;
  state: A2uiValues;
  queryErrors: string[];
}

export interface SaveUiTemplateInput {
  name?: string;
  messageId?: string;
  pin?: boolean;
}

function buildDbQuery(dbKey?: string): string {
  if (!dbKey || !dbKey.trim()) {
    return '';
  }
  return `?dbKey=${encodeURIComponent(dbKey.trim())}`;
}

export async function saveUiTemplate(
  sessionId: string,
  input: SaveUiTemplateInput,
  idempotencyKey?: string
): Promise<UiTemplateSummary> {
  const headers: Record<string, string> = {};
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }
  const { data } = await requestJson(
    `/api/chat-sessions/${encodeURIComponent(sessionId)}/templates`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ...(input.name ? { name: input.name } : {}),
        ...(input.messageId ? { messageId: input.messageId } : {}),
        pin: input.pin ?? true,
      }),
      timeoutMs: 15_000,
    }
  );
  return data as UiTemplateSummary;
}

export async function listUiTemplates(
  dbKey?: string,
  signal?: AbortSignal
): Promise<UiTemplateSummary[]> {
  const { data } = await requestJson(
    `/api/a2ui/templates${buildDbQuery(dbKey)}`,
    {
      method: 'GET',
      signal,
      timeoutMs: 10_000,
    }
  );
  return Array.isArray(data) ? (data as UiTemplateSummary[]) : [];
}

export async function getPinnedUiTemplate(
  dbKey?: string,
  signal?: AbortSignal
): Promise<UiTemplateView | null> {
  try {
    const { data } = await requestJson(
      `/api/a2ui/templates/pinned${buildDbQuery(dbKey)}`,
      {
        method: 'GET',
        signal,
        timeoutMs: 15_000,
      }
    );
    return data as UiTemplateView;
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

export async function getUiTemplateView(
  templateId: string,
  dbKey?: string,
  signal?: AbortSignal
): Promise<UiTemplateView> {
  const { data } = await requestJson(
    `/api/a2ui/templates/${encodeURIComponent(templateId)}/view${buildDbQuery(dbKey)}`,
    {
      method: 'GET',
      signal,
      timeoutMs: 15_000,
    }
  );
  return data as UiTemplateView;
}

export async function submitTemplateAction(
  templateId: string,
  buttonId: string,
  values: A2uiValues,
  dbKey?: string
): Promise<TemplateActionResult> {
  const { data } = await requestJson(
    `/api/a2ui/templates/${encodeURIComponent(templateId)}/actions${buildDbQuery(dbKey)}`,
    {
      method: 'POST',
      body: JSON.stringify({ buttonId, values }),
      timeoutMs: 20_000,
    }
  );
  return data as TemplateActionResult;
}

export async function pinUiTemplate(templateId: string): Promise<UiTemplateSummary> {
  const { data } = await requestJson(
    `/api/a2ui/templates/${encodeURIComponent(templateId)}/pin`,
    {
      method: 'POST',
      timeoutMs: 10_000,
    }
  );
  return data as UiTemplateSummary;
}

export async function unpinUiTemplate(templateId: string): Promise<void> {
  await requestJson(
    `/api/a2ui/templates/${encodeURIComponent(templateId)}/pin`,
    {
      method: 'DELETE',
      timeoutMs: 10_000,
    }
  );
}

export async function deleteUiTemplate(templateId: string): Promise<void> {
  await requestJson(
    `/api/a2ui/templates/${encodeURIComponent(templateId)}`,
    {
      method: 'DELETE',
      timeoutMs: 10_000,
    }
  );
}
