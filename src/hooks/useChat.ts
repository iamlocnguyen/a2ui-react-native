import { useCallback, useEffect, useRef, useState } from 'react';
import { StateChangeKind } from '../components/DynamicUiRenderer';
import {
  ChatMessage,
  ChatSession,
  ReactTree,
  ReactUiAction,
  createSession as apiCreateSession,
  deleteSession as apiDeleteSession,
  getState as apiGetState,
  getUi as apiGetUi,
  isLlmPostSaveError,
  isSessionNotFoundError,
  isVersionConflictError,
  listMessages as apiListMessages,
  listSessions as apiListSessions,
  replaceState as apiReplaceState,
  sendMessage as apiSendMessage,
} from '../services/chatApi';
import { getByPath, isStateValueEqual, mergeDirtyPaths, setByPath } from '../utils/statePath';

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
 * React hook managing chat sessions, messages, active dynamic UI (`reactTree`), and debounced
 * optimistic-lock `PUT /state` persistence.
 *
 * Uses straightforward React state paired with synchronous refs to:
 * - Prevent rapid double-click duplicate requests (`creatingRef`, `sendingRef`, `deletingIdRef`).
 * - Skip redundant `GET /messages` immediately after creating an empty session (`skipFetchIdRef`).
 * - Guard against cross-session message/UI leakage when switching sessions (`selectedIdRef`).
 * - Synchronize user edits on the active UI via local-first state + trailing debounce +
 *   sequential `PUT /state` queue + bounded `409 VERSION_CONFLICT` merge recovery.
 *
 * @returns Chat state values, active UI state, loading/action flags, and memoized handlers.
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

  const activeUiMsgIdRef = useRef<string | null>(null);
  const localUiStateRef = useRef<Record<string, unknown>>({});
  const uiStateVersionRef = useRef<number>(0);
  const dirtyPathsRef = useRef<Set<string>>(new Set());
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingStateRef = useRef(false);
  const pendingFlushRef = useRef(false);
  const activeUiErrorRef = useRef<string | null>(null);
  const flushFnRef = useRef<(() => Promise<void>) | null>(null);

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

  const resetActiveUi = useCallback(() => {
    cancelDebounceTimer();
    activeUiMsgIdRef.current = null;
    localUiStateRef.current = {};
    uiStateVersionRef.current = 0;
    dirtyPathsRef.current.clear();
    pendingFlushRef.current = false;
    activeUiErrorRef.current = null;
    setActiveUiMessageId(null);
    setActiveReactTree(null);
    setActiveUiState({});
    setLoadingUi(false);
    setSavingUiState(false);
    setActiveUiError(null);
  }, [cancelDebounceTimer]);

  // Ensure any pending debounce timer is cleared on unmount to avoid leaks or post-unmount writes.
  useEffect(() => cancelDebounceTimer, [cancelDebounceTimer]);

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

        activeUiMsgIdRef.current = latestUiMsg.id;
        setActiveUiMessageId(latestUiMsg.id);
        setActiveReactTree(null);
        setActiveUiState({});
        setActiveUiError(null);
        activeUiErrorRef.current = null;
        setLoadingUi(true);
        try {
          const [uiRes, stateRes] = await Promise.all([
            apiGetUi(selectedSessionId, latestUiMsg.id),
            apiGetState(selectedSessionId, latestUiMsg.id),
          ]);
          if (cancelled || selectedIdRef.current !== selectedSessionId) return;
          activeUiMsgIdRef.current = uiRes.messageId;
          localUiStateRef.current = stateRes.state;
          uiStateVersionRef.current = stateRes.version;
          dirtyPathsRef.current.clear();
          setActiveUiMessageId(uiRes.messageId);
          setActiveReactTree(uiRes.reactTree);
          setActiveUiState(stateRes.state);
        } catch (err) {
          if (!cancelled && selectedIdRef.current === selectedSessionId) {
            const msg = toErrorMessage(err);
            activeUiErrorRef.current = msg;
            setActiveUiError(msg);
          }
        } finally {
          if (!cancelled && selectedIdRef.current === selectedSessionId) {
            setLoadingUi(false);
          }
        }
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
  }, [selectedSessionId, cancelDebounceTimer]);

  /**
   * Flushes any locally modified `chat_state` values to `PUT /state` sequentially.
   *
   * On `409 VERSION_CONFLICT`, fetches the latest server state via `GET /state`, merges only the
   * user's dirty binding paths onto the server state (preserving concurrent `/edit-state` updates
   * on other keys), and retries `PUT /state` at most once.
   */
  const flushActiveState = useCallback(async (): Promise<void> => {
    cancelDebounceTimer();
    const targetSessionId = selectedIdRef.current;
    const targetMsgId = activeUiMsgIdRef.current;
    if (!targetSessionId || !targetMsgId) return;
    if (dirtyPathsRef.current.size === 0 && !activeUiErrorRef.current) return;

    if (savingStateRef.current) {
      pendingFlushRef.current = true;
      return;
    }

    savingStateRef.current = true;
    setSavingUiState(true);
    activeUiErrorRef.current = null;
    setActiveUiError(null);

    const snapshotState = localUiStateRef.current;
    const snapshotDirty = new Set(dirtyPathsRef.current);

    const clearUnchangedDirtyKeys = (sentState: Record<string, unknown>, sentDirty: Set<string>) => {
      for (const path of sentDirty) {
        if (isStateValueEqual(getByPath(sentState, path), getByPath(localUiStateRef.current, path))) {
          dirtyPathsRef.current.delete(path);
        }
      }
    };

    try {
      const saved = await apiReplaceState(
        targetSessionId,
        targetMsgId,
        uiStateVersionRef.current,
        snapshotState
      );
      if (selectedIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMsgId) {
        uiStateVersionRef.current = saved.version;
        clearUnchangedDirtyKeys(snapshotState, snapshotDirty);
      }
    } catch (err) {
      if (selectedIdRef.current !== targetSessionId || activeUiMsgIdRef.current !== targetMsgId) {
        return;
      }
      if (isVersionConflictError(err)) {
        try {
          const latest = await apiGetState(targetSessionId, targetMsgId);
          if (selectedIdRef.current !== targetSessionId || activeUiMsgIdRef.current !== targetMsgId) {
            return;
          }
          const retryDirty = new Set(dirtyPathsRef.current);
          const merged = mergeDirtyPaths(latest.state, localUiStateRef.current, retryDirty);
          const retried = await apiReplaceState(targetSessionId, targetMsgId, latest.version, merged);
          if (selectedIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMsgId) {
            uiStateVersionRef.current = retried.version;
            localUiStateRef.current = merged;
            setActiveUiState(merged);
            clearUnchangedDirtyKeys(merged, retryDirty);
          }
        } catch (retryErr) {
          if (selectedIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMsgId) {
            const msg = toErrorMessage(retryErr);
            activeUiErrorRef.current = msg;
            setActiveUiError(msg);
          }
        }
      } else {
        const msg = toErrorMessage(err);
        activeUiErrorRef.current = msg;
        setActiveUiError(msg);
      }
    } finally {
      savingStateRef.current = false;
      if (selectedIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMsgId) {
        setSavingUiState(false);
        if (pendingFlushRef.current && dirtyPathsRef.current.size > 0) {
          pendingFlushRef.current = false;
          void flushFnRef.current?.();
        } else {
          pendingFlushRef.current = false;
        }
      } else {
        pendingFlushRef.current = false;
      }
    }
  }, [cancelDebounceTimer]);

  useEffect(() => {
    flushFnRef.current = flushActiveState;
  }, [flushActiveState]);

  /**
   * Retries loading `GET /ui` and `GET /state` for the current active UI message when initial
   * hydration failed (e.g. transient network error). Guards against stale session or UI switches.
   */
  const reloadActiveUi = useCallback(async (): Promise<void> => {
    const targetSessionId = selectedIdRef.current;
    const targetMsgId = activeUiMsgIdRef.current;
    if (!targetSessionId || !targetMsgId) return;

    setLoadingUi(true);
    activeUiErrorRef.current = null;
    setActiveUiError(null);
    try {
      const [uiRes, stateRes] = await Promise.all([
        apiGetUi(targetSessionId, targetMsgId),
        apiGetState(targetSessionId, targetMsgId),
      ]);
      if (selectedIdRef.current !== targetSessionId || activeUiMsgIdRef.current !== targetMsgId) {
        return;
      }
      localUiStateRef.current = stateRes.state;
      uiStateVersionRef.current = stateRes.version;
      dirtyPathsRef.current.clear();
      setActiveReactTree(uiRes.reactTree);
      setActiveUiState(stateRes.state);
    } catch (err) {
      if (selectedIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMsgId) {
        const msg = toErrorMessage(err);
        activeUiErrorRef.current = msg;
        setActiveUiError(msg);
      }
    } finally {
      if (selectedIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMsgId) {
        setLoadingUi(false);
      }
    }
  }, []);

  /**
   * Updates a bound field in local UI state immediately and schedules a debounced `PUT /state`.
   *
   * @param bindPath - Dot-separated state path from `ReactUiNode.bind`.
   * @param value - New field value entered by the user.
   * @param kind - `'text'` (400ms debounce) or `'discrete'` (180ms debounce for switch/select).
   */
  const updateActiveState = useCallback(
    (bindPath: string, value: unknown, kind: StateChangeKind) => {
      if (!selectedIdRef.current || !activeUiMsgIdRef.current) return;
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
   * Switches the active chat session and clears any stale error banner.
   *
   * @param sessionId - Target session UUID to select.
   */
  const selectSession = useCallback(
    (sessionId: string) => {
      if (sessionId === selectedIdRef.current) return;
      resetActiveUi();
      setError(null);
      setLoadingMessages(true);
      setSelectedSessionId(sessionId);
    },
    [resetActiveUi]
  );

  /**
   * Creates a new chat session via REST, selects it immediately, and skips the redundant history fetch.
   * Ignores overlapping invocations while a create request is already in flight.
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
  }, [resetActiveUi]);

  /**
   * Deletes a chat session via REST and selects the next remaining session if the deleted one was active.
   * Ignores overlapping delete calls while another delete is already in flight.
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
    [resetActiveUi]
  );

  /**
   * Sends a user message in the currently selected session with optimistic UI.
   *
   * Flushes any pending local `chat_state` edits first so `/edit-ui` or `/edit-state` commands
   * always see the user's latest input. Updates the active dynamic UI immediately when the backend
   * returns `ui` (containing `reactTree`) or `state`.
   *
   * @param content - Trimmed message text to send.
   * @returns `true` if the user message was persisted (keep input cleared), `false` otherwise.
   */
  const sendMessage = useCallback(
    async (content: string): Promise<boolean> => {
      const targetSessionId = selectedIdRef.current;
      if (!targetSessionId || sendingRef.current) return false;

      // Flush pending local state edits before sending so /edit-state or /edit-ui sees fresh DB state.
      if (dirtyPathsRef.current.size > 0) {
        await flushActiveState();
      }

      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const optimisticUser: ChatMessage = {
        id: tempId,
        sessionId: targetSessionId,
        role: 'USER',
        content,
        createdAt: new Date().toISOString(),
      };

      sendingRef.current = true;
      setSending(true);
      setError(null);
      setMessages((prev) => [...prev, optimisticUser]);

      try {
        const result = await apiSendMessage(targetSessionId, content);
        if (selectedIdRef.current === targetSessionId) {
          setMessages((prev) => [
            ...prev.filter((m) => m.id !== tempId),
            result.userMessage,
            result.aiMessage,
          ]);

          if (result.ui) {
            cancelDebounceTimer();
            dirtyPathsRef.current.clear();
            activeUiMsgIdRef.current = result.ui.messageId;
            const nextState = result.state?.state ?? {};
            const nextVersion = result.state?.version ?? 0;
            localUiStateRef.current = nextState;
            uiStateVersionRef.current = nextVersion;
            setActiveUiMessageId(result.ui.messageId);
            setActiveReactTree(result.ui.reactTree);
            setActiveUiState(nextState);
            setActiveUiError(null);
            setLoadingUi(false);
          } else if (result.state) {
            cancelDebounceTimer();
            dirtyPathsRef.current.clear();
            localUiStateRef.current = result.state.state;
            uiStateVersionRef.current = result.state.version;
            setActiveUiState(result.state.state);
            setActiveUiError(null);
          }
        }
        return true;
      } catch (err) {
        setError(toErrorMessage(err));

        if (isLlmPostSaveError(err)) {
          if (selectedIdRef.current === targetSessionId) {
            try {
              const synced = await apiListMessages(targetSessionId);
              if (selectedIdRef.current === targetSessionId) {
                setMessages(synced);
              }
            } catch {
              // Keep existing error banner if sync fails
            }
          }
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

        if (selectedIdRef.current === targetSessionId) {
          setMessages((prev) => prev.filter((m) => m.id !== tempId));
        }
        return false;
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
    },
    [cancelDebounceTimer, flushActiveState, resetActiveUi]
  );

  /**
   * Handles a declarative button action from `<DynamicUiRenderer />` by flushing local state first
   * and sending a safe, human-readable chat message (no dynamic code execution).
   *
   * @param action - Optional declarative action metadata from the button node.
   * @param fallbackLabel - Visible button label used when action metadata is omitted.
   */
  const triggerUiAction = useCallback(
    async (action: ReactUiAction | undefined, fallbackLabel: string): Promise<void> => {
      await flushActiveState();
      const payloadText =
        typeof action?.payload === 'object' &&
        action.payload !== null &&
        typeof (action.payload as { text?: unknown }).text === 'string'
          ? (action.payload as { text: string }).text.trim()
          : '';
      const messageText =
        payloadText.length > 0
          ? payloadText
          : `Thực hiện hành động: ${action?.name ?? fallbackLabel}`;
      await sendMessage(messageText);
    },
    [flushActiveState, sendMessage]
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
