import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useA2uiRegistry } from '../a2ui/A2uiProvider';
import { applyStatePatch, applyUiPatches } from '../a2ui/patch';
import { defaultA2uiRegistry } from '../a2ui/registry';
import type { A2uiPatchEnvelope, A2uiRegistry, A2uiValues } from '../a2ui/types';
import { validateA2uiDocument } from '../a2ui/validate';
import {
  ComposerInputMode,
  EffectiveSendMode,
  SurfaceTargetSelection,
  resolveComposerRoute,
  resolvePendingIdempotencyKey,
  resolveTargetMessageForRoute,
  shouldClearPendingKeyOnError,
} from '../services/composerRouting';
import {
  ChatMessage,
  LlmProviderInfo,
  editUiSurface,
  executeSqlQuery,
  generateUiMessage,
  getSurfaceSnapshot,
  isChatMessage,
  listChatMessages,
  listLlmProviders,
  sendChatMessage,
  submitUiAction,
  updateSurfaceState,
} from '../services/chatMessageApi';
import { ChatSession } from '../services/chatSessionApi';
import { HttpError, RequestCancelledError } from '../services/http';

export type { ComposerInputMode, SurfaceTargetSelection };

export function applyPatchEnvelopeToMessage(
  msg: ChatMessage,
  envelope: A2uiPatchEnvelope,
  registry: A2uiRegistry = defaultA2uiRegistry
): ChatMessage | null {
  let nextUiPayload = msg.uiPayload;
  if (envelope.uiPatch && envelope.uiPatch.length > 0) {
    const currentDoc = validateA2uiDocument(msg.uiPayload, registry);
    if (!currentDoc) {
      return null;
    }
    const patched = applyUiPatches(currentDoc, envelope.uiPatch, registry);
    if (!patched.ok) {
      return null;
    }
    nextUiPayload = patched.document;
  }

  let nextState: A2uiValues = msg.surfaceState ?? {};
  if (envelope.statePatch) {
    const stateApplied = applyStatePatch(nextState, envelope.statePatch);
    if (!stateApplied.ok) {
      return null;
    }
    nextState = stateApplied.state;
  }

  return {
    ...msg,
    uiPayload: nextUiPayload,
    surfaceState: nextState,
    surfaceRevision: envelope.toRevision,
  };
}

