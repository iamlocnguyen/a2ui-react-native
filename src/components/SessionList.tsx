import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChatSession } from '../services/chatApi';

interface SessionListProps {
  sessions: ChatSession[];
  selectedSessionId: string | null;
  loading: boolean;
  creating: boolean;
  deletingId: string | null;
  onCreate: () => void;
  onSelect: (sessionId: string) => void;
  onDelete: (sessionId: string) => void;
}

/**
 * Sidebar list displaying chat sessions with a create button and inline 2-step delete confirmation.
 *
 * Uses sibling `Pressable` elements (instead of nested `Pressable`s) so clicking delete/confirm controls
 * on React Native Web never triggers session selection by accident.
 *
 * @param props - Session data, loading/action flags, and callbacks from `useChat`.
 * @returns Rendered session list panel.
 */
export function SessionList({
  sessions,
  selectedSessionId,
  loading,
  creating,
  deletingId,
  onCreate,
  onSelect,
  onDelete,
}: SessionListProps) {
  const [confirmId, setConfirmId] = useState<string | null>(null);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Phiên chat</Text>
        <Pressable
          style={[styles.newButton, creating && styles.newButtonDisabled]}
          disabled={creating}
          onPress={onCreate}
        >
          <Text style={styles.newButtonText}>{creating ? 'Đang tạo...' : '+ Phiên mới'}</Text>
        </Pressable>
      </View>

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
                    onSelect(item.id);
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
                        onDelete(item.id);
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
    backgroundColor: '#f8fafc',
    borderRightWidth: 1,
    borderRightColor: '#e2e8f0',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  newButton: {
    backgroundColor: '#2563eb',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  newButtonDisabled: {
    backgroundColor: '#93c5fd',
  },
  newButtonText: {
    color: '#ffffff',
    fontSize: 13,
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
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  itemActive: {
    backgroundColor: '#e0f2fe',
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
    color: '#0369a1',
    fontWeight: '600',
  },
  deleteButton: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  deleteButtonText: {
    fontSize: 12,
    color: '#dc2626',
    fontWeight: '600',
  },
  confirmActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  confirmButton: {
    backgroundColor: '#dc2626',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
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
    borderRadius: 4,
  },
  cancelButtonText: {
    fontSize: 12,
    color: '#334155',
    fontWeight: '600',
  },
  actionDisabled: {
    opacity: 0.5,
  },
});
