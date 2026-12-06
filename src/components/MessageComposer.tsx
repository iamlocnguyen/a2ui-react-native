import { ComponentRef, useCallback, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputContentSizeChangeEvent,
  TextInputKeyPressEvent,
  View,
} from 'react-native';
import type { ComposerInputMode, SurfaceTargetSelection } from '../services/composerRouting';
import { resolveComposerPresentation } from '../services/composerRouting';
import { LlmProviderInfo, MAX_MESSAGE_LENGTH } from '../services/chatMessageApi';
import { ChatSessionStatus } from '../services/chatSessionApi';
import { color, elevation, font, hit, radius, space, webOnly } from '../theme/tokens';
import {
  COMPOSER_MAX_HEIGHT,
  COMPOSER_MIN_HEIGHT,
  clampComposerHeight,
  shouldSubmitOnWebKeyPress,
} from './uiLogic';

interface MessageComposerProps {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void | Promise<unknown>;
  sending: boolean;
  sessionStatus: ChatSessionStatus;
  composerMode: ComposerInputMode;
  onChangeComposerMode: (mode: ComposerInputMode) => void;
  llmProviders?: LlmProviderInfo[];
  selectedLlmId?: string | null;
  onSelectLlmId?: (id: string) => void;
  surfaceTarget?: SurfaceTargetSelection | null;
  onClearSurfaceTarget?: () => void;
}

