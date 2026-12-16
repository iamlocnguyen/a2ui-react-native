import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  ReactTree,
  ReactUiAction,
  StatePatchPayload,
  StateResponse,
  UiPatchPayload,
  UiResponse,
  getState as apiGetState,
  getUi as apiGetUi,
  replaceState as apiReplaceState,
  saveUiTemplate as apiSaveUiTemplate,
} from '../services/chatApi';
import { getByPath, isStateValueEqual, setByPath } from '../utils/statePath';
import { applyReactUiPatch, applyStateMergePatch } from '../utils/uiPatch';
import { DynamicUiRenderer, StateChangeKind } from './DynamicUiRenderer';

const TEXT_DEBOUNCE_MS = 400;
const DISCRETE_DEBOUNCE_MS = 180;

export interface ActiveUiView {
  messageId: string;
  reactTree: ReactTree | null;
  state: Record<string, unknown>;
  loading: boolean;
  saving: boolean;
  error: string | null;
}

export interface ActiveUiStatus {
  hasUi: boolean;
  loading: boolean;
  saving: boolean;
  error: string | null;
}

export interface ActiveUiPanelHandle {
  hydrateMessage: (sessionId: string, messageId: string) => Promise<void>;
  applyStreamSurface: (surfaceId: string) => void;
  applyStreamComponents: (ui: UiResponse) => void;
  applyStreamUiPatch: (uiPatch: UiPatchPayload) => void;
  applyStreamDataModel: (state: StateResponse) => void;
  applyStreamStatePatch: (statePatch: StatePatchPayload) => void;
  applyPersisted: (
    uiPayload?: { messageId: string; reactTree: ReactTree } | null,
    statePayload?: { messageId: string; state: Record<string, unknown> } | null,
    uiPatchPayload?: UiPatchPayload | null,
    statePatchPayload?: StatePatchPayload | null
  ) => void;
  reset: () => void;
  flushBeforeMessage: () => Promise<void>;
  prepareActionPayload: () => Promise<{ messageId: string; state: Record<string, unknown> } | null>;
}

export interface ActiveUiPanelProps {
  sessionId: string | null;
  busy?: boolean;
  onAction: (
    sourceComponentId: string,
    action: ReactUiAction | undefined,
    fallbackLabel: string
  ) => void;
  onClose?: () => void;
  onStatusChange?: (status: ActiveUiStatus) => void;
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Đã xảy ra lỗi không xác định.';
}

/**
 * Self-contained dynamic-UI panel owning active `chat_ui`/`chat_state` hydration (`GET /ui`,
 * `GET /state`), local-first editing, serialized Last-Write-Wins `PUT /state` syncing, and
 * rendering the latest backend `reactTree` cleanly via `key={activeUi.messageId}`.
 *
 * Exposes {@link ActiveUiPanelHandle} so `ChatPanel` can push SSE UI/state updates and flush
 * pending edits before sending messages or actions.
 *
 * @param props - Active `sessionId`, `busy` lock flag, action callback, and optional close/status hooks.
 * @returns Full-height interactive UI canvas region.
 */
