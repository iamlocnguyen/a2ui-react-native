import { Pressable, StyleSheet, Text, View } from 'react-native';
import { color, font, radius, space, webOnly } from '../theme/tokens';
import type {
  A2uiAlertNode,
  A2uiBarChartItem,
  A2uiBarChartNode,
  A2uiComponentDefinition,
  A2uiExtendedTone,
  A2uiMetricNode,
  A2uiProgressNode,
  A2uiRatingNode,
  A2uiTabsNode,
} from './types';

const ID_RE = /^[a-z][a-z0-9_]{0,31}$/;
const TONES = new Set<A2uiExtendedTone>(['neutral', 'success', 'warning', 'danger']);
const TONE_ENUM_ALIASES = { tone: { n: 'neutral', s: 'success', w: 'warning', d: 'danger' } };

function hasControlChar(value: string, allowNewlines: boolean): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code === 0) return true;
    if (code < 32 || code === 127) {
      if (allowNewlines && (code === 9 || code === 10 || code === 13)) continue;
      return true;
    }
  }
  return false;
}

function readOptionalId(raw: Record<string, unknown>, usedIds: Set<string>): string | undefined {
  if (raw.id === undefined || raw.id === null) return undefined;
  if (typeof raw.id !== 'string' || !ID_RE.test(raw.id) || usedIds.has(raw.id)) {
    throw new Error('Invalid or duplicate component id');
  }
  usedIds.add(raw.id);
  return raw.id;
}

function readRequiredId(raw: Record<string, unknown>, usedIds: Set<string>): string {
  const id = readOptionalId(raw, usedIds);
  if (!id) throw new Error('Component requires unique id');
  return id;
}

function readOptionalIdent(raw: Record<string, unknown>, key: string): string | undefined {
  const v = raw[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string' || !ID_RE.test(v)) throw new Error(`Invalid ${key}`);
  return v;
}

function readString(
  raw: Record<string, unknown>,
  key: string,
  maxLen: number,
  required: boolean,
  allowNewlines = false
): string | undefined {
  const v = raw[key];
  if (v === undefined || v === null) {
    if (required) throw new Error(`Missing required ${key}`);
    return undefined;
  }
  if (typeof v !== 'string' || v.trim().length === 0 || v.length > maxLen || hasControlChar(v, allowNewlines)) {
    throw new Error(`Invalid ${key}`);
  }
  return v.trim();
}

function readTone(raw: Record<string, unknown>): A2uiExtendedTone {
  const v = raw.tone;
  if (v === undefined || v === null) return 'neutral';
  if (typeof v !== 'string' || !TONES.has(v as A2uiExtendedTone)) {
    throw new Error('Invalid tone');
  }
  return v as A2uiExtendedTone;
}

function readInt(
  raw: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  fallback: number | null
): number {
  const v = raw[key];
  if (v === undefined || v === null) {
    if (fallback !== null) return fallback;
    throw new Error(`Missing required ${key}`);
  }
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
    throw new Error(`Invalid ${key}`);
  }
  return v;
}

function toneColors(tone: A2uiExtendedTone) {
  switch (tone) {
    case 'success':
      return { bg: color.successSoft, border: color.success, fg: color.success };
    case 'warning':
      return { bg: color.warningSoft, border: color.warning, fg: color.warning };
    case 'danger':
      return { bg: color.dangerSoft, border: color.danger, fg: color.danger };
    default:
      return { bg: color.primarySoft, border: color.primary, fg: color.primary };
  }
}

export const metricComponent: A2uiComponentDefinition = {
  type: 'Metric',
  alias: 'kpi',
  propAliases: { l: 'label', val: 'value', d: 'delta', tn: 'tone', b: 'bind' },
  enumAliases: TONE_ENUM_ALIASES,
  validate: (raw, _depth, state): A2uiMetricNode => {
    const id = readOptionalId(raw, state.usedIds);
    const label = readString(raw, 'label', 60, true)!;
    const value = readString(raw, 'value', 60, false);
    const delta = readString(raw, 'delta', 32, false);
    const bind = readOptionalIdent(raw, 'bind');
    const tone = readTone(raw);
    if (value === undefined && bind === undefined) {
      throw new Error('Metric requires value or bind');
    }
    return {
      type: 'Metric',
      ...(id ? { id } : {}),
      label,
      ...(value !== undefined ? { value } : {}),
      ...(delta !== undefined ? { delta } : {}),
      ...(bind !== undefined ? { bind } : {}),
      tone,
    };
  },
  render: (node, ctx, key) => {
    const m = node as A2uiMetricNode;
    const boundRaw = m.bind ? ctx.values[m.bind] : undefined;
    const displayVal =
      boundRaw !== undefined && boundRaw !== null && String(boundRaw).trim().length > 0
        ? String(boundRaw)
        : (m.value ?? '—');
    const tc = toneColors(m.tone ?? 'neutral');
    return (
      <View key={key} style={styles.kpiCard}>
        <View style={[styles.kpiAccentBar, { backgroundColor: tc.border }]} />
        <Text style={styles.kpiLabel} numberOfLines={1}>{m.label}</Text>
        <View style={styles.kpiValueRow}>
          <Text style={styles.kpiValue} selectable>{displayVal}</Text>
          {m.delta && (
            <View style={[styles.kpiDeltaPill, { backgroundColor: tc.bg }]}>
              <Text style={[styles.kpiDeltaText, { color: tc.fg }]}>{m.delta}</Text>
            </View>
          )}
        </View>
      </View>
    );
  },
};

