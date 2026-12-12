import { useCallback, useEffect, useRef, useState } from 'react';
import { StateChangeKind } from '../components/DynamicUiRenderer';
import {
  ApiError,
  ChatMessage,
  ChatSession,
  ReactTree,
  ReactUiAction,
  StreamStatusPhase,
  UiActionPayload,
  createSession as apiCreateSession,
  deleteSession as apiDeleteSession,
  getState as apiGetState,
  getUi as apiGetUi,
  isLlmPostSaveError,
  isSessionNotFoundError,
  isStaleUiError,
  listMessages as apiListMessages,
  listSessions as apiListSessions,
  replaceState as apiReplaceState,
  sendMessage as apiSendMessage,
  streamMessage as apiStreamMessage,
} from '../services/chatApi';
import { getByPath, isStateValueEqual, setByPath } from '../utils/statePath';

const TEXT_DEBOUNCE_MS = 400;
const DISCRETE_DEBOUNCE_MS = 180;

export interface ActiveUiView {
  messageId: string;
  reactTree: ReactTree | null;
  state: Record<string, unknown>;
  loading: boolean;
  saving: boolean;
  error: string | null;
}

/**
 * Converts an unknown thrown value into a user-friendly Vietnamese error message.
 *
 * @param err - Caught error value from an API call or runtime failure.
 * @returns Non-empty display string for the error banner.
 */
function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Đã xảy ra lỗi không xác định.';
}

/**
 * Finds the most recent AI message in chronological order that carries a persisted `chat_ui`.
 */
function findLatestUiMessage(messages: ChatMessage[]): ChatMessage | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role === 'AI' && msg.hasUi) {
      return msg;
    }
  }
  return null;
}

/**
 * React hook managing chat sessions, messages, SSE streaming responses, interactive UI actions,
 * and serialized Last-Write-Wins `PUT /state` persistence.
 *
 * @returns Chat state values, streaming state, active UI state, and memoized handlers.
 */
