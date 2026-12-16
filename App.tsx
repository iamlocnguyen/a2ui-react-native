import { StatusBar } from 'expo-status-bar';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  ActiveUiPanel,
  ActiveUiPanelHandle,
  ActiveUiStatus,
} from './src/components/ActiveUiPanel';
import { ChatPanel, ChatPanelHandle, ChatUiBridge } from './src/components/ChatPanel';
import { SessionList } from './src/components/SessionList';
import { ChatSession } from './src/services/chatApi';

const WIDE_BREAKPOINT = 720;
const DESKTOP_BREAKPOINT = 1040;

const INITIAL_UI_STATUS: ActiveUiStatus = {
  hasUi: false,
  loading: false,
  saving: false,
  error: null,
};

/**
 * Root layout shell coordinating responsive slots for three self-contained panels:
 * - {@link SessionList}: owns chat sessions and session CRUD API calls.
 * - {@link ChatPanel}: owns messages, SSE streaming, and action dispatch.
 * - {@link ActiveUiPanel}: owns active `reactTree`/`chat_state` and debounced `PUT /state` syncing.
 *
 * Keeps all three panels in stable tree slots across viewport resizing and mobile sheet toggles
 * so child component state never resets unexpectedly when crossing breakpoints.
 *
 * @returns Root React Native element.
 */
