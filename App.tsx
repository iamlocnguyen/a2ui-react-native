import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import {
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { ActiveUiPanel } from './src/components/ActiveUiPanel';
import { ChatPanel } from './src/components/ChatPanel';
import { SessionList } from './src/components/SessionList';
import { useChat } from './src/hooks/useChat';

const WIDE_BREAKPOINT = 720;
const DESKTOP_BREAKPOINT = 1040;

type MobileTab = 'chat' | 'ui';

/**
 * Root application component composing the responsive chat + dedicated dynamic UI slot layout.
 *
 * - Wide screens (`>= 720px`): persistent 3-column layout (session sidebar, chat thread, and
 *   dedicated right-hand interactive UI region where new backend UIs replace old ones cleanly).
 * - Narrow/phone screens (`< 720px`): unified mobile top bar with a left session drawer (`☰`) and
 *   a pill segmented control switching between `Chat` and the full-height `Giao diện` region.
 *
 * @returns Root React Native element.
 */
export default function App() {
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;
  const isDesktop = width >= DESKTOP_BREAKPOINT;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>('chat');
  const chat = useChat();

  const handleCreate = async () => {
    const created = await chat.createSession();
    if (created && !isWide) {
      setDrawerOpen(false);
      setMobileTab('chat');
    }
  };

  const handleSelect = (sessionId: string) => {
    chat.selectSession(sessionId);
    if (!isWide) {
      setDrawerOpen(false);
    }
  };

  const sessionListNode = (
    <SessionList
      sessions={chat.sessions}
      selectedSessionId={chat.selectedSessionId}
      loading={chat.loadingSessions}
      creating={chat.creating}
      deletingId={chat.deletingId}
      onCreate={() => void handleCreate()}
      onSelect={handleSelect}
      onDelete={(id) => void chat.deleteSession(id)}
    />
  );

  const uiSlotNode = (
    <ActiveUiPanel
      activeUi={chat.activeUi}
      busy={chat.sending}
      onChangeState={chat.updateActiveState}
      onFlushState={() => void chat.flushActiveState()}
      onReload={() => void chat.reloadActiveUi()}
      onAction={(componentId, action, label) =>
        void chat.triggerUiAction(componentId, action, label)
      }
    />
  );

  const chatPanelNode = (
    <ChatPanel
      key={chat.selectedSessionId ?? 'none'}
      session={chat.selectedSession}
      messages={chat.messages}
      loading={chat.loadingMessages}
      sending={chat.sending}
      streamingText={chat.streamingText}
      streamStatus={chat.streamStatus}
      error={chat.error}
      hideHeader={!isWide}
      onDismissError={chat.clearError}
      onSend={chat.sendMessage}
    />
  );

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      <View style={[styles.layout, isWide && styles.layoutRow]}>
        {isWide ? (
          <View style={isDesktop ? styles.sidebarDesktop : styles.sidebarTablet}>
            {sessionListNode}
          </View>
        ) : null}

        {isWide ? (
          <>
            <View style={styles.chatArea}>{chatPanelNode}</View>
            <View style={isDesktop ? styles.uiPaneDesktop : styles.uiPaneTablet}>{uiSlotNode}</View>
          </>
        ) : (
          <View style={styles.mobileContainer}>
            <View style={styles.mobileHeader}>
              <Pressable
                style={styles.mobileMenuBtn}
                onPress={() => setDrawerOpen(true)}
                accessibilityLabel="Mở danh sách phiên chat"
              >
                <Text style={styles.mobileMenuText}>☰</Text>
              </Pressable>
              <Text style={styles.mobileTitle} numberOfLines={1}>
                {chat.selectedSession ? chat.selectedSession.title : 'Chưa chọn phiên chat'}
              </Text>
              <View style={styles.mobileHeaderSpacer} />
            </View>

            <View style={styles.segmentedWrap}>
              <View style={styles.segmentedTrack}>
                <Pressable
                  style={[styles.segmentedPill, mobileTab === 'chat' && styles.segmentedPillActive]}
                  onPress={() => setMobileTab('chat')}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: mobileTab === 'chat' }}
                >
                  <Text
                    style={[
                      styles.segmentedText,
                      mobileTab === 'chat' && styles.segmentedTextActive,
                    ]}
                  >
                    Chat
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.segmentedPill, mobileTab === 'ui' && styles.segmentedPillActive]}
                  onPress={() => setMobileTab('ui')}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: mobileTab === 'ui' }}
                >
                  <Text
                    style={[
                      styles.segmentedText,
                      mobileTab === 'ui' && styles.segmentedTextActive,
                    ]}
                  >
                    Giao diện
                  </Text>
                  {chat.activeUi ? <View style={styles.tabBadgeDot} /> : null}
                </Pressable>
              </View>
            </View>

            <View style={styles.mobileBody}>
              {mobileTab === 'chat' ? chatPanelNode : uiSlotNode}
            </View>
          </View>
        )}

        {!isWide && drawerOpen ? (
          <View style={[StyleSheet.absoluteFill, styles.drawerOverlay]}>
            <View style={styles.drawerPanel}>{sessionListNode}</View>
            <Pressable
              style={styles.drawerBackdrop}
              onPress={() => setDrawerOpen(false)}
              accessibilityLabel="Đóng danh sách phiên chat"
            />
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#f6f7fb',
  },
  layout: {
    flex: 1,
    position: 'relative',
  },
  layoutRow: {
    flexDirection: 'row',
  },
  sidebarDesktop: {
    width: 260,
  },
  sidebarTablet: {
    width: 210,
  },
  chatArea: {
    flex: 1,
  },
  uiPaneDesktop: {
    width: 420,
    borderLeftWidth: 1,
    borderLeftColor: '#eceff5',
  },
  uiPaneTablet: {
    width: 300,
    borderLeftWidth: 1,
    borderLeftColor: '#eceff5',
  },
  mobileContainer: {
    flex: 1,
    backgroundColor: '#f6f7fb',
  },
  mobileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 8,
    backgroundColor: '#f6f7fb',
  },
  mobileMenuBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 2,
  },
  mobileMenuText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  mobileTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'center',
    marginHorizontal: 10,
    letterSpacing: -0.2,
  },
  mobileHeaderSpacer: {
    width: 38,
  },
  segmentedWrap: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    backgroundColor: '#f6f7fb',
  },
  segmentedTrack: {
    flexDirection: 'row',
    backgroundColor: '#e8ecf4',
    borderRadius: 999,
    padding: 4,
    gap: 4,
  },
  segmentedPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 999,
  },
  segmentedPillActive: {
    backgroundColor: '#ffffff',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  segmentedText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#64748b',
  },
  segmentedTextActive: {
    color: '#4f46e5',
  },
  tabBadgeDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#4f46e5',
  },
  mobileBody: {
    flex: 1,
  },
  drawerOverlay: {
    flexDirection: 'row',
    zIndex: 20,
  },
  drawerPanel: {
    width: 280,
    maxWidth: '82%',
    backgroundColor: '#ffffff',
    shadowColor: '#0f172a',
    shadowOffset: { width: 2, height: 0 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  drawerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
  },
});
