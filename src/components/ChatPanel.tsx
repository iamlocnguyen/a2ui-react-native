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
import { ChatMessage, ChatSession, StreamStatusPhase } from '../services/chatApi';

interface ChatPanelProps {
  session: ChatSession | null;
  messages: ChatMessage[];
  loading: boolean;
  sending: boolean;
  streamingText?: string;
  streamStatus?: StreamStatusPhase | null;
  error: string | null;
  hideHeader?: boolean;
  showMenuButton?: boolean;
  onOpenMenu?: () => void;
  onDismissError: () => void;
  onSend: (content: string) => Promise<boolean>;
}

/**
 * Main chat conversation area showing the optional session header, error banner, auto-scrolling
 * message list, AI thinking indicator, and floating capsule message composer.
 *
 * Clears the input immediately on send for snappy UX and restores the text only if the request
 * fails before saving (and the user hasn't already started typing new text).
 *
 * @param props - Active session, messages, status flags, header visibility options, and handlers.
 * @returns Rendered chat panel wrapped in `KeyboardAvoidingView`.
 */
export function ChatPanel({
  session,
  messages,
  loading,
  sending,
  streamingText = '',
  streamStatus = null,
  error,
  hideHeader = false,
  showMenuButton = false,
  onOpenMenu,
  onDismissError,
  onSend,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<FlatList<ChatMessage>>(null);

  // Auto-scroll to the latest message or live streaming AI bubble after layout settles.
  useEffect(() => {
    if (messages.length === 0 && !sending && streamingText.length === 0) return;
    const frameId = requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated: true });
    });
    return () => cancelAnimationFrame(frameId);
  }, [messages.length, sending, streamingText]);

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || sending || !session) return;
    setDraft('');
    const ok = await onSend(trimmed);
    if (!ok) {
      setDraft((current) => (current.length === 0 ? trimmed : current));
    }
  };

  const canSend = Boolean(session) && !sending && draft.trim().length > 0;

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
            {session ? session.title : 'Chưa chọn phiên chat'}
          </Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable style={styles.errorDismissBtn} onPress={onDismissError}>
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
          <ActivityIndicator color="#4f46e5" />
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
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

      <View style={styles.composerOuter}>
        <View style={styles.composerCapsule}>
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={setDraft}
            placeholder={session ? 'Nhắn tin hoặc yêu cầu tạo giao diện...' : 'Tạo phiên chat trước khi gửi'}
            placeholderTextColor="#94a3b8"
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
}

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
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    gap: 12,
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