export const ActiveUiPanel = forwardRef<ActiveUiPanelHandle, ActiveUiPanelProps>(
  function ActiveUiPanel(
    { sessionId, busy = false, onAction, onClose, onStatusChange },
    ref
  ) {
    const [activeUi, setActiveUi] = useState<ActiveUiView | null>(null);
    const [savingTemplate, setSavingTemplate] = useState(false);
    const [savedTemplateInfo, setSavedTemplateInfo] = useState<{
      messageId: string;
      promptCount: number;
    } | null>(null);

    const sessionIdRef = useRef<string | null>(sessionId);
    const busyRef = useRef(busy);
    const activeUiMsgIdRef = useRef<string | null>(null);
    const localReactTreeRef = useRef<ReactTree | null>(null);
    const localUiStateRef = useRef<Record<string, unknown>>({});
    const dirtyPathsRef = useRef<Set<string>>(new Set());
    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const saveChainRef = useRef<Promise<void>>(Promise.resolve());
    const activeUiErrorRef = useRef<string | null>(null);
    const hydrateEpochRef = useRef(0);
    const onStatusChangeRef = useRef(onStatusChange);

    useEffect(() => {
      sessionIdRef.current = sessionId;
    }, [sessionId]);

    useEffect(() => {
      busyRef.current = busy;
    }, [busy]);

    useEffect(() => {
      onStatusChangeRef.current = onStatusChange;
    }, [onStatusChange]);

    const cancelDebounceTimer = useCallback(() => {
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    }, []);

    const reset = useCallback(() => {
      cancelDebounceTimer();
      hydrateEpochRef.current += 1;
      activeUiMsgIdRef.current = null;
      localReactTreeRef.current = null;
      localUiStateRef.current = {};
      dirtyPathsRef.current.clear();
      activeUiErrorRef.current = null;
      setActiveUi(null);
    }, [cancelDebounceTimer]);

    useEffect(() => {
      return () => {
        cancelDebounceTimer();
      };
    }, [cancelDebounceTimer]);

    useEffect(() => {
      onStatusChangeRef.current?.({
        hasUi: Boolean(sessionId && activeUi),
        loading: activeUi?.loading ?? false,
        saving: activeUi?.saving ?? false,
        error: activeUi?.error ?? null,
      });
    }, [sessionId, activeUi]);

    const hydrateMessage = useCallback(
      async (targetSessionId: string, messageId: string): Promise<void> => {
        const myEpoch = ++hydrateEpochRef.current;
        cancelDebounceTimer();
        dirtyPathsRef.current.clear();
        activeUiMsgIdRef.current = messageId;
        localReactTreeRef.current = null;
        localUiStateRef.current = {};
        activeUiErrorRef.current = null;
        setActiveUi({
          messageId,
          reactTree: null,
          state: {},
          loading: true,
          saving: false,
          error: null,
        });

        try {
          const [uiRes, stateRes] = await Promise.all([
            apiGetUi(targetSessionId, messageId),
            apiGetState(targetSessionId, messageId),
          ]);
          if (myEpoch !== hydrateEpochRef.current || sessionIdRef.current !== targetSessionId) {
            return;
          }
          activeUiMsgIdRef.current = uiRes.messageId;
          localReactTreeRef.current = uiRes.reactTree;
          localUiStateRef.current = stateRes.state;
          dirtyPathsRef.current.clear();
          activeUiErrorRef.current = null;
          setActiveUi({
            messageId: uiRes.messageId,
            reactTree: uiRes.reactTree,
            state: stateRes.state,
            loading: false,
            saving: false,
            error: null,
          });
        } catch (err) {
          if (myEpoch === hydrateEpochRef.current && sessionIdRef.current === targetSessionId) {
            const msg = toErrorMessage(err);
            activeUiErrorRef.current = msg;
            setActiveUi((prev) =>
              prev
                ? { ...prev, loading: false, error: msg }
                : {
                    messageId,
                    reactTree: null,
                    state: {},
                    loading: false,
                    saving: false,
                    error: msg,
                  }
            );
          }
        }
      },
      [cancelDebounceTimer]
    );

    const flushState = useCallback(async (): Promise<void> => {
      cancelDebounceTimer();
      const targetSessionId = sessionIdRef.current;
      const targetMsgId = activeUiMsgIdRef.current;
      if (!targetSessionId || !targetMsgId) return;
      if (dirtyPathsRef.current.size === 0 && !activeUiErrorRef.current) {
        await saveChainRef.current.catch(() => undefined);
        return;
      }

      const nextSave = saveChainRef.current
        .catch(() => undefined)
        .then(async () => {
          if (sessionIdRef.current !== targetSessionId || activeUiMsgIdRef.current !== targetMsgId) {
            return;
          }
          if (dirtyPathsRef.current.size === 0 && !activeUiErrorRef.current) {
            return;
          }

          activeUiErrorRef.current = null;
          setActiveUi((prev) =>
            prev?.messageId === targetMsgId ? { ...prev, saving: true, error: null } : prev
          );

          const snapshotState = localUiStateRef.current;
          const snapshotDirty = new Set(dirtyPathsRef.current);

          try {
            await apiReplaceState(targetSessionId, targetMsgId, snapshotState);
            if (sessionIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMsgId) {
              for (const path of snapshotDirty) {
                if (
                  isStateValueEqual(
                    getByPath(snapshotState, path),
                    getByPath(localUiStateRef.current, path)
                  )
                ) {
                  dirtyPathsRef.current.delete(path);
                }
              }
            }
          } catch (err) {
            if (sessionIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMsgId) {
              const msg = toErrorMessage(err);
              activeUiErrorRef.current = msg;
              setActiveUi((prev) =>
                prev?.messageId === targetMsgId ? { ...prev, error: msg } : prev
              );
            }
          } finally {
            if (sessionIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMsgId) {
              setActiveUi((prev) =>
                prev?.messageId === targetMsgId ? { ...prev, saving: false } : prev
              );
            }
          }
        });

      saveChainRef.current = nextSave;
      await nextSave;
    }, [cancelDebounceTimer]);

    const handleChangeState = useCallback(
      (bindPath: string, value: unknown, kind: StateChangeKind) => {
        if (!sessionIdRef.current || !activeUiMsgIdRef.current || busyRef.current) return;
        const nextState = setByPath(localUiStateRef.current, bindPath, value);
        localUiStateRef.current = nextState;
        dirtyPathsRef.current.add(bindPath);
        activeUiErrorRef.current = null;
        setActiveUi((prev) => (prev ? { ...prev, state: nextState, error: null } : prev));

        cancelDebounceTimer();
        const delay = kind === 'text' ? TEXT_DEBOUNCE_MS : DISCRETE_DEBOUNCE_MS;
        debounceTimerRef.current = setTimeout(() => {
          debounceTimerRef.current = null;
          void flushState();
        }, delay);
      },
      [cancelDebounceTimer, flushState]
    );

    const handleRetry = () => {
      if (!activeUi || !sessionIdRef.current) return;
      if (!activeUi.reactTree) {
        void hydrateMessage(sessionIdRef.current, activeUi.messageId);
      } else {
        void flushState();
      }
    };

    const handleSaveTemplate = async () => {
      const targetSessionId = sessionIdRef.current;
      if (!targetSessionId || !activeUi || !activeUi.reactTree || busyRef.current || savingTemplate) {
        return;
      }
      const targetMessageId = activeUi.messageId;
      setSavingTemplate(true);
      try {
        const res = await apiSaveUiTemplate(targetSessionId, targetMessageId);
        if (sessionIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMessageId) {
          setSavedTemplateInfo({
            messageId: targetMessageId,
            promptCount: Array.isArray(res.prompts) ? res.prompts.length : 1,
          });
        }
      } catch (err) {
        const msg = toErrorMessage(err);
        if (sessionIdRef.current === targetSessionId && activeUiMsgIdRef.current === targetMessageId) {
          activeUiErrorRef.current = msg;
          setActiveUi((prev) =>
            prev?.messageId === targetMessageId ? { ...prev, error: msg } : prev
          );
        }
      } finally {
        setSavingTemplate(false);
      }
    };

    const applyUiPatchLocal = useCallback(
      (uiPatch: UiPatchPayload) => {
        const targetSessionId = sessionIdRef.current;
        const currentTree = localReactTreeRef.current;
        const currentMsgId = activeUiMsgIdRef.current;
        if (!currentTree || currentMsgId !== uiPatch.baseMessageId) {
          if (targetSessionId) {
            void hydrateMessage(targetSessionId, uiPatch.messageId);
          }
          return;
        }
        const nextTree = applyReactUiPatch(currentTree, uiPatch.ops);
        if (!nextTree) {
          if (targetSessionId) {
            void hydrateMessage(targetSessionId, uiPatch.messageId);
          }
          return;
        }
        cancelDebounceTimer();
        dirtyPathsRef.current.clear();
        activeUiMsgIdRef.current = uiPatch.messageId;
        localReactTreeRef.current = nextTree;
        activeUiErrorRef.current = null;
        setActiveUi({
          messageId: uiPatch.messageId,
          reactTree: nextTree,
          state: localUiStateRef.current,
          loading: false,
          saving: false,
          error: null,
        });
      },
      [cancelDebounceTimer, hydrateMessage]
    );

    const applyStatePatchLocal = useCallback(
      (statePatch: StatePatchPayload) => {
        const targetSessionId = sessionIdRef.current;
        const currentMsgId = activeUiMsgIdRef.current;
        if (!localReactTreeRef.current || currentMsgId !== statePatch.messageId) {
          if (targetSessionId) {
            void hydrateMessage(targetSessionId, statePatch.messageId);
          }
          return;
        }
        cancelDebounceTimer();
        dirtyPathsRef.current.clear();
        const nextState = applyStateMergePatch(localUiStateRef.current, statePatch.patch);
        localUiStateRef.current = nextState;
        activeUiErrorRef.current = null;
        setActiveUi((prev) => (prev ? { ...prev, state: nextState, error: null } : prev));
      },
      [cancelDebounceTimer, hydrateMessage]
    );

    useImperativeHandle(
      ref,
      () => ({
        hydrateMessage,
        applyStreamSurface: (surfaceId: string) => {
          cancelDebounceTimer();
          dirtyPathsRef.current.clear();
          activeUiMsgIdRef.current = surfaceId;
          localReactTreeRef.current = null;
          activeUiErrorRef.current = null;
          setActiveUi((prev) =>
            prev
              ? { ...prev, messageId: surfaceId, error: null }
              : {
                  messageId: surfaceId,
                  reactTree: null,
                  state: {},
                  loading: false,
                  saving: false,
                  error: null,
                }
          );
        },
        applyStreamComponents: (ui: UiResponse) => {
          cancelDebounceTimer();
          dirtyPathsRef.current.clear();
          activeUiMsgIdRef.current = ui.messageId;
          localReactTreeRef.current = ui.reactTree;
          activeUiErrorRef.current = null;
          setActiveUi({
            messageId: ui.messageId,
            reactTree: ui.reactTree,
            state: localUiStateRef.current,
            loading: false,
            saving: false,
            error: null,
          });
        },
        applyStreamUiPatch: applyUiPatchLocal,
        applyStreamDataModel: (stateRes: StateResponse) => {
          cancelDebounceTimer();
          dirtyPathsRef.current.clear();
          localUiStateRef.current = stateRes.state;
          activeUiErrorRef.current = null;
          setActiveUi((prev) =>
            prev ? { ...prev, state: stateRes.state, error: null } : prev
          );
        },
        applyStreamStatePatch: applyStatePatchLocal,
        applyPersisted: (uiPayload, statePayload, uiPatchPayload, statePatchPayload) => {
          if (uiPayload) {
            cancelDebounceTimer();
            dirtyPathsRef.current.clear();
            activeUiMsgIdRef.current = uiPayload.messageId;
            localReactTreeRef.current = uiPayload.reactTree;
            const nextState = statePayload?.state ?? {};
            localUiStateRef.current = nextState;
            activeUiErrorRef.current = null;
            setActiveUi({
              messageId: uiPayload.messageId,
              reactTree: uiPayload.reactTree,
              state: nextState,
              loading: false,
              saving: false,
              error: null,
            });
            return;
          }
          if (uiPatchPayload) {
            applyUiPatchLocal(uiPatchPayload);
          }
          if (statePayload) {
            cancelDebounceTimer();
            dirtyPathsRef.current.clear();
            localUiStateRef.current = statePayload.state;
            activeUiErrorRef.current = null;
            setActiveUi((prev) =>
              prev ? { ...prev, state: statePayload.state, error: null } : prev
            );
          } else if (statePatchPayload) {
            applyStatePatchLocal(statePatchPayload);
          }
        },
        reset,
        flushBeforeMessage: async () => {
          if (dirtyPathsRef.current.size > 0) {
            await flushState();
          }
        },
        prepareActionPayload: async () => {
          const targetMsgId = activeUiMsgIdRef.current;
          if (!targetMsgId || busyRef.current) return null;
          cancelDebounceTimer();
          await saveChainRef.current.catch(() => undefined);
          dirtyPathsRef.current.clear();
          return {
            messageId: targetMsgId,
            state: localUiStateRef.current,
          };
        },
      }),
      [
        applyStatePatchLocal,
        applyUiPatchLocal,
        cancelDebounceTimer,
        flushState,
        hydrateMessage,
        reset,
      ]
    );

    const visibleUi = sessionId ? activeUi : null;
    const isTemplateSaved = Boolean(visibleUi && savedTemplateInfo?.messageId === visibleUi.messageId);

    return (
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Giao diện
          </Text>
          <View style={styles.headerActions}>
            {visibleUi && visibleUi.reactTree && !visibleUi.loading ? (
              <Pressable
                style={[
                  styles.saveTemplateButton,
                  isTemplateSaved && styles.saveTemplateButtonSaved,
                  (busy || savingTemplate) && styles.saveTemplateButtonDisabled,
                ]}
                disabled={busy || savingTemplate}
                onPress={() => void handleSaveTemplate()}
                accessibilityRole="button"
                accessibilityLabel="Lưu giao diện mẫu"
              >
                <Text
                  style={[
                    styles.saveTemplateButtonText,
                    isTemplateSaved && styles.saveTemplateButtonTextSaved,
                  ]}
                >
                  {savingTemplate
                    ? 'Đang lưu mẫu...'
                    : isTemplateSaved
                      ? `✓ Đã lưu (${savedTemplateInfo?.promptCount ?? 1} câu)`
                      : 'Lưu giao diện'}
                </Text>
              </Pressable>
            ) : null}
            {visibleUi ? (
              busy ? (
                <View style={[styles.statusPill, styles.statusPillLoading]}>
                  <ActivityIndicator size="small" color="#4f46e5" />
                  <Text style={styles.statusLoadingText}>AI đang xử lý...</Text>
                </View>
              ) : visibleUi.loading ? (
                <View style={[styles.statusPill, styles.statusPillLoading]}>
                  <ActivityIndicator size="small" color="#4f46e5" />
                  <Text style={styles.statusLoadingText}>Đang tải...</Text>
                </View>
              ) : visibleUi.saving ? (
                <View style={[styles.statusPill, styles.statusPillSaving]}>
                  <View style={[styles.statusDot, styles.statusDotSaving]} />
                  <Text style={styles.statusSavingText}>Đang lưu...</Text>
                </View>
              ) : (
                <View style={[styles.statusPill, styles.statusPillSaved]}>
                  <View style={[styles.statusDot, styles.statusDotSaved]} />
                  <Text style={styles.statusSavedText}>Đã đồng bộ</Text>
                </View>
              )
            ) : null}
            {onClose ? (
              <Pressable
                style={styles.closeButton}
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Đóng giao diện tương tác"
              >
                <Text style={styles.closeButtonText}>Đóng</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {visibleUi?.error ? (
          <View style={styles.errorRow}>
            <Text style={styles.errorText}>{visibleUi.error}</Text>
            <Pressable style={styles.retryButton} onPress={handleRetry}>
              <Text style={styles.retryText}>Thử lại</Text>
            </Pressable>
          </View>
        ) : null}

        <ScrollView
          style={styles.bodyScroll}
          contentContainerStyle={styles.bodyContent}
          keyboardShouldPersistTaps="handled"
        >
          {!visibleUi ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyBadge}>
                <Text style={styles.emptyBadgeText}>Giao diện thông minh</Text>
              </View>
              <Text style={styles.emptyTitle}>Chưa có giao diện tương tác</Text>
              <Text style={styles.emptyDescription}>
                Hãy nhắn tin tự nhiên (ví dụ: &ldquo;Tạo biểu mẫu đặt vé&rdquo;) để trợ lý dựng giao
                diện tại đây. Khi có bản mới, giao diện cũ sẽ tự động được thay thế.
              </Text>
            </View>
          ) : visibleUi.loading && !visibleUi.reactTree ? (
            <View style={styles.loadingCard}>
              <ActivityIndicator size="small" color="#4f46e5" />
              <Text style={styles.loadingText}>Đang tải giao diện...</Text>
            </View>
          ) : visibleUi.reactTree ? (
            <View style={styles.canvasWrapper}>
              <DynamicUiRenderer
                key={visibleUi.messageId}
                node={visibleUi.reactTree.root}
                state={visibleUi.state}
                disabled={busy}
                onChangeState={handleChangeState}
                onFlushState={() => void flushState()}
                onAction={onAction}
              />
              <Text style={styles.footerHint}>
                Giao diện mới từ backend sẽ tự thay thế tại đây
              </Text>
            </View>
          ) : null}
        </ScrollView>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f6f7fb',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
    gap: 10,
  },
  headerTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  closeButton: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  closeButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
  },
  saveTemplateButton: {
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  saveTemplateButtonSaved: {
    backgroundColor: '#ecfdf5',
    borderColor: '#a7f3d0',
  },
  saveTemplateButtonDisabled: {
    opacity: 0.55,
  },
  saveTemplateButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4338ca',
  },
  saveTemplateButtonTextSaved: {
    color: '#059669',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusPillSaved: {
    backgroundColor: '#ecfdf5',
  },
  statusPillSaving: {
    backgroundColor: '#fffbeb',
  },
  statusPillLoading: {
    backgroundColor: '#eef2ff',
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusDotSaved: {
    backgroundColor: '#10b981',
  },
  statusDotSaving: {
    backgroundColor: '#f59e0b',
  },
  statusSavedText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#059669',
  },
  statusSavingText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#d97706',
  },
  statusLoadingText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4f46e5',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fef2f2',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fecaca',
    marginHorizontal: 16,
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: '#b91c1c',
    lineHeight: 18,
  },
  retryButton: {
    backgroundColor: '#fee2e2',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  retryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#991b1b',
  },
  bodyScroll: {
    flex: 1,
  },
  bodyContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 24,
    flexGrow: 1,
  },
  canvasWrapper: {
    gap: 14,
  },
  footerHint: {
    fontSize: 12,
    color: '#94a3b8',
    textAlign: 'center',
    marginTop: 4,
  },
  emptyCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
    gap: 10,
  },
  emptyBadge: {
    backgroundColor: '#eef2ff',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  emptyBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#4f46e5',
    letterSpacing: 0.4,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  emptyDescription: {
    fontSize: 13,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 20,
  },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    marginTop: 12,
    gap: 10,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 2,
  },
  loadingText: {
    fontSize: 14,
    color: '#475569',
    fontWeight: '500',
  },
});
