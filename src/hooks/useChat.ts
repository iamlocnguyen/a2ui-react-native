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

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Đã xảy ra lỗi không xác định.';
}

export function useChat() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const busyRef = useRef(false);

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

  const selectSession = useCallback(
    (sessionId: string) => {
      if (sessionId === selectedSessionId) return;
      setError(null);
      setLoadingMessages(true);
      setSelectedSessionId(sessionId);
    },
    [selectedSessionId]
  );

  const createSession = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setError(null);
    try {
      const created = await apiCreateSession();
      setSessions((prev) => [created, ...prev]);
      setSelectedSessionId(created.id);
      setMessages([]);
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      busyRef.current = false;
    }
  }, []);

  const deleteSession = useCallback(
    async (sessionId: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setError(null);
      try {
        await apiDeleteSession(sessionId);
        setSessions((prev) => {
          const next = prev.filter((s) => s.id !== sessionId);
          if (selectedSessionId === sessionId) {
            const nextId = next.length > 0 ? next[0].id : null;
            setSelectedSessionId(nextId);
            if (!nextId) setMessages([]);
          }
          return next;
        });
      } catch (err) {
        setError(toErrorMessage(err));
      } finally {
        busyRef.current = false;
      }
    },
    [selectedSessionId]
  );

  const sendMessage = useCallback(
    async (content: string): Promise<boolean> => {
      if (!selectedSessionId || busyRef.current) return false;
      const targetSessionId = selectedSessionId;
      busyRef.current = true;
      setSending(true);
      setError(null);
      try {
        const result = await apiSendMessage(targetSessionId, content);
        setMessages((prev) => [...prev, result.userMessage, result.aiMessage]);
        return true;
      } catch (err) {
        setError(toErrorMessage(err));
        if (isLlmPostSaveError(err)) {
          try {
            const synced = await apiListMessages(targetSessionId);
            setMessages(synced);
          } catch {
            // Keep existing error banner if sync fails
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
        }
        return false;
      } finally {
        setSending(false);
        busyRef.current = false;
      }
    },
    [selectedSessionId]
  );

  const selectedSession = sessions.find((s) => s.id === selectedSessionId) ?? null;

  return {
    sessions,
    selectedSession,
    selectedSessionId,
    messages: selectedSessionId ? messages : [],
    loadingSessions,
    loadingMessages,
    sending,
    error,
    clearError: () => setError(null),
    selectSession,
    createSession,
    deleteSession,
    sendMessage,
  };
}
