import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useA2uiRegistry } from '../a2ui/A2uiProvider';
import { A2uiSurface } from '../a2ui/A2uiSurface';
import type { A2uiDocument, A2uiNode, A2uiRegistry, A2uiValues } from '../a2ui/types';
import { validateA2uiDocument } from '../a2ui/validate';
import type { SurfaceTargetSelection } from '../hooks/useChatMessages';
import { ChatMessage } from '../services/chatMessageApi';
import { ChatSessionStatus } from '../services/chatSessionApi';
import { color, elevation, font, radius, space } from '../theme/tokens';
import { isNearBottom, resolveMessageVariant, UI_STARTER_PROMPTS } from './uiLogic';

interface MessageListProps {
  sessionId: string;
  messages: ChatMessage[];
  loading: boolean;
  sending: boolean;
  sessionStatus: ChatSessionStatus;
  surfaceTarget?: SurfaceTargetSelection | null;
  onSelectSurfaceTarget?: (selection: SurfaceTargetSelection | null) => void;
  onSurfaceStateChange?: (messageId: string, values: A2uiValues) => void;
  onSubmitAction: (
    messageId: string,
    buttonId: string,
    values: A2uiValues,
    idempotencyKey: string
  ) => Promise<boolean>;
  onPickStarterPrompt?: (prompt: string) => void;
}

function collectNodeIds(node: A2uiNode | undefined, out: string[] = []): string[] {
  if (!node) {
    return out;
  }
  if (typeof node.id === 'string' && node.id.length > 0) {
    out.push(node.id);
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectNodeIds(child, out);
    }
  }
  return out;
}

interface MessageRowProps {
  msg: ChatMessage;
  a2uiDoc: A2uiDocument | null;
  sessionStatus: ChatSessionStatus;
  isSelected: boolean;
  selectedMode: 'state' | 'edit' | undefined;
  selectedNodeId: string | undefined;
  submittedButtonIds?: ReadonlySet<string>;
  onSelectSurfaceTarget?: (selection: SurfaceTargetSelection | null) => void;
  onSurfaceStateChange?: (messageId: string, values: A2uiValues) => void;
  onSubmitAction: (
    messageId: string,
    buttonId: string,
    values: A2uiValues,
    idempotencyKey: string
  ) => Promise<boolean>;
}

