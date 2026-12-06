import { Platform, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { ChatSession } from '../services/chatSessionApi';
import { color, font, hit, radius, space, webOnly } from '../theme/tokens';
import { truncateTitle } from './uiLogic';

interface AppBarProps {
  activeSession: ChatSession | null;
  sessionCount: number;
  isWide: boolean;
  closing: boolean;
  hasTemplates?: boolean;
  viewMode?: 'chat' | 'form';
  onSwitchViewMode?: (mode: 'chat' | 'form') => void;
  onOpenSessions: () => void;
  onCloseActiveSession: () => void;
}

export function AppBar({
  activeSession,
  sessionCount,
  isWide,
  closing,
  hasTemplates = false,
  viewMode = 'chat',
  onSwitchViewMode,
  onOpenSessions,
  onCloseActiveSession,
}: AppBarProps) {
  const isOpen = activeSession?.status === 'OPEN';
  const title = activeSession ? truncateTitle(activeSession.title) : 'A2UI Workspace';

  return (
    <View style={styles.wrapper}>
      <View style={styles.bar}>
        <View style={styles.left}>
          <View style={styles.brandBadge}>
            <Text style={styles.brandText}>A2</Text>
          </View>
          <View style={styles.titleBlock}>
            <Text style={styles.title} numberOfLines={1} ellipsizeMode="tail">
              {title}
            </Text>
            {activeSession ? (
              <View style={styles.statusRow}>
                <View style={[styles.statusDot, isOpen ? styles.dotOpen : styles.dotClosed]} />
                <Text
                  style={[styles.statusLabel, isOpen ? styles.labelOpen : styles.labelClosed]}
                  numberOfLines={1}
                >
                  {isOpen ? 'Đang mở' : 'Đã đóng'}
                  {activeSession.dbKey ? ` · ${activeSession.dbKey}` : ''}
                </Text>
              </View>
            ) : (
              <Text style={styles.subtitle} numberOfLines={1}>
                Trợ lý giao diện tương tác
              </Text>
            )}
          </View>
        </View>

        <View style={styles.actions}>
          {hasTemplates && onSwitchViewMode && (
            <View style={styles.viewToggle} accessibilityRole="radiogroup" accessibilityLabel="Chế độ hiển thị">
              <Pressable
                testID="appbar-view-form"
                style={({ pressed }) => [
                  styles.viewPill,
                  viewMode === 'form' && styles.viewPillActive,
                  webOnly({ cursor: 'pointer', userSelect: 'none' }),
                  pressed && styles.pillDisabled,
                ]}
                onPress={() => onSwitchViewMode('form')}
                accessibilityRole="radio"
                accessibilityState={{ selected: viewMode === 'form' }}
              >
                <Text style={[styles.viewPillText, viewMode === 'form' && styles.viewPillTextActive]}>
                  Form
                </Text>
              </Pressable>
              <Pressable
                testID="appbar-view-chat"
                style={({ pressed }) => [
                  styles.viewPill,
                  viewMode === 'chat' && styles.viewPillActive,
                  webOnly({ cursor: 'pointer', userSelect: 'none' }),
                  pressed && styles.pillDisabled,
                ]}
                onPress={() => onSwitchViewMode('chat')}
                accessibilityRole="radio"
                accessibilityState={{ selected: viewMode === 'chat' }}
              >
                <Text style={[styles.viewPillText, viewMode === 'chat' && styles.viewPillTextActive]}>
                  Chat
                </Text>
              </Pressable>
            </View>
          )}
          {isOpen && viewMode === 'chat' && (
            <Pressable
              testID="header-close-session-button"
              style={({ pressed }) => [
                styles.closeGhostBtn,
                webOnly({ cursor: 'pointer', userSelect: 'none' }),
                pressed && styles.closeGhostPressed,
                closing && styles.pillDisabled,
              ]}
              disabled={closing}
              onPress={onCloseActiveSession}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Đóng phiên hiện tại"
            >
              <Text style={styles.closeGhostText}>{closing ? 'Đang đóng...' : 'Đóng phiên'}</Text>
            </Pressable>
          )}
          {!isWide && (
            <Pressable
              testID="sessions-open-button"
              style={({ pressed }) => [
                styles.sessionsBtn,
                webOnly({ cursor: 'pointer', userSelect: 'none' }),
                pressed && styles.sessionsBtnPressed,
              ]}
              onPress={onOpenSessions}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Mở danh sách phiên trò chuyện"
            >
              <Text style={styles.sessionsBtnText}>Phiên ({sessionCount})</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const androidTop = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0;

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: color.surface,
    borderBottomWidth: 1,
    borderBottomColor: color.border,
    paddingTop: androidTop,
    zIndex: 10,
  },
  bar: {
    minHeight: 48,
    paddingHorizontal: space.lg,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  left: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  brandBadge: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  brandText: {
    color: color.onPrimary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    ...font.heading,
    color: color.text,
  },
  subtitle: {
    ...font.caption,
    color: color.textSubtle,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: radius.pill,
  },
  dotOpen: {
    backgroundColor: color.success,
  },
  dotClosed: {
    backgroundColor: color.textSubtle,
  },
  statusLabel: {
    ...font.caption,
    flexShrink: 1,
  },
  labelOpen: {
    color: color.success,
  },
  labelClosed: {
    color: color.textSubtle,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    flexShrink: 0,
  },
  viewToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: color.surfaceMuted,
    borderRadius: radius.pill,
    padding: 2,
    gap: 2,
  },
  viewPill: {
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  viewPillActive: {
    backgroundColor: color.primary,
  },
  viewPillText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    color: color.textMuted,
  },
  viewPillTextActive: {
    color: color.onPrimary,
  },
  closeGhostBtn: {
    minHeight: hit.webMin,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeGhostPressed: {
    backgroundColor: color.dangerSoft,
  },
  closeGhostText: {
    ...font.caption,
    color: color.danger,
    fontWeight: '600',
  },
  sessionsBtn: {
    minHeight: hit.webMin,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    backgroundColor: color.surfaceMuted,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sessionsBtnPressed: {
    backgroundColor: color.border,
  },
  sessionsBtnText: {
    ...font.caption,
    color: color.text,
    fontWeight: '600',
  },
  pillDisabled: {
    opacity: 0.5,
  },
});
