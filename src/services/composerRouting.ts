import { parseComposerCommand, validateMessageContent } from './chatMessageApi';
import type { ChatSessionStatus } from './chatSessionApi';
import { HttpError } from './http';

/** Interactive mode selected in the chat composer toggle. */
export type ComposerInputMode = 'ui' | 'text';

/** Resolved dispatch route for a composer submission. */
export type EffectiveSendMode = 'ui' | 'sql' | 'edit' | 'state' | 'text';

/** Origin that determined the resolved send route. */
export type RouteSource = 'slash' | 'target' | 'composer';

/** Target UI surface selected for follow-up state updates or UI edits. */
export interface SurfaceTargetSelection {
  messageId: string;
  mode: 'state' | 'edit';
  targetId?: string;
}

/** Result returned by {@link resolveComposerRoute}. */
export interface ResolvedComposerRoute {
  mode: EffectiveSendMode;
  prompt: string;
  source: RouteSource;
}

/** Result returned by {@link resolveTargetMessageForRoute}. */
export type TargetResolutionResult<T> =
  | { ok: true; target: T | null }
  | { ok: false; orphanedTarget: boolean; error: string };

/** UI state derived for rendering {@link MessageComposer}. */
export interface ComposerPresentation {
  isClosed: boolean;
  isEditMode: boolean;
  isStateMode: boolean;
  toggleDisabled: boolean;
  sendDisabled: boolean;
  overLimit: boolean;
  showCounter: boolean;
  placeholder: string;
  sendLabel: string;
}

const SAVE_COMMAND_RE = /^\/save(?:\s+([\s\S]*))?$/i;
const CHAT_COMMAND_RE = /^\/chat(?:\s|$)/i;
const SQL_COMMAND_RE = /^\/sql(?:\s|$)/i;
const SQL_STATEMENT_RE = /^(?:select|with)(?:\s|\()/i;

export type SaveCommandParseResult =
  | { isSave: true; name?: string }
  | { isSave: false };

/**
 * Detects a `/save` or `/save <template name>` command without matching `/saved` or `/savex`.
 */
export function parseSaveCommand(rawContent: string): SaveCommandParseResult {
  const trimmed = validateMessageContent(rawContent);
  const match = SAVE_COMMAND_RE.exec(trimmed);
  if (!match) {
    return { isSave: false };
  }
  const arg = match[1]?.trim();
  return arg && arg.length > 0 ? { isSave: true, name: arg } : { isSave: true };
}

/**
 * Resolves which backend flow a composer input should trigger.
 * Precedence: `/chat` > `/ui` | `/edit` | `/sql` > active `surfaceTarget` > `SQL statement in ui mode` > `composerMode`.
 */
export function resolveComposerRoute(input: {
  rawContent: string;
  composerMode: ComposerInputMode;
  surfaceTarget: SurfaceTargetSelection | null;
}): ResolvedComposerRoute {
  const trimmed = validateMessageContent(input.rawContent);

  if (CHAT_COMMAND_RE.test(trimmed)) {
    const prompt = trimmed.slice(5).trim();
    if (prompt.length === 0) {
      throw new Error('Vui lòng nhập nội dung tin nhắn sau lệnh /chat.');
    }
    return { mode: 'text', prompt, source: 'slash' };
  }

  if (SQL_COMMAND_RE.test(trimmed)) {
    const prompt = trimmed.slice(4).trim();
    if (prompt.length === 0) {
      throw new Error('Vui lòng nhập câu lệnh SQL sau lệnh /sql.');
    }
    return { mode: 'sql', prompt, source: 'slash' };
  }

  const cmd = parseComposerCommand(trimmed);
  if (cmd.mode === 'ui' || cmd.mode === 'edit') {
    return { mode: cmd.mode, prompt: cmd.prompt, source: 'slash' };
  }

  if (input.surfaceTarget) {
    return { mode: input.surfaceTarget.mode, prompt: trimmed, source: 'target' };
  }

  if (input.composerMode === 'ui' && SQL_STATEMENT_RE.test(trimmed)) {
    return { mode: 'sql', prompt: trimmed, source: 'composer' };
  }

  return {
    mode: input.composerMode === 'ui' ? 'ui' : 'text',
    prompt: trimmed,
    source: 'composer',
  };
}

/**
 * Resolves the target UI surface message for `edit` and `state` routes.
 * Detects orphaned card selections so callers can clear stale banners cleanly.
 */
export function resolveTargetMessageForRoute<T extends { id: string; kind?: string }>(
  items: readonly T[],
  effectiveMode: EffectiveSendMode,
  activeTarget: SurfaceTargetSelection | null
): TargetResolutionResult<T> {
  if (effectiveMode !== 'edit' && effectiveMode !== 'state') {
    return { ok: true, target: null };
  }

  if (activeTarget) {
    const matched = items.find((m) => m.id === activeTarget.messageId && m.kind === 'UI') ?? null;
    if (!matched) {
      return {
        ok: false,
        orphanedTarget: true,
        error: 'Thẻ giao diện đang chọn không còn tồn tại trong phiên này.',
      };
    }
    return { ok: true, target: matched };
  }

  if (effectiveMode === 'edit') {
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i].kind === 'UI') {
        return { ok: true, target: items[i] };
      }
    }
  }

  return {
    ok: false,
    orphanedTarget: false,
    error: 'Chưa có giao diện A2UI nào để chỉnh sửa.',
  };
}

