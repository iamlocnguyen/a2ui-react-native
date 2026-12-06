import { StatusBar } from 'expo-status-bar';
import { useCallback, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { A2uiProvider } from './src/a2ui/A2uiProvider';
import { appA2uiRegistry } from './src/a2ui/sqlTable';
import { AppBar } from './src/components/AppBar';
import { MessageComposer } from './src/components/MessageComposer';
import { MessageList } from './src/components/MessageList';
import { SessionsPanel } from './src/components/SessionsPanel';
import { starterPromptToDraft } from './src/components/uiLogic';
import { ApiConfigError, getApiBaseUrl } from './src/config/env';
import { useChatMessages } from './src/hooks/useChatMessages';
import { useChatSessions } from './src/hooks/useChatSessions';
import { color, elevation, font, hit, radius, space } from './src/theme/tokens';

export default function App() {
  const [messageInput, setMessageInput] = useState('');
  const [sessionsModalOpen, setSessionsModalOpen] = useState(false);

  const { width } = useWindowDimensions();
  const isWide = width >= 900;

  const {
    sessions,
    activeSession,
    setActiveSession,
    databases,
    selectedDbKey,
    setSelectedDbKey,
    loadingList,
    opening,
    closingId,
    error: sessionError,
    openSession,
    closeSession,
    markSessionClosed,
    refreshSessions,
  } = useChatSessions();

  const {
    messages,
    loading: loadingMessages,
    sending: sendingMessage,
    error: messageError,
    composerMode,
    setComposerMode,
    llmProviders,
    selectedLlmId,
    setSelectedLlmId,
    surfaceTarget,
    setSurfaceTarget,
    clearError,
    updateLiveSurfaceValues,
    sendMessage,
    submitSurfaceAction,
  } = useChatMessages({
    activeSession,
    onSessionClosed: markSessionClosed,
  });

  let configuredUrl = 'Not configured';
  try {
    configuredUrl = getApiBaseUrl();
  } catch (err) {
    configuredUrl = err instanceof ApiConfigError ? err.message : 'Invalid API URL';
  }

  const handleSendMessage = useCallback(async () => {
    const sent = await sendMessage(messageInput);
    if (sent) {
      setMessageInput('');
    }
  }, [sendMessage, messageInput]);

  const handlePickStarterPrompt = useCallback(
    (prompt: string) => {
      setComposerMode('ui');
      clearError();
      setMessageInput(starterPromptToDraft(prompt));
    },
    [clearError, setComposerMode]
  );

  const handleQuickNewSession = useCallback(async () => {
    await openSession();
  }, [openSession]);

  const displayError = messageError ?? (!isWide && !sessionsModalOpen ? sessionError : null);
  const isClosed = activeSession?.status === 'CLOSED';

  const mainContent = (
    <View style={styles.root}>
      <View style={[styles.frame, isWide && styles.frameWide]}>
        {isWide && (
          <SessionsPanel
            variant="sidebar"
            sessions={sessions}
            activeSession={activeSession}
            loadingList={loadingList}
            opening={opening}
            closingId={closingId}
            error={sessionError}
            apiUrl={configuredUrl}
            databases={databases}
            selectedDbKey={selectedDbKey}
            onSelectDbKey={setSelectedDbKey}
            onCreateSession={openSession}
            onSelectSession={setActiveSession}
            onCloseSession={closeSession}
            onRefresh={refreshSessions}
          />
        )}

        <KeyboardAvoidingView
          style={styles.main}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <AppBar
            activeSession={activeSession}
            sessionCount={sessions.length}
            isWide={isWide}
            closing={Boolean(activeSession && closingId === activeSession.id)}
            onOpenSessions={() => setSessionsModalOpen(true)}
            onCloseActiveSession={() => {
              if (activeSession) {
                void closeSession(activeSession.id);
              }
            }}
          />

          {activeSession ? (
            <View style={styles.chatBody}>
              <MessageList
                sessionId={activeSession.id}
                messages={messages}
                loading={loadingMessages}
                sending={sendingMessage}
                sessionStatus={activeSession.status}
                surfaceTarget={surfaceTarget}
                onSelectSurfaceTarget={setSurfaceTarget}
                onSurfaceStateChange={updateLiveSurfaceValues}
                onSubmitAction={submitSurfaceAction}
                onPickStarterPrompt={handlePickStarterPrompt}
              />

              {displayError && (
                <View style={styles.errorBanner}>
                  <Text style={styles.errorBannerText}>{displayError}</Text>
                  {messageError && (
                    <Pressable
                      onPress={clearError}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Đóng thông báo lỗi"
                    >
                      <Text style={styles.errorDismissText}>✕</Text>
                    </Pressable>
                  )}
                </View>
              )}

              {isClosed ? (
                <View style={styles.closedBar}>
                  <View style={styles.closedBarTextWrap}>
                    <Text style={styles.closedBarTitle}>Phiên trò chuyện đã đóng</Text>
                    <Text style={styles.closedBarSub}>
                      Bạn chỉ có thể xem lại lịch sử tin nhắn và giao diện trong phiên này.
                    </Text>
                  </View>
                  <Pressable
                    style={({ pressed }) => [
                      styles.closedNewBtn,
                      pressed && styles.primaryBtnPressed,
                      opening && styles.btnDisabled,
                    ]}
                    disabled={opening}
                    onPress={() => void handleQuickNewSession()}
                  >
                    <Text style={styles.closedNewBtnText}>
                      {opening ? 'Đang mở...' : 'Mở phiên mới'}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <MessageComposer
                  value={messageInput}
                  onChangeText={(text) => {
                    clearError();
                    setMessageInput(text);
                  }}
                  onSend={() => void handleSendMessage()}
                  sending={sendingMessage}
                  sessionStatus={activeSession.status}
                  composerMode={composerMode}
                  onChangeComposerMode={setComposerMode}
                  llmProviders={llmProviders}
                  selectedLlmId={selectedLlmId}
                  onSelectLlmId={setSelectedLlmId}
                  surfaceTarget={surfaceTarget}
                  onClearSurfaceTarget={() => setSurfaceTarget(null)}
                />
              )}
            </View>
          ) : (
            <View style={styles.onboardingWrap}>
              <View style={[styles.onboardingCard, elevation(2)]}>
                <View style={styles.onboardingBadge}>
                  <Text style={styles.onboardingBadgeText}>A2UI</Text>
                </View>
                <Text style={styles.onboardingTitle}>Trợ lý giao diện tương tác</Text>
                <Text style={styles.onboardingDesc}>
                  Tạo phiên trò chuyện để mô tả và sinh giao diện tương tác trực tiếp trong khung
                  chat, chỉnh sửa từng phần và đồng bộ state tức thì.
                </Text>

                {displayError && <Text style={styles.onboardingErr}>{displayError}</Text>}

                <Pressable
                  testID="empty-open-session-button"
                  style={({ pressed }) => [
                    styles.onboardingPrimaryBtn,
                    pressed && styles.primaryBtnPressed,
                    opening && styles.btnDisabled,
                  ]}
                  disabled={opening}
                  onPress={() => void handleQuickNewSession()}
                >
                  <Text style={styles.onboardingPrimaryText}>
                    {opening ? 'Đang tạo phiên chat...' : 'Mở phiên chat'}
                  </Text>
                </Pressable>

                {!isWide && (
                  <Pressable
                    style={({ pressed }) => [
                      styles.onboardingSecondaryBtn,
                      pressed && styles.secondaryBtnPressed,
                    ]}
                    onPress={() => setSessionsModalOpen(true)}
                  >
                    <Text style={styles.onboardingSecondaryText}>
                      {sessions.length > 0
                        ? `Chọn từ lịch sử (${sessions.length} phiên)`
                        : 'Đặt tên & mở phiên'}
                    </Text>
                  </Pressable>
                )}
              </View>
            </View>
          )}
        </KeyboardAvoidingView>
      </View>

      {!isWide && (
        <Modal
          visible={sessionsModalOpen}
          transparent
          animationType="slide"
          statusBarTranslucent
          onRequestClose={() => setSessionsModalOpen(false)}
        >
          <SessionsPanel
            variant="sheet"
            sessions={sessions}
            activeSession={activeSession}
            loadingList={loadingList}
            opening={opening}
            closingId={closingId}
            error={sessionError}
            apiUrl={configuredUrl}
            databases={databases}
            selectedDbKey={selectedDbKey}
            onSelectDbKey={setSelectedDbKey}
            onCreateSession={openSession}
            onSelectSession={setActiveSession}
            onCloseSession={closeSession}
            onRefresh={refreshSessions}
            onDismiss={() => setSessionsModalOpen(false)}
          />
        </Modal>
      )}

      <StatusBar style="dark" />
    </View>
  );

  return (
    <A2uiProvider registry={appA2uiRegistry}>
      {Platform.OS === 'ios' ? (
        <SafeAreaView style={styles.safeArea}>{mainContent}</SafeAreaView>
      ) : (
        mainContent
      )}
    </A2uiProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: color.surface,
  },
  root: {
    flex: 1,
    backgroundColor: color.bg,
    ...(Platform.OS === 'web' ? ({ height: '100dvh' } as object) : null),
  },
  frame: {
    flex: 1,
    minHeight: 0,
    width: '100%',
    alignSelf: 'center',
    flexDirection: 'row',
    backgroundColor: color.bg,
  },
  frameWide: {
    maxWidth: 1180,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: color.border,
  },
  main: {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
    backgroundColor: color.bg,
  },
  chatBody: {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    marginHorizontal: space.md,
    marginBottom: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    backgroundColor: color.dangerSoft,
    borderWidth: 1,
    borderColor: color.dangerBorder,
  },
  errorBannerText: {
    flex: 1,
    ...font.caption,
    color: color.danger,
    fontWeight: '600',
  },
  errorDismissText: {
    fontSize: 13,
    fontWeight: '700',
    color: color.danger,
    paddingHorizontal: 4,
  },
  closedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    backgroundColor: color.surface,
    borderTopWidth: 1,
    borderTopColor: color.border,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  closedBarTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  closedBarTitle: {
    ...font.label,
    color: color.text,
  },
  closedBarSub: {
    ...font.caption,
    color: color.textSubtle,
    marginTop: 2,
  },
  closedNewBtn: {
    minHeight: 40,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closedNewBtnText: {
    ...font.caption,
    color: color.onPrimary,
    fontWeight: '700',
  },
  onboardingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.xl,
  },
  onboardingCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: color.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.xxl,
    alignItems: 'center',
    gap: space.md,
  },
  onboardingBadge: {
    width: 52,
    height: 52,
    borderRadius: radius.lg,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onboardingBadgeText: {
    fontSize: 17,
    fontWeight: '800',
    color: color.primary,
  },
  onboardingTitle: {
    ...font.title,
    color: color.text,
    textAlign: 'center',
  },
  onboardingDesc: {
    ...font.small,
    color: color.textMuted,
    textAlign: 'center',
    lineHeight: 20,
  },
  onboardingErr: {
    ...font.caption,
    color: color.danger,
    textAlign: 'center',
    fontWeight: '600',
  },
  onboardingPrimaryBtn: {
    width: '100%',
    minHeight: hit.min,
    borderRadius: radius.md,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.xs,
  },
  onboardingPrimaryText: {
    ...font.label,
    fontSize: 15,
    color: color.onPrimary,
    fontWeight: '700',
  },
  onboardingSecondaryBtn: {
    width: '100%',
    minHeight: hit.min,
    borderRadius: radius.md,
    backgroundColor: color.surfaceMuted,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnPressed: {
    backgroundColor: color.border,
  },
  onboardingSecondaryText: {
    ...font.label,
    color: color.text,
  },
  primaryBtnPressed: {
    backgroundColor: color.primaryPressed,
  },
  btnDisabled: {
    opacity: 0.55,
  },
});
