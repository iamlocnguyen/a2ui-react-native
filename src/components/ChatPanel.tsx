import { useEffect, useRef, useState } from 'react';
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
import { ChatMessage, ChatSession, ReactUiAction } from '../services/chatApi';
import { ActiveUiView } from '../hooks/useChat';
import { ActiveUiPanel } from './ActiveUiPanel';
import { StateChangeKind } from './DynamicUiRenderer';

interface ChatPanelProps {
  session: ChatSession | null;
  messages: ChatMessage[];
  activeUi: ActiveUiView | null;
  loading: boolean;
  sending: boolean;
  error: string | null;
  showMenuButton?: boolean;
  onOpenMenu?: () => void;
  onDismissError: () => void;
  onSend: (content: string) => Promise<boolean>;
  onChangeUiState: (bindPath: string, value: unknown, kind: StateChangeKind) => void;
  onFlushUiState: () => void;
  onUiAction: (action: ReactUiAction | undefined, fallbackLabel: string) => void;
}

/**
 * Main chat conversation area showing the session header, error banner, auto-scrolling message list,
 * AI thinking indicator, and message composer.
 *
 * Clears the input immediately on send for snappy UX and restores the text only if the request fails
 * before saving (and the user hasn't already started typing new text).
 *
 * @param props - Active session, messages, status flags, optional mobile menu trigger, and handlers.
 * @returns Rendered chat panel wrapped in `KeyboardAvoidingView`.
 */
export function ChatPanel({
  session,
  messages,
  activeUi,
  loading,
  sending,
  error,
  showMenuButton = false,
  onOpenMenu,
  onDismissError,
  onSend,
  onChangeUiState,
  onFlushUiState,
  onUiAction,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<FlatList<ChatMessage>>(null);

  // Auto-scroll to the latest message or AI thinking indicator after layout settles.
  useEffect(() => {
    if (messages.length === 0 && !sending) return;
    const frameId = requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated: true });
    });
    return () => cancelAnimationFrame(frameId);
  }, [messages.length, sending]);

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || sending || !session) return;
    setDraft('');
    const ok = await onSend(trimmed);
    if (!ok) {
      setDraft((current) => (current.length === 0 ? trimmed : current));
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.header}>
        {showMenuButton && onOpenMenu ? (
          <Pressable style={styles.menuButton} onPress={onOpenMenu} accessibilityLabel="Mở danh sách phiên chat">
            <Text style={styles.menuButtonText}>☰</Text>
          </Pressable>
        ) : null}
        <Text style={styles.title} numberOfLines={1}>
          {session ? session.title : 'Chưa chọn phiên chat'}
        </Text>
      </View>

      {error ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={onDismissError}>
            <Text style={styles.errorDismiss}>Đóng</Text>
          </Pressable>
        </View>
      ) : null}

      {!session ? (
        <View style={styles.centered}>
          <Text style={styles.placeholderText}>
            Chọn hoặc tạo một phiên chat mới để bắt đầu nhắn tin với AI.
          </Text>
        </View>
      ) : loading ? (
        <View style={styles.centered}>
          <ActivityIndicator />
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <Text style={styles.placeholderText}>
              Chưa có tin nhắn nào trong phiên này. Hãy gửi câu hỏi cho AI.
            </Text>
          }
          ListFooterComponent={
            sending ? (
              <View style={[styles.bubble, styles.aiBubble, styles.thinkingBubble]}>
                <Text style={[styles.bubbleRole, styles.aiRole]}>AI</Text>
                <View style={styles.thinkingRow}>
                  <ActivityIndicator size="small" color="#475569" />
                  <Text style={styles.thinkingText}>AI đang trả lời...</Text>
                </View>
              </View>
            ) : undefined
          }
          renderItem={({ item }) => {
            const isUser = item.role === 'user';
            return (
              <View style={[styles.bubble, isUser ? styles.userBubble : styles.aiBubble]}>
                <Text style={[styles.bubbleRole, isUser ? styles.userRole : styles.aiRole]}>
                  {isUser ? 'Bạn' : 'AI'}
                </Text>
                <Text style={styles.bubbleContent}>{item.content}</Text>
              </View>
            );
          }}
        />
      )}

      {activeUi ? (
        <ActiveUiPanel
          messageId={activeUi.messageId}
          reactTree={activeUi.reactTree}
          state={activeUi.state}
          loading={activeUi.loading}
          saving={activeUi.saving}
          error={activeUi.error}
          onChangeState={onChangeUiState}
          onFlushState={onFlushUiState}
          onAction={onUiAction}
        />
      ) : null}

      <View style={styles.composer}>
        <TextInput
          style={styles.input}
          value={draft}
          onChangeText={setDraft}
          placeholder={session ? 'Nhập tin nhắn gửi AI...' : 'Tạo phiên chat trước khi gửi'}
          editable={Boolean(session) && !sending}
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
          style={[styles.sendButton, (!session || sending || !draft.trim()) && styles.sendButtonDisabled]}
          disabled={!session || sending || !draft.trim()}
          onPress={() => void handleSend()}
        >
          <Text style={styles.sendButtonText}>{sending ? 'Đang trả lời...' : 'Gửi'}</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    gap: 10,
  },
  menuButton: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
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
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fef2f2',
    borderBottomWidth: 1,
    borderBottomColor: '#fecaca',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: '#b91c1c',
    marginRight: 12,
  },
  errorDismiss: {
    fontSize: 13,
    fontWeight: '600',
    color: '#991b1b',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  placeholderText: {
    fontSize: 14,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 22,
  },
  listContent: {
    padding: 16,
    gap: 10,
  },
  bubble: {
    maxWidth: '80%',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: '#eff6ff',
    borderColor: '#bfdbfe',
  },
  aiBubble: {
    alignSelf: 'flex-start',
    backgroundColor: '#f8fafc',
    borderColor: '#e2e8f0',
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
    color: '#475569',
    fontStyle: 'italic',
  },
  bubbleRole: {
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 2,
    textTransform: 'uppercase',
  },
  userRole: {
    color: '#1d4ed8',
  },
  aiRole: {
    color: '#475569',
  },
  bubbleContent: {
    fontSize: 14,
    color: '#0f172a',
    lineHeight: 20,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
    gap: 8,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    color: '#0f172a',
  },
  sendButton: {
    backgroundColor: '#2563eb',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
  },
  sendButtonDisabled: {
    backgroundColor: '#94a3b8',
  },
  sendButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
});
