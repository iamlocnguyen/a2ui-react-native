import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { ChatPanel } from './src/components/ChatPanel';
import { SessionList } from './src/components/SessionList';
import { useChat } from './src/hooks/useChat';

export default function App() {
  const { width } = useWindowDimensions();
  const isWide = width >= 720;
  const chat = useChat();

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      <View style={[styles.layout, isWide ? styles.layoutRow : styles.layoutColumn]}>
        <View style={isWide ? styles.sidebarWide : styles.sidebarCompact}>
          <SessionList
            sessions={chat.sessions}
            selectedSessionId={chat.selectedSessionId}
            loading={chat.loadingSessions}
            onCreate={() => void chat.createSession()}
            onSelect={chat.selectSession}
            onDelete={(id) => void chat.deleteSession(id)}
          />
        </View>
        <View style={styles.chatArea}>
          <ChatPanel
            session={chat.selectedSession}
            messages={chat.messages}
            loading={chat.loadingMessages}
            sending={chat.sending}
            error={chat.error}
            onDismissError={chat.clearError}
            onSend={chat.sendMessage}
          />
        </View>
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
  },
  layoutRow: {
    flexDirection: 'row',
  },
  layoutColumn: {
    flexDirection: 'column',
  },
  sidebarWide: {
    width: 260,
  },
  sidebarCompact: {
    maxHeight: 220,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  chatArea: {
    flex: 1,
  },
});
