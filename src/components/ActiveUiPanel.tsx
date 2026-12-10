import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ReactTree, ReactUiAction } from '../services/chatApi';
import { DynamicUiRenderer, StateChangeKind } from './DynamicUiRenderer';

export interface ActiveUiPanelProps {
  messageId: string;
  reactTree: ReactTree | null;
  state: Record<string, unknown>;
  loading: boolean;
  saving: boolean;
  error: string | null;
  onChangeState: (bindPath: string, value: unknown, kind: StateChangeKind) => void;
  onFlushState: () => void;
  onAction: (action: ReactUiAction | undefined, fallbackLabel: string) => void;
}

/**
 * Collapsible panel displaying the active dynamic UI (`reactTree`) for the latest AI message with
 * `hasUi = true` in the current session.
 *
 * Mounts `<DynamicUiRenderer key={messageId} />` so live state updates never remount input fields
 * or steal keyboard focus while typing.
 *
 * @param props - Active UI tree, live state, sync flags, and interaction callbacks.
 * @returns Collapsible Active UI panel above the chat composer.
 */
export function ActiveUiPanel({
  messageId,
  reactTree,
  state,
  loading,
  saving,
  error,
  onChangeState,
  onFlushState,
  onAction,
}: ActiveUiPanelProps) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.headerTitle}>Giao diện tương tác</Text>
          {loading ? (
            <ActivityIndicator size="small" color="#2563eb" />
          ) : saving ? (
            <Text style={styles.statusSaving}>Đang lưu...</Text>
          ) : (
            <Text style={styles.statusSaved}>Đã đồng bộ</Text>
          )}
        </View>
        <Pressable
          style={styles.toggleButton}
          onPress={() => setCollapsed((prev) => !prev)}
          accessibilityLabel={collapsed ? 'Mở rộng giao diện tương tác' : 'Thu gọn giao diện tương tác'}
        >
          <Text style={styles.toggleButtonText}>{collapsed ? 'Mở rộng' : 'Thu gọn'}</Text>
        </Pressable>
      </View>

      {error ? (
        <View style={styles.errorRow}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={onFlushState}>
            <Text style={styles.retryText}>Thử lại</Text>
          </Pressable>
        </View>
      ) : null}

      {!collapsed ? (
        <ScrollView
          style={styles.bodyScroll}
          contentContainerStyle={styles.bodyContent}
          keyboardShouldPersistTaps="handled"
        >
          {loading && !reactTree ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="small" color="#475569" />
              <Text style={styles.loadingText}>Đang tải giao diện...</Text>
            </View>
          ) : reactTree ? (
            <DynamicUiRenderer
              key={messageId}
              node={reactTree.root}
              state={state}
              onChangeState={onChangeState}
              onFlushState={onFlushState}
              onAction={onAction}
            />
          ) : null}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderTopWidth: 1,
    borderTopColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
    maxHeight: 340,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  statusSaving: {
    fontSize: 11,
    color: '#b45309',
    fontWeight: '600',
  },
  statusSaved: {
    fontSize: 11,
    color: '#15803d',
    fontWeight: '600',
  },
  toggleButton: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#e2e8f0',
  },
  toggleButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fef2f2',
    borderBottomWidth: 1,
    borderBottomColor: '#fecaca',
    paddingHorizontal: 14,
    paddingVertical: 6,
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: '#b91c1c',
  },
  retryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#991b1b',
  },
  bodyScroll: {
    flexGrow: 0,
  },
  bodyContent: {
    padding: 12,
  },
  loadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  loadingText: {
    fontSize: 13,
    color: '#475569',
  },
});
