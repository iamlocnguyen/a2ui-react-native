import { useCallback, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ChatSession, UserDatabaseInfo } from '../services/chatSessionApi';
import { color, elevation, font, hit, radius, space } from '../theme/tokens';
import { formatRelativeTime, truncateTitle } from './uiLogic';

interface SessionsPanelProps {
  variant: 'sidebar' | 'sheet';
  sessions: ChatSession[];
  activeSession: ChatSession | null;
  loadingList: boolean;
  opening: boolean;
  closingId: string | null;
  error: string | null;
  apiUrl: string;
  databases?: UserDatabaseInfo[];
  selectedDbKey?: string;
  onSelectDbKey?: (dbKey: string) => void;
  onCreateSession: (title: string) => Promise<ChatSession | null>;
  onSelectSession: (session: ChatSession) => void;
  onCloseSession: (sessionId: string) => Promise<ChatSession | null>;
  onRefresh: () => Promise<void>;
  onDismiss?: () => void;
}

export function SessionsPanel({
  variant,
  sessions,
  activeSession,
  loadingList,
  opening,
  closingId,
  error,
  apiUrl,
  databases = [],
  selectedDbKey = 'dev',
  onSelectDbKey,
  onCreateSession,
  onSelectSession,
  onCloseSession,
  onRefresh,
  onDismiss,
}: SessionsPanelProps) {
  const [titleInput, setTitleInput] = useState('');
  const isSheet = variant === 'sheet';

  const handleCreate = useCallback(async () => {
    const created = await onCreateSession(titleInput);
    if (created) {
      setTitleInput('');
      if (isSheet) {
        onDismiss?.();
      }
    }
  }, [isSheet, onCreateSession, onDismiss, titleInput]);

  const handleSelect = useCallback(
    (item: ChatSession) => {
      onSelectSession(item);
      if (isSheet) {
        onDismiss?.();
      }
    },
    [isSheet, onDismiss, onSelectSession]
  );

  const renderItem = useCallback(
    ({ item }: { item: ChatSession }) => {
      const isActive = activeSession?.id === item.id;
      const isOpen = item.status === 'OPEN';
      const isClosing = closingId === item.id;
      const timeLabel = formatRelativeTime(item.createdAt);

      return (
        <View style={[styles.row, isActive && styles.rowActive]}>
          <Pressable
            style={({ pressed }) => [styles.rowMain, pressed && styles.rowMainPressed]}
            onPress={() => handleSelect(item)}
            accessibilityRole="button"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={`Phiên ${truncateTitle(item.title)}, ${isOpen ? 'đang mở' : 'đã đóng'}`}
          >
            <Text style={[styles.rowTitle, isActive && styles.rowTitleActive]} numberOfLines={1}>
              {truncateTitle(item.title)}
            </Text>
            <View style={styles.rowMetaRow}>
              <View style={[styles.metaDot, isOpen ? styles.metaDotOpen : styles.metaDotClosed]} />
              <Text style={styles.rowMeta} numberOfLines={1}>
                {isOpen ? 'Đang mở' : 'Đã đóng'}
                {item.dbKey && item.dbKey !== 'dev' ? ` · DB: ${item.dbKey}` : ''}
                {timeLabel ? ` · ${timeLabel}` : ''}
              </Text>
            </View>
          </Pressable>

          {isOpen && (
            <Pressable
              style={({ pressed }) => [
                styles.rowCloseBtn,
                pressed && styles.rowCloseBtnPressed,
                isClosing && styles.btnDisabled,
              ]}
              disabled={isClosing}
              onPress={() => void onCloseSession(item.id)}
              accessibilityRole="button"
              accessibilityLabel={`Đóng phiên ${truncateTitle(item.title)}`}
            >
              <Text style={styles.rowCloseText}>{isClosing ? '...' : 'Đóng'}</Text>
            </Pressable>
          )}
        </View>
      );
    },
    [activeSession?.id, closingId, handleSelect, onCloseSession]
  );

  const content = (
    <View style={[styles.panel, isSheet ? [styles.sheetPanel, elevation(3)] : styles.sidebarPanel]}>
      {isSheet && (
        <View style={styles.grabberRow}>
          <View style={styles.grabber} />
        </View>
      )}

      <View style={styles.header}>
        <View style={styles.headerTitleGroup}>
          <Text style={styles.headerTitle}>Phiên trò chuyện</Text>
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>{sessions.length}</Text>
          </View>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            style={({ pressed }) => [styles.iconBtn, pressed && styles.iconBtnPressed]}
            onPress={() => void onRefresh()}
            accessibilityRole="button"
            accessibilityLabel="Tải lại danh sách phiên"
          >
            <Text style={styles.refreshText}>{loadingList ? 'Đang tải...' : 'Tải lại'}</Text>
          </Pressable>
          {isSheet && onDismiss && (
            <Pressable
              testID="sessions-close-modal-button"
              style={({ pressed }) => [styles.dismissBtn, pressed && styles.iconBtnPressed]}
              onPress={onDismiss}
              accessibilityRole="button"
              accessibilityLabel="Đóng bảng phiên"
            >
              <Text style={styles.dismissText}>✕</Text>
            </Pressable>
          )}
        </View>
      </View>

      <View style={styles.createBox}>
        {databases.filter((db) => db.available).length > 1 && onSelectDbKey && (
          <View style={styles.dbSelectorWrap}>
            <Text style={styles.dbSelectorLabel}>DB cho phiên mới:</Text>
            <View style={styles.dbPillRow}>
              {databases
                .filter((db) => db.available)
                .map((db) => {
                  const selected = db.key === selectedDbKey;
                  return (
                    <Pressable
                      key={db.key}
                      testID={`db-pill-${db.key}`}
                      style={({ pressed }) => [
                        styles.dbPill,
                        selected && styles.dbPillActive,
                        pressed && styles.iconBtnPressed,
                      ]}
                      disabled={opening}
                      onPress={() => onSelectDbKey(db.key)}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Chọn database ${db.label}`}
                    >
                      <Text style={[styles.dbPillText, selected && styles.dbPillTextActive]}>
                        {db.label}
                      </Text>
                    </Pressable>
                  );
                })}
            </View>
          </View>
        )}
        <TextInput
          style={styles.input}
          placeholder="Tên phiên mới (để trống = mặc định)"
          placeholderTextColor={color.textSubtle}
          maxLength={120}
          value={titleInput}
          onChangeText={setTitleInput}
          editable={!opening}
          onSubmitEditing={() => void handleCreate()}
          returnKeyType="done"
        />
        <Pressable
          testID="open-chat-session-button"
          style={({ pressed }) => [
            styles.primaryBtn,
            pressed && styles.primaryBtnPressed,
            opening && styles.btnDisabled,
          ]}
          disabled={opening}
          onPress={() => void handleCreate()}
          accessibilityRole="button"
          accessibilityLabel="Mở phiên chat"
        >
          <Text style={styles.primaryBtnText}>
            {opening ? 'Đang tạo phiên chat...' : 'Mở phiên chat'}
          </Text>
        </Pressable>
        {error && <Text style={styles.errText}>{error}</Text>}
      </View>

      <FlatList
        style={styles.list}
        data={sessions}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>
              {loadingList
                ? 'Đang tải danh sách phiên...'
                : 'Chưa có phiên nào. Nhấn "Mở phiên chat" để bắt đầu.'}
            </Text>
          </View>
        }
      />

      <View style={styles.footer}>
        <Text style={styles.apiText} numberOfLines={1} selectable>
          API: {apiUrl}
        </Text>
      </View>
    </View>
  );

  if (!isSheet) {
    return content;
  }

  return (
    <View style={styles.modalOverlay}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onDismiss}
        accessibilityRole="button"
        accessibilityLabel="Đóng danh sách phiên"
      />
      <KeyboardAvoidingView
        style={styles.sheetKva}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {content}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: color.overlay,
    justifyContent: 'flex-end',
  },
  sheetKva: {
    width: '100%',
    height: '84%',
    justifyContent: 'flex-end',
  },
  panel: {
    backgroundColor: color.surface,
    minHeight: 0,
  },
  sidebarPanel: {
    width: 300,
    flexShrink: 0,
    height: '100%',
    borderRightWidth: 1,
    borderRightColor: color.border,
  },
  sheetPanel: {
    flex: 1,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    overflow: 'hidden',
  },
  grabberRow: {
    alignItems: 'center',
    paddingTop: space.sm,
    paddingBottom: space.xs,
  },
  grabber: {
    width: 40,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: color.borderStrong,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: color.border,
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  headerTitle: {
    ...font.heading,
    color: color.text,
  },
  countBadge: {
    backgroundColor: color.surfaceMuted,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  countBadgeText: {
    ...font.caption,
    color: color.textMuted,
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  iconBtn: {
    paddingHorizontal: space.sm,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
  iconBtnPressed: {
    backgroundColor: color.surfaceMuted,
  },
  refreshText: {
    ...font.caption,
    color: color.primary,
    fontWeight: '700',
  },
  dismissBtn: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.surfaceMuted,
  },
  dismissText: {
    fontSize: 14,
    fontWeight: '700',
    color: color.textMuted,
  },
  createBox: {
    padding: space.lg,
    borderBottomWidth: 1,
    borderBottomColor: color.border,
    gap: space.sm,
    backgroundColor: color.surfaceSubtle,
  },
  input: {
    minHeight: hit.min,
    borderWidth: 1,
    borderColor: color.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    fontSize: 14,
    color: color.text,
    backgroundColor: color.surface,
  },
  primaryBtn: {
    minHeight: hit.min,
    borderRadius: radius.md,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
  },
  primaryBtnPressed: {
    backgroundColor: color.primaryPressed,
  },
  primaryBtnText: {
    ...font.label,
    fontSize: 14,
    color: color.onPrimary,
    fontWeight: '700',
  },
  errText: {
    ...font.caption,
    color: color.danger,
    fontWeight: '600',
  },
  list: {
    flex: 1,
    minHeight: 0,
  },
  listContent: {
    padding: space.md,
    gap: space.sm,
    flexGrow: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surface,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    gap: space.sm,
  },
  rowActive: {
    borderColor: color.primary,
    backgroundColor: color.primarySoft,
  },
  rowMain: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 4,
  },
  rowMainPressed: {
    opacity: 0.75,
  },
  rowTitle: {
    ...font.label,
    fontSize: 14,
    color: color.text,
  },
  rowTitleActive: {
    color: color.primaryPressed,
    fontWeight: '700',
  },
  rowMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
  },
  metaDot: {
    width: 6,
    height: 6,
    borderRadius: radius.pill,
  },
  metaDotOpen: {
    backgroundColor: color.success,
  },
  metaDotClosed: {
    backgroundColor: color.textSubtle,
  },
  rowMeta: {
    ...font.caption,
    color: color.textSubtle,
  },
  rowCloseBtn: {
    minHeight: 34,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    backgroundColor: color.dangerSoft,
    borderWidth: 1,
    borderColor: color.dangerBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCloseBtnPressed: {
    opacity: 0.8,
  },
  rowCloseText: {
    ...font.caption,
    color: color.danger,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.55,
  },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.xl,
  },
  emptyText: {
    ...font.small,
    color: color.textSubtle,
    textAlign: 'center',
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: color.border,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    backgroundColor: color.surfaceSubtle,
  },
  apiText: {
    ...font.caption,
    color: color.textSubtle,
  },
  dbSelectorWrap: {
    gap: 6,
  },
  dbSelectorLabel: {
    ...font.caption,
    color: color.textSubtle,
    fontWeight: '600',
  },
  dbPillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  dbPill: {
    paddingHorizontal: space.sm,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surfaceSubtle,
  },
  dbPillActive: {
    backgroundColor: color.primarySoft,
    borderColor: color.primary,
  },
  dbPillText: {
    ...font.caption,
    color: color.text,
  },
  dbPillTextActive: {
    color: color.primary,
    fontWeight: '700',
  },
});
