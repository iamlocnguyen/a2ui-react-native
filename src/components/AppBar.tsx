import { Platform, Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import { ChatSession } from '../services/chatSessionApi';
import { color, elevation, font, radius, space } from '../theme/tokens';
import { truncateTitle } from './uiLogic';

interface AppBarProps {
  activeSession: ChatSession | null;
  sessionCount: number;
  isWide: boolean;
  closing: boolean;
  onOpenSessions: () => void;
  onCloseActiveSession: () => void;
}

export function AppBar({
  activeSession,
  sessionCount,
  isWide,
  closing,
  onOpenSessions,
  onCloseActiveSession,
}: AppBarProps) {
  const isOpen = activeSession?.status === 'OPEN';
  const title = activeSession ? truncateTitle(activeSession.title) : 'A2UI Workspace';

  return (
    <View style={[styles.wrapper, elevation(1)]}>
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
                <Text style={[styles.statusLabel, isOpen ? styles.labelOpen : styles.labelClosed]}>
                  {isOpen ? 'Đang mở' : 'Đã đóng'}
                  {activeSession.dbKey ? ` · DB: ${activeSession.dbKey}` : ''}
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
          {isOpen && (
            <Pressable
              testID="header-close-session-button"
              style={({ pressed }) => [
                styles.closePill,
                pressed && styles.pillPressed,
                closing && styles.pillDisabled,
              ]}
              disabled={closing}
              onPress={onCloseActiveSession}
              accessibilityRole="button"
              accessibilityLabel="Đóng phiên hiện tại"
            >
              <Text style={styles.closePillText}>{closing ? 'Đang đóng...' : 'Đóng phiên'}</Text>
            </Pressable>
          )}
          {!isWide && (
            <Pressable
              testID="sessions-open-button"
              style={({ pressed }) => [styles.sessionsBtn, pressed && styles.sessionsBtnPressed]}
              onPress={onOpenSessions}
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
    minHeight: 56,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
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
    width: 34,
    height: 34,
    borderRadius: radius.md,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    color: color.onPrimary,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.5,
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
    marginTop: 1,
  },
  statusDot: {
    width: 7,
    height: 7,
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
  },
  closePill: {
    paddingHorizontal: space.md,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: color.dangerSoft,
    borderWidth: 1,
    borderColor: color.dangerBorder,
  },
  closePillText: {
    ...font.caption,
    color: color.danger,
    fontWeight: '700',
  },
  sessionsBtn: {
    paddingHorizontal: space.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: color.surfaceMuted,
    borderWidth: 1,
    borderColor: color.borderStrong,
  },
  sessionsBtnPressed: {
    backgroundColor: color.border,
  },
  sessionsBtnText: {
    ...font.caption,
    color: color.text,
    fontWeight: '700',
  },
  pillPressed: {
    opacity: 0.8,
  },
  pillDisabled: {
    opacity: 0.5,
  },
});
