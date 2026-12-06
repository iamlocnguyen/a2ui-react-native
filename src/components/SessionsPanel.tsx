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
import type { UiTemplateSummary } from '../services/templateApi';
import { color, elevation, font, hit, radius, space, webOnly } from '../theme/tokens';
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
  templates?: UiTemplateSummary[];
  activeTemplateId?: string | null;
  onSelectTemplate?: (templateId: string) => void;
  onTogglePinTemplate?: (template: UiTemplateSummary) => void;
  onDeleteTemplate?: (templateId: string) => void;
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
  templates = [],
  activeTemplateId = null,
  onSelectTemplate,
  onTogglePinTemplate,
  onDeleteTemplate,
  onCreateSession,
  onSelectSession,
  onCloseSession,
  onRefresh,
  onDismiss,
}: SessionsPanelProps) {
  const [titleInput, setTitleInput] = useState('');
  const [inputFocused, setInputFocused] = useState(false);
  const isSheet = variant === 'sheet';
  const availableDbs = databases.filter((db) => db.available);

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
          {isActive && <View style={styles.rowActiveBar} />}
          <Pressable
            style={({ pressed }) => [
              styles.rowMain,
              webOnly({ cursor: 'pointer', userSelect: 'none' }),
              pressed && styles.rowMainPressed,
            ]}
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
                {item.dbKey && item.dbKey !== 'dev' ? `${item.dbKey} · ` : ''}
                {timeLabel || (isOpen ? 'Đang mở' : 'Đã đóng')}
              </Text>
            </View>
          </Pressable>

          {isOpen && (
            <Pressable
              style={({ pressed }) => [
                styles.rowCloseBtn,
                webOnly({ cursor: 'pointer', userSelect: 'none' }),
                pressed && styles.rowCloseBtnPressed,
                isClosing && styles.btnDisabled,
              ]}
              disabled={isClosing}
              hitSlop={6}
              onPress={() => void onCloseSession(item.id)}
              accessibilityRole="button"
              accessibilityLabel={`Đóng phiên ${truncateTitle(item.title)}`}
            >
              <Text style={styles.rowCloseText}>{isClosing ? '…' : '✕'}</Text>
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
          <Text style={styles.headerTitle}>Phiên</Text>
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>{sessions.length}</Text>
          </View>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            style={({ pressed }) => [
              styles.iconBtn,
              webOnly({ cursor: 'pointer', userSelect: 'none' }),
              pressed && styles.iconBtnPressed,
            ]}
            onPress={() => void onRefresh()}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Tải lại danh sách phiên"
          >
            <Text style={styles.refreshText}>{loadingList ? 'Đang tải...' : 'Tải lại'}</Text>
          </Pressable>
          {isSheet && onDismiss && (
            <Pressable
              testID="sessions-close-modal-button"
              style={({ pressed }) => [
                styles.dismissBtn,
                webOnly({ cursor: 'pointer', userSelect: 'none' }),
                pressed && styles.iconBtnPressed,
              ]}
              onPress={onDismiss}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Đóng bảng phiên"
            >
              <Text style={styles.dismissText}>✕</Text>
            </Pressable>
          )}
        </View>
      </View>

      <View style={styles.createBox}>
        <View style={styles.createRow}>
          <View style={[styles.inputWrap, inputFocused && styles.inputWrapFocused]}>
            <TextInput
              style={[styles.input, webOnly({ outlineStyle: 'none' })]}
              placeholder="Tên phiên mới..."
              placeholderTextColor={color.textSubtle}
              maxLength={120}
              value={titleInput}
              onChangeText={setTitleInput}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
              editable={!opening}
              onSubmitEditing={() => void handleCreate()}
              returnKeyType="done"
            />
          </View>
          <Pressable
            testID="open-chat-session-button"
            style={({ pressed }) => [
              styles.addBtn,
              webOnly({ cursor: 'pointer', userSelect: 'none' }),
              pressed && styles.primaryBtnPressed,
              opening && styles.btnDisabled,
            ]}
            disabled={opening}
            onPress={() => void handleCreate()}
            accessibilityRole="button"
            accessibilityLabel="Mở phiên chat"
          >
            <Text style={styles.addBtnText}>{opening ? '…' : '+'}</Text>
          </Pressable>
        </View>

        {availableDbs.length > 1 && onSelectDbKey && (
          <View style={styles.dbPillRow}>
            <Text style={styles.dbPrefix}>DB</Text>
            {availableDbs.map((db) => {
              const selected = db.key === selectedDbKey;
              return (
                <Pressable
                  key={db.key}
                  testID={`db-pill-${db.key}`}
                  style={({ pressed }) => [
                    styles.dbPill,
                    selected && styles.dbPillActive,
                    webOnly({ cursor: 'pointer', userSelect: 'none' }),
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
        )}

        {error && <Text style={styles.errText}>{error}</Text>}
      </View>

      {templates.length > 0 && onSelectTemplate && (
        <View style={styles.templatesBox}>
          <Text style={styles.templatesHeading}>Mẫu đã lưu ({templates.length})</Text>
          <View style={styles.templatesList}>
            {templates.map((tpl) => {
              const selected = tpl.id === activeTemplateId;
              return (
                <View key={tpl.id} style={[styles.tplRow, selected && styles.tplRowActive]}>
                  <Pressable
                    testID={`template-item-${tpl.id}`}
                    style={({ pressed }) => [
                      styles.tplMain,
                      webOnly({ cursor: 'pointer', userSelect: 'none' }),
                      pressed && styles.rowMainPressed,
                    ]}
                    onPress={() => {
                      onSelectTemplate(tpl.id);
                      if (isSheet) {
                        onDismiss?.();
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Mở mẫu ${tpl.name}`}
                  >
                    <Text style={[styles.tplName, selected && styles.tplNameActive]} numberOfLines={1}>
                      {tpl.name}
                    </Text>
                  </Pressable>
                  {onTogglePinTemplate && (
                    <Pressable
                      testID={`template-pin-${tpl.id}`}
                      style={({ pressed }) => [
                        styles.tplIconBtn,
                        webOnly({ cursor: 'pointer', userSelect: 'none' }),
                        pressed && styles.iconBtnPressed,
                      ]}
                      hitSlop={4}
                      onPress={() => onTogglePinTemplate(tpl)}
                      accessibilityRole="button"
                      accessibilityLabel={tpl.pinned ? `Bỏ ghim ${tpl.name}` : `Ghim ${tpl.name}`}
                    >
                      <Text style={[styles.tplPinIcon, tpl.pinned && styles.tplPinIconActive]}>
                        {tpl.pinned ? '★' : '☆'}
                      </Text>
                    </Pressable>
                  )}
                  {onDeleteTemplate && (
                    <Pressable
                      testID={`template-delete-${tpl.id}`}
                      style={({ pressed }) => [
                        styles.tplIconBtn,
                        webOnly({ cursor: 'pointer', userSelect: 'none' }),
                        pressed && styles.rowCloseBtnPressed,
                      ]}
                      hitSlop={4}
                      onPress={() => onDeleteTemplate(tpl.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Xóa mẫu ${tpl.name}`}
                    >
                      <Text style={styles.rowCloseText}>✕</Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      )}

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
              {loadingList ? 'Đang tải phiên...' : 'Chưa có phiên nào. Bấm + để tạo mới.'}
            </Text>
          </View>
        }
      />

      {__DEV__ && (
        <View style={styles.footer}>
          <Text style={styles.apiText} numberOfLines={1} selectable>
            {apiUrl}
          </Text>
        </View>
      )}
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
    height: '82%',
    justifyContent: 'flex-end',
  },
  panel: {
    backgroundColor: color.surface,
    minHeight: 0,
  },
  sidebarPanel: {
    width: 260,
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
    paddingBottom: 2,
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: radius.pill,
    backgroundColor: color.borderStrong,
  },
  header: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: color.border,
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    ...font.heading,
    color: color.text,
  },
  countBadge: {
    backgroundColor: color.surfaceMuted,
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: radius.pill,
  },
  countBadgeText: {
    ...font.caption,
    fontSize: 11,
    color: color.textMuted,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  iconBtn: {
    paddingHorizontal: space.sm,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  iconBtnPressed: {
    backgroundColor: color.surfaceMuted,
  },
  refreshText: {
    ...font.caption,
    color: color.primary,
    fontWeight: '600',
  },
  dismissBtn: {
    width: 30,
    height: 30,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.surfaceMuted,
  },
  dismissText: {
    fontSize: 13,
    fontWeight: '700',
    color: color.textMuted,
  },
  createBox: {
    padding: space.md,
    borderBottomWidth: 1,
    borderBottomColor: color.border,
    gap: space.sm,
    backgroundColor: color.surfaceSubtle,
  },
  createRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inputWrap: {
    flex: 1,
    minWidth: 0,
    minHeight: hit.control,
    borderWidth: 1,
    borderColor: color.borderStrong,
    borderRadius: radius.sm,
    backgroundColor: color.surface,
    justifyContent: 'center',
  },
  inputWrapFocused: {
    borderColor: color.primary,
  },
  input: {
    paddingHorizontal: space.md,
    paddingVertical: 6,
    fontSize: 13,
    lineHeight: 18,
    color: color.text,
  },
  addBtn: {
    width: hit.control,
    height: hit.control,
    borderRadius: radius.sm,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  primaryBtnPressed: {
    backgroundColor: color.primaryPressed,
  },
  addBtnText: {
    fontSize: 18,
    lineHeight: 20,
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
    padding: space.sm,
    gap: 2,
    flexGrow: 1,
  },
  row: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    borderRadius: radius.sm,
    backgroundColor: 'transparent',
    paddingLeft: space.md,
    paddingRight: space.xs,
    paddingVertical: 5,
    gap: space.xs,
    overflow: 'hidden',
  },
  rowActive: {
    backgroundColor: color.primarySoft,
  },
  rowActiveBar: {
    position: 'absolute',
    left: 0,
    top: 6,
    bottom: 6,
    width: 3,
    borderRadius: radius.pill,
    backgroundColor: color.primary,
  },
  rowMain: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 2,
  },
  rowMainPressed: {
    opacity: 0.72,
  },
  rowTitle: {
    ...font.label,
    fontSize: 13,
    color: color.text,
  },
  rowTitleActive: {
    color: color.primaryPressed,
    fontWeight: '700',
  },
  rowMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 1,
  },
  metaDot: {
    width: 5,
    height: 5,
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
    fontSize: 11,
    color: color.textSubtle,
    flexShrink: 1,
  },
  rowCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rowCloseBtnPressed: {
    backgroundColor: color.dangerSoft,
  },
  rowCloseText: {
    fontSize: 12,
    color: color.textSubtle,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.5,
  },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.lg,
  },
  emptyText: {
    ...font.caption,
    color: color.textSubtle,
    textAlign: 'center',
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: color.border,
    paddingHorizontal: space.md,
    paddingVertical: 5,
    backgroundColor: color.surfaceSubtle,
  },
  apiText: {
    fontSize: 10,
    lineHeight: 14,
    color: color.textSubtle,
  },
  dbPillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
  },
  dbPrefix: {
    fontSize: 10,
    fontWeight: '700',
    color: color.textSubtle,
    marginRight: 2,
  },
  dbPill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surface,
  },
  dbPillActive: {
    backgroundColor: color.primarySoft,
    borderColor: color.primary,
  },
  dbPillText: {
    fontSize: 11,
    lineHeight: 15,
    color: color.textMuted,
    fontWeight: '500',
  },
  dbPillTextActive: {
    color: color.primary,
    fontWeight: '700',
  },
  templatesBox: {
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: color.border,
    backgroundColor: color.surfaceSubtle,
    gap: 4,
  },
  templatesHeading: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    color: color.textSubtle,
    paddingHorizontal: 4,
  },
  templatesList: {
    gap: 2,
  },
  tplRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 32,
    borderRadius: radius.sm,
    paddingLeft: space.sm,
    paddingRight: 2,
    gap: 2,
  },
  tplRowActive: {
    backgroundColor: color.primarySoft,
  },
  tplMain: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 4,
  },
  tplName: {
    ...font.caption,
    color: color.text,
    fontWeight: '600',
  },
  tplNameActive: {
    color: color.primaryPressed,
    fontWeight: '700',
  },
  tplIconBtn: {
    width: 24,
    height: 24,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tplPinIcon: {
    fontSize: 13,
    color: color.textSubtle,
  },
  tplPinIconActive: {
    color: color.warning,
  },
});
