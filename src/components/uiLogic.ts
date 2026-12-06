export type MessageVariant = 'user' | 'assistantText' | 'assistantUi' | 'userAction';

export const NEAR_BOTTOM_PX = 120;
export const COMPOSER_MIN_HEIGHT = 38;
export const COMPOSER_MAX_HEIGHT = 120;

export const UI_STARTER_PROMPTS = [
  {
    label: 'Form đặt vé',
    prompt:
      '/ui Tạo form đặt vé máy bay gồm tên hành khách, hạng ghế (Economy, Business), công tắc check-in nhanh, badge trạng thái và nút xác nhận',
  },
  {
    label: 'Khảo sát nhanh',
    prompt:
      '/ui Tạo form phản hồi dịch vụ gồm mức độ hài lòng (Tốt, Bình thường, Kém), công tắc muốn nhận tư vấn, ô ghi chú và nút gửi',
  },
  {
    label: 'Cài đặt thông báo',
    prompt:
      '/ui Tạo thẻ cài đặt thông báo gồm công tắc email, công tắc push, tần suất gửi (Ngay lập tức, Hàng ngày) và nút lưu',
  },
] as const;

export const SQL_STARTER_PROMPTS = [
  {
    label: 'SQL: Phiên chat',
    prompt: 'SELECT id, title, status, created_at FROM chat_session ORDER BY created_at DESC',
  },
  {
    label: 'SQL: Thống kê tin nhắn',
    prompt: 'SELECT sender, kind, COUNT(*) AS total FROM chat_message GROUP BY sender, kind ORDER BY total DESC',
  },
] as const;

export function starterPromptToDraft(prompt: string): string {
  return prompt.trim().replace(/^\/ui(?:\s+|$)/i, '').trim();
}

export function resolveMessageVariant(message: {
  sender?: string | null;
  kind?: string | null;
}): MessageVariant {
  if (message.kind === 'ACTION') {
    return 'userAction';
  }
  if (message.sender === 'USER') {
    return 'user';
  }
  if (message.kind === 'UI') {
    return 'assistantUi';
  }
  return 'assistantText';
}

export function isNearBottom(distanceFromBottomPx: number): boolean {
  if (!Number.isFinite(distanceFromBottomPx)) {
    return true;
  }
  return distanceFromBottomPx <= NEAR_BOTTOM_PX;
}

export function clampComposerHeight(
  rawHeight: number,
  minHeight = COMPOSER_MIN_HEIGHT,
  maxHeight = COMPOSER_MAX_HEIGHT
): number {
  if (!Number.isFinite(rawHeight)) {
    return minHeight;
  }
  return Math.max(minHeight, Math.min(maxHeight, Math.round(rawHeight)));
}

export function shouldSubmitOnWebKeyPress(event: {
  key?: string;
  shiftKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}): boolean {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229;
}

export function formatRelativeTime(isoTimestamp: string | null | undefined, nowMs = Date.now()): string {
  if (!isoTimestamp) {
    return '';
  }
  const parsed = Date.parse(isoTimestamp);
  if (!Number.isFinite(parsed)) {
    return '';
  }
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 60) {
    return 'Vừa xong';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin} phút trước`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return `${diffHr} giờ trước`;
  }
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) {
    return `${diffDay} ngày trước`;
  }
  return new Date(parsed).toLocaleDateString('vi-VN');
}

export function truncateTitle(rawTitle: string | null | undefined, fallback = 'Cuộc trò chuyện mới'): string {
  const trimmed = rawTitle?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : fallback;
}
