import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, SafeAreaView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { ChatPanel } from './src/components/ChatPanel';
import { SessionList } from './src/components/SessionList';
import { useChat } from './src/hooks/useChat';

const WIDE_BREAKPOINT = 720;

/**
 * Root application component composing the responsive chat layout.
 *
 * Renders a persistent 2-column layout on wide screens (`>= 720px`) and a full-height chat panel
 * with a toggleable left overlay drawer on narrow screens (`< 720px`).
 *
 * @returns Root React Native element.
 */
export default function App() {
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const chat = useChat();

  const handleCreate = async () => {
    const created = await chat.createSession();
    if (created && !isWide) {
      setDrawerOpen(false);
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

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      <View style={[styles.layout, isWide && styles.layoutRow]}>
        {isWide ? <View style={styles.sidebarWide}>{sessionListNode}</View> : null}

        <View style={styles.chatArea}>
          <ChatPanel
            key={chat.selectedSessionId ?? 'none'}
            session={chat.selectedSession}
            messages={chat.messages}
            activeUi={chat.activeUi}
            loading={chat.loadingMessages}
            sending={chat.sending}
            error={chat.error}
            showMenuButton={!isWide}
            onOpenMenu={() => setDrawerOpen(true)}
            onDismissError={chat.clearError}
            onSend={chat.sendMessage}
            onChangeUiState={chat.updateActiveState}
            onFlushUiState={() => void chat.flushActiveState()}
            onUiAction={(action, label) => void chat.triggerUiAction(action, label)}
          />
        </View>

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
    backgroundColor: '#ffffff',
  },
  layout: {
    flex: 1,
    position: 'relative',
  },
  layoutRow: {
    flexDirection: 'row',
  },
  sidebarWide: {
    width: 260,
  },
  chatArea: {
    flex: 1,
  },
  drawerOverlay: {
    flexDirection: 'row',
    zIndex: 20,
  },
  drawerPanel: {
    width: 280,
    maxWidth: '82%',
    backgroundColor: '#f8fafc',
    shadowColor: '#0f172a',
    shadowOffset: { width: 2, height: 0 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 6,
  },
  drawerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
  },
});
