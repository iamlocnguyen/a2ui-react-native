import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  ChatSession,
  createSession as apiCreateSession,
  deleteSession as apiDeleteSession,
  listSessions as apiListSessions,
} from '../services/chatApi';

interface SessionListProps {
  selectedSessionId: string | null;
  refreshSignal: number;
  onSelectSession: (
    session: ChatSession | null,
    options?: { skipMessagesFetch?: boolean }
  ) => void;
  onAfterSelect?: () => void;
  onAfterCreate?: () => void;
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Đã xảy ra lỗi không xác định.';
}

/**
 * Self-contained sidebar list owning chat session state (`sessions`, `loading`, `creating`,
 * `deletingId`, `error`) and calling `chatApi` directly for list/create/delete operations.
 *
 * Uses sibling `Pressable` elements (instead of nested `Pressable`s) so clicking delete/confirm controls
 * on React Native Web never triggers session selection by accident.
 *
 * @param props - Active session ID, external refresh signal, and selection callbacks.
 * @returns Rendered session list panel.
 */
export function SessionList({
  selectedSessionId,
  refreshSignal,
  onSelectSession,
  onAfterSelect,
  onAfterCreate,
}: SessionListProps) {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sessionsRef = useRef<ChatSession[]>([]);
  const selectedIdRef = useRef<string | null>(selectedSessionId);
  const creatingRef = useRef(false);
  const deletingIdRef = useRef<string | null>(null);
  const onSelectRef = useRef(onSelectSession);

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  useEffect(() => {
    selectedIdRef.current = selectedSessionId;
  }, [selectedSessionId]);

  useEffect(() => {
    onSelectRef.current = onSelectSession;
  }, [onSelectSession]);

  useEffect(() => {
    let cancelled = false;
    if (sessionsRef.current.length === 0) {
      setLoading(true);
    }

    apiListSessions()
      .then((data) => {
        if (cancelled) return;
        setSessions(data);
        const currentId = selectedIdRef.current;
        const matched = currentId ? data.find((s) => s.id === currentId) : undefined;
        const nextSession = matched ?? (data.length > 0 ? data[0] : null);
        if ((nextSession?.id ?? null) !== currentId) {
          onSelectRef.current(nextSession);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(toErrorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [refreshSignal]);

  const handleCreate = async () => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    setError(null);
    try {
      const created = await apiCreateSession();
      setSessions((prev) => [created, ...prev]);
      onSelectSession(created, { skipMessagesFetch: true });
      onAfterCreate?.();
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };

  const handleDelete = async (sessionId: string) => {
    if (deletingIdRef.current) return;
    deletingIdRef.current = sessionId;
    setDeletingId(sessionId);
    setError(null);
    try {
      await apiDeleteSession(sessionId);
      const nextSessions = sessionsRef.current.filter((s) => s.id !== sessionId);
      setSessions(nextSessions);
      if (selectedIdRef.current === sessionId) {
        onSelectSession(nextSessions.length > 0 ? nextSessions[0] : null);
      }
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      deletingIdRef.current = null;
      setDeletingId(null);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Phiên chat</Text>
        <Pressable
          style={[styles.newButton, creating && styles.newButtonDisabled]}
          disabled={creating}
          onPress={() => void handleCreate()}
        >
          <Text style={styles.newButtonText}>{creating ? 'Đang tạo...' : '+ Phiên mới'}</Text>
        </Pressable>
      </View>

      {error ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable style={styles.errorDismissBtn} onPress={() => setError(null)}>
            <Text style={styles.errorDismissText}>Đóng</Text>
          </Pressable>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator />
        </View>
      ) : (
        <FlatList
          data={sessions}
          keyExtractor={(item) => item.id}
          ListEmptyComponent={
            <Text style={styles.emptyText}>Chưa có phiên nào. Bấm &quot;+ Phiên mới&quot; để bắt đầu.</Text>
          }
          renderItem={({ item }) => {
            const active = item.id === selectedSessionId;
            const isDeleting = item.id === deletingId;
            const isConfirming = item.id === confirmId;

            return (
              <View style={[styles.item, active && styles.itemActive]}>
                <Pressable
                  style={styles.itemSelectArea}
                  onPress={() => {
                    setConfirmId(null);
                    onSelectSession(item);
                    onAfterSelect?.();
                  }}
                >
                  <Text style={[styles.itemTitle, active && styles.itemTitleActive]} numberOfLines={1}>
                    {item.title}
                  </Text>
                </Pressable>

                {isConfirming ? (
                  <View style={styles.confirmActions}>
                    <Pressable
                      style={[styles.confirmButton, isDeleting && styles.actionDisabled]}
                      disabled={isDeleting}
                      onPress={() => {
                        setConfirmId(null);
                        void handleDelete(item.id);
                      }}
                    >
                      <Text style={styles.confirmButtonText}>Xác nhận</Text>
                    </Pressable>
                    <Pressable
                      style={styles.cancelButton}
                      disabled={isDeleting}
                      onPress={() => setConfirmId(null)}
                    >
                      <Text style={styles.cancelButtonText}>Huỷ</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    style={[styles.deleteButton, isDeleting && styles.actionDisabled]}
                    disabled={isDeleting || deletingId !== null}
                    onPress={() => setConfirmId(item.id)}
                  >
                    <Text style={styles.deleteButtonText}>{isDeleting ? 'Đang xoá...' : 'Xoá'}</Text>
                  </Pressable>
                )}
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
    borderRightWidth: 1,
    borderRightColor: '#eceff5',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#eceff5',
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  newButton: {
    backgroundColor: '#4f46e5',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  newButtonDisabled: {
    backgroundColor: '#a5b4fc',
  },
  newButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  centered: {
    padding: 24,
    alignItems: 'center',
  },
  emptyText: {
    padding: 16,
    fontSize: 13,
    color: '#64748b',
    lineHeight: 20,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 10,
    marginTop: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  itemActive: {
    backgroundColor: '#eef2ff',
  },
  itemSelectArea: {
    flex: 1,
    paddingVertical: 6,
    marginRight: 8,
  },
  itemTitle: {
    fontSize: 14,
    color: '#334155',
  },
  itemTitleActive: {
    color: '#4338ca',
    fontWeight: '600',
  },
  deleteButton: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  deleteButtonText: {
    fontSize: 12,
    color: '#ef4444',
    fontWeight: '600',
  },
  confirmActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  confirmButton: {
    backgroundColor: '#ef4444',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  confirmButtonText: {
    fontSize: 12,
    color: '#ffffff',
    fontWeight: '600',
  },
  cancelButton: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  cancelButtonText: {
    fontSize: 12,
    color: '#334155',
    fontWeight: '600',
  },
  actionDisabled: {
    opacity: 0.5,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fef2f2',
    borderBottomWidth: 1,
    borderBottomColor: '#fecaca',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: '#b91c1c',
  },
  errorDismissBtn: {
    backgroundColor: '#fee2e2',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  errorDismissText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#991b1b',
  },
});
