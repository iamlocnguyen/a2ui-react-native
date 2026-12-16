import {
  ReactNode,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ApiError,
  ChatMessage,
  ReactTree,
  ReactUiAction,
  StatePatchPayload,
  StateResponse,
  StreamStatusPhase,
  UiActionPayload,
  UiPatchPayload,
  UiResponse,
  isLlmPostSaveError,
  isSessionNotFoundError,
  isStaleUiError,
  listMessages as apiListMessages,
  sendMessage as apiSendMessage,
  streamMessage as apiStreamMessage,
} from '../services/chatApi';

export interface ChatUiBridge {
  hydrateMessage: (sessionId: string, messageId: string) => Promise<void>;
  applyStreamSurface: (surfaceId: string) => void;
  applyStreamComponents: (ui: UiResponse) => void;
  applyStreamUiPatch: (uiPatch: UiPatchPayload) => void;
  applyStreamDataModel: (state: StateResponse) => void;
  applyStreamStatePatch: (statePatch: StatePatchPayload) => void;
  applyPersisted: (
    uiPayload?: { messageId: string; reactTree: ReactTree } | null,
    statePayload?: { messageId: string; state: Record<string, unknown> } | null,
    uiPatchPayload?: UiPatchPayload | null,
    statePatchPayload?: StatePatchPayload | null
  ) => void;
  reset: () => void;
  flushBeforeMessage: () => Promise<void>;
  prepareActionPayload: () => Promise<{ messageId: string; state: Record<string, unknown> } | null>;
}

export interface ChatPanelHandle {
  sendActionMessage: (
    sourceComponentId: string,
    action: ReactUiAction | undefined,
    fallbackLabel: string
  ) => Promise<void>;
}

interface ChatPanelProps {
  sessionId: string | null;
  sessionTitle?: string;
  skipInitialFetch?: boolean;
  hideHeader?: boolean;
  showMenuButton?: boolean;
  floatingAction?: ReactNode;
  uiBridge: ChatUiBridge;
  onOpenMenu?: () => void;
  onSendingChange?: (sending: boolean) => void;
  onSessionMissing?: () => void;
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Đã xảy ra lỗi không xác định.';
}

function findLatestUiMessage(messages: ChatMessage[]): ChatMessage | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role === 'AI' && msg.hasUi) {
      return msg;
    }
  }
  return null;
}

/**
 * Self-contained chat conversation panel owning message history, SSE streaming state, error
 * banner, optimistic user messages, and direct calls to `chatApi` (`listMessages`, `streamMessage`,
 * `sendMessage`).
 *
 * Expects `key={sessionId ?? 'none'}` from parent so switching sessions cleanly aborts any
 * running stream and resets local draft/message state.
 *
 * @param props - Active session metadata, UI bridge for `ActiveUiPanel`, and layout options.
 * @returns Rendered chat panel wrapped in `KeyboardAvoidingView`.
 */