export const progressComponent: A2uiComponentDefinition = {
  type: 'Progress',
  alias: 'prg',
  propAliases: { l: 'label', val: 'value', mx: 'max', tn: 'tone' },
  enumAliases: TONE_ENUM_ALIASES,
  validate: (raw, _depth, state): A2uiProgressNode => {
    const id = readOptionalId(raw, state.usedIds);
    const label = readString(raw, 'label', 60, false);
    const value = readInt(raw, 'value', 0, 1_000_000, null);
    const max = readInt(raw, 'max', 1, 1_000_000, 100);
    const tone = readTone(raw);
    return {
      type: 'Progress',
      ...(id ? { id } : {}),
      ...(label !== undefined ? { label } : {}),
      value,
      max,
      tone,
    };
  },
  render: (node, _ctx, key) => {
    const p = node as A2uiProgressNode;
    const max = p.max && p.max > 0 ? p.max : 100;
    const pct = Math.max(0, Math.min(100, Math.round((p.value / max) * 100)));
    const tc = toneColors(p.tone ?? 'neutral');
    return (
      <View key={key} style={styles.progressWrap}>
        <View style={styles.progressHeader}>
          <Text style={styles.progressLabel} numberOfLines={1}>{p.label ?? 'Tiến độ'}</Text>
          <Text style={styles.progressPct}>{pct}%</Text>
        </View>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: tc.fg }]} />
        </View>
      </View>
    );
  },
};

export const barChartComponent: A2uiComponentDefinition = {
  type: 'BarChart',
  alias: 'bar',
  propAliases: { l: 'label', it: 'items', tn: 'tone' },
  enumAliases: TONE_ENUM_ALIASES,
  validate: (raw, _depth, state): A2uiBarChartNode => {
    const id = readOptionalId(raw, state.usedIds);
    const label = readString(raw, 'label', 80, false);
    const tone = readTone(raw);
    const rawItems = raw.items;
    if (!Array.isArray(rawItems) || rawItems.length < 1 || rawItems.length > 12) {
      throw new Error('BarChart items must have 1..12 pairs');
    }
    const items: A2uiBarChartItem[] = rawItems.map((pair) => {
      if (!Array.isArray(pair) || pair.length !== 2) {
        throw new Error('BarChart item must be [label, number]');
      }
      const [lbl, num] = pair;
      if (typeof lbl !== 'string' || lbl.trim().length === 0 || lbl.length > 32 || hasControlChar(lbl, false)) {
        throw new Error('Invalid BarChart label');
      }
      if (typeof num !== 'number' || !Number.isFinite(num) || num < 0 || num > 1_000_000_000) {
        throw new Error('Invalid BarChart value');
      }
      return [lbl.trim(), num];
    });
    return {
      type: 'BarChart',
      ...(id ? { id } : {}),
      ...(label !== undefined ? { label } : {}),
      items,
      tone,
    };
  },
  render: (node, _ctx, key) => {
    const chart = node as A2uiBarChartNode;
    const tc = toneColors(chart.tone ?? 'neutral');
    const maxVal = chart.items.reduce((acc, [, v]) => Math.max(acc, v), 0);
    return (
      <View key={key} style={styles.chartWrap}>
        {chart.label && <Text style={styles.chartTitle}>{chart.label}</Text>}
        <View style={styles.chartList}>
          {chart.items.map(([lbl, val], idx) => {
            const pct = maxVal > 0 ? Math.max(2, Math.round((val / maxVal) * 100)) : 0;
            return (
              <View key={idx} style={styles.chartRow}>
                <View style={styles.chartRowTop}>
                  <Text style={styles.chartItemLabel} numberOfLines={1}>{lbl}</Text>
                  <Text style={styles.chartItemVal}>{val.toLocaleString()}</Text>
                </View>
                <View style={styles.chartTrack}>
                  <View style={[styles.chartBar, { width: `${pct}%`, backgroundColor: tc.fg }]} />
                </View>
              </View>
            );
          })}
        </View>
      </View>
    );
  },
};

