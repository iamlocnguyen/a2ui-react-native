import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { A2uiValues } from '../a2ui/types';
import { HttpError } from '../services/http';
import {
  UiTemplateSummary,
  UiTemplateView,
  deleteUiTemplate,
  getPinnedUiTemplate,
  getUiTemplateView,
  listUiTemplates,
  pinUiTemplate,
  saveUiTemplate,
  submitTemplateAction,
  unpinUiTemplate,
} from '../services/templateApi';

export type WorkspaceViewMode = 'chat' | 'form';

function toErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof HttpError) {
    if (err.code === 'NO_UI_SURFACE') {
      return 'Chưa có thẻ giao diện nào trong phiên này để lưu.';
    }
    if (err.code === 'TEMPLATE_NAME_CONFLICT') {
      return 'Tên mẫu đã tồn tại trong DB này. Vui lòng chọn tên khác.';
    }
    if (err.code === 'DATABASE_MISMATCH') {
      return 'Mẫu giao diện thuộc DB khác với DB đang chọn.';
    }
    if (err.code === 'TEMPLATE_NOT_FOUND') {
      return 'Mẫu giao diện không còn tồn tại.';
    }
    if (err.code === 'SQL_TIMEOUT') {
      return 'Truy vấn dữ liệu quá thời gian chờ. Vui lòng thử lại.';
    }
    return err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export function useUiTemplates(dbKey: string) {
  const [templates, setTemplates] = useState<UiTemplateSummary[]>([]);
  const [activeTemplateView, setActiveTemplateView] = useState<UiTemplateView | null>(null);
  const [viewMode, setViewMode] = useState<WorkspaceViewMode>('chat');
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [loadingView, setLoadingView] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const seqRef = useRef(0);
  const saveLockRef = useRef(false);
  const dismissedByDbRef = useRef<Record<string, boolean>>({});

  const clearError = useCallback(() => setError(null), []);
  const clearNotice = useCallback(() => setActionNotice(null), []);

  useEffect(() => {
    const controller = new AbortController();
    const seq = ++seqRef.current;

    const loadForDb = async () => {
      setLoadingTemplates(true);
      setError(null);
      setActionNotice(null);
      try {
        const [list, pinned] = await Promise.all([
          listUiTemplates(dbKey, controller.signal),
          getPinnedUiTemplate(dbKey, controller.signal),
        ]);
        if (controller.signal.aborted || seq !== seqRef.current) {
          return;
        }
        setTemplates(list);
        setActiveTemplateView(pinned);
        if (pinned && !dismissedByDbRef.current[dbKey]) {
          setViewMode('form');
        } else if (!pinned) {
          setViewMode('chat');
        }
      } catch (err: unknown) {
        if (controller.signal.aborted || seq !== seqRef.current) {
          return;
        }
        setTemplates([]);
        setActiveTemplateView(null);
        setViewMode('chat');
        setError(toErrorMessage(err, 'Không thể tải danh sách mẫu giao diện.'));
      } finally {
        if (seq === seqRef.current) {
          setLoadingTemplates(false);
        }
      }
    };

    void loadForDb();
    return () => controller.abort();
  }, [dbKey]);

  const openTemplate = useCallback(
    async (templateId: string) => {
      const seq = ++seqRef.current;
      setLoadingView(true);
      setError(null);
      setActionNotice(null);
      try {
        const view = await getUiTemplateView(templateId, dbKey);
        if (seq !== seqRef.current) {
          return;
        }
        dismissedByDbRef.current[dbKey] = false;
        setActiveTemplateView(view);
        setViewMode('form');
      } catch (err: unknown) {
        if (seq !== seqRef.current) {
          return;
        }
        if (err instanceof HttpError && err.status === 404) {
          setTemplates((prev) => prev.filter((t) => t.id !== templateId));
          setActiveTemplateView((prev) => (prev?.id === templateId ? null : prev));
          setViewMode('chat');
        }
        setError(toErrorMessage(err, 'Không thể mở mẫu giao diện.'));
      } finally {
        if (seq === seqRef.current) {
          setLoadingView(false);
        }
      }
    },
    [dbKey]
  );

  const saveCurrentSurface = useCallback(
    async (sessionId: string, name?: string, messageId?: string): Promise<boolean> => {
      if (saveLockRef.current) {
        return false;
      }
      saveLockRef.current = true;
      setSavingTemplate(true);
      setError(null);
      setActionNotice(null);
      try {
        const saved = await saveUiTemplate(
          sessionId,
          { name, messageId, pin: true },
          randomUUID()
        );
        const [updatedList, liveView] = await Promise.all([
          listUiTemplates(saved.dbKey),
          getUiTemplateView(saved.id, saved.dbKey),
        ]);
        dismissedByDbRef.current[saved.dbKey] = false;
        setTemplates(updatedList);
        setActiveTemplateView(liveView);
        setViewMode('form');
        setActionNotice(`Đã lưu và ghim mẫu "${saved.name}".`);
        return true;
      } catch (err: unknown) {
        setError(toErrorMessage(err, 'Không thể lưu mẫu giao diện.'));
        return false;
      } finally {
        saveLockRef.current = false;
        setSavingTemplate(false);
      }
    },
    []
  );

  const refreshActiveTemplate = useCallback(async () => {
    if (!activeTemplateView) {
      return;
    }
    await openTemplate(activeTemplateView.id);
  }, [activeTemplateView, openTemplate]);

  const submitAction = useCallback(
    async (
      templateId: string,
      buttonId: string,
      values: A2uiValues
    ): Promise<boolean> => {
      setError(null);
      setActionNotice(null);
      try {
        const res = await submitTemplateAction(templateId, buttonId, values, dbKey);
        setActiveTemplateView((prev) =>
          prev && prev.id === templateId
            ? {
                ...prev,
                uiPayload: res.uiPayload,
                state: res.state ?? prev.state,
                queryErrors: res.queryErrors ?? [],
              }
            : prev
        );
        if (res.summary) {
          setActionNotice(res.summary);
        }
        return true;
      } catch (err: unknown) {
        if (err instanceof HttpError && err.status === 404) {
          setTemplates((prev) => prev.filter((t) => t.id !== templateId));
          setActiveTemplateView(null);
          setViewMode('chat');
        }
        setError(toErrorMessage(err, 'Không thể thực hiện hành động trên mẫu.'));
        return false;
      }
    },
    [dbKey]
  );

  const togglePin = useCallback(
    async (template: UiTemplateSummary) => {
      setError(null);
      try {
        if (template.pinned) {
          await unpinUiTemplate(template.id);
        } else {
          await pinUiTemplate(template.id);
        }
        const updated = await listUiTemplates(dbKey);
        setTemplates(updated);
        setActiveTemplateView((prev) =>
          prev
            ? {
                ...prev,
                pinned: updated.find((t) => t.id === prev.id)?.pinned ?? false,
              }
            : null
        );
      } catch (err: unknown) {
        setError(toErrorMessage(err, 'Không thể cập nhật trạng thái ghim mẫu.'));
      }
    },
    [dbKey]
  );

  const removeTemplate = useCallback(
    async (templateId: string) => {
      setError(null);
      try {
        await deleteUiTemplate(templateId);
        setTemplates((prev) => prev.filter((t) => t.id !== templateId));
        setActiveTemplateView((prev) => {
          if (prev?.id === templateId) {
            setViewMode('chat');
            return null;
          }
          return prev;
        });
        setActionNotice('Đã xóa mẫu giao diện.');
      } catch (err: unknown) {
        if (err instanceof HttpError && err.status === 404) {
          setTemplates((prev) => prev.filter((t) => t.id !== templateId));
          setActiveTemplateView((prev) => (prev?.id === templateId ? null : prev));
          setViewMode('chat');
          return;
        }
        setError(toErrorMessage(err, 'Không thể xóa mẫu giao diện.'));
      }
    },
    []
  );

  const switchToChat = useCallback(() => {
    dismissedByDbRef.current[dbKey] = true;
    setViewMode('chat');
  }, [dbKey]);

  const switchToForm = useCallback(() => {
    if (activeTemplateView) {
      dismissedByDbRef.current[dbKey] = false;
      setViewMode('form');
    } else if (templates.length > 0) {
      void openTemplate(templates[0].id);
    }
  }, [activeTemplateView, dbKey, openTemplate, templates]);

  return {
    templates,
    activeTemplateView,
    viewMode,
    loadingTemplates,
    loadingView,
    savingTemplate,
    actionNotice,
    error,
    openTemplate,
    saveCurrentSurface,
    refreshActiveTemplate,
    submitAction,
    togglePin,
    removeTemplate,
    switchToChat,
    switchToForm,
    clearError,
    clearNotice,
  };
}
