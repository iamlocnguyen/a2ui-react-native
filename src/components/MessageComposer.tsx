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
import { color, font, hit, radius, space } from '../theme/tokens';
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
    <View style={styles.container}>
      {surfaceTarget && (
        <View style={[styles.targetBanner, isEditMode ? styles.bannerEdit : styles.bannerState]}>
          <Text
            style={[styles.targetBannerText, isEditMode ? styles.bannerEditText : styles.bannerStateText]}
            numberOfLines={1}
          >
            {isEditMode
              ? `Đang sửa giao diện${surfaceTarget.targetId ? ` · #${surfaceTarget.targetId}` : ''}`
              : 'Đang cập nhật State (chỉ gửi state)'}
          </Text>
          {onClearSurfaceTarget && (
            <Pressable
              onPress={onClearSurfaceTarget}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Hủy chế độ đang chọn"
            >
              <Text style={styles.targetClearText}>Hủy</Text>
            </Pressable>
          )}
        </View>
      )}

      <View style={styles.modeBar}>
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
              pressed && !toggleDisabled && styles.modePillPressed,
            ]}
            disabled={toggleDisabled}
            onPress={() => handleSelectMode('ui')}
            accessibilityRole="radio"
            accessibilityState={{ selected: uiActive, disabled: toggleDisabled }}
          >
            <Text style={[styles.modePillText, uiActive && styles.modePillTextActive]}>Tạo UI</Text>
          </Pressable>

          <Pressable
            testID="composer-mode-text"
            style={({ pressed }) => [
              styles.modePill,
              textActive && styles.modePillActive,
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
          <Text style={styles.modeOverrideHint} numberOfLines={1}>
            Đang chỉnh thẻ
          </Text>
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

      <View style={styles.composerRow}>
        <TextInput
          ref={inputRef}
          testID="chat-message-input"
          style={[styles.input, { height: inputHeight }]}
          placeholder={placeholder}
          placeholderTextColor={color.textSubtle}
          multiline
          scrollEnabled={inputHeight >= COMPOSER_MAX_HEIGHT}
          value={value}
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

        <Pressable
          testID="send-chat-message-button"
          style={({ pressed }) => [
            styles.sendBtn,
            isEditMode && styles.sendBtnEdit,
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

      {showCounter && (
        <Text style={[styles.counter, overLimit && styles.counterError]}>
          {value.length}/{MAX_MESSAGE_LENGTH}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: color.surface,
    borderTopWidth: 1,
    borderTopColor: color.border,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    paddingBottom: space.md,
    gap: space.sm,
  },
  targetBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    gap: space.sm,
  },
  bannerState: {
    backgroundColor: color.primarySoft,
    borderColor: color.primaryBorder,
  },
  bannerEdit: {
    backgroundColor: color.purpleSoft,
    borderColor: color.purpleBorder,
  },
  targetBannerText: {
    flex: 1,
    ...font.caption,
    fontWeight: '700',
  },
  bannerStateText: {
    color: color.primaryPressed,
  },
  bannerEditText: {
    color: color.purple,
  },
  targetClearText: {
    ...font.caption,
    fontWeight: '700',
    color: color.danger,
  },
  modeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  modeToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: color.surfaceMuted,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.pill,
    padding: 3,
    gap: 2,
  },
  modeToggleMuted: {
    opacity: 0.72,
  },
  modePill: {
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 5,
  },
  modePillActive: {
    backgroundColor: color.primary,
  },
  modePillPressed: {
    opacity: 0.85,
  },
  modePillText: {
    ...font.caption,
    color: color.textMuted,
    fontWeight: '700',
  },
  modePillTextActive: {
    color: color.onPrimary,
  },
  modeOverrideHint: {
    ...font.caption,
    color: color.textSubtle,
    fontStyle: 'italic',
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
    borderColor: color.borderStrong,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: color.surfaceSubtle,
  },
  llmChipActive: {
    borderColor: color.primary,
    backgroundColor: color.primarySoft,
  },
  llmChipText: {
    ...font.caption,
    fontSize: 11,
    color: color.textMuted,
    fontWeight: '600',
  },
  llmChipTextActive: {
    color: color.primaryPressed,
    fontWeight: '700',
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space.sm,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: COMPOSER_MIN_HEIGHT,
    maxHeight: COMPOSER_MAX_HEIGHT,
    borderWidth: 1,
    borderColor: color.borderStrong,
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingVertical: 10,
    fontSize: 15,
    lineHeight: 20,
    color: color.text,
    backgroundColor: color.surfaceSubtle,
  },
  sendBtn: {
    minHeight: hit.min,
    paddingHorizontal: space.lg,
    borderRadius: radius.lg,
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
    ...font.label,
    fontSize: 14,
    color: color.onPrimary,
    fontWeight: '700',
  },
  counter: {
    ...font.caption,
    fontSize: 11,
    color: color.textSubtle,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  counterError: {
    color: color.danger,
    fontWeight: '700',
  },
});
