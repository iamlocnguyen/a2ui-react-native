import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChatMessage,
  ChatSession,
  createSession as apiCreateSession,
  deleteSession as apiDeleteSession,
  isLlmPostSaveError,
  isSessionNotFoundError,
  listMessages as apiListMessages,
  listSessions as apiListSessions,
  sendMessage as apiSendMessage,
} from '../services/chatApi';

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
 * React hook managing chat sessions, messages, and REST API operations.
 *
 * Uses straightforward React state paired with lightweight synchronous refs to:
 * - Prevent rapid double-click duplicate requests (`creatingRef`, `sendingRef`, `deletingIdRef`).
 * - Skip the redundant `GET /messages` immediately after creating a brand-new empty session (`skipFetchIdRef`).
 * - Guard against cross-session message leakage if the user switches sessions while a reply is in flight (`selectedIdRef`).
 * - Render optimistic user bubbles on send and roll them back (or reconcile on `LLM_*` post-save errors) cleanly.
 *
 * @returns Chat state values, loading/action flags, and memoized action handlers.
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

  // Refs track latest values synchronously so async callbacks and rapid clicks never read stale state.
  const sessionsRef = useRef<ChatSession[]>([]);
  const selectedIdRef = useRef<string | null>(null);
  const skipFetchIdRef = useRef<string | null>(null);
  const creatingRef = useRef(false);
  const deletingIdRef = useRef<string | null>(null);
  const sendingRef = useRef(false);

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    selectedIdRef.current = selectedSessionId;
  }, [selectedSessionId]);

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
    if (!selectedSessionId) return;

    // A newly created session is guaranteed empty; skip the redundant GET /messages fetch once.
    if (skipFetchIdRef.current === selectedSessionId) {
      skipFetchIdRef.current = null;
      return;
    }

    let cancelled = false;
    apiListMessages(selectedSessionId)
      .then((data) => {
        if (!cancelled) setMessages(data);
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
  }, [selectedSessionId]);

  /**
   * Switches the active chat session and clears any stale error banner.
   *
   * @param sessionId - Target session UUID to select.
   */
  const selectSession = useCallback((sessionId: string) => {
    if (sessionId === selectedIdRef.current) return;
    setError(null);
    setLoadingMessages(true);
    setSelectedSessionId(sessionId);
  }, []);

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
      return true;
    } catch (err) {
      setError(toErrorMessage(err));
      return false;
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  }, []);

  /**
   * Deletes a chat session via REST and selects the next remaining session if the deleted one was active.
   * Ignores overlapping delete calls while another delete is already in flight.
   *
   * @param sessionId - UUID of the session to delete.
   */
  const deleteSession = useCallback(async (sessionId: string): Promise<void> => {
    if (deletingIdRef.current) return;
    deletingIdRef.current = sessionId;
    setDeletingId(sessionId);
    setError(null);
    try {
      await apiDeleteSession(sessionId);
      const nextSessions = sessionsRef.current.filter((s) => s.id !== sessionId);
      setSessions(nextSessions);
      if (selectedIdRef.current === sessionId) {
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
  }, []);

  /**
   * Sends a user message in the currently selected session with optimistic UI.
   *
   * Appends a temporary user bubble immediately, then:
   * - On `201`: replaces the temp bubble with persisted `{ userMessage, aiMessage }` if still on the same session.
   * - On `LLM_*` post-save error: reconciles via `GET /messages` so the persisted user message stays visible, returning `true`.
   * - On `SESSION_NOT_FOUND`: refreshes the session list and returns `false`.
   * - On pre-save error: removes the temp bubble and returns `false` so the caller can restore the input text.
   *
   * @param content - Trimmed message text to send.
   * @returns `true` if the user message was persisted (keep input cleared), `false` otherwise.
   */
  const sendMessage = useCallback(async (content: string): Promise<boolean> => {
    const targetSessionId = selectedIdRef.current;
    if (!targetSessionId || sendingRef.current) return false;

    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticUser: ChatMessage = {
      id: tempId,
      sessionId: targetSessionId,
      role: 'user',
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
  }, []);

  const selectedSession = sessions.find((s) => s.id === selectedSessionId) ?? null;

  return {
    sessions,
    selectedSession,
    selectedSessionId,
    messages: selectedSessionId ? messages : [],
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
  };
}