export const alertComponent: A2uiComponentDefinition = {
  type: 'Alert',
  alias: 'alrt',
  propAliases: { l: 'label', x: 'text', tn: 'tone' },
  enumAliases: TONE_ENUM_ALIASES,
  validate: (raw, _depth, state): A2uiAlertNode => {
    const id = readOptionalId(raw, state.usedIds);
    const label = readString(raw, 'label', 80, false);
    const text = readString(raw, 'text', 400, true, true)!;
    const tone = readTone(raw);
    return {
      type: 'Alert',
      ...(id ? { id } : {}),
      ...(label !== undefined ? { label } : {}),
      text,
      tone,
    };
  },
  render: (node, _ctx, key) => {
    const a = node as A2uiAlertNode;
    const tc = toneColors(a.tone ?? 'neutral');
    return (
      <View key={key} style={[styles.alertBox, { backgroundColor: tc.bg, borderColor: tc.border }]}>
        {a.label && <Text style={[styles.alertTitle, { color: tc.fg }]}>{a.label}</Text>}
        <Text style={styles.alertText}>{a.text}</Text>
      </View>
    );
  },
};

export const tabsComponent: A2uiComponentDefinition = {
  type: 'Tabs',
  alias: 'tab',
  propAliases: { opt: 'options', val: 'value', k: 'stateKey' },
  validate: (raw, _depth, state): A2uiTabsNode => {
    const id = readRequiredId(raw, state.usedIds);
    const rawOpts = raw.options;
    if (!Array.isArray(rawOpts) || rawOpts.length < 2 || rawOpts.length > 6) {
      throw new Error('Tabs requires 2..6 options');
    }
    const seen = new Set<string>();
    const options = rawOpts.map((item) => {
      if (typeof item !== 'string' || item.trim().length === 0 || item.length > 32 || hasControlChar(item, false)) {
        throw new Error('Invalid Tabs option');
      }
      const trimmed = item.trim();
      if (seen.has(trimmed)) throw new Error('Duplicate Tabs option');
      seen.add(trimmed);
      return trimmed;
    });
    const value = readString(raw, 'value', 32, false);
    if (value !== undefined && !seen.has(value)) {
      throw new Error('Tabs value must be in options');
    }
    const stateKey = readOptionalIdent(raw, 'stateKey');
    return {
      type: 'Tabs',
      id,
      options,
      ...(value !== undefined ? { value } : {}),
      ...(stateKey !== undefined ? { stateKey } : {}),
    };
  },
  render: (node, ctx, key) => {
    const t = node as A2uiTabsNode;
    const fieldKey = t.stateKey ?? t.id;
    const active = typeof ctx.values[fieldKey] === 'string' ? (ctx.values[fieldKey] as string) : (t.value ?? t.options[0]);
    return (
      <View key={key} style={styles.tabsRow}>
        {t.options.map((opt) => {
          const isSelected = active === opt;
          return (
            <Pressable
              key={opt}
              style={[styles.tabPill, isSelected && styles.tabPillActive]}
              disabled={ctx.isLocked}
              onPress={() => ctx.setValue(fieldKey, opt)}
              accessibilityRole="tab"
              accessibilityState={{ selected: isSelected }}
            >
              <Text style={[styles.tabText, isSelected && styles.tabTextActive]}>{opt}</Text>
            </Pressable>
          );
        })}
      </View>
    );
  },
};