const MessageRow = memo(function MessageRow({
  msg,
  a2uiDoc,
  sessionStatus,
  isSelected,
  selectedMode,
  selectedNodeId,
  submittedButtonIds,
  onSelectSurfaceTarget,
  onSurfaceStateChange,
  onSubmitAction,
}: MessageRowProps) {
  const variant = resolveMessageVariant(msg);

  if (variant === 'user') {
    return (
      <View
        style={styles.userRow}
        accessibilityLabel={`Bạn: ${msg.content}`}
      >
        <View style={styles.userBubble}>
          <Text style={styles.userText} selectable>
            {msg.content}
          </Text>
        </View>
      </View>
    );
  }

  if (variant === 'userAction') {
    return (
      <View
        style={styles.actionRow}
        accessibilityLabel={`Đã gửi hành động: ${msg.content}`}
      >
        <View style={styles.actionPill}>
          <Text style={styles.actionText}>↳ {msg.content}</Text>
          {typeof msg.surfaceRevision === 'number' && (
            <Text style={styles.actionRev}>· Bản {msg.surfaceRevision}</Text>
          )}
        </View>
      </View>
    );
  }

  if (variant === 'assistantUi' && a2uiDoc) {
    const nodeIds =
      isSelected && selectedMode === 'edit' ? collectNodeIds(a2uiDoc.root) : [];
    const isStateMode = isSelected && selectedMode === 'state';
    const isEditMode = isSelected && selectedMode === 'edit';

    return (
      <View
        style={[
          styles.surfaceCard,
          elevation(isSelected ? 3 : 2),
          isSelected && styles.surfaceCardSelected,
        ]}
      >
        <View style={styles.surfaceHeader}>
          <View style={styles.surfaceTitleRow}>
            <View style={styles.surfaceIcon}>
              <Text style={styles.surfaceIconText}>UI</Text>
            </View>
            <Text style={styles.surfaceHeaderTitle}>Giao diện</Text>
            {typeof msg.surfaceRevision === 'number' && (
              <View style={styles.revPill}>
                <Text style={styles.revPillText}>Bản {msg.surfaceRevision}</Text>
              </View>
            )}
          </View>

          {sessionStatus === 'OPEN' && onSelectSurfaceTarget && (
            <View style={styles.surfaceActions}>
              <Pressable
                testID={`surface-state-mode-${msg.id}`}
                style={({ pressed }) => [
                  styles.modeChip,
                  isStateMode && styles.modeChipStateActive,
                  pressed && styles.chipPressed,
                ]}
                onPress={() =>
                  onSelectSurfaceTarget(
                    isStateMode ? null : { messageId: msg.id, mode: 'state' }
                  )
                }
                accessibilityRole="button"
                accessibilityState={{ selected: isStateMode }}
              >
                <Text style={[styles.modeChipText, isStateMode && styles.modeChipTextStateActive]}>
                  State
                </Text>
              </Pressable>

              <Pressable
                testID={`surface-edit-mode-${msg.id}`}
                style={({ pressed }) => [
                  styles.modeChip,
                  isEditMode && styles.modeChipEditActive,
                  pressed && styles.chipPressed,
                ]}
                onPress={() =>
                  onSelectSurfaceTarget(
                    isEditMode ? null : { messageId: msg.id, mode: 'edit' }
                  )
                }
                accessibilityRole="button"
                accessibilityState={{ selected: isEditMode }}
              >
                <Text style={[styles.modeChipText, isEditMode && styles.modeChipTextEditActive]}>
                  /edit UI
                </Text>
              </Pressable>
            </View>
          )}
        </View>

        {nodeIds.length > 0 && onSelectSurfaceTarget && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.nodeChipsContent}
            style={styles.nodeChipsScroll}
          >
            {nodeIds.map((nid) => {
              const activeNode = selectedNodeId === nid;
              return (
                <Pressable
                  key={nid}
                  style={({ pressed }) => [
                    styles.nodeChip,
                    activeNode && styles.nodeChipActive,
                    pressed && styles.chipPressed,
                  ]}
                  onPress={() =>
                    onSelectSurfaceTarget({
                      messageId: msg.id,
                      mode: 'edit',
                      targetId: activeNode ? undefined : nid,
                    })
                  }
                  accessibilityRole="button"
                  accessibilityState={{ selected: activeNode }}
                >
                  <Text style={[styles.nodeChipText, activeNode && styles.nodeChipTextActive]}>
                    #{nid}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        <View style={styles.surfaceContent}>
          <A2uiSurface
            messageId={msg.id}
            document={a2uiDoc}
            serverState={msg.surfaceState ?? undefined}
            serverRevision={msg.surfaceRevision ?? undefined}
            disabled={sessionStatus === 'CLOSED'}
            submittedButtonIds={submittedButtonIds}
            onStateChange={onSurfaceStateChange}
            onSubmitAction={onSubmitAction}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.assistantRow} accessibilityLabel={`Trợ lý: ${msg.content}`}>
      <View style={styles.assistantAvatar}>
        <Text style={styles.assistantAvatarText}>A</Text>
      </View>
      <View style={[styles.assistantBubble, elevation(1)]}>
        <Text style={styles.assistantText} selectable>
          {msg.content}
        </Text>
      </View>
    </View>
  );
});

export function MessageList({
  sessionId,
  messages,
  loading,
  sending,
  sessionStatus,
  surfaceTarget,
  onSelectSurfaceTarget,
  onSurfaceStateChange,
  onSubmitAction,
  onPickStarterPrompt,
}: MessageListProps) {
  const registry: A2uiRegistry = useA2uiRegistry();
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const nearBottomRef = useRef(true);
  const [jumpBanner, setJumpBanner] = useState<{ sessionId: string; show: boolean }>({
    sessionId,
    show: false,
  });

  const submittedButtonsBySurface = useMemo(() => {
    const bySurface = new Map<string, Set<string>>();
    for (const msg of messages) {
      if (msg.kind === 'ACTION' && msg.sourceMessageId) {
        const payloadObj =
          typeof msg.uiPayload === 'object' && msg.uiPayload !== null
            ? (msg.uiPayload as Record<string, unknown>)
            : null;
        const buttonId =
          payloadObj && typeof payloadObj.buttonId === 'string' ? payloadObj.buttonId : null;
        if (buttonId) {
          let set = bySurface.get(msg.sourceMessageId);
          if (!set) {
            set = new Set<string>();
            bySurface.set(msg.sourceMessageId, set);
          }
          set.add(buttonId);
        }
      }
    }
    return bySurface;
  }, [messages]);

  const parsedDocsByMessageId = useMemo(() => {
    const map = new Map<string, A2uiDocument | null>();
    for (const msg of messages) {
      if (msg.kind === 'UI') {
        map.set(msg.id, validateA2uiDocument(msg.uiPayload, registry));
      }
    }
    return map;
  }, [messages, registry]);

  const lastMessageId = messages.length > 0 ? messages[messages.length - 1]?.id : undefined;

  useEffect(() => {
    nearBottomRef.current = true;
  }, [sessionId]);

  useEffect(() => {
    if (lastMessageId && nearBottomRef.current) {
      requestAnimationFrame(() => {
        listRef.current?.scrollToEnd({ animated: true });
      });
    }
  }, [lastMessageId]);

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      const distance = contentSize.height - (contentOffset.y + layoutMeasurement.height);
      const near = isNearBottom(distance);
      nearBottomRef.current = near;
      setJumpBanner({ sessionId, show: !near });
    },
    [sessionId]
  );

  const scrollToBottom = useCallback(() => {
    nearBottomRef.current = true;
    setJumpBanner({ sessionId, show: false });
    requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated: true });
    });
  }, [sessionId]);

  const showJumpToBottom = jumpBanner.sessionId === sessionId && jumpBanner.show;

  const renderItem = useCallback(
    ({ item }: { item: ChatMessage }) => {
      const isSelected = surfaceTarget?.messageId === item.id;
      return (
        <MessageRow
          msg={item}
          a2uiDoc={parsedDocsByMessageId.get(item.id) ?? null}
          sessionStatus={sessionStatus}
          isSelected={isSelected}
          selectedMode={isSelected ? surfaceTarget?.mode : undefined}
          selectedNodeId={isSelected ? surfaceTarget?.targetId : undefined}
          submittedButtonIds={submittedButtonsBySurface.get(item.id)}
          onSelectSurfaceTarget={onSelectSurfaceTarget}
          onSurfaceStateChange={onSurfaceStateChange}
          onSubmitAction={onSubmitAction}
        />
      );
    },
    [
      onSelectSurfaceTarget,
      onSubmitAction,
      onSurfaceStateChange,
      parsedDocsByMessageId,
      sessionStatus,
      submittedButtonsBySurface,
      surfaceTarget?.messageId,
      surfaceTarget?.mode,
      surfaceTarget?.targetId,
    ]
  );

  const emptyComponent = useMemo(() => {
    if (loading) {
      return (
        <View style={styles.emptyWrap}>
          <ActivityIndicator size="small" color={color.primary} />
          <Text style={styles.emptySub}>Đang tải tin nhắn...</Text>
        </View>
      );
    }
    return (
      <View style={styles.emptyWrap}>
        <View style={[styles.emptyCard, elevation(1)]}>
          <Text style={styles.emptyTitle}>Bắt đầu cuộc trò chuyện</Text>
          <Text style={styles.emptySub}>
            Nhắn tin bình thường hoặc gõ <Text style={styles.codeSpan}>/ui</Text> kèm mô tả để AI
            tạo giao diện tương tác ngay trong khung chat.
          </Text>
          {sessionStatus === 'OPEN' && onPickStarterPrompt && (
            <View style={styles.starterRow}>
              {UI_STARTER_PROMPTS.map((item) => (
                <Pressable
                  key={item.label}
                  style={({ pressed }) => [styles.starterChip, pressed && styles.starterChipPressed]}
                  onPress={() => onPickStarterPrompt(item.prompt)}
                >
                  <Text style={styles.starterChipText}>+ {item.label}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      </View>
    );
  }, [loading, onPickStarterPrompt, sessionStatus]);

  return (
    <View style={styles.container}>
      <FlatList
        key={sessionId}
        ref={listRef}
        data={messages}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        extraData={{ surfaceTarget, submittedButtonsBySurface }}
        contentContainerStyle={styles.listContent}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={16}
        windowSize={9}
        removeClippedSubviews={false}
        ListEmptyComponent={emptyComponent}
        ListFooterComponent={
          sending ? (
            <View style={styles.typingRow}>
              <View style={styles.assistantAvatar}>
                <Text style={styles.assistantAvatarText}>A</Text>
              </View>
              <View style={styles.typingPill}>
                <ActivityIndicator size="small" color={color.primary} />
                <Text style={styles.typingText}>Đang xử lý...</Text>
              </View>
            </View>
          ) : undefined
        }
      />

      {showJumpToBottom && messages.length > 0 && (
        <Pressable
          style={({ pressed }) => [styles.jumpBtn, elevation(2), pressed && styles.chipPressed]}
          onPress={scrollToBottom}
          accessibilityRole="button"
          accessibilityLabel="Cuộn xuống tin nhắn mới nhất"
        >
          <Text style={styles.jumpBtnText}>↓ Tin mới nhất</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
    position: 'relative',
  },
  listContent: {
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    gap: space.md,
    flexGrow: 1,
  },
  userRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  userBubble: {
    maxWidth: '84%',
    backgroundColor: color.primary,
    borderRadius: radius.lg,
    borderBottomRightRadius: 4,
    paddingHorizontal: space.md,
    paddingVertical: 10,
  },
  userText: {
    ...font.body,
    color: color.onPrimary,
  },
  assistantRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
  },
  assistantAvatar: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  assistantAvatarText: {
    fontSize: 12,
    fontWeight: '800',
    color: color.primary,
  },
  assistantBubble: {
    maxWidth: '84%',
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.lg,
    borderBottomLeftRadius: 4,
    paddingHorizontal: space.md,
    paddingVertical: 10,
  },
  assistantText: {
    ...font.body,
    color: color.text,
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
    backgroundColor: color.surfaceMuted,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 5,
    maxWidth: '88%',
  },
  actionText: {
    ...font.caption,
    color: color.textMuted,
    fontStyle: 'italic',
  },
  actionRev: {
    ...font.caption,
    color: color.textSubtle,
  },
  surfaceCard: {
    width: '100%',
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: color.border,
    padding: space.md,
    gap: space.sm,
  },
  surfaceCardSelected: {
    borderColor: color.primary,
  },
  surfaceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  surfaceTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  surfaceIcon: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.sm,
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryBorder,
  },
  surfaceIconText: {
    fontSize: 10,
    fontWeight: '800',
    color: color.primary,
    letterSpacing: 0.4,
  },
  surfaceHeaderTitle: {
    ...font.label,
    color: color.text,
  },
  revPill: {
    backgroundColor: color.surfaceMuted,
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
  },
  revPillText: {
    ...font.caption,
    fontSize: 11,
    color: color.textMuted,
    fontWeight: '600',
  },
  surfaceActions: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: color.surfaceMuted,
    borderRadius: radius.pill,
    padding: 3,
    gap: 3,
  },
  modeChip: {
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  modeChipStateActive: {
    backgroundColor: color.primary,
  },
  modeChipEditActive: {
    backgroundColor: color.purple,
  },
  modeChipText: {
    ...font.caption,
    fontSize: 11,
    color: color.textMuted,
    fontWeight: '700',
  },
  modeChipTextStateActive: {
    color: color.onPrimary,
  },
  modeChipTextEditActive: {
    color: color.onPrimary,
  },
  nodeChipsScroll: {
    maxHeight: 36,
  },
  nodeChipsContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
  },
  nodeChip: {
    borderWidth: 1,
    borderColor: color.borderStrong,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: color.surfaceSubtle,
  },
  nodeChipActive: {
    borderColor: color.purple,
    backgroundColor: color.purpleSoft,
  },
  nodeChipText: {
    ...font.caption,
    fontSize: 11,
    color: color.textMuted,
  },
  nodeChipTextActive: {
    color: color.purple,
    fontWeight: '700',
  },
  surfaceContent: {
    marginTop: 2,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space.xxl,
  },
  emptyCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: color.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.border,
    padding: space.xl,
    alignItems: 'center',
    gap: space.sm,
  },
  emptyTitle: {
    ...font.heading,
    color: color.text,
    textAlign: 'center',
  },
  emptySub: {
    ...font.small,
    color: color.textMuted,
    textAlign: 'center',
    lineHeight: 19,
  },
  codeSpan: {
    fontWeight: '700',
    color: color.primary,
  },
  starterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: space.sm,
    marginTop: space.sm,
  },
  starterChip: {
    backgroundColor: color.primarySoft,
    borderWidth: 1,
    borderColor: color.primaryBorder,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 7,
  },
  starterChipPressed: {
    backgroundColor: color.primaryBorder,
  },
  starterChipText: {
    ...font.caption,
    color: color.primaryPressed,
    fontWeight: '700',
  },
  typingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingTop: space.xs,
  },
  typingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 6,
  },
  typingText: {
    ...font.caption,
    color: color.textMuted,
  },
  jumpBtn: {
    position: 'absolute',
    bottom: space.md,
    alignSelf: 'center',
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.borderStrong,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 7,
  },
  jumpBtnText: {
    ...font.caption,
    color: color.primary,
    fontWeight: '700',
  },
  chipPressed: {
    opacity: 0.78,
  },
});
