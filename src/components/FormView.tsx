import { useMemo } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useA2uiRegistry } from '../a2ui/A2uiProvider';
import { A2uiSurface } from '../a2ui/A2uiSurface';
import type { A2uiValues } from '../a2ui/types';
import { validateA2uiDocument } from '../a2ui/validate';
import type { UiTemplateView } from '../services/templateApi';
import { color, elevation, font, hit, radius, space, webOnly } from '../theme/tokens';

interface FormViewProps {
  template: UiTemplateView;
  loading: boolean;
  notice: string | null;
  error: string | null;
  onRefresh: () => void;
  onSwitchToChat: () => void;
  onDismissNotice: () => void;
  onDismissError: () => void;
  onSubmitAction: (
    templateId: string,
    buttonId: string,
    values: A2uiValues
  ) => Promise<boolean>;
}

export function FormView({
  template,
  loading,
  notice,
  error,
  onRefresh,
  onSwitchToChat,
  onDismissNotice,
  onDismissError,
  onSubmitAction,
}: FormViewProps) {
  const registry = useA2uiRegistry();

  const parsedDoc = useMemo(
    () => validateA2uiDocument(template.uiPayload, registry),
    [registry, template.uiPayload]
  );

  return (
    <View style={styles.container}>
      <View style={styles.toolbar}>
        <View style={styles.titleRow}>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{template.pinned ? 'GHIM' : 'MẪU'}</Text>
          </View>
          <Text style={styles.title} numberOfLines={1}>
            {template.name}
          </Text>
          <Text style={styles.dbMeta} numberOfLines={1}>
            · {template.dbKey}
          </Text>
        </View>

        <View style={styles.actions}>
          <Pressable
            testID="form-view-refresh-button"
            style={({ pressed }) => [
              styles.toolBtn,
              webOnly({ cursor: 'pointer', userSelect: 'none' }),
              pressed && styles.toolBtnPressed,
              loading && styles.btnDisabled,
            ]}
            disabled={loading}
            onPress={onRefresh}
            accessibilityRole="button"
            accessibilityLabel="Làm mới dữ liệu mẫu"
          >
            <Text style={styles.toolBtnText}>{loading ? 'Đang tải...' : 'Làm mới'}</Text>
          </Pressable>

          <Pressable
            testID="form-view-chat-button"
            style={({ pressed }) => [
              styles.chatBtn,
              webOnly({ cursor: 'pointer', userSelect: 'none' }),
              pressed && styles.toolBtnPressed,
            ]}
            onPress={onSwitchToChat}
            accessibilityRole="button"
            accessibilityLabel="Quay lại khung chat để chỉnh sửa"
          >
            <Text style={styles.chatBtnText}>Chat / Sửa</Text>
          </Pressable>
        </View>
      </View>

      {error && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable
            onPress={onDismissError}
            hitSlop={8}
            style={webOnly({ cursor: 'pointer', userSelect: 'none' })}
          >
            <Text style={styles.errorDismiss}>✕</Text>
          </Pressable>
        </View>
      )}

      {notice && (
        <View style={styles.noticeBanner}>
          <Text style={styles.noticeText}>{notice}</Text>
          <Pressable
            onPress={onDismissNotice}
            hitSlop={8}
            style={webOnly({ cursor: 'pointer', userSelect: 'none' })}
          >
            <Text style={styles.noticeDismiss}>✕</Text>
          </Pressable>
        </View>
      )}

      {template.queryErrors.length > 0 && (
        <View style={styles.warnBanner}>
          {template.queryErrors.map((msg, idx) => (
            <Text key={idx} style={styles.warnText}>
              ⚠ {msg}
            </Text>
          ))}
        </View>
      )}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {loading && !parsedDoc ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="small" color={color.primary} />
            <Text style={styles.centerText}>Đang tải mẫu giao diện...</Text>
          </View>
        ) : parsedDoc ? (
          <View style={[styles.surfaceCard, elevation(1)]}>
            <A2uiSurface
              messageId={template.id}
              document={parsedDoc}
              serverState={template.state}
              disabled={loading}
              onSubmitAction={(msgId, buttonId, values) =>
                onSubmitAction(msgId, buttonId, values)
              }
            />
          </View>
        ) : (
          <View style={styles.centerBox}>
            <Text style={styles.centerText}>Không thể hiển thị mẫu giao diện này.</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
  },
  toolbar: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: color.border,
    backgroundColor: color.surface,
  },
  titleRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryBorder,
  },
  badgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: color.primary,
    letterSpacing: 0.4,
  },
  title: {
    ...font.label,
    color: color.text,
    flexShrink: 1,
  },
  dbMeta: {
    ...font.caption,
    color: color.textSubtle,
    flexShrink: 0,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  toolBtn: {
    minHeight: hit.webMin,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolBtnPressed: {
    opacity: 0.78,
  },
  toolBtnText: {
    ...font.caption,
    color: color.textMuted,
    fontWeight: '600',
  },
  chatBtn: {
    minHeight: hit.webMin,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatBtnText: {
    ...font.caption,
    color: color.primary,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.5,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    marginHorizontal: space.md,
    marginTop: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: color.dangerSoft,
    borderWidth: 1,
    borderColor: color.dangerBorder,
  },
  errorText: {
    flex: 1,
    ...font.caption,
    color: color.danger,
    fontWeight: '600',
  },
  errorDismiss: {
    fontSize: 12,
    fontWeight: '700',
    color: color.danger,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    marginHorizontal: space.md,
    marginTop: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: color.successSoft,
    borderWidth: 1,
    borderColor: color.successBorder,
  },
  noticeText: {
    flex: 1,
    ...font.caption,
    color: color.success,
    fontWeight: '600',
  },
  noticeDismiss: {
    fontSize: 12,
    fontWeight: '700',
    color: color.success,
  },
  warnBanner: {
    marginHorizontal: space.md,
    marginTop: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: color.warningSoft,
    borderWidth: 1,
    borderColor: color.warningBorder,
    gap: 2,
  },
  warnText: {
    ...font.caption,
    color: color.warning,
    fontWeight: '600',
  },
  scroll: {
    flex: 1,
    minHeight: 0,
  },
  scrollContent: {
    padding: space.md,
    flexGrow: 1,
  },
  surfaceCard: {
    width: '100%',
    minWidth: 0,
    backgroundColor: color.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.md,
    overflow: 'hidden',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    padding: space.xl,
  },
  centerText: {
    ...font.small,
    color: color.textSubtle,
    textAlign: 'center',
  },
});