export const ChatPanel = forwardRef<ChatPanelHandle, ChatPanelProps>(function ChatPanel(
  {
    sessionId,
    sessionTitle,
    skipInitialFetch = false,
    hideHeader = false,
    showMenuButton = false,
    floatingAction,
    uiBridge,
    onOpenMenu,
    onSendingChange,
    onSessionMissing,
  },
  ref
) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(Boolean(sessionId) && !skipInitialFetch);
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamStatus, setStreamStatus] = useState<StreamStatusPhase | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  const listRef = useRef<FlatList<ChatMessage>>(null);
  const mountedRef = useRef(true);
  const sendingRef = useRef(false);
  const streamAbortRef = useRef<AbortController | null>(null);
  const skipFetchRef = useRef(skipInitialFetch);
  const uiBridgeRef = useRef(uiBridge);
  const onSendingChangeRef = useRef(onSendingChange);
  const onSessionMissingRef = useRef(onSessionMissing);

  useEffect(() => {
    uiBridgeRef.current = uiBridge;
  }, [uiBridge]);

  useEffect(() => {
    onSendingChangeRef.current = onSendingChange;
  }, [onSendingChange]);

  useEffect(() => {
    onSessionMissingRef.current = onSessionMissing;
  }, [onSessionMissing]);

  useEffect(() => {
    onSendingChangeRef.current?.(sending);
  }, [sending]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      streamAbortRef.current?.abort();
      streamAbortRef.current = null;
      onSendingChangeRef.current?.(false);
    };
  }, []);

  useEffect(() => {
    if (!sessionId) {
      setMessages([]);
      setLoading(false);
      uiBridgeRef.current.reset();
      return;
    }

    if (skipFetchRef.current) {
      setMessages([]);
      setLoading(false);
      uiBridgeRef.current.reset();
      return;
    }

    let cancelled = false;
    setLoading(true);
    uiBridgeRef.current.reset();

    apiListMessages(sessionId)
      .then(async (data) => {
        if (cancelled || !mountedRef.current) return;
        setMessages(data);
        setLoading(false);

        const latestUiMsg = findLatestUiMessage(data);
        if (latestUiMsg) {
          await uiBridgeRef.current.hydrateMessage(sessionId, latestUiMsg.id);
        } else {
          uiBridgeRef.current.reset();
        }
      })
      .catch((err) => {
        if (!cancelled && mountedRef.current) {
          setError(toErrorMessage(err));
          setMessages([]);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  // Auto-scroll to the latest message or live streaming AI bubble after layout settles.
  useEffect(() => {
    if (messages.length === 0 && !sending && streamingText.length === 0) return;
    const frameId = requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated: true });
    });
    return () => cancelAnimationFrame(frameId);
  }, [messages.length, sending, streamingText]);

  const resyncSessionState = useCallback(async (targetSessionId: string) => {
    if (!mountedRef.current) return;
    try {
      const synced = await apiListMessages(targetSessionId);
      if (!mountedRef.current) return;
      setMessages(synced);
      const latestUiMsg = findLatestUiMessage(synced);
      if (latestUiMsg) {
        await uiBridgeRef.current.hydrateMessage(targetSessionId, latestUiMsg.id);
      } else {
        uiBridgeRef.current.reset();
      }
    } catch {
      // Preserve existing error banner when secondary resync fails.
    }
  }, []);

  const executeSend = useCallback(
    async (content: string, action?: UiActionPayload): Promise<boolean> => {
      if (!sessionId || sendingRef.current) return false;

      sendingRef.current = true;
      setSending(true);
      setStreamingText('');
      setStreamStatus(null);
      setError(null);

      // Flush pending UI edits before sending so DB state stays ordered behind this turn.
      if (!action) {
        await uiBridgeRef.current.flushBeforeMessage();
      }

      if (!mountedRef.current) {
        sendingRef.current = false;
        return false;
      }

      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const optimisticUser: ChatMessage = {
        id: tempId,
        sessionId,
        role: 'USER',
        content,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUser]);

      const abortController = new AbortController();
      streamAbortRef.current = abortController;
      let userPersisted = false;
      let streamErrorReceived = false;
      let streamUiApplied = false;
      let streamStateApplied = false;

      try {
        await apiStreamMessage(
          sessionId,
          content,
          action,
          (evt) => {
            if (!mountedRef.current) return;

            switch (evt.event) {
              case 'userMessage': {
                userPersisted = true;
                setMessages((prev) => [
                  ...prev.filter((m) => m.id !== tempId),
                  evt.data,
                ]);
                break;
              }
              case 'delta': {
                setStreamingText((prev) => prev + evt.data.text);
                break;
              }
              case 'status': {
                setStreamStatus(evt.data.phase);
                break;
              }
              case 'createSurface': {
                uiBridgeRef.current.applyStreamSurface(evt.data.surfaceId);
                break;
              }
              case 'updateComponents': {
                streamUiApplied = true;
                uiBridgeRef.current.applyStreamComponents(evt.data.ui);
                break;
              }
              case 'patchComponents': {
                streamUiApplied = true;
                uiBridgeRef.current.applyStreamUiPatch(evt.data.patch);
                break;
              }
              case 'updateDataModel': {
                streamStateApplied = true;
                uiBridgeRef.current.applyStreamDataModel(evt.data.state);
                break;
              }
              case 'patchDataModel': {
                streamStateApplied = true;
                uiBridgeRef.current.applyStreamStatePatch(evt.data.patch);
                break;
              }
              case 'done': {
                userPersisted = true;
                setMessages((prev) => [
                  ...prev.filter(
                    (m) => m.id !== tempId && m.id !== evt.data.userMessage.id
                  ),
                  evt.data.userMessage,
                  evt.data.aiMessage,
                ]);
                uiBridgeRef.current.applyPersisted(
                  streamUiApplied ? null : evt.data.ui,
                  streamStateApplied ? null : evt.data.state,
                  streamUiApplied ? null : evt.data.uiPatch,
                  streamStateApplied ? null : evt.data.statePatch
                );
                break;
              }
              case 'error': {
                streamErrorReceived = true;
                setError(evt.data.message || 'Dịch vụ AI gặp sự cố, vui lòng thử lại.');
                break;
              }
            }
          },
          abortController.signal
        );

        return !streamErrorReceived || userPersisted;
      } catch (err) {
        if (err instanceof ApiError && err.code === 'STREAM_ABORTED') {
          return userPersisted;
        }

        // Fall back to synchronous POST /messages only when /stream endpoint is absent (404/405).
        if (err instanceof ApiError && (err.status === 404 || err.status === 405) && !userPersisted) {
          try {
            const result = await apiSendMessage(sessionId, content, action);
            if (mountedRef.current) {
              setMessages((prev) => [
                ...prev.filter((m) => m.id !== tempId),
                result.userMessage,
                result.aiMessage,
              ]);
              uiBridgeRef.current.applyPersisted(
                result.ui,
                result.state,
                result.uiPatch,
                result.statePatch
              );
            }
            return true;
          } catch (fallbackErr) {
            err = fallbackErr;
          }
        }

        if (mountedRef.current) {
          setError(toErrorMessage(err));

          if (err instanceof ApiError && err.code === 'STREAM_INTERRUPTED') {
            await resyncSessionState(sessionId);
            return true;
          }

          if (isStaleUiError(err)) {
            await resyncSessionState(sessionId);
            return false;
          }

          if (isLlmPostSaveError(err) || userPersisted) {
            await resyncSessionState(sessionId);
            return true;
          }

          if (isSessionNotFoundError(err)) {
            onSessionMissingRef.current?.();
            return false;
          }

          setMessages((prev) => prev.filter((m) => m.id !== tempId));
        }
        return false;
      } finally {
        if (streamAbortRef.current === abortController) {
          streamAbortRef.current = null;
        }
        sendingRef.current = false;
        if (mountedRef.current) {
          setStreamingText('');
          setStreamStatus(null);
          setSending(false);
        }
      }
    },
    [resyncSessionState, sessionId]
  );

  useImperativeHandle(
    ref,
    () => ({
      sendActionMessage: async (
        sourceComponentId: string,
        action: ReactUiAction | undefined,
        fallbackLabel: string
      ) => {
        if (!sessionId || sendingRef.current) return;
        const prepared = await uiBridgeRef.current.prepareActionPayload();
        if (!prepared || !mountedRef.current) return;

        const actionName = action?.name?.trim() || fallbackLabel;
        const displayLabel = `▶ ${fallbackLabel}`;
        await executeSend(displayLabel, {
          messageId: prepared.messageId,
          sourceComponentId,
          name: actionName,
          state: prepared.state,
          ...(action?.payload !== undefined ? { payload: action.payload } : {}),
        });
      },
    }),
    [executeSend, sessionId]
  );

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || sending || !sessionId) return;
    setDraft('');
    const ok = await executeSend(trimmed);
    if (!ok && mountedRef.current) {
      setDraft((current) => (current.length === 0 ? trimmed : current));
    }
  };

  const canSend = Boolean(sessionId) && !sending && draft.trim().length > 0;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {!hideHeader ? (
        <View style={styles.header}>
          {showMenuButton && onOpenMenu ? (
            <Pressable
              style={styles.menuButton}
              onPress={onOpenMenu}
              accessibilityLabel="Mở danh sách phiên chat"
            >
              <Text style={styles.menuButtonText}>☰</Text>
            </Pressable>
          ) : null}
          <Text style={styles.title} numberOfLines={1}>
            {sessionTitle ?? 'Chưa chọn phiên chat'}
          </Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable style={styles.errorDismissBtn} onPress={() => setError(null)}>
            <Text style={styles.errorDismiss}>Đóng</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.threadArea}>
        {!sessionId ? (
          <View style={styles.centered}>
            <Text style={styles.placeholderText}>
              Chọn hoặc tạo một phiên chat mới để bắt đầu nhắn tin với AI.
            </Text>
          </View>
        ) : loading ? (
          <View style={styles.centered}>
            <ActivityIndicator color="#4f46e5" />
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={[
              styles.listContent,
              Boolean(floatingAction) && styles.listContentWithFloating,
            ]}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <Text style={styles.placeholderText}>
                  Chưa có tin nhắn nào. Hãy trò chuyện tự nhiên hoặc yêu cầu AI tạo giao diện động.
                </Text>
              </View>
            }
            ListFooterComponent={
              sending ? (
                <View style={[styles.bubble, styles.aiBubble, styles.thinkingBubble]}>
                  <View style={styles.aiBadge}>
                    <Text style={styles.aiBadgeText}>AI</Text>
                  </View>
                  {streamingText.length > 0 ? (
                    <Text style={styles.bubbleContent}>{streamingText}</Text>
                  ) : null}
                  <View style={styles.thinkingRow}>
                    <ActivityIndicator size="small" color="#4f46e5" />
                    <Text style={styles.thinkingText}>
                      {streamStatus === 'building_ui'
                        ? 'Đang dựng giao diện...'
                        : streamStatus === 'repairing_ui'
                          ? 'Đang tinh chỉnh giao diện...'
                          : 'AI đang trả lời...'}
                    </Text>
                  </View>
                </View>
              ) : undefined
            }
            renderItem={({ item }) => {
              const isUser = item.role === 'USER';
              return (
                <View style={[styles.bubble, isUser ? styles.userBubble : styles.aiBubble]}>
                  {!isUser ? (
                    <View style={styles.aiBadge}>
                      <Text style={styles.aiBadgeText}>AI</Text>
                    </View>
                  ) : null}
                  <Text style={[styles.bubbleContent, isUser && styles.userBubbleContent]}>
                    {item.content}
                  </Text>
                </View>
              );
            }}
          />
        )}

        {floatingAction ? (
          <View style={styles.floatingActionWrap} pointerEvents="box-none">
            {floatingAction}
          </View>
        ) : null}
      </View>

      <View style={styles.composerOuter}>
        <View style={styles.composerCapsule}>
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={setDraft}
            placeholder={sessionId ? 'Nhắn tin hoặc yêu cầu tạo giao diện...' : 'Tạo phiên chat trước khi gửi'}
            placeholderTextColor="#94a3b8"
            editable={Boolean(sessionId) && !sending}
            multiline
            onKeyPress={(e) => {
              if (Platform.OS === 'web') {
                const nativeEvent = e.nativeEvent as unknown as {
                  key?: string;
                  shiftKey?: boolean;
                  isComposing?: boolean;
                };
                if (nativeEvent.key === 'Enter' && !nativeEvent.shiftKey && !nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleSend();
                }
              }
            }}
          />
          <Pressable
            style={[styles.sendButton, !canSend && styles.sendButtonDisabled]}
            disabled={!canSend}
            onPress={() => void handleSend()}
            accessibilityLabel="Gửi tin nhắn"
          >
            {sending ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text style={styles.sendButtonText}>↑</Text>
            )}
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f6f7fb',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 15,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#eceff5',
    gap: 10,
  },
  menuButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f1f5f9',
  },
  menuButtonText: {
    fontSize: 16,
    color: '#0f172a',
    fontWeight: '700',
  },
  title: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fef2f2',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fecaca',
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: '#b91c1c',
    lineHeight: 18,
  },
  errorDismissBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#fee2e2',
  },
  errorDismiss: {
    fontSize: 12,
    fontWeight: '700',
    color: '#991b1b',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  emptyWrap: {
    paddingTop: 48,
    paddingHorizontal: 20,
  },
  placeholderText: {
    fontSize: 14,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 22,
  },
  threadArea: {
    flex: 1,
    position: 'relative',
  },
  floatingActionWrap: {
    position: 'absolute',
    right: 16,
    bottom: 12,
    zIndex: 10,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    gap: 12,
  },
  listContentWithFloating: {
    paddingBottom: 72,
  },
  bubble: {
    maxWidth: '84%',
    borderRadius: 18,
    paddingHorizontal: 15,
    paddingVertical: 11,
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: '#4f46e5',
    borderBottomRightRadius: 6,
    shadowColor: '#4f46e5',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 2,
  },
  aiBubble: {
    alignSelf: 'flex-start',
    backgroundColor: '#ffffff',
    borderBottomLeftRadius: 6,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
    gap: 6,
  },
  aiBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#eef2ff',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  aiBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4f46e5',
    letterSpacing: 0.3,
  },
  thinkingBubble: {
    marginTop: 4,
  },
  thinkingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  thinkingText: {
    fontSize: 13,
    color: '#64748b',
    fontStyle: 'italic',
  },
  bubbleContent: {
    fontSize: 14,
    color: '#1e293b',
    lineHeight: 21,
  },
  userBubbleContent: {
    color: '#ffffff',
  },
  composerOuter: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 14,
    backgroundColor: '#f6f7fb',
  },
  composerCapsule: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: '#ffffff',
    borderRadius: 24,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 6,
    gap: 8,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 14,
    elevation: 3,
  },
  input: {
    flex: 1,
    minHeight: 36,
    maxHeight: 110,
    paddingVertical: 8,
    fontSize: 14,
    color: '#0f172a',
  },
  sendButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#4f46e5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: '#cbd5e1',
  },
  sendButtonText: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 19,
  },
});