export function mergeMessagesById(prev: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (incoming.length === 0) {
    return prev;
  }
  const byId = new Map<string, ChatMessage>();
  for (const m of prev) {
    byId.set(m.id, m);
  }
  for (const m of incoming) {
    byId.set(m.id, m);
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (a.createdAt !== b.createdAt) {
      return a.createdAt < b.createdAt ? -1 : 1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

interface MessagesState {
  sessionId: string | null;
  items: ChatMessage[];
  loading: boolean;
  error: string | null;
}

const INITIAL_STATE: MessagesState = {
  sessionId: null,
  items: [],
  loading: false,
  error: null,
};

export interface UseChatMessagesOptions {
  activeSession: ChatSession | null;
  onSessionClosed?: (sessionId: string, closedAt: string | null) => void;
}

export function useChatMessages({ activeSession, onSessionClosed }: UseChatMessagesOptions) {
  const registry = useA2uiRegistry();
  const [state, setState] = useState<MessagesState>(INITIAL_STATE);
  const [sending, setSending] = useState(false);
  const [composerMode, setComposerModeState] = useState<ComposerInputMode>('ui');
  const [llmProviders, setLlmProviders] = useState<LlmProviderInfo[]>([]);
  const [selectedLlmId, setSelectedLlmId] = useState<string | null>(null);
  const [scopedSurfaceTarget, setScopedSurfaceTarget] = useState<{
    sessionId: string | null;
    target: SurfaceTargetSelection | null;
  }>({ sessionId: null, target: null });

  const mountedRef = useRef(true);
  const sendingRef = useRef(false);
  const activeSessionIdRef = useRef<string | null>(null);
  const onSessionClosedRef = useRef(onSessionClosed);
  const pendingUiKeyRef = useRef<{ sessionId: string; prompt: string; key: string } | null>(null);
  const pendingSqlKeyRef = useRef<{ sessionId: string; prompt: string; key: string } | null>(null);
  const pendingEditKeyRef = useRef<{
    sessionId: string;
    surfaceMessageId: string;
    targetId?: string;
    prompt: string;
    key: string;
  } | null>(null);
  const pendingStateKeyRef = useRef<{
    sessionId: string;
    surfaceMessageId: string;
    prompt: string;
    key: string;
  } | null>(null);
  const reconcileInflightRef = useRef<Promise<void> | null>(null);
  const reconcileSeqRef = useRef(0);
  const liveValuesBySurfaceRef = useRef<Map<string, A2uiValues>>(new Map());
  const itemsRef = useRef<ChatMessage[]>([]);

  useEffect(() => {
    itemsRef.current = state.items;
  }, [state.items]);

  useEffect(() => {
    onSessionClosedRef.current = onSessionClosed;
  }, [onSessionClosed]);

  const sessionId = activeSession?.id ?? null;
  const surfaceTarget =
    scopedSurfaceTarget.sessionId === sessionId ? scopedSurfaceTarget.target : null;

  const clearError = useCallback(() => {
    const activeId = activeSessionIdRef.current;
    if (!activeId) {
      return;
    }
    setState((prev) => (prev.sessionId === activeId && prev.error !== null ? { ...prev, error: null } : prev));
  }, []);

  const setSurfaceTarget = useCallback(
    (next: SurfaceTargetSelection | null) => {
      const activeId = activeSessionIdRef.current;
      setScopedSurfaceTarget({ sessionId: activeId, target: next });
      if (activeId) {
        setState((prev) => (prev.sessionId === activeId && prev.error !== null ? { ...prev, error: null } : prev));
      }
    },
    []
  );

  const setComposerMode = useCallback((next: ComposerInputMode) => {
    const activeId = activeSessionIdRef.current;
    setComposerModeState(next);
    setScopedSurfaceTarget({ sessionId: activeId, target: null });
    if (activeId) {
      setState((prev) => (prev.sessionId === activeId && prev.error !== null ? { ...prev, error: null } : prev));
    }
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    void listLlmProviders({ signal: abort.signal })
      .then((providers) => {
        setLlmProviders(providers);
        if (providers.length > 0) {
          const primary = providers.find((p) => p.primary) ?? providers[0];
          setSelectedLlmId((prev) => (prev && providers.some((p) => p.id === prev) ? prev : primary.id));
        }
      })
      .catch(() => {
        // Optional discovery; leave empty when offline or unconfigured
      });
    return () => {
      abort.abort();
    };
  }, []);

  useEffect(() => {
    liveValuesBySurfaceRef.current.clear();
    reconcileInflightRef.current = null;
  }, [sessionId]);

  useEffect(() => {
    mountedRef.current = true;
    activeSessionIdRef.current = sessionId;
    if (!sessionId) {
      return () => {
        mountedRef.current = false;
      };
    }

    let disposed = false;
    const abort = new AbortController();

    void listChatMessages(sessionId, { signal: abort.signal })
      .then((list) => {
        if (disposed) {
          return;
        }
        setState((prev) => ({
          sessionId,
          items: mergeMessagesById(prev.sessionId === sessionId ? prev.items : [], list),
          loading: false,
          error: null,
        }));
      })
      .catch((err) => {
        if (!disposed && !(err instanceof RequestCancelledError)) {
          setState({
            sessionId,
            items: [],
            loading: false,
            error: err instanceof Error ? err.message : 'Không tải được tin nhắn.',
          });
        }
      });

    return () => {
      disposed = true;
      mountedRef.current = false;
      abort.abort();
    };
  }, [sessionId]);

  const updateLiveSurfaceValues = useCallback((messageId: string, values: A2uiValues) => {
    liveValuesBySurfaceRef.current.set(messageId, values);
  }, []);

  const resyncSurface = useCallback(async (targetSessionId: string, surfaceMessageId: string) => {
    try {
      const snap = await getSurfaceSnapshot(targetSessionId, surfaceMessageId);
      if (!mountedRef.current || activeSessionIdRef.current !== targetSessionId) {
        return;
      }
      setState((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.id === surfaceMessageId
            ? {
                ...item,
                uiPayload: snap.document,
                surfaceRevision: snap.revision,
                surfaceState: snap.state,
              }
            : item
        ),
      }));
    } catch {
      // Keep existing error handling when snapshot fetch fails
    }
  }, []);

  const reconcileMessages = useCallback((targetSessionId: string): Promise<void> => {
    if (reconcileInflightRef.current) {
      return reconcileInflightRef.current;
    }
    const seq = ++reconcileSeqRef.current;
    const p = listChatMessages(targetSessionId)
      .then((list) => {
        if (!mountedRef.current || activeSessionIdRef.current !== targetSessionId || seq !== reconcileSeqRef.current) {
          return;
        }
        setState((prev) => ({
          ...prev,
          sessionId: targetSessionId,
          items: mergeMessagesById(prev.sessionId === targetSessionId ? prev.items : [], list),
        }));
      })
      .catch(() => {
        // Keep primary action/send error visible if reconcile fails
      })
      .finally(() => {
        if (reconcileInflightRef.current === p) {
          reconcileInflightRef.current = null;
        }
      });
    reconcileInflightRef.current = p;
    return p;
  }, []);

  const applyEnvelopeOrResync = useCallback(
    async (targetSessionId: string, envelope: A2uiPatchEnvelope) => {
      const targetItem = itemsRef.current.find((item) => item.id === envelope.surfaceMessageId);
      const prePatched = targetItem
        ? applyPatchEnvelopeToMessage(targetItem, envelope, registry)
        : null;
      if (!prePatched) {
        await resyncSurface(targetSessionId, envelope.surfaceMessageId);
        return;
      }
      setState((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.id === envelope.surfaceMessageId
            ? applyPatchEnvelopeToMessage(item, envelope, registry) ?? prePatched
            : item
        ),
      }));
    },
    [registry, resyncSurface]
  );

  const sendMessage = useCallback(
    async (rawContent: string): Promise<ChatMessage | null> => {
      const sessionIdAtSend = activeSessionIdRef.current;
      if (!sessionIdAtSend || sendingRef.current) {
        return null;
      }

      const activeTarget = surfaceTarget;
      let route;
      try {
        route = resolveComposerRoute({
          rawContent,
          composerMode,
          surfaceTarget: activeTarget,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Nội dung tin nhắn không hợp lệ.';
        setState((prev) => ({ ...prev, sessionId: sessionIdAtSend, error: msg }));
        return null;
      }

      const effectiveMode = route.mode;
      const targetResolution = resolveTargetMessageForRoute(
        itemsRef.current,
        effectiveMode,
        activeTarget
      );
      if (!targetResolution.ok) {
        if (targetResolution.orphanedTarget) {
          setSurfaceTarget(null);
        }
        setState((prev) => ({
          ...prev,
          sessionId: sessionIdAtSend,
          error: targetResolution.error,
        }));
        return null;
      }
      const targetMsg = targetResolution.target;

      sendingRef.current = true;
      setSending(true);
      setState((prev) => (prev.sessionId === sessionIdAtSend ? { ...prev, error: null } : prev));

      try {
        if (effectiveMode === 'ui') {
          const idempotencyKey = resolvePendingIdempotencyKey(
            pendingUiKeyRef.current,
            (entry) => entry.sessionId === sessionIdAtSend && entry.prompt === route.prompt,
            () => Crypto.randomUUID()
          );
          pendingUiKeyRef.current = {
            sessionId: sessionIdAtSend,
            prompt: route.prompt,
            key: idempotencyKey,
          };

          const result = await generateUiMessage(sessionIdAtSend, route.prompt, idempotencyKey, {
            llmId: selectedLlmId ?? undefined,
          });
          pendingUiKeyRef.current = null;
          if (!mountedRef.current || activeSessionIdRef.current !== sessionIdAtSend) {
            return null;
          }
          setState((prev) => ({
            ...prev,
            sessionId: sessionIdAtSend,
            items: mergeMessagesById(
              prev.sessionId === sessionIdAtSend ? prev.items : [],
              [result.userMessage, result.assistantMessage]
            ),
          }));
          return result.assistantMessage;
        }

        if (effectiveMode === 'sql') {
          const idempotencyKey = resolvePendingIdempotencyKey(
            pendingSqlKeyRef.current,
            (entry) => entry.sessionId === sessionIdAtSend && entry.prompt === route.prompt,
            () => Crypto.randomUUID()
          );
          pendingSqlKeyRef.current = {
            sessionId: sessionIdAtSend,
            prompt: route.prompt,
            key: idempotencyKey,
          };

          const result = await executeSqlQuery(sessionIdAtSend, route.prompt, idempotencyKey);
          pendingSqlKeyRef.current = null;
          if (!mountedRef.current || activeSessionIdRef.current !== sessionIdAtSend) {
            return null;
          }
          setState((prev) => ({
            ...prev,
            sessionId: sessionIdAtSend,
            items: mergeMessagesById(
              prev.sessionId === sessionIdAtSend ? prev.items : [],
              [result.userMessage, result.assistantMessage]
            ),
          }));
          return result.assistantMessage;
        }

        if (effectiveMode === 'edit' && targetMsg) {
          const baseRevision = targetMsg.surfaceRevision ?? 0;
          const currentState = liveValuesBySurfaceRef.current.get(targetMsg.id) ?? targetMsg.surfaceState ?? undefined;
          const idempotencyKey = resolvePendingIdempotencyKey(
            pendingEditKeyRef.current,
            (entry) =>
              entry.sessionId === sessionIdAtSend &&
              entry.surfaceMessageId === targetMsg.id &&
              entry.targetId === activeTarget?.targetId &&
              entry.prompt === route.prompt,
            () => Crypto.randomUUID()
          );
          pendingEditKeyRef.current = {
            sessionId: sessionIdAtSend,
            surfaceMessageId: targetMsg.id,
            targetId: activeTarget?.targetId,
            prompt: route.prompt,
            key: idempotencyKey,
          };

          const envelope = await editUiSurface(
            sessionIdAtSend,
            targetMsg.id,
            {
              prompt: route.prompt,
              baseRevision,
              targetId: activeTarget?.targetId,
              state: currentState,
            },
            idempotencyKey
          );
          pendingEditKeyRef.current = null;
          if (!mountedRef.current || activeSessionIdRef.current !== sessionIdAtSend) {
            return null;
          }
          if (isChatMessage(envelope.userMessage)) {
            const userMsg = envelope.userMessage;
            setState((prev) => ({
              ...prev,
              sessionId: sessionIdAtSend,
              items: mergeMessagesById(prev.sessionId === sessionIdAtSend ? prev.items : [], [userMsg]),
            }));
          } else {
            await reconcileMessages(sessionIdAtSend);
          }
          await applyEnvelopeOrResync(sessionIdAtSend, envelope);
          setSurfaceTarget(null);
          return targetMsg;
        }

        if (effectiveMode === 'state' && targetMsg) {
          const baseRevision = targetMsg.surfaceRevision ?? 0;
          const currentState = liveValuesBySurfaceRef.current.get(targetMsg.id) ?? targetMsg.surfaceState ?? undefined;
          const idempotencyKey = resolvePendingIdempotencyKey(
            pendingStateKeyRef.current,
            (entry) =>
              entry.sessionId === sessionIdAtSend &&
              entry.surfaceMessageId === targetMsg.id &&
              entry.prompt === route.prompt,
            () => Crypto.randomUUID()
          );
          pendingStateKeyRef.current = {
            sessionId: sessionIdAtSend,
            surfaceMessageId: targetMsg.id,
            prompt: route.prompt,
            key: idempotencyKey,
          };

          const envelope = await updateSurfaceState(
            sessionIdAtSend,
            targetMsg.id,
            {
              baseRevision,
              prompt: route.prompt,
              state: currentState,
            },
            idempotencyKey
          );
          pendingStateKeyRef.current = null;
          if (!mountedRef.current || activeSessionIdRef.current !== sessionIdAtSend) {
            return null;
          }
          if (isChatMessage(envelope.userMessage)) {
            const userMsg = envelope.userMessage;
            setState((prev) => ({
              ...prev,
              sessionId: sessionIdAtSend,
              items: mergeMessagesById(prev.sessionId === sessionIdAtSend ? prev.items : [], [userMsg]),
            }));
          } else {
            await reconcileMessages(sessionIdAtSend);
          }
          await applyEnvelopeOrResync(sessionIdAtSend, envelope);
          setSurfaceTarget(null);
          return targetMsg;
        }

        const created = await sendChatMessage(sessionIdAtSend, route.prompt);
        if (!mountedRef.current || activeSessionIdRef.current !== sessionIdAtSend) {
          return null;
        }
        setState((prev) => ({
          ...prev,
          sessionId: sessionIdAtSend,
          items: mergeMessagesById(prev.sessionId === sessionIdAtSend ? prev.items : [], [created]),
        }));
        return created;
      } catch (err) {
        if (shouldClearPendingKeyOnError(err)) {
          if (effectiveMode === 'ui') {
            pendingUiKeyRef.current = null;
          } else if (effectiveMode === 'sql') {
            pendingSqlKeyRef.current = null;
          } else if (effectiveMode === 'edit') {
            pendingEditKeyRef.current = null;
          } else if (effectiveMode === 'state') {
            pendingStateKeyRef.current = null;
          }
        }
        if (err instanceof HttpError && err.status === 409) {
          if (err.code === 'SURFACE_REVISION_CONFLICT' && targetMsg) {
            await resyncSurface(sessionIdAtSend, targetMsg.id);
          } else if (
            err.code !== 'GENERATION_IN_PROGRESS' &&
            err.code !== 'ACTION_TARGET_GONE' &&
            err.code !== 'ALREADY_SUBMITTED'
          ) {
            pendingUiKeyRef.current = null;
            pendingSqlKeyRef.current = null;
            pendingEditKeyRef.current = null;
            pendingStateKeyRef.current = null;
            onSessionClosedRef.current?.(sessionIdAtSend, null);
          }
        }
        if (mountedRef.current && activeSessionIdRef.current === sessionIdAtSend) {
          const msg = err instanceof Error ? err.message : 'Không gửi được tin nhắn.';
          setState((prev) => (prev.sessionId === sessionIdAtSend ? { ...prev, error: msg } : prev));
        }
        if (shouldReconcileAfterSendError(effectiveMode, err)) {
          void reconcileMessages(sessionIdAtSend);
        }
        return null;
      } finally {
        sendingRef.current = false;
        if (mountedRef.current) {
          setSending(false);
        }
      }
    },
    [
      applyEnvelopeOrResync,
      composerMode,
      reconcileMessages,
      resyncSurface,
      selectedLlmId,
      setSurfaceTarget,
      surfaceTarget,
    ]
  );

  const submitSurfaceAction = useCallback(
    async (
      messageId: string,
      buttonId: string,
      values: A2uiValues,
      idempotencyKey: string
    ): Promise<boolean> => {
      const targetSessionId = activeSessionIdRef.current;
      if (!targetSessionId) {
        return false;
      }
      const targetMsg = itemsRef.current.find((m) => m.id === messageId);
      const baseRevision =
        targetMsg && typeof targetMsg.surfaceRevision === 'number'
          ? targetMsg.surfaceRevision
          : undefined;

      setState((prev) => (prev.sessionId === targetSessionId ? { ...prev, error: null } : prev));
      try {
        const created = await submitUiAction(
          targetSessionId,
          messageId,
          buttonId,
          values,
          idempotencyKey,
          { baseRevision }
        );
        if (!mountedRef.current || activeSessionIdRef.current !== targetSessionId) {
          return false;
        }
        setState((prev) => ({
          ...prev,
          sessionId: targetSessionId,
          items: mergeMessagesById(prev.sessionId === targetSessionId ? prev.items : [], [created]),
        }));
        if (created.patch) {
          await applyEnvelopeOrResync(targetSessionId, created.patch);
        }
        return true;
      } catch (err) {
        if (err instanceof HttpError && err.status === 409) {
          if (err.code === 'SURFACE_REVISION_CONFLICT' || err.code === 'ACTION_TARGET_GONE') {
            await resyncSurface(targetSessionId, messageId);
          } else if (err.code !== 'ALREADY_SUBMITTED') {
            onSessionClosedRef.current?.(targetSessionId, null);
          }
        }
        if (mountedRef.current && activeSessionIdRef.current === targetSessionId) {
          const msg = err instanceof Error ? err.message : 'Không gửi được thao tác.';
          setState((prev) => (prev.sessionId === targetSessionId ? { ...prev, error: msg } : prev));
        }
        return false;
      }
    },
    [applyEnvelopeOrResync, resyncSurface]
  );

  const isCurrent = sessionId !== null && state.sessionId === sessionId;
  return {
    messages: isCurrent ? state.items : [],
    loading: sessionId !== null && (!isCurrent || state.loading),
    sending,
    error: isCurrent ? state.error : null,
    composerMode,
    setComposerMode,
    llmProviders,
    selectedLlmId,
    setSelectedLlmId,
    surfaceTarget,
    setSurfaceTarget,
    clearError,
    updateLiveSurfaceValues,
    sendMessage,
    submitSurfaceAction,
  };
}

export function shouldReconcileAfterSendError(
  mode: EffectiveSendMode,
  err: unknown
): boolean {
  if (mode === 'text' || err instanceof RequestCancelledError) {
    return false;
  }
  if (err instanceof HttpError) {
    if (err.status === 400 || err.status === 404 || err.status === 415) {
      return false;
    }
    if (err.status === 409 && err.code !== 'SURFACE_REVISION_CONFLICT') {
      return false;
    }
  }
  return true;
}