export default function App() {
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;
  const isDesktop = width >= DESKTOP_BREAKPOINT;

  const [selectedSession, setSelectedSession] = useState<ChatSession | null>(null);
  const [skipFetchSessionId, setSkipFetchSessionId] = useState<string | null>(null);
  const [sessionRefreshSignal, setSessionRefreshSignal] = useState(0);
  const [sending, setSending] = useState(false);
  const [uiStatus, setUiStatus] = useState<ActiveUiStatus>(INITIAL_UI_STATUS);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [uiSheetSessionId, setUiSheetSessionId] = useState<string | null>(null);

  const chatPanelRef = useRef<ChatPanelHandle>(null);
  const activeUiRef = useRef<ActiveUiPanelHandle>(null);

  const selectedSessionId = selectedSession?.id ?? null;
  const uiSheetOpen =
    !isWide &&
    uiStatus.hasUi &&
    selectedSessionId !== null &&
    uiSheetSessionId === selectedSessionId;

  const handleSelectSession = useCallback(
    (session: ChatSession | null, options?: { skipMessagesFetch?: boolean }) => {
      setSelectedSession(session);
      setSkipFetchSessionId(options?.skipMessagesFetch && session ? session.id : null);
      setUiSheetSessionId(null);
      if (!session) {
        setUiStatus(INITIAL_UI_STATUS);
      }
    },
    []
  );

  const uiBridge = useMemo<ChatUiBridge>(
    () => ({
      hydrateMessage: (sessionId, messageId) =>
        activeUiRef.current?.hydrateMessage(sessionId, messageId) ?? Promise.resolve(),
      applyStreamSurface: (surfaceId) => {
        activeUiRef.current?.applyStreamSurface(surfaceId);
      },
      applyStreamComponents: (ui) => {
        activeUiRef.current?.applyStreamComponents(ui);
      },
      applyStreamUiPatch: (uiPatch) => {
        activeUiRef.current?.applyStreamUiPatch(uiPatch);
      },
      applyStreamDataModel: (state) => {
        activeUiRef.current?.applyStreamDataModel(state);
      },
      applyStreamStatePatch: (statePatch) => {
        activeUiRef.current?.applyStreamStatePatch(statePatch);
      },
      applyPersisted: (uiPayload, statePayload, uiPatchPayload, statePatchPayload) => {
        activeUiRef.current?.applyPersisted(
          uiPayload,
          statePayload,
          uiPatchPayload,
          statePatchPayload
        );
      },
      reset: () => {
        activeUiRef.current?.reset();
      },
      flushBeforeMessage: () =>
        activeUiRef.current?.flushBeforeMessage() ?? Promise.resolve(),
      prepareActionPayload: () =>
        activeUiRef.current?.prepareActionPayload() ?? Promise.resolve(null),
    }),
    []
  );

  const mobileUiBubble =
    !isWide && uiStatus.hasUi ? (
      <Pressable
        style={[styles.uiBubbleButton, sending && styles.uiBubbleButtonBusy]}
        onPress={() => setUiSheetSessionId(selectedSessionId)}
        accessibilityRole="button"
        accessibilityLabel="Mở giao diện tương tác"
      >
        {sending || uiStatus.loading ? (
          <ActivityIndicator size="small" color="#ffffff" />
        ) : (
          <View
            style={[
              styles.uiBubbleDot,
              uiStatus.error
                ? styles.uiBubbleDotError
                : uiStatus.saving
                  ? styles.uiBubbleDotSaving
                  : styles.uiBubbleDotReady,
            ]}
          />
        )}
        <Text style={styles.uiBubbleText}>
          {sending ? 'Đang cập nhật...' : 'Mở giao diện'}
        </Text>
      </Pressable>
    ) : null;

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      <View style={[styles.layout, isWide && styles.layoutRow]}>
        <View
          style={
            isWide
              ? isDesktop
                ? styles.sidebarDesktop
                : styles.sidebarTablet
              : drawerOpen
                ? [StyleSheet.absoluteFill, styles.drawerOverlay]
                : styles.hiddenSlot
          }
        >
          <View style={isWide ? styles.fill : styles.drawerPanel}>
            <SessionList
              selectedSessionId={selectedSessionId}
              refreshSignal={sessionRefreshSignal}
              onSelectSession={handleSelectSession}
              onAfterSelect={() => {
                if (!isWide) setDrawerOpen(false);
              }}
              onAfterCreate={() => {
                if (!isWide) setDrawerOpen(false);
              }}
            />
          </View>
          {!isWide && drawerOpen ? (
            <Pressable
              style={styles.drawerBackdrop}
              onPress={() => setDrawerOpen(false)}
              accessibilityLabel="Đóng danh sách phiên chat"
            />
          ) : null}
        </View>

        <View style={isWide ? styles.chatArea : styles.mobileContainer}>
          {!isWide ? (
            <View style={styles.mobileHeader}>
              <Pressable
                style={styles.mobileMenuBtn}
                onPress={() => setDrawerOpen(true)}
                accessibilityLabel="Mở danh sách phiên chat"
              >
                <Text style={styles.mobileMenuText}>☰</Text>
              </Pressable>
              <Text style={styles.mobileTitle} numberOfLines={1}>
                {selectedSession ? selectedSession.title : 'Chưa chọn phiên chat'}
              </Text>
              <View style={styles.mobileHeaderSpacer} />
            </View>
          ) : null}

          <View style={styles.mobileBody}>
            <ChatPanel
              key={selectedSessionId ?? 'none'}
              ref={chatPanelRef}
              sessionId={selectedSessionId}
              sessionTitle={selectedSession?.title}
              skipInitialFetch={Boolean(
                selectedSessionId && skipFetchSessionId === selectedSessionId
              )}
              hideHeader={!isWide}
              floatingAction={mobileUiBubble}
              uiBridge={uiBridge}
              onSendingChange={setSending}
              onSessionMissing={() => setSessionRefreshSignal((n) => n + 1)}
            />
          </View>
        </View>

        <View
          style={
            isWide
              ? isDesktop
                ? styles.uiPaneDesktop
                : styles.uiPaneTablet
              : uiSheetOpen
                ? [StyleSheet.absoluteFill, styles.sheetOverlay]
                : styles.hiddenSlot
          }
        >
          {!isWide && uiSheetOpen ? (
            <Pressable
              style={styles.sheetBackdropTap}
              onPress={() => setUiSheetSessionId(null)}
              accessibilityLabel="Đóng khung giao diện"
            />
          ) : null}
          <View style={isWide ? styles.fill : styles.sheetCard}>
            {!isWide && uiSheetOpen ? <View style={styles.sheetHandle} /> : null}
            <ActiveUiPanel
              key={selectedSessionId ?? 'none'}
              ref={activeUiRef}
              sessionId={selectedSessionId}
              busy={sending}
              onAction={(componentId, action, label) =>
                void chatPanelRef.current?.sendActionMessage(componentId, action, label)
              }
              onClose={!isWide ? () => setUiSheetSessionId(null) : undefined}
              onStatusChange={setUiStatus}
            />
          </View>
        </View>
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
  fill: {
    flex: 1,
  },
  hiddenSlot: {
    display: 'none',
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
  mobileBody: {
    flex: 1,
  },
  uiBubbleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#4f46e5',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 999,
    shadowColor: '#4f46e5',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 6,
  },
  uiBubbleButtonBusy: {
    backgroundColor: '#6366f1',
  },
  uiBubbleDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  uiBubbleDotReady: {
    backgroundColor: '#34d399',
  },
  uiBubbleDotSaving: {
    backgroundColor: '#fbbf24',
  },
  uiBubbleDotError: {
    backgroundColor: '#fca5a5',
  },
  uiBubbleText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
  sheetOverlay: {
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.42)',
    zIndex: 30,
  },
  sheetBackdropTap: {
    flex: 1,
  },
  sheetCard: {
    height: '82%',
    maxHeight: '88%',
    backgroundColor: '#f6f7fb',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    elevation: 10,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#cbd5e1',
    alignSelf: 'center',
    marginTop: 10,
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
