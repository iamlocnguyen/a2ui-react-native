import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ActiveUiView } from '../hooks/useChat';
import { ReactUiAction } from '../services/chatApi';
import { DynamicUiRenderer, StateChangeKind } from './DynamicUiRenderer';

export interface ActiveUiPanelProps {
  activeUi: ActiveUiView | null;
  busy?: boolean;
  onChangeState: (bindPath: string, value: unknown, kind: StateChangeKind) => void;
  onFlushState: () => void;
  onReload: () => void;
  onAction: (
    sourceComponentId: string,
    action: ReactUiAction | undefined,
    fallbackLabel: string
  ) => void;
}

/**
 * Dedicated fixed dynamic-UI region that mounts the latest backend-returned `reactTree` and live
 * `chat_state`.
 *
 * Whenever the backend returns a newer UI (`activeUi.messageId` changes), React unmounts the old
 * `<DynamicUiRenderer />` and mounts the replacement cleanly via `key={activeUi.messageId}`.
 * When no UI exists in the current session, displays a clean placeholder waiting for `/edit-ui`.
 *
 * @param props - Current active UI view (or `null` when empty) and state/sync/action callbacks.
 * @returns Full-height interactive UI canvas region.
 */
export function ActiveUiPanel({
  activeUi,
  busy = false,
  onChangeState,
  onFlushState,
  onReload,
  onAction,
}: ActiveUiPanelProps) {
  const handleRetry = () => {
    if (activeUi && !activeUi.reactTree) {
      onReload();
    } else {
      onFlushState();
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Giao diện tương tác</Text>
        {activeUi ? (
          busy ? (
            <View style={[styles.statusPill, styles.statusPillLoading]}>
              <ActivityIndicator size="small" color="#4f46e5" />
              <Text style={styles.statusLoadingText}>AI đang xử lý...</Text>
            </View>
          ) : activeUi.loading ? (
            <View style={[styles.statusPill, styles.statusPillLoading]}>
              <ActivityIndicator size="small" color="#4f46e5" />
              <Text style={styles.statusLoadingText}>Đang tải...</Text>
            </View>
          ) : activeUi.saving ? (
            <View style={[styles.statusPill, styles.statusPillSaving]}>
              <View style={[styles.statusDot, styles.statusDotSaving]} />
              <Text style={styles.statusSavingText}>Đang lưu...</Text>
            </View>
          ) : (
            <View style={[styles.statusPill, styles.statusPillSaved]}>
              <View style={[styles.statusDot, styles.statusDotSaved]} />
              <Text style={styles.statusSavedText}>Đã đồng bộ</Text>
            </View>
          )
        ) : null}
      </View>

      {activeUi?.error ? (
        <View style={styles.errorRow}>
          <Text style={styles.errorText}>{activeUi.error}</Text>
          <Pressable style={styles.retryButton} onPress={handleRetry}>
            <Text style={styles.retryText}>Thử lại</Text>
          </Pressable>
        </View>
      ) : null}

      <ScrollView
        style={styles.bodyScroll}
        contentContainerStyle={styles.bodyContent}
        keyboardShouldPersistTaps="handled"
      >
        {!activeUi ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyBadge}>
              <Text style={styles.emptyBadgeText}>A2UI</Text>
            </View>
            <Text style={styles.emptyTitle}>Chưa có giao diện động</Text>
            <Text style={styles.emptyDescription}>
              Trò chuyện tự nhiên (ví dụ &ldquo;Tạo form đặt vé&rdquo;) hoặc dùng /edit-ui để AI dựng
              giao diện tại đây. Khi có bản mới, giao diện cũ sẽ tự động được thay thế.
            </Text>
          </View>
        ) : activeUi.loading && !activeUi.reactTree ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="small" color="#4f46e5" />
            <Text style={styles.loadingText}>Đang tải giao diện...</Text>
          </View>
        ) : activeUi.reactTree ? (
          <View style={styles.canvasWrapper}>
            <DynamicUiRenderer
              key={activeUi.messageId}
              node={activeUi.reactTree.root}
              state={activeUi.state}
              disabled={busy}
              onChangeState={onChangeState}
              onFlushState={onFlushState}
              onAction={onAction}
            />
            <Text style={styles.footerHint}>
              Giao diện mới từ backend sẽ tự thay thế tại đây
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f6f7fb',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusPillSaved: {
    backgroundColor: '#ecfdf5',
  },
  statusPillSaving: {
    backgroundColor: '#fffbeb',
  },
  statusPillLoading: {
    backgroundColor: '#eef2ff',
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusDotSaved: {
    backgroundColor: '#10b981',
  },
  statusDotSaving: {
    backgroundColor: '#f59e0b',
  },
  statusSavedText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#059669',
  },
  statusSavingText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#d97706',
  },
  statusLoadingText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4f46e5',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fef2f2',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fecaca',
    marginHorizontal: 16,
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: '#b91c1c',
    lineHeight: 18,
  },
  retryButton: {
    backgroundColor: '#fee2e2',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  retryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#991b1b',
  },
  bodyScroll: {
    flex: 1,
  },
  bodyContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 24,
    flexGrow: 1,
  },
  canvasWrapper: {
    gap: 14,
  },
  footerHint: {
    fontSize: 12,
    color: '#94a3b8',
    textAlign: 'center',
    marginTop: 4,
  },
  emptyCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
    gap: 10,
  },
  emptyBadge: {
    backgroundColor: '#eef2ff',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  emptyBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4f46e5',
    letterSpacing: 0.4,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  emptyDescription: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 20,
  },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    marginTop: 12,
    gap: 10,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 2,
  },
  loadingText: {
    fontSize: 14,
    color: '#475569',
    fontWeight: '500',
  },
});
