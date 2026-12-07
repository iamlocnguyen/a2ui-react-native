import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChatSession } from '../services/chatApi';

interface SessionListProps {
  sessions: ChatSession[];
  selectedSessionId: string | null;
  loading: boolean;
  onCreate: () => void;
  onSelect: (sessionId: string) => void;
  onDelete: (sessionId: string) => void;
}

export function SessionList({
  sessions,
  selectedSessionId,
  loading,
  onCreate,
  onSelect,
  onDelete,
}: SessionListProps) {
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Phiên chat</Text>
        <Pressable style={styles.newButton} onPress={onCreate}>
          <Text style={styles.newButtonText}>+ Phiên mới</Text>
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
            return (
              <Pressable
                style={[styles.item, active && styles.itemActive]}
                onPress={() => onSelect(item.id)}
              >
                <Text style={[styles.itemTitle, active && styles.itemTitleActive]} numberOfLines={1}>
                  {item.title}
                </Text>
                <Pressable style={styles.deleteButton} onPress={() => onDelete(item.id)}>
                  <Text style={styles.deleteButtonText}>Xoá</Text>
                </Pressable>
              </Pressable>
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
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  itemActive: {
    backgroundColor: '#e0f2fe',
  },
  itemTitle: {
    flex: 1,
    fontSize: 14,
    color: '#334155',
    marginRight: 8,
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
});
