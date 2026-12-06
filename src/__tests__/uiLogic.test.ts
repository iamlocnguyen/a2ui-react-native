import {
  COMPOSER_MAX_HEIGHT,
  COMPOSER_MIN_HEIGHT,
  NEAR_BOTTOM_PX,
  UI_STARTER_PROMPTS,
  clampComposerHeight,
  formatRelativeTime,
  isNearBottom,
  resolveMessageVariant,
  shouldSubmitOnWebKeyPress,
  starterPromptToDraft,
  truncateTitle,
} from '../components/uiLogic';

describe('SaaS mobile UI logic helpers', () => {
  it('resolves all four message variants safely including unknown fallback', () => {
    expect(resolveMessageVariant({ sender: 'USER', kind: 'TEXT' })).toBe('user');
    expect(resolveMessageVariant({ sender: 'USER', kind: undefined })).toBe('user');
    expect(resolveMessageVariant({ sender: 'USER', kind: 'ACTION' })).toBe('userAction');
    expect(resolveMessageVariant({ sender: 'ASSISTANT', kind: 'ACTION' })).toBe('userAction');
    expect(resolveMessageVariant({ sender: 'ASSISTANT', kind: 'UI' })).toBe('assistantUi');
    expect(resolveMessageVariant({ sender: 'ASSISTANT', kind: 'TEXT' })).toBe('assistantText');
    expect(resolveMessageVariant({ sender: 'ASSISTANT', kind: 'UNKNOWN' })).toBe('assistantText');
  });

  it('evaluates near-bottom sticky scroll boundaries and non-finite inputs', () => {
    expect(isNearBottom(0)).toBe(true);
    expect(isNearBottom(NEAR_BOTTOM_PX)).toBe(true);
    expect(isNearBottom(NEAR_BOTTOM_PX + 1)).toBe(false);
    expect(isNearBottom(Number.NaN)).toBe(true);
  });

  it('clamps composer height between min and max and guards invalid heights', () => {
    expect(clampComposerHeight(10)).toBe(COMPOSER_MIN_HEIGHT);
    expect(clampComposerHeight(82.4)).toBe(82);
    expect(clampComposerHeight(500)).toBe(COMPOSER_MAX_HEIGHT);
    expect(clampComposerHeight(Number.POSITIVE_INFINITY)).toBe(COMPOSER_MIN_HEIGHT);
  });

  it('handles Web Enter submission while respecting Shift+Enter and Vietnamese IME composing', () => {
    expect(shouldSubmitOnWebKeyPress({ key: 'Enter', shiftKey: false, isComposing: false })).toBe(true);
    expect(shouldSubmitOnWebKeyPress({ key: 'Enter', shiftKey: true, isComposing: false })).toBe(false);
    expect(shouldSubmitOnWebKeyPress({ key: 'Enter', shiftKey: false, isComposing: true })).toBe(false);
    expect(shouldSubmitOnWebKeyPress({ key: 'a', shiftKey: false, isComposing: false })).toBe(false);
  });

  it('blocks Safari IME keyCode 229 and empty/malformed web key events (S1/S6)', () => {
    expect(
      shouldSubmitOnWebKeyPress({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 229 })
    ).toBe(false);
    expect(
      shouldSubmitOnWebKeyPress({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13 })
    ).toBe(true);
    expect(shouldSubmitOnWebKeyPress({})).toBe(false);
    expect(shouldSubmitOnWebKeyPress({ key: '' })).toBe(false);
  });

  it('formats relative time, truncates blank titles, and provides valid /ui starter prompts', () => {
    const now = Date.parse('2026-12-04T12:00:00Z');
    expect(formatRelativeTime('2026-12-04T11:59:30Z', now)).toBe('Vừa xong');
    expect(formatRelativeTime('2026-12-04T11:55:00Z', now)).toBe('5 phút trước');
    expect(formatRelativeTime('2026-12-04T09:00:00Z', now)).toBe('3 giờ trước');
    expect(formatRelativeTime('invalid-date', now)).toBe('');
    expect(formatRelativeTime(null, now)).toBe('');

    expect(truncateTitle('   ')).toBe('Cuộc trò chuyện mới');
    expect(truncateTitle('  Đặt vé  ')).toBe('Đặt vé');

    expect(UI_STARTER_PROMPTS.length).toBeGreaterThanOrEqual(3);
    for (const item of UI_STARTER_PROMPTS) {
      expect(item.prompt.startsWith('/ui ')).toBe(true);
      const draft = starterPromptToDraft(item.prompt);
      expect(draft.length).toBeGreaterThan(0);
      expect(draft.startsWith('/ui')).toBe(false);
    }

    expect(starterPromptToDraft('  /UI   Tạo bảng điểm  ')).toBe('Tạo bảng điểm');
    expect(starterPromptToDraft('Tạo form đăng nhập')).toBe('Tạo form đăng nhập');
    expect(starterPromptToDraft('/ui')).toBe('');
  });
});