export function MessageComposer({
  value,
  onChangeText,
  onSend,
  sending,
  sessionStatus,
  composerMode,
  onChangeComposerMode,
  llmProviders = [],
  selectedLlmId,
  onSelectLlmId,
  surfaceTarget,
  onClearSurfaceTarget,
}: MessageComposerProps) {
  const [inputHeight, setInputHeight] = useState(COMPOSER_MIN_HEIGHT);
  const [inputFocused, setInputFocused] = useState(false);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const submitLockRef = useRef(false);

  const presentation = resolveComposerPresentation({
    value,
    composerMode,
    surfaceTarget: surfaceTarget ?? null,
    sending,
    sessionStatus,
    maxLength: MAX_MESSAGE_LENGTH,
  });
  const {
    isClosed,
    isEditMode,
    toggleDisabled,
    sendDisabled,
    overLimit,
    showCounter,
    placeholder,
    sendLabel,
  } = presentation;

  const handleSubmit = useCallback(() => {
    if (sendDisabled || submitLockRef.current) {
      return;
    }
    submitLockRef.current = true;
    void Promise.resolve(onSend()).finally(() => {
      submitLockRef.current = false;
    });
  }, [sendDisabled, onSend]);

  const handleContentSizeChange = useCallback(
    (e: TextInputContentSizeChangeEvent) => {
      setInputHeight(clampComposerHeight(e.nativeEvent.contentSize.height));
    },
    []
  );

  const handleKeyPress = useCallback(
    (e: TextInputKeyPressEvent) => {
      if (Platform.OS !== 'web') {
        return;
      }
      const native = e.nativeEvent as unknown as {
        key?: string;
        shiftKey?: boolean;
        isComposing?: boolean;
        keyCode?: number;
        preventDefault?: () => void;
      };
      if (shouldSubmitOnWebKeyPress(native)) {
        native.preventDefault?.();
        handleSubmit();
      }
    },
    [handleSubmit]
  );

  const handleSelectMode = useCallback(
    (nextMode: ComposerInputMode) => {
      if (toggleDisabled) {
        return;
      }
      onChangeComposerMode(nextMode);
      inputRef.current?.focus();
    },
    [onChangeComposerMode, toggleDisabled]
  );

  const uiActive = !surfaceTarget && composerMode === 'ui';
  const textActive = !surfaceTarget && composerMode === 'text';

  return (
    <View style={styles.outer}>
      <View
        style={[
          styles.dockCard,
          elevation(1),
          inputFocused && (isEditMode ? styles.dockCardEditFocus : styles.dockCardFocused),
        ]}
      >
        <View style={styles.topBar}>
          <View
            style={[styles.modeToggle, surfaceTarget && styles.modeToggleMuted]}
            accessibilityRole="radiogroup"
            accessibilityLabel="Chế độ khung chat"
          >
            <Pressable
              testID="composer-mode-ui"
              style={({ pressed }) => [
                styles.modePill,
                uiActive && styles.modePillActive,
                webOnly({ cursor: 'pointer', userSelect: 'none' }),
                pressed && !toggleDisabled && styles.modePillPressed,
              ]}
              disabled={toggleDisabled}
              onPress={() => handleSelectMode('ui')}
              accessibilityRole="radio"
              accessibilityState={{ selected: uiActive, disabled: toggleDisabled }}
            >
              <Text style={[styles.modePillText, uiActive && styles.modePillTextActive]}>
                Tạo UI
              </Text>
            </Pressable>

            <Pressable
              testID="composer-mode-text"
              style={({ pressed }) => [
                styles.modePill,
                textActive && styles.modePillActive,
                webOnly({ cursor: 'pointer', userSelect: 'none' }),
                pressed && !toggleDisabled && styles.modePillPressed,
              ]}
              disabled={toggleDisabled}
              onPress={() => handleSelectMode('text')}
              accessibilityRole="radio"
              accessibilityState={{ selected: textActive, disabled: toggleDisabled }}
            >
              <Text style={[styles.modePillText, textActive && styles.modePillTextActive]}>
                Nhắn tin
              </Text>
            </Pressable>
          </View>

          {surfaceTarget ? (
            <View style={[styles.targetChip, isEditMode ? styles.targetEdit : styles.targetState]}>
              <Text
                style={[
                  styles.targetChipText,
                  isEditMode ? styles.targetEditText : styles.targetStateText,
                ]}
                numberOfLines={1}
              >
                {isEditMode
                  ? `Sửa UI${surfaceTarget.targetId ? ` · #${surfaceTarget.targetId}` : ''}`
                  : 'Cập nhật State'}
              </Text>
              {onClearSurfaceTarget && (
                <Pressable
                  onPress={onClearSurfaceTarget}
                  hitSlop={8}
                  style={webOnly({ cursor: 'pointer', userSelect: 'none' })}
                  accessibilityRole="button"
                  accessibilityLabel="Hủy chế độ đang chọn"
                >
                  <Text style={styles.targetClearText}>✕</Text>
                </Pressable>
              )}
            </View>
          ) : (
            llmProviders.length > 1 &&
            composerMode === 'ui' &&
            onSelectLlmId && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.llmRow}
                style={styles.llmScroll}
              >
                {llmProviders.map((provider) => {
                  const active = provider.id === selectedLlmId;
                  return (
                    <Pressable
                      key={provider.id}
                      testID={`llm-select-${provider.id}`}
                      style={({ pressed }) => [
                        styles.llmChip,
                        active && styles.llmChipActive,
                        webOnly({ cursor: 'pointer', userSelect: 'none' }),
                        pressed && !toggleDisabled && styles.modePillPressed,
                      ]}
                      disabled={toggleDisabled}
                      onPress={() => onSelectLlmId(provider.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active, disabled: toggleDisabled }}
                    >
                      <Text style={[styles.llmChipText, active && styles.llmChipTextActive]}>
                        {provider.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )
          )}
        </View>

        <View style={styles.inputRow}>
          <TextInput
            ref={inputRef}
            testID="chat-message-input"
            style={[
              styles.input,
              { height: inputHeight },
              webOnly({ outlineStyle: 'none' }),
            ]}
            placeholder={placeholder}
            placeholderTextColor={color.textSubtle}
            multiline
            scrollEnabled={inputHeight >= COMPOSER_MAX_HEIGHT}
            value={value}
            onFocus={() => setInputFocused(true)}
            onBlur={() => setInputFocused(false)}
            onChangeText={(next) => {
              if (next.length === 0) {
                setInputHeight(COMPOSER_MIN_HEIGHT);
              }
              onChangeText(next);
            }}
            onContentSizeChange={handleContentSizeChange}
            onKeyPress={handleKeyPress}
            editable={!sending && !isClosed}
          />

          <View style={styles.sendCol}>
            {showCounter && (
              <Text style={[styles.counter, overLimit && styles.counterError]}>
                {value.length}/{MAX_MESSAGE_LENGTH}
              </Text>
            )}
            <Pressable
              testID="send-chat-message-button"
              style={({ pressed }) => [
                styles.sendBtn,
                isEditMode && styles.sendBtnEdit,
                webOnly({ cursor: 'pointer', userSelect: 'none' }),
                pressed && !sendDisabled && styles.sendBtnPressed,
                sendDisabled && styles.sendBtnDisabled,
              ]}
              disabled={sendDisabled}
              onPress={handleSubmit}
              accessibilityRole="button"
              accessibilityLabel={sendLabel}
            >
              <Text style={styles.sendBtnText}>{sendLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    paddingHorizontal: space.md,
    paddingTop: space.xs,
    paddingBottom: space.md,
    backgroundColor: color.bg,
  },
  dockCard: {
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.borderStrong,
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingTop: 6,
    paddingBottom: 6,
    gap: 6,
  },
  dockCardFocused: {
    borderColor: color.primary,
  },
  dockCardEditFocus: {
    borderColor: color.purple,
  },
  topBar: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  modeToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: color.surfaceMuted,
    borderRadius: radius.pill,
    padding: 2,
    gap: 2,
    flexShrink: 0,
  },
  modeToggleMuted: {
    opacity: 0.65,
  },
  modePill: {
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  modePillActive: {
    backgroundColor: color.primary,
  },
  modePillPressed: {
    opacity: 0.85,
  },
  modePillText: {
    fontSize: 11,
    lineHeight: 15,
    color: color.textMuted,
    fontWeight: '700',
  },
  modePillTextActive: {
    color: color.onPrimary,
  },
  targetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
    maxWidth: '58%',
  },
  targetState: {
    backgroundColor: color.primarySoft,
    borderColor: color.primaryBorder,
  },
  targetEdit: {
    backgroundColor: color.purpleSoft,
    borderColor: color.purpleBorder,
  },
  targetChipText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  targetStateText: {
    color: color.primaryPressed,
  },
  targetEditText: {
    color: color.purple,
  },
  targetClearText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    color: color.danger,
  },
  llmScroll: {
    flexGrow: 0,
    maxWidth: '58%',
  },
  llmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  llmChip: {
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: color.surfaceSubtle,
  },
  llmChipActive: {
    borderColor: color.primary,
    backgroundColor: color.primarySoft,
  },
  llmChipText: {
    fontSize: 11,
    lineHeight: 15,
    color: color.textMuted,
    fontWeight: '600',
  },
  llmChipTextActive: {
    color: color.primaryPressed,
    fontWeight: '700',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: COMPOSER_MIN_HEIGHT,
    maxHeight: COMPOSER_MAX_HEIGHT,
    paddingHorizontal: 4,
    paddingVertical: 8,
    fontSize: 14,
    lineHeight: 20,
    color: color.text,
  },
  sendCol: {
    alignItems: 'flex-end',
    gap: 2,
    flexShrink: 0,
  },
  sendBtn: {
    minHeight: hit.control,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    backgroundColor: color.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnEdit: {
    backgroundColor: color.purple,
  },
  sendBtnPressed: {
    opacity: 0.88,
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
  sendBtnText: {
    ...font.caption,
    fontSize: 13,
    color: color.onPrimary,
    fontWeight: '700',
  },
  counter: {
    fontSize: 10,
    lineHeight: 14,
    color: color.textSubtle,
    fontVariant: ['tabular-nums'],
  },
  counterError: {
    color: color.danger,
    fontWeight: '700',
  },
});
