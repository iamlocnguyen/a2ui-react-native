import { Platform, TextStyle, ViewStyle } from 'react-native';

export const color = {
  bg: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceMuted: '#F1F5F9',
  surfaceSubtle: '#F8FAFC',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  text: '#0F172A',
  textMuted: '#475569',
  textSubtle: '#64748B',
  primary: '#2563EB',
  primaryPressed: '#1D4ED8',
  primarySoft: '#EFF6FF',
  primaryBorder: '#BFDBFE',
  onPrimary: '#FFFFFF',
  success: '#047857',
  successSoft: '#ECFDF5',
  successBorder: '#A7F3D0',
  warning: '#B45309',
  warningSoft: '#FFFBEB',
  warningBorder: '#FDE68A',
  danger: '#B91C1C',
  dangerSoft: '#FEF2F2',
  dangerBorder: '#FECACA',
  purple: '#6D28D9',
  purpleSoft: '#F5F3FF',
  purpleBorder: '#DDD6FE',
  overlay: 'rgba(15, 23, 42, 0.42)',
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 10,
  lg: 14,
  xl: 18,
  xxl: 22,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 18,
  pill: 999,
} as const;

export const hit = {
  min: 44,
  webMin: 32,
  control: Platform.OS === 'web' ? 34 : 42,
} as const;

export const font = {
  title: { fontSize: 17, lineHeight: 24, fontWeight: '700' },
  heading: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
  body: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  small: { fontSize: 13, lineHeight: 19, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
} satisfies Record<string, TextStyle>;

export function webOnly<T extends Record<string, unknown>>(style: T): ViewStyle & TextStyle {
  return (Platform.OS === 'web' ? style : {}) as ViewStyle & TextStyle;
}

export function elevation(level: 1 | 2 | 3): ViewStyle {
  const px = level === 1 ? 1 : level === 2 ? 3 : 8;
  const webShadow =
    level === 1
      ? '0 1px 2px rgba(15, 23, 42, 0.04)'
      : level === 2
        ? '0 2px 8px rgba(15, 23, 42, 0.06)'
        : '0 8px 24px rgba(15, 23, 42, 0.10)';
  return (
    Platform.select<ViewStyle>({
      web: {
        boxShadow: webShadow,
      } as ViewStyle,
      android: { elevation: level * 2 },
      default: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: px },
        shadowRadius: px * 1.5,
        shadowOpacity: 0.04 + level * 0.02,
      },
    }) ?? {}
  );
}
