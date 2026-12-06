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
import { FormView } from './src/components/FormView';
import { MessageComposer } from './src/components/MessageComposer';
import { MessageList } from './src/components/MessageList';
import { SessionsPanel } from './src/components/SessionsPanel';
import { starterPromptToDraft } from './src/components/uiLogic';
import { ApiConfigError, getApiBaseUrl } from './src/config/env';
import { useChatMessages } from './src/hooks/useChatMessages';
import { useChatSessions } from './src/hooks/useChatSessions';
import { useUiTemplates } from './src/hooks/useUiTemplates';
import { parseSaveCommand } from './src/services/composerRouting';
import { color, elevation, font, hit, radius, space, webOnly } from './src/theme/tokens';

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

  const activeDbKey = activeSession?.dbKey ?? selectedDbKey;
  const {
    templates,
    activeTemplateView,
    viewMode,
    loadingView: loadingTemplateView,
    savingTemplate,
    actionNotice: templateNotice,
    error: templateError,
    openTemplate,
    saveCurrentSurface,
    refreshActiveTemplate,
    submitAction: submitTemplateAction,
    togglePin: togglePinTemplate,
    removeTemplate,
    switchToChat,
    switchToForm,
    clearError: clearTemplateError,
    clearNotice: clearTemplateNotice,
  } = useUiTemplates(activeDbKey);

  let configuredUrl = 'Not configured';
  try {
    configuredUrl = getApiBaseUrl();
  } catch (err) {
    configuredUrl = err instanceof ApiConfigError ? err.message : 'Invalid API URL';
  }

  const handleSendMessage = useCallback(async () => {
    try {
      const saveCmd = parseSaveCommand(messageInput);
      if (saveCmd.isSave) {
        if (!activeSession) {
          return;
        }
        const saved = await saveCurrentSurface(
          activeSession.id,
          saveCmd.name,
          surfaceTarget?.messageId
        );
        if (saved) {
          setMessageInput('');
          setSurfaceTarget(null);
        }
        return;
      }
    } catch {
      // Let sendMessage surface standard validation errors
    }

    const sent = await sendMessage(messageInput);
    if (sent) {
      setMessageInput('');
    }
  }, [activeSession, messageInput, saveCurrentSurface, sendMessage, setSurfaceTarget, surfaceTarget]);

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

  const displayError =
    messageError ?? templateError ?? (!isWide && !sessionsModalOpen ? sessionError : null);
  const isClosed = activeSession?.status === 'CLOSED';
  const hasUiSurface = messages.some((m) => m.kind === 'UI');
  const showFormView = viewMode === 'form' && activeTemplateView !== null;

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
            templates={templates}
            activeTemplateId={showFormView ? activeTemplateView?.id ?? null : null}
            onSelectTemplate={(id) => void openTemplate(id)}
            onTogglePinTemplate={(tpl) => void togglePinTemplate(tpl)}
            onDeleteTemplate={(id) => void removeTemplate(id)}
            onCreateSession={openSession}
            onSelectSession={(s) => {
              setActiveSession(s);
              switchToChat();
            }}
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
            hasTemplates={templates.length > 0 || activeTemplateView !== null}
            viewMode={showFormView ? 'form' : 'chat'}
            onSwitchViewMode={(mode) => {
              if (mode === 'form') {
                switchToForm();
              } else {
                switchToChat();
              }
            }}
            onOpenSessions={() => setSessionsModalOpen(true)}
            onCloseActiveSession={() => {
              if (activeSession) {
                void closeSession(activeSession.id);
              }
            }}
          />

          {showFormView && activeTemplateView ? (
            <View style={styles.chatBody}>
              <View style={styles.chatColumn}>
                <FormView
                  template={activeTemplateView}
                  loading={loadingTemplateView}
                  notice={templateNotice}
                  error={templateError}
                  onRefresh={() => void refreshActiveTemplate()}
                  onSwitchToChat={switchToChat}
                  onDismissNotice={clearTemplateNotice}
                  onDismissError={clearTemplateError}
                  onSubmitAction={submitTemplateAction}
                />
              </View>
            </View>
          ) : activeSession ? (
            <View style={styles.chatBody}>
              <View style={styles.chatColumn}>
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
                    {(messageError || templateError) && (
                      <Pressable
                        onPress={() => {
                          clearError();
                          clearTemplateError();
                        }}
                        hitSlop={8}
                        style={webOnly({ cursor: 'pointer', userSelect: 'none' })}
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
                        Chỉ xem lịch sử tin nhắn và giao diện trong phiên này.
                      </Text>
                    </View>
                    {hasUiSurface && (
                      <Pressable
                        style={({ pressed }) => [
                          styles.closedSaveBtn,
                          webOnly({ cursor: 'pointer', userSelect: 'none' }),
                          pressed && styles.secondaryBtnPressed,
                          savingTemplate && styles.btnDisabled,
                        ]}
                        disabled={savingTemplate}
                        onPress={() =>
                          void saveCurrentSurface(activeSession.id, undefined, surfaceTarget?.messageId)
                        }
                      >
                        <Text style={styles.closedSaveBtnText}>
                          {savingTemplate ? 'Đang lưu...' : 'Lưu mẫu'}
                        </Text>
                      </Pressable>
                    )}
                    <Pressable
                      style={({ pressed }) => [
                        styles.closedNewBtn,
                        webOnly({ cursor: 'pointer', userSelect: 'none' }),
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
                      clearTemplateError();
                      setMessageInput(text);
                    }}
                    onSend={() => void handleSendMessage()}
                    sending={sendingMessage || savingTemplate}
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
            templates={templates}
            activeTemplateId={showFormView ? activeTemplateView?.id ?? null : null}
            onSelectTemplate={(id) => void openTemplate(id)}
            onTogglePinTemplate={(tpl) => void togglePinTemplate(tpl)}
            onDeleteTemplate={(id) => void removeTemplate(id)}
            onCreateSession={openSession}
            onSelectSession={(s) => {
              setActiveSession(s);
              switchToChat();
            }}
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
    flexDirection: 'row',
    backgroundColor: color.bg,
  },
  frameWide: {
    backgroundColor: color.bg,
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
    alignItems: 'center',
  },
  chatColumn: {
    flex: 1,
    width: '100%',
    maxWidth: 880,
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
    paddingVertical: 6,
    borderRadius: radius.sm,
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
    fontSize: 12,
    fontWeight: '700',
    color: color.danger,
    paddingHorizontal: 4,
  },
  closedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    marginHorizontal: space.md,
    marginBottom: space.md,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.md,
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
    marginTop: 1,
  },
  closedSaveBtn: {
    minHeight: hit.control,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    backgroundColor: color.surfaceMuted,
    borderWidth: 1,
    borderColor: color.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closedSaveBtnText: {
    ...font.caption,
    color: color.text,
    fontWeight: '700',
  },
  closedNewBtn: {
    minHeight: hit.control,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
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
    padding: space.lg,
  },
  onboardingCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.xl,
    alignItems: 'center',
    gap: space.md,
  },
  onboardingBadge: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onboardingBadgeText: {
    fontSize: 14,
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
  },
  onboardingErr: {
    ...font.caption,
    color: color.danger,
    textAlign: 'center',
    fontWeight: '600',
  },
  onboardingPrimaryBtn: {
    width: '100%',
    minHeight: hit.control,
    borderRadius: radius.md,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.xs,
    ...webOnly({ cursor: 'pointer', userSelect: 'none' }),
  },
  onboardingPrimaryText: {
    ...font.label,
    fontSize: 14,
    color: color.onPrimary,
    fontWeight: '700',
  },
  onboardingSecondaryBtn: {
    width: '100%',
    minHeight: hit.control,
    borderRadius: radius.md,
    backgroundColor: color.surfaceMuted,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...webOnly({ cursor: 'pointer', userSelect: 'none' }),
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
