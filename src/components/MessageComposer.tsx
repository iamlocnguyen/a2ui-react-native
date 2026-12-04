import { ComponentRef, useCallback, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TextInputContentSizeChangeEvent,
  TextInputKeyPressEvent,
  View,
} from 'react-native';
import type { SurfaceTargetSelection } from '../hooks/useChatMessages';
import { MAX_MESSAGE_LENGTH } from '../services/chatMessageApi';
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
  surfaceTarget?: SurfaceTargetSelection | null;
  onClearSurfaceTarget?: () => void;
}

export function MessageComposer({
  value,
  onChangeText,
  onSend,
  sending,
  sessionStatus,
  surfaceTarget,
  onClearSurfaceTarget,
}: MessageComposerProps) {
  const [inputHeight, setInputHeight] = useState(COMPOSER_MIN_HEIGHT);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const submitLockRef = useRef(false);

  const isClosed = sessionStatus === 'CLOSED';
  const trimmedLength = value.trim().length;
  const overLimit = value.length > MAX_MESSAGE_LENGTH;
  const disabled = isClosed || sending || trimmedLength === 0 || overLimit;
  const isEditMode = surfaceTarget?.mode === 'edit';
  const isStateMode = surfaceTarget?.mode === 'state';
  const showQuickUiChip = !isClosed && !surfaceTarget && trimmedLength === 0;
  const showCounter = value.length >= 1500;

  const placeholder = isEditMode
    ? `Mô tả chỉnh sửa giao diện${surfaceTarget?.targetId ? ` (#${surfaceTarget.targetId})` : ''}...`
    : isStateMode
      ? 'Nhập thay đổi state (chỉ gửi state, không gửi cây UI)...'
      : 'Nhắn tin hoặc gõ /ui để tạo giao diện...';

  const sendLabel = sending
    ? 'Đang gửi...'
    : isEditMode
      ? 'Sửa UI'
      : isStateMode
        ? 'Lưu State'
        : 'Gửi';

  const handleSubmit = useCallback(() => {
    if (disabled || submitLockRef.current) {
      return;
    }
    submitLockRef.current = true;
    void Promise.resolve(onSend()).finally(() => {
      submitLockRef.current = false;
    });
  }, [disabled, onSend]);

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

  const handleQuickUi = useCallback(() => {
    onChangeText('/ui ');
    inputRef.current?.focus();
  }, [onChangeText]);

  return (
    <View style={styles.container}>
      {surfaceTarget && (
        <View style={[styles.targetBanner, isEditMode ? styles.bannerEdit : styles.bannerState]}>
          <Text
            style={[styles.targetBannerText, isEditMode ? styles.bannerEditText : styles.bannerStateText]}
            numberOfLines={1}
          >
            {isEditMode
              ? `Đang sửa UI (/edit)${surfaceTarget.targetId ? ` · #${surfaceTarget.targetId}` : ''}`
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

      {showQuickUiChip && (
        <View style={styles.quickRow}>
          <Pressable
            style={({ pressed }) => [styles.quickChip, pressed && styles.quickChipPressed]}
            onPress={handleQuickUi}
            accessibilityRole="button"
            accessibilityLabel="Chèn lệnh /ui"
          >
            <Text style={styles.quickChipText}>+ /ui Tạo giao diện</Text>
          </Pressable>
        </View>
      )}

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
            pressed && !disabled && styles.sendBtnPressed,
            disabled && styles.sendBtnDisabled,
          ]}
          disabled={disabled}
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
  quickRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  quickChip: {
    backgroundColor: color.surfaceMuted,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 5,
  },
  quickChipPressed: {
    backgroundColor: color.border,
  },
  quickChipText: {
    ...font.caption,
    color: color.primary,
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