/**
 * Computes deterministic UI flags, labels, and disabled states for `MessageComposer`.
 */
export function resolveComposerPresentation(input: {
  value: string;
  composerMode: ComposerInputMode;
  surfaceTarget: SurfaceTargetSelection | null;
  sending: boolean;
  sessionStatus: ChatSessionStatus;
  maxLength: number;
}): ComposerPresentation {
  const isClosed = input.sessionStatus === 'CLOSED';
  const isEditMode = input.surfaceTarget?.mode === 'edit';
  const isStateMode = input.surfaceTarget?.mode === 'state';
  const overLimit = input.value.length > input.maxLength;
  const showCounter = input.value.length >= Math.floor(input.maxLength * 0.75);

  let resolvedMode: EffectiveSendMode | null = null;
  let routeValid = false;
  if (!isClosed && !input.sending && !overLimit) {
    try {
      const route = resolveComposerRoute({
        rawContent: input.value,
        composerMode: input.composerMode,
        surfaceTarget: input.surfaceTarget,
      });
      resolvedMode = route.mode;
      routeValid = true;
    } catch {
      routeValid = false;
    }
  }

  const placeholder = isEditMode
    ? `Mô tả chỉnh sửa giao diện${input.surfaceTarget?.targetId ? ` (#${input.surfaceTarget.targetId})` : ''}...`
    : isStateMode
      ? 'Nhập thay đổi state (chỉ gửi state, không gửi cây UI)...'
      : input.composerMode === 'ui'
        ? 'Mô tả giao diện hoặc nhập SELECT ... để truy vấn SQL...'
        : 'Nhập tin nhắn trò chuyện...';

  const sendLabel = input.sending
    ? 'Đang gửi...'
    : isEditMode
      ? 'Sửa UI'
      : isStateMode
        ? 'Lưu State'
        : resolvedMode === 'sql'
          ? 'Chạy SQL'
          : input.composerMode === 'ui'
            ? 'Tạo UI'
            : 'Gửi';

  return {
    isClosed,
    isEditMode,
    isStateMode,
    toggleDisabled: isClosed || input.sending,
    sendDisabled: !routeValid,
    overLimit,
    showCounter,
    placeholder,
    sendLabel,
  };
}

/**
 * Reuses a pending `Idempotency-Key` only when all identifying request fields match.
 */
export function resolvePendingIdempotencyKey<T extends { key: string }>(
  pending: T | null,
  matches: (entry: T) => boolean,
  createKey: () => string
): string {
  if (pending && matches(pending)) {
    return pending.key;
  }
  return createKey();
}

/**
 * Returns whether an error invalidates the cached `Idempotency-Key` so the next attempt
 * allocates a fresh key (validation errors, closed session, or revision conflict).
 */
export function shouldClearPendingKeyOnError(err: unknown): boolean {
  if (!(err instanceof HttpError)) {
    return false;
  }
  if (err.status === 400 || err.status === 404 || err.status === 415 || err.status === 422) {
    return true;
  }
  if (err.status === 409) {
    return err.code !== 'GENERATION_IN_PROGRESS';
  }
  return false;
}