export const ratingComponent: A2uiComponentDefinition = {
  type: 'Rating',
  alias: 'rtg',
  propAliases: { l: 'label', val: 'value', mx: 'max', ro: 'readOnly', k: 'stateKey' },
  validate: (raw, _depth, state): A2uiRatingNode => {
    const id = readRequiredId(raw, state.usedIds);
    const label = readString(raw, 'label', 60, false);
    const max = readInt(raw, 'max', 1, 10, 5);
    const value = readInt(raw, 'value', 0, max, 0);
    const readOnly =
      raw.readOnly === undefined || raw.readOnly === null
        ? false
        : typeof raw.readOnly === 'boolean'
          ? raw.readOnly
          : (() => {
              throw new Error('Invalid Rating readOnly');
            })();
    const stateKey = readOptionalIdent(raw, 'stateKey');
    if (readOnly && stateKey !== undefined) {
      throw new Error('Read-only Rating must not specify stateKey');
    }
    return {
      type: 'Rating',
      id,
      ...(label !== undefined ? { label } : {}),
      value,
      max,
      readOnly,
      ...(stateKey !== undefined ? { stateKey } : {}),
    };
  },
  render: (node, ctx, key) => {
    const r = node as A2uiRatingNode;
    const max = r.max ?? 5;
    const fieldKey = r.stateKey ?? r.id;
    const current = r.readOnly
      ? (r.value ?? 0)
      : typeof ctx.values[fieldKey] === 'number'
        ? (ctx.values[fieldKey] as number)
        : (r.value ?? 0);
    return (
      <View key={key} style={styles.ratingWrap}>
        {r.label && <Text style={styles.ratingLabel}>{r.label}</Text>}
        <View style={styles.starsRow}>
          {Array.from({ length: max }, (_, idx) => {
            const starNum = idx + 1;
            const filled = starNum <= current;
            return (
              <Pressable
                key={starNum}
                style={styles.starBtn}
                disabled={ctx.isLocked || Boolean(r.readOnly)}
                onPress={() => {
                  if (!r.readOnly) {
                    ctx.setValue(fieldKey, starNum);
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel={`${starNum} trên ${max}`}
              >
                <Text style={[styles.starGlyph, filled && styles.starGlyphFilled]}>
                  {filled ? '★' : '☆'}
                </Text>
              </Pressable>
            );
          })}
          <Text style={styles.ratingCount}>{current}/{max}</Text>
        </View>
      </View>
    );
  },
};

export const extendedPrimitiveComponents: A2uiComponentDefinition[] = [
  metricComponent,
  progressComponent,
  barChartComponent,
  alertComponent,
  tabsComponent,
  ratingComponent,
];

const styles = StyleSheet.create({
  kpiCard: {
    position: 'relative',
    backgroundColor: color.surfaceSubtle,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.md,
    paddingLeft: 13,
    paddingRight: space.md,
    paddingVertical: space.sm,
    gap: 2,
    overflow: 'hidden',
  },
  kpiAccentBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
  },
  kpiLabel: {
    ...font.caption,
    color: color.textMuted,
    fontWeight: '600',
  },
  kpiValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  kpiValue: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    color: color.text,
    fontVariant: ['tabular-nums'],
  },
  kpiDeltaPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  kpiDeltaText: {
    ...font.caption,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  progressWrap: {
    gap: 5,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressLabel: {
    ...font.small,
    color: color.text,
    fontWeight: '600',
  },
  progressPct: {
    ...font.caption,
    color: color.textMuted,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 7,
    borderRadius: radius.pill,
    backgroundColor: color.surfaceMuted,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  chartWrap: {
    gap: 6,
    padding: space.md,
    backgroundColor: color.surfaceSubtle,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.md,
  },
  chartTitle: {
    ...font.small,
    fontWeight: '700',
    color: color.text,
  },
  chartList: {
    gap: 6,
  },
  chartRow: {
    gap: 3,
  },
  chartRowTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  chartItemLabel: {
    ...font.caption,
    color: color.text,
    fontWeight: '600',
    flex: 1,
  },
  chartItemVal: {
    ...font.caption,
    color: color.textMuted,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  chartTrack: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: color.surfaceMuted,
    overflow: 'hidden',
  },
  chartBar: {
    height: '100%',
    borderRadius: radius.pill,
  },
  alertBox: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    gap: 2,
  },
  alertTitle: {
    ...font.small,
    fontWeight: '700',
  },
  alertText: {
    ...font.small,
    color: color.text,
  },
  tabsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  tabPill: {
    paddingHorizontal: space.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surfaceSubtle,
    ...webOnly({ cursor: 'pointer', userSelect: 'none' }),
  },
  tabPillActive: {
    backgroundColor: color.primarySoft,
    borderColor: color.primary,
  },
  tabText: {
    ...font.caption,
    color: color.textMuted,
    fontWeight: '600',
  },
  tabTextActive: {
    color: color.primary,
    fontWeight: '700',
  },
  ratingWrap: {
    gap: 3,
  },
  ratingLabel: {
    ...font.small,
    color: color.text,
    fontWeight: '600',
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  starBtn: {
    padding: 2,
    ...webOnly({ cursor: 'pointer', userSelect: 'none' }),
  },
  starGlyph: {
    fontSize: 20,
    color: color.borderStrong,
  },
  starGlyphFilled: {
    color: color.warning,
  },
  ratingCount: {
    ...font.caption,
    color: color.textMuted,
    marginLeft: 6,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