export function useChat() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamStatus, setStreamStatus] = useState<StreamStatusPhase | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Active UI state for the latest AI message with hasUi = true in the selected session.
  const [activeUiMessageId, setActiveUiMessageId] = useState<string | null>(null);
  const [activeReactTree, setActiveReactTree] = useState<ReactTree | null>(null);
  const [activeUiState, setActiveUiState] = useState<Record<string, unknown>>({});
  const [loadingUi, setLoadingUi] = useState(false);
  const [savingUiState, setSavingUiState] = useState(false);
  const [activeUiError, setActiveUiError] = useState<string | null>(null);

  // Refs track latest values synchronously so async callbacks and timers never read stale state.
  const sessionsRef = useRef<ChatSession[]>([]);
  const selectedIdRef = useRef<string | null>(null);
  const skipFetchIdRef = useRef<string | null>(null);
  const creatingRef = useRef(false);
  const deletingIdRef = useRef<string | null>(null);
  const sendingRef = useRef(false);
  const streamAbortRef = useRef<AbortController | null>(null);

  const activeUiMsgIdRef = useRef<string | null>(null);
  const localUiStateRef = useRef<Record<string, unknown>>({});
  const dirtyPathsRef = useRef<Set<string>>(new Set());
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const activeUiErrorRef = useRef<string | null>(null);

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    selectedIdRef.current = selectedSessionId;
  }, [selectedSessionId]);

  const cancelDebounceTimer = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const abortActiveStream = useCallback(() => {
    if (streamAbortRef.current) {
      streamAbortRef.current.abort();
      streamAbortRef.current = null;
    }
    setStreamingText('');
    setStreamStatus(null);
  }, []);

  const resetActiveUi = useCallback(() => {
    cancelDebounceTimer();
    activeUiMsgIdRef.current = null;
    localUiStateRef.current = {};
    dirtyPathsRef.current.clear();
    activeUiErrorRef.current = null;
    setActiveUiMessageId(null);
    setActiveReactTree(null);
    setActiveUiState({});
    setLoadingUi(false);
    setSavingUiState(false);
    setActiveUiError(null);
  }, [cancelDebounceTimer]);

  // Clear timers and abort any active SSE stream on unmount.
  useEffect(() => {
    return () => {
      cancelDebounceTimer();
      streamAbortRef.current?.abort();
    };
  }, [cancelDebounceTimer]);

  useEffect(() => {
    let cancelled = false;
    apiListSessions()
      .then((data) => {
        if (cancelled) return;
        setSessions(data);
        setSelectedSessionId((prev) => {
          if (prev && data.some((s) => s.id === prev)) return prev;
          return data.length > 0 ? data[0].id : null;
        });
      })
      .catch((err) => {
        if (!cancelled) setError(toErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingSessions(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const hydrateUiForMessage = useCallback(
    async (sessionId: string, messageId: string, isCancelled?: () => boolean) => {
      activeUiMsgIdRef.current = messageId;
      setActiveUiMessageId(messageId);
      setActiveReactTree(null);
      setActiveUiState({});
      setActiveUiError(null);
      activeUiErrorRef.current = null;
      setLoadingUi(true);
      try {
        const [uiRes, stateRes] = await Promise.all([
          apiGetUi(sessionId, messageId),
          apiGetState(sessionId, messageId),
        ]);
        if (isCancelled?.() || selectedIdRef.current !== sessionId) return;
        activeUiMsgIdRef.current = uiRes.messageId;
        localUiStateRef.current = stateRes.state;
        dirtyPathsRef.current.clear();
        setActiveUiMessageId(uiRes.messageId);
        setActiveReactTree(uiRes.reactTree);
        setActiveUiState(stateRes.state);
      } catch (err) {
        if (!isCancelled?.() && selectedIdRef.current === sessionId) {
          const msg = toErrorMessage(err);
          activeUiErrorRef.current = msg;
          setActiveUiError(msg);
        }
      } finally {
        if (!isCancelled?.() && selectedIdRef.current === sessionId) {
          setLoadingUi(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!selectedSessionId) {
      cancelDebounceTimer();
      activeUiMsgIdRef.current = null;
      dirtyPathsRef.current.clear();
      return;
    }

    // A newly created session is guaranteed empty; skip the redundant GET /messages fetch once.
    if (skipFetchIdRef.current === selectedSessionId) {
      skipFetchIdRef.current = null;
      return;
    }

    let cancelled = false;
    cancelDebounceTimer();
    activeUiMsgIdRef.current = null;
    dirtyPathsRef.current.clear();

    apiListMessages(selectedSessionId)
      .then(async (data) => {
        if (cancelled) return;
        setMessages(data);

        const latestUiMsg = findLatestUiMessage(data);
        if (!latestUiMsg) {
          setActiveUiMessageId(null);
          setActiveReactTree(null);
          setActiveUiState({});
          setLoadingUi(false);
          setActiveUiError(null);
          activeUiErrorRef.current = null;
          return;
        }
        await hydrateUiForMessage(selectedSessionId, latestUiMsg.id, () => cancelled);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(toErrorMessage(err));
          setMessages([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedSessionId, cancelDebounceTimer, hydrateUiForMessage]);

  /**
   * Serializes local `chat_state` flushes onto `saveChainRef` so concurrent debounced edits or an
   * action click never race ahead of an in-flight `PUT /state` request.
   */
  const flushActiveState = useCallback(async (): Promise<void> => {
    cancelDebounceTimer();
    const targetSessionId = selectedIdRef.current;
    const targetMsgId = activeUiMsgIdRef.current;
    if (!targetSessionId || !targetMsgId) return;
    if (dirtyPathsRef.current.size === 0 && !activeUiErrorRef.current) {
      await saveChainRef.current.catch(() => undefined);
      return;
    }

    const nextSave = saveChainRef.current
      .catch(() => undefined)
      .then(async () => {
        if (selectedIdRef.current !== targetSessionId || activeUiMsgIdRef.current !== targetMsgId) {
          return;
        }
        if (dirtyPathsRef.current.size === 0 && !activeUiErrorRef.current) {
          return;
        }

        setSavingUiState(true);
        activeUiErrorRef.current = null;
        setActiveUiError(null);

        const snapshotState = localUiStateRef.current;
        const snapshotDirty = new Set(dirtyPathsRef.current);

        try {
          await apiReplaceState(targetSessionId, targetMsgId, snapshotState);
          if (selectedIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMsgId) {
            for (const path of snapshotDirty) {
              if (isStateValueEqual(getByPath(snapshotState, path), getByPath(localUiStateRef.current, path))) {
                dirtyPathsRef.current.delete(path);
              }
            }
          }
        } catch (err) {
          if (selectedIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMsgId) {
            const msg = toErrorMessage(err);
            activeUiErrorRef.current = msg;
            setActiveUiError(msg);
          }
        } finally {
          if (selectedIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMsgId) {
            setSavingUiState(false);
          }
        }
      });

    saveChainRef.current = nextSave;
    await nextSave;
  }, [cancelDebounceTimer]);

  /**
   * Retries loading `GET /ui` and `GET /state` for the current active UI message when initial
   * hydration failed.
   */
  const reloadActiveUi = useCallback(async (): Promise<void> => {
    const targetSessionId = selectedIdRef.current;
    const targetMsgId = activeUiMsgIdRef.current;
    if (!targetSessionId || !targetMsgId) return;
    await hydrateUiForMessage(targetSessionId, targetMsgId);
  }, [hydrateUiForMessage]);

  const resyncSessionState = useCallback(
    async (sessionId: string) => {
      if (selectedIdRef.current !== sessionId) return;
      try {
        const synced = await apiListMessages(sessionId);
        if (selectedIdRef.current !== sessionId) return;
        setMessages(synced);
        const latestUiMsg = findLatestUiMessage(synced);
        if (latestUiMsg) {
          await hydrateUiForMessage(sessionId, latestUiMsg.id);
        } else {
          resetActiveUi();
        }
      } catch {
        // Preserve existing error banner when secondary resync fails.
      }
    },
    [hydrateUiForMessage, resetActiveUi]
  );

  /**
   * Updates a bound field in local UI state immediately and schedules a debounced `PUT /state`.
   *
   * @param bindPath - Dot-separated state path from `ReactUiNode.bind`.
   * @param value - New field value entered by the user.
   * @param kind - `'text'` (400ms debounce) or `'discrete'` (180ms debounce for switch/select).
   */
  const updateActiveState = useCallback(
    (bindPath: string, value: unknown, kind: StateChangeKind) => {
      if (!selectedIdRef.current || !activeUiMsgIdRef.current || sendingRef.current) return;
      const nextState = setByPath(localUiStateRef.current, bindPath, value);
      localUiStateRef.current = nextState;
      dirtyPathsRef.current.add(bindPath);
      setActiveUiState(nextState);
      setActiveUiError(null);

      cancelDebounceTimer();
      const delay = kind === 'text' ? TEXT_DEBOUNCE_MS : DISCRETE_DEBOUNCE_MS;
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        void flushActiveState();
      }, delay);
    },
    [cancelDebounceTimer, flushActiveState]
  );

  /**
   * Switches the active chat session, aborting any running stream and clearing stale errors.
   *
   * @param sessionId - Target session UUID to select.
   */
  const selectSession = useCallback(
    (sessionId: string) => {
      if (sessionId === selectedIdRef.current) return;
      abortActiveStream();
      resetActiveUi();
      setError(null);
      setLoadingMessages(true);
      setSelectedSessionId(sessionId);
    },
    [abortActiveStream, resetActiveUi]
  );

  /**
   * Creates a new chat session via REST, selects it immediately, and skips the redundant fetch.
   *
   * @returns Resolves to `true` when a session was created, or `false` on error / duplicate click.
   */
  const createSession = useCallback(async (): Promise<boolean> => {
    if (creatingRef.current) return false;
    creatingRef.current = true;
    setCreating(true);
    setError(null);
    try {
      const created = await apiCreateSession();
      abortActiveStream();
      skipFetchIdRef.current = created.id;
      setSessions((prev) => [created, ...prev]);
      setSelectedSessionId(created.id);
      setMessages([]);
      resetActiveUi();
      return true;
    } catch (err) {
      setError(toErrorMessage(err));
      return false;
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  }, [abortActiveStream, resetActiveUi]);

  /**
   * Deletes a chat session via REST and selects the next remaining session if active.
   *
   * @param sessionId - UUID of the session to delete.
   */
  const deleteSession = useCallback(
    async (sessionId: string): Promise<void> => {
      if (deletingIdRef.current) return;
      deletingIdRef.current = sessionId;
      setDeletingId(sessionId);
      setError(null);
      try {
        await apiDeleteSession(sessionId);
        const nextSessions = sessionsRef.current.filter((s) => s.id !== sessionId);
        setSessions(nextSessions);
        if (selectedIdRef.current === sessionId) {
          abortActiveStream();
          resetActiveUi();
          const nextId = nextSessions.length > 0 ? nextSessions[0].id : null;
          setSelectedSessionId(nextId);
          if (!nextId) setMessages([]);
        }
      } catch (err) {
        setError(toErrorMessage(err));
      } finally {
        deletingIdRef.current = null;
        setDeletingId(null);
      }
    },
    [abortActiveStream, resetActiveUi]
  );

  const applyPersistedUiOrState = useCallback(
    (
      uiPayload?: { messageId: string; reactTree: ReactTree } | null,
      statePayload?: { messageId: string; state: Record<string, unknown> } | null
    ) => {
      if (uiPayload) {
        cancelDebounceTimer();
        dirtyPathsRef.current.clear();
        activeUiMsgIdRef.current = uiPayload.messageId;
        const nextState = statePayload?.state ?? {};
        localUiStateRef.current = nextState;
        setActiveUiMessageId(uiPayload.messageId);
        setActiveReactTree(uiPayload.reactTree);
        setActiveUiState(nextState);
        setActiveUiError(null);
        setLoadingUi(false);
      } else if (statePayload) {
        cancelDebounceTimer();
        dirtyPathsRef.current.clear();
        localUiStateRef.current = statePayload.state;
        setActiveUiState(statePayload.state);
        setActiveUiError(null);
      }
    },
    [cancelDebounceTimer]
  );

  /**
   * Sends a user message (or UI action) over SSE (`POST /messages/stream`) with automatic
   * fallback to synchronous `POST /messages` only when `/stream` is unsupported (`404`/`405`).
   *
   * @param content - Trimmed message text (or display label when `action` is supplied).
   * @param action - Optional declarative UI action payload with latest client state.
   * @returns `true` if the user turn was persisted (keep composer cleared), `false` otherwise.
   */
  const sendMessage = useCallback(
    async (content: string, action?: UiActionPayload): Promise<boolean> => {
      const targetSessionId = selectedIdRef.current;
      if (!targetSessionId || sendingRef.current) return false;

      sendingRef.current = true;
      setSending(true);
      setStreamingText('');
      setStreamStatus(null);
      setError(null);

      // Always serialize behind any in-flight PUT /state so DB state cannot overtake this turn.
      if (action) {
        cancelDebounceTimer();
        await saveChainRef.current.catch(() => undefined);
        dirtyPathsRef.current.clear();
      } else if (dirtyPathsRef.current.size > 0) {
        await flushActiveState();
      }

      if (selectedIdRef.current !== targetSessionId) {
        sendingRef.current = false;
        setSending(false);
        return false;
      }

      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const optimisticUser: ChatMessage = {
        id: tempId,
        sessionId: targetSessionId,
        role: 'USER',
        content,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUser]);

      const abortController = new AbortController();
      streamAbortRef.current = abortController;
      let userPersisted = false;
      let streamErrorReceived = false;

      try {
        await apiStreamMessage(
          targetSessionId,
          content,
          action,
          (evt) => {
            if (selectedIdRef.current !== targetSessionId) return;

            switch (evt.event) {
              case 'userMessage': {
                userPersisted = true;
                setMessages((prev) => [
                  ...prev.filter((m) => m.id !== tempId),
                  evt.data,
                ]);
                break;
              }
              case 'delta': {
                setStreamingText((prev) => prev + evt.data.text);
                break;
              }
              case 'status': {
                setStreamStatus(evt.data.phase);
                break;
              }
              case 'createSurface': {
                cancelDebounceTimer();
                dirtyPathsRef.current.clear();
                activeUiMsgIdRef.current = evt.data.surfaceId;
                setActiveUiMessageId(evt.data.surfaceId);
                setActiveUiError(null);
                break;
              }
              case 'updateComponents': {
                cancelDebounceTimer();
                dirtyPathsRef.current.clear();
                activeUiMsgIdRef.current = evt.data.ui.messageId;
                setActiveUiMessageId(evt.data.ui.messageId);
                setActiveReactTree(evt.data.ui.reactTree);
                setActiveUiError(null);
                setLoadingUi(false);
                break;
              }
              case 'updateDataModel': {
                cancelDebounceTimer();
                dirtyPathsRef.current.clear();
                localUiStateRef.current = evt.data.state.state;
                setActiveUiState(evt.data.state.state);
                setActiveUiError(null);
                break;
              }
              case 'done': {
                userPersisted = true;
                setMessages((prev) => [
                  ...prev.filter(
                    (m) => m.id !== tempId && m.id !== evt.data.userMessage.id
                  ),
                  evt.data.userMessage,
                  evt.data.aiMessage,
                ]);
                applyPersistedUiOrState(evt.data.ui, evt.data.state);
                break;
              }
              case 'error': {
                streamErrorReceived = true;
                setError(evt.data.message || 'Dịch vụ AI gặp sự cố, vui lòng thử lại.');
                break;
              }
            }
          },
          abortController.signal
        );

        return !streamErrorReceived || userPersisted;
      } catch (err) {
        if (err instanceof ApiError && err.code === 'STREAM_ABORTED') {
          return userPersisted;
        }

        // Fall back to synchronous POST /messages only when /stream endpoint is absent (404/405).
        if (err instanceof ApiError && (err.status === 404 || err.status === 405) && !userPersisted) {
          try {
            const result = await apiSendMessage(targetSessionId, content, action);
            if (selectedIdRef.current === targetSessionId) {
              setMessages((prev) => [
                ...prev.filter((m) => m.id !== tempId),
                result.userMessage,
                result.aiMessage,
              ]);
              applyPersistedUiOrState(result.ui, result.state);
            }
            return true;
          } catch (fallbackErr) {
            err = fallbackErr;
          }
        }

        if (selectedIdRef.current === targetSessionId) {
          setError(toErrorMessage(err));

          if (err instanceof ApiError && err.code === 'STREAM_INTERRUPTED') {
            await resyncSessionState(targetSessionId);
            return true;
          }

          if (isStaleUiError(err)) {
            await resyncSessionState(targetSessionId);
            return false;
          }

          if (isLlmPostSaveError(err) || userPersisted) {
            await resyncSessionState(targetSessionId);
            return true;
          }

          if (isSessionNotFoundError(err)) {
            try {
              const refreshed = await apiListSessions();
              setSessions(refreshed);
              resetActiveUi();
              const nextId = refreshed.length > 0 ? refreshed[0].id : null;
              setSelectedSessionId(nextId);
              if (!nextId) setMessages([]);
            } catch {
              // Ignore secondary refresh error
            }
            return false;
          }

          setMessages((prev) => prev.filter((m) => m.id !== tempId));
        }
        return false;
      } finally {
        if (streamAbortRef.current === abortController) {
          streamAbortRef.current = null;
        }
        if (selectedIdRef.current === targetSessionId) {
          setStreamingText('');
          setStreamStatus(null);
        }
        sendingRef.current = false;
        setSending(false);
      }
    },
    [applyPersistedUiOrState, cancelDebounceTimer, flushActiveState, resetActiveUi, resyncSessionState]
  );

  /**
   * Handles a declarative button click from `<DynamicUiRenderer />`, passing component ID,
   * action metadata, and the latest client state directly to the backend action loop.
   *
   * @param sourceComponentId - Node ID of the pressed button in `reactTree`.
   * @param action - Optional declarative action metadata from the button node.
   * @param fallbackLabel - Visible button label used when action metadata is omitted.
   */
  const triggerUiAction = useCallback(
    async (
      sourceComponentId: string,
      action: ReactUiAction | undefined,
      fallbackLabel: string
    ): Promise<void> => {
      const targetMsgId = activeUiMsgIdRef.current;
      if (!targetMsgId || sendingRef.current) return;

      cancelDebounceTimer();
      await saveChainRef.current.catch(() => undefined);

      const actionName = action?.name?.trim() || fallbackLabel;
      const displayLabel = `▶ ${fallbackLabel}`;
      await sendMessage(displayLabel, {
        messageId: targetMsgId,
        sourceComponentId,
        name: actionName,
        state: localUiStateRef.current,
        ...(action?.payload !== undefined ? { payload: action.payload } : {}),
      });
    },
    [cancelDebounceTimer, sendMessage]
  );

  const selectedSession = sessions.find((s) => s.id === selectedSessionId) ?? null;
  const activeUi: ActiveUiView | null =
    selectedSessionId && activeUiMessageId
      ? {
          messageId: activeUiMessageId,
          reactTree: activeReactTree,
          state: activeUiState,
          loading: loadingUi,
          saving: savingUiState,
          error: activeUiError,
        }
      : null;

  return {
    sessions,
    selectedSession,
    selectedSessionId,
    messages: selectedSessionId ? messages : [],
    activeUi,
    loadingSessions,
    loadingMessages: selectedSessionId ? loadingMessages : false,
    creating,
    deletingId,
    sending,
    streamingText: selectedSessionId ? streamingText : '',
    streamStatus: selectedSessionId ? streamStatus : null,
    error,
    clearError: () => setError(null),
    selectSession,
    createSession,
    deleteSession,
    sendMessage,
    updateActiveState,
    flushActiveState,
    reloadActiveUi,
    triggerUiAction,
  };
}
