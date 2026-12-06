import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChatSession,
  UserDatabaseInfo,
  closeChatSession,
  listChatSessions,
  listDatabases,
  openChatSession,
} from '../services/chatSessionApi';
import { HttpError, RequestCancelledError } from '../services/http';

export function useChatSessions() {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSession, setActiveSession] = useState<ChatSession | null>(null);
  const [databases, setDatabases] = useState<UserDatabaseInfo[]>([]);
  const [selectedDbKey, setSelectedDbKeyState] = useState<string>('dev');
  const [loadingList, setLoadingList] = useState(true);
  const [opening, setOpening] = useState(false);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Synchronous guards prevent double-tap duplicate session creation before React state updates
  const openingRef = useRef(false);
  const pendingIdempotencyKeyRef = useRef<string | null>(null);
  const listSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const activeControllersRef = useRef<Set<AbortController>>(new Set());

  const trackController = useCallback((controller: AbortController) => {
    activeControllersRef.current.add(controller);
    return () => {
      activeControllersRef.current.delete(controller);
    };
  }, []);

  const setSelectedDbKey = useCallback((dbKey: string) => {
    pendingIdempotencyKeyRef.current = null;
    setSelectedDbKeyState(dbKey);
  }, []);

  const refreshDatabases = useCallback(async () => {
    const controller = new AbortController();
    const untrack = trackController(controller);
    try {
      const list = await listDatabases({ signal: controller.signal });
      if (mountedRef.current) {
        setDatabases(list);
      }
    } catch {
      // Non-fatal: falls back to default 'dev' database
    } finally {
      untrack();
    }
  }, [trackController]);

  const refreshSessions = useCallback(async () => {
    const seq = ++listSeqRef.current;
    const controller = new AbortController();
    const untrack = trackController(controller);

    setLoadingList(true);
    try {
      const list = await listChatSessions({ page: 0, size: 20, signal: controller.signal });
      if (!mountedRef.current || seq !== listSeqRef.current) {
        return;
      }
      setSessions(list);
    } catch (err) {
      if (err instanceof RequestCancelledError || !mountedRef.current || seq !== listSeqRef.current) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Không tải được danh sách phiên chat.');
    } finally {
      untrack();
      if (mountedRef.current && seq === listSeqRef.current) {
        setLoadingList(false);
      }
    }
  }, [trackController]);

  const openSession = useCallback(
    async (rawTitle?: string): Promise<ChatSession | null> => {
      if (openingRef.current) {
        return null;
      }
      openingRef.current = true;
      setOpening(true);
      setError(null);

      // Keep the same Idempotency-Key across transient network/timeout retries
      if (!pendingIdempotencyKeyRef.current) {
        pendingIdempotencyKeyRef.current = randomUUID();
      }
      const idempotencyKey = pendingIdempotencyKeyRef.current;

      const controller = new AbortController();
      const untrack = trackController(controller);

      try {
        const trimmed = rawTitle?.trim();
        const created = await openChatSession({
          title: trimmed && trimmed.length > 0 ? trimmed : undefined,
          dbKey: selectedDbKey,
          idempotencyKey,
          signal: controller.signal,
        });
        pendingIdempotencyKeyRef.current = null;
        if (!mountedRef.current) {
          return null;
        }
        setActiveSession(created);
        setSessions((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
        return created;
      } catch (err) {
        if (err instanceof HttpError && err.status >= 400 && err.status < 500) {
          // Definitive client error: reset key so next edit/retry starts fresh
          pendingIdempotencyKeyRef.current = null;
        }
        if (!(err instanceof RequestCancelledError) && mountedRef.current) {
          setError(err instanceof Error ? err.message : 'Không tạo được phiên chat.');
        }
        return null;
      } finally {
        untrack();
        openingRef.current = false;
        if (mountedRef.current) {
          setOpening(false);
        }
      }
    },
    [selectedDbKey, trackController]
  );

  const closeSession = useCallback(
    async (id: string): Promise<ChatSession | null> => {
      if (closingId === id) {
        return null;
      }
      setClosingId(id);
      setError(null);

      const controller = new AbortController();
      const untrack = trackController(controller);
      try {
        const updated = await closeChatSession(id, { signal: controller.signal });
        if (!mountedRef.current) {
          return null;
        }
        setSessions((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        setActiveSession((prev) => (prev?.id === updated.id ? updated : prev));
        return updated;
      } catch (err) {
        if (!(err instanceof RequestCancelledError) && mountedRef.current) {
          setError(err instanceof Error ? err.message : 'Không đóng được phiên chat.');
        }
        return null;
      } finally {
        untrack();
        if (mountedRef.current) {
          setClosingId(null);
        }
      }
    },
    [closingId, trackController]
  );

  const markSessionClosed = useCallback((id: string, closedAt: string | null) => {
    setSessions((prev) =>
      prev.map((item) =>
        item.id === id && item.status !== 'CLOSED'
          ? { ...item, status: 'CLOSED', closedAt: closedAt ?? item.closedAt }
          : item
      )
    );
    setActiveSession((prev) =>
      prev && prev.id === id && prev.status !== 'CLOSED'
        ? { ...prev, status: 'CLOSED', closedAt: closedAt ?? prev.closedAt }
        : prev
    );
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const seq = ++listSeqRef.current;
    const controller = new AbortController();
    const controllers = activeControllersRef.current;
    controllers.add(controller);

    void listDatabases({ signal: controller.signal })
      .then((dbs) => {
        if (mountedRef.current) {
          setDatabases(dbs);
        }
      })
      .catch(() => {
        // Non-fatal: default 'dev' remains active
      });

    void listChatSessions({ page: 0, size: 20, signal: controller.signal })
      .then((list) => {
        if (mountedRef.current && seq === listSeqRef.current) {
          setSessions(list);
        }
      })
      .catch((err) => {
        if (!(err instanceof RequestCancelledError) && mountedRef.current && seq === listSeqRef.current) {
          setError(err instanceof Error ? err.message : 'Không tải được danh sách phiên chat.');
        }
      })
      .finally(() => {
        controllers.delete(controller);
        if (mountedRef.current && seq === listSeqRef.current) {
          setLoadingList(false);
        }
      });

    return () => {
      mountedRef.current = false;
      controllers.forEach((ctrl) => ctrl.abort());
      controllers.clear();
    };
  }, []);

  return {
    sessions,
    activeSession,
    setActiveSession,
    databases,
    selectedDbKey,
    setSelectedDbKey,
    loadingList,
    opening,
    closingId,
    error,
    openSession,
    closeSession,
    markSessionClosed,
    refreshSessions,
    refreshDatabases,
  };
}
