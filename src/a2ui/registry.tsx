import { Pressable, StyleSheet, Switch as NativeSwitch, Text, TextInput, View } from 'react-native';
import { color, elevation, font, hit, radius, space, webOnly } from '../theme/tokens';
import {
  A2UI_RESERVED_KEYS,
  A2uiBadgeNode,
  A2uiBadgeTone,
  A2uiButtonNode,
  A2uiCardNode,
  A2uiColumnNode,
  A2uiComponentDefinition,
  A2uiGap,
  A2uiRegistry,
  A2uiRowNode,
  A2uiSelectNode,
  A2uiSpacerNode,
  A2uiSpacerSize,
  A2uiSwitchNode,
  A2uiTextInputNode,
  A2uiTextNode,
  A2uiTextVariant,
} from './types';

const ID_RE = /^[a-z][a-z0-9_]{0,31}$/;
const ALIAS_RE = /^[a-z][a-z0-9]{0,7}$/;
const GAPS = new Set<A2uiGap>(['none', 'sm', 'md', 'lg']);
const TEXT_VARIANTS = new Set<A2uiTextVariant>(['body', 'title', 'caption']);
const BADGE_TONES = new Set<A2uiBadgeTone>(['default', 'success', 'warning', 'danger']);
const SPACER_SIZES = new Set<A2uiSpacerSize>(['sm', 'md', 'lg']);

const GAP_MAP: Record<A2uiGap, number> = {
  none: 0,
  sm: 4,
  md: 8,
  lg: 12,
};

const SPACER_MAP: Record<A2uiSpacerSize, number> = {
  sm: 4,
  md: 10,
  lg: 16,
};

function hasControlChar(value: string, allowNewlines: boolean): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code === 0) {
      return true;
    }
    if (code < 32 || code === 127) {
      if (allowNewlines && (code === 9 || code === 10 || code === 13)) {
        continue;
      }
      return true;
    }
  }
  return false;
}

function readString(
  obj: Record<string, unknown>,
  field: string,
  maxLen: number,
  required: boolean,
  allowNewlines = false
): string | undefined {
  const val = obj[field];
  if (val === undefined || val === null) {
    if (required) {
      throw new Error(`Missing ${field}`);
    }
    return undefined;
  }
  if (typeof val !== 'string' || val.length > maxLen || hasControlChar(val, allowNewlines)) {
    throw new Error(`Invalid ${field}`);
  }
  return val;
}

function requireUniqueId(raw: Record<string, unknown>, usedIds: Set<string>): string {
  const id = readString(raw, 'id', 32, true)!;
  if (!ID_RE.test(id) || usedIds.has(id)) {
    throw new Error(`Invalid or duplicate id: ${id}`);
  }
  usedIds.add(id);
  return id;
}

function optionalUniqueId(raw: Record<string, unknown>, usedIds: Set<string>): string | undefined {
  if (raw.id === undefined || raw.id === null) {
    return undefined;
  }
  return requireUniqueId(raw, usedIds);
}

function readOptionalIdentifier(raw: Record<string, unknown>, field: string): string | undefined {
  const val = readString(raw, field, 32, false);
  if (val === undefined) {
    return undefined;
  }
  if (!ID_RE.test(val)) {
    throw new Error(`Invalid ${field}`);
  }
  return val;
}

function readOptionalStringMap(
  raw: Record<string, unknown>,
  field: string,
  maxEntries: number,
  maxValueLen: number
): Record<string, string> | undefined {
  const val = raw[field];
  if (val === undefined || val === null) {
    return undefined;
  }
  if (typeof val !== 'object' || Array.isArray(val)) {
    throw new Error(`Invalid ${field}`);
  }
  const entries = Object.entries(val as Record<string, unknown>);
  if (entries.length === 0 || entries.length > maxEntries) {
    throw new Error(`Invalid ${field} size`);
  }
  const out: Record<string, string> = {};
  for (const [k, v] of entries) {
    if (A2UI_RESERVED_KEYS.has(k) || k.trim().length === 0 || k.length > maxValueLen || hasControlChar(k, false)) {
      throw new Error(`Invalid ${field} key`);
    }
    if (typeof v !== 'string' || v.trim().length === 0 || v.length > maxValueLen || hasControlChar(v, false)) {
      throw new Error(`Invalid ${field} value`);
    }
    Object.defineProperty(out, k, {
      value: v,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

function resolveBoundText(
  bindKey: string | undefined,
  map: Record<string, string> | undefined,
  fallback: string | undefined,
  values: Record<string, unknown>
): string {
  if (bindKey && Object.hasOwn(values, bindKey) && values[bindKey] !== undefined) {
    const rawStr = String(values[bindKey]);
    if (map && Object.hasOwn(map, rawStr)) {
      return map[rawStr];
    }
    return rawStr;
  }
  return fallback ?? '';
}

function readEnum<T extends string>(
  raw: Record<string, unknown>,
  field: string,
  allowed: Set<T>,
  defaultVal: T
): T {
  const v = raw[field];
  if (v === undefined || v === null) {
    return defaultVal;
  }
  if (typeof v !== 'string' || !allowed.has(v as T)) {
    throw new Error(`Invalid ${field}`);
  }
  return v as T;
}

const CORE_DEFINITIONS: A2uiComponentDefinition[] = [
  {
    type: 'Column',
    alias: 'col',
    hasChildren: true,
    propAliases: { g: 'gap' },
    validate: (raw, depth, state, validateChild) => {
      const id = optionalUniqueId(raw, state.usedIds);
      const gap = readEnum(raw, 'gap', GAPS, 'sm');
      if (!Array.isArray(raw.children) || raw.children.length > 20) {
        throw new Error('Invalid Column children');
      }
      return {
        type: 'Column',
        ...(id !== undefined ? { id } : {}),
        gap,
        children: raw.children.map((c) => validateChild(c, depth + 1)),
      };
    },
    render: (node, ctx, key) => {
      const col = node as A2uiColumnNode;
      return (
        <View key={key} style={[styles.column, { gap: GAP_MAP[col.gap ?? 'sm'] }]}>
          {ctx.renderChildren(col.children, ctx.depth + 1, key)}
        </View>
      );
    },
  },
  {
    type: 'Row',
    alias: 'row',
    hasChildren: true,
    propAliases: { g: 'gap' },
    validate: (raw, depth, state, validateChild) => {
      const id = optionalUniqueId(raw, state.usedIds);
      const gap = readEnum(raw, 'gap', GAPS, 'sm');
      if (!Array.isArray(raw.children) || raw.children.length > 20) {
        throw new Error('Invalid Row children');
      }
      return {
        type: 'Row',
        ...(id !== undefined ? { id } : {}),
        gap,
        children: raw.children.map((c) => validateChild(c, depth + 1)),
      };
    },
    render: (node, ctx, key) => {
      const row = node as A2uiRowNode;
      return (
        <View key={key} style={[styles.row, { gap: GAP_MAP[row.gap ?? 'sm'] }]}>
          {ctx.renderChildren(row.children, ctx.depth + 1, key)}
        </View>
      );
    },
  },
  {
    type: 'Card',
    alias: 'card',
    hasChildren: true,
    validate: (raw, depth, state, validateChild) => {
      const id = optionalUniqueId(raw, state.usedIds);
      if (!Array.isArray(raw.children) || raw.children.length === 0 || raw.children.length > 20) {
        throw new Error('Invalid Card children');
      }
      return {
        type: 'Card',
        ...(id !== undefined ? { id } : {}),
        children: raw.children.map((c) => validateChild(c, depth + 1)),
      };
    },
    render: (node, ctx, key) => {
      const card = node as A2uiCardNode;
      return (
        <View key={key} style={styles.card}>
          {ctx.renderChildren(card.children, ctx.depth + 1, key)}
        </View>
      );
    },
  },
  {
    type: 'Text',
    alias: 'txt',
    propAliases: { x: 'text', vr: 'variant', b: 'bind', m: 'map' },
    enumAliases: { variant: { b: 'body', t: 'title', c: 'caption' } },
    validate: (raw, _depth, state) => {
      const id = optionalUniqueId(raw, state.usedIds);
      const text = readString(raw, 'text', 1000, false, true);
      const bind = readOptionalIdentifier(raw, 'bind');
      const map = readOptionalStringMap(raw, 'map', 8, 60);
      if (text === undefined && bind === undefined) {
        throw new Error('Text requires text or bind');
      }
      if (map !== undefined && bind === undefined) {
        throw new Error('Text map requires bind');
      }
      return {
        type: 'Text',
        ...(id !== undefined ? { id } : {}),
        variant: readEnum(raw, 'variant', TEXT_VARIANTS, 'body'),
        ...(text !== undefined ? { text } : {}),
        ...(bind !== undefined ? { bind } : {}),
        ...(map !== undefined ? { map } : {}),
      };
    },
    render: (node, ctx, key) => {
      const t = node as A2uiTextNode;
      const resolved = resolveBoundText(t.bind, t.map, t.text, ctx.values);
      return (
        <Text
          key={key}
          style={
            t.variant === 'title'
              ? styles.textTitle
              : t.variant === 'caption'
                ? styles.textCaption
                : styles.textBody
          }
        >
          {resolved}
        </Text>
      );
    },
  },
  {
    type: 'TextInput',
    alias: 'inp',
    propAliases: { l: 'label', ph: 'placeholder', ml: 'multiline', mx: 'maxLength', val: 'value', k: 'stateKey' },
    validate: (raw, _depth, state) => {
      const id = requireUniqueId(raw, state.usedIds);
      const label = readString(raw, 'label', 80, false);
      const placeholder = readString(raw, 'placeholder', 120, false);
      const value = readString(raw, 'value', 500, false, true);
      const stateKey = readOptionalIdentifier(raw, 'stateKey');
      const multiline = typeof raw.multiline === 'boolean' ? raw.multiline : false;
      let maxLength = 200;
      if (raw.maxLength !== undefined && raw.maxLength !== null) {
        if (
          typeof raw.maxLength !== 'number' ||
          !Number.isInteger(raw.maxLength) ||
          raw.maxLength < 1 ||
          raw.maxLength > 500
        ) {
          throw new Error('Invalid maxLength');
        }
        maxLength = raw.maxLength;
      }
      return {
        type: 'TextInput',
        id,
        ...(label !== undefined ? { label } : {}),
        ...(placeholder !== undefined ? { placeholder } : {}),
        ...(value !== undefined ? { value } : {}),
        ...(multiline ? { multiline: true } : {}),
        ...(stateKey !== undefined ? { stateKey } : {}),
        maxLength,
      };
    },
    render: (node, ctx, key) => {
      const input = node as A2uiTextInputNode;
      const keyName = input.stateKey ?? input.id;
      const currentVal = typeof ctx.values[keyName] === 'string'
        ? (ctx.values[keyName] as string)
        : (input.value ?? '');
      return (
        <View key={key} style={styles.inputGroup}>
          {input.label && <Text style={styles.inputLabel}>{input.label}</Text>}
          <TextInput
            testID={`a2ui-input-${input.id}`}
            style={[styles.input, input.multiline && styles.inputMultiline]}
            placeholder={input.placeholder}
            placeholderTextColor="#94a3b8"
            multiline={Boolean(input.multiline)}
            maxLength={input.maxLength ?? 200}
            editable={!ctx.isLocked}
            value={currentVal}
            onChangeText={(text) => ctx.setValue(keyName, text)}
          />
        </View>
      );
    },
  },
  {
    type: 'Button',
    alias: 'btn',
    propAliases: { l: 'label', act: 'action', onc: 'once', dis: 'disabled' },
    validate: (raw, _depth, state) => {
      const id = requireUniqueId(raw, state.usedIds);
      const label = readString(raw, 'label', 40, true)!;
      if (label.trim().length === 0) {
        throw new Error('Blank button label');
      }
      const action = readString(raw, 'action', 32, true)!;
      if (!ID_RE.test(action)) {
        throw new Error('Invalid action');
      }
      const once = raw.once === undefined || raw.once === null
        ? false
        : typeof raw.once === 'boolean'
          ? raw.once
          : (() => {
              throw new Error('Invalid Button.once');
            })();
      const disabled = raw.disabled === undefined || raw.disabled === null
        ? false
        : typeof raw.disabled === 'boolean'
          ? raw.disabled
          : (() => {
              throw new Error('Invalid Button.disabled');
            })();
      return { type: 'Button', id, label, action, once, ...(disabled ? { disabled: true } : {}) };
    },
    render: (node, ctx, key) => {
      const btn = node as A2uiButtonNode;
      const isOnceLocked = Boolean(btn.once) && ctx.submittedButtonIds.has(btn.id);
      const isSubmittingThis = ctx.submittingButtonId === btn.id;
      const disabled = ctx.isLocked || isOnceLocked || Boolean(btn.disabled) || ctx.submittingButtonId !== null;
      return (
        <Pressable
          key={key}
          testID={`a2ui-button-${btn.id}`}
          style={({ pressed }) => [
            styles.button,
            (isOnceLocked || btn.disabled) && styles.buttonSubmitted,
            pressed && !disabled && styles.buttonPressed,
            disabled && !(isOnceLocked || btn.disabled) && styles.buttonDisabled,
          ]}
          disabled={disabled}
          onPress={() => ctx.triggerAction(btn.id, btn.action, Boolean(btn.once))}
        >
          <Text
            style={[
              styles.buttonText,
              (isOnceLocked || btn.disabled) && styles.buttonSubmittedText,
            ]}
          >
            {isSubmittingThis
              ? 'Đang gửi...'
              : isOnceLocked || btn.disabled
                ? `${btn.label} (Đã gửi ✓)`
                : btn.label}
          </Text>
        </Pressable>
      );
    },
  },
  {
    type: 'Divider',
    alias: 'hr',
    validate: (raw, _depth, state) => {
      const id = optionalUniqueId(raw, state.usedIds);
      return { type: 'Divider', ...(id !== undefined ? { id } : {}) };
    },
    render: (_node, _ctx, key) => <View key={key} style={styles.divider} />,
  },
  {
    type: 'Switch',
    alias: 'sw',
    propAliases: { l: 'label', val: 'value', k: 'stateKey' },
    validate: (raw, _depth, state) => {
      const id = requireUniqueId(raw, state.usedIds);
      const label = readString(raw, 'label', 80, true)!;
      if (label.trim().length === 0) {
        throw new Error('Blank switch label');
      }
      const value = raw.value === undefined || raw.value === null
        ? false
        : typeof raw.value === 'boolean'
          ? raw.value
          : (() => {
              throw new Error('Switch.value must be boolean');
            })();
      const stateKey = readOptionalIdentifier(raw, 'stateKey');
      return { type: 'Switch', id, label, value, ...(stateKey !== undefined ? { stateKey } : {}) };
    },
    render: (node, ctx, key) => {
      const sw = node as A2uiSwitchNode;
      const keyName = sw.stateKey ?? sw.id;
      const checked = typeof ctx.values[keyName] === 'boolean'
        ? (ctx.values[keyName] as boolean)
        : Boolean(sw.value);
      return (
        <View key={key} style={styles.switchRow}>
          <Text style={styles.inputLabel}>{sw.label}</Text>
          <NativeSwitch
            testID={`a2ui-switch-${sw.id}`}
            disabled={ctx.isLocked}
            value={checked}
            trackColor={{ false: color.borderStrong, true: color.primary }}
            onValueChange={(val) => ctx.setValue(keyName, val)}
          />
        </View>
      );
    },
  },
  {
    type: 'Select',
    alias: 'sel',
    propAliases: { l: 'label', opt: 'options', val: 'value', k: 'stateKey' },
    validate: (raw, _depth, state) => {
      const id = requireUniqueId(raw, state.usedIds);
      const label = readString(raw, 'label', 80, false);
      if (!Array.isArray(raw.options) || raw.options.length === 0 || raw.options.length > 20) {
        throw new Error('Select.options must be a non-empty array');
      }
      const options: string[] = [];
      const seen = new Set<string>();
      for (const opt of raw.options) {
        if (typeof opt !== 'string' || opt.trim().length === 0 || opt.length > 60 || hasControlChar(opt, false)) {
          throw new Error('Invalid Select option');
        }
        if (seen.has(opt)) {
          throw new Error('Duplicate Select option');
        }
        seen.add(opt);
        options.push(opt);
      }
      const value = readString(raw, 'value', 60, false);
      if (value !== undefined && !seen.has(value)) {
        throw new Error('Select.value not in options');
      }
      const stateKey = readOptionalIdentifier(raw, 'stateKey');
      return {
        type: 'Select',
        id,
        ...(label !== undefined ? { label } : {}),
        options,
        ...(value !== undefined ? { value } : {}),
        ...(stateKey !== undefined ? { stateKey } : {}),
      };
    },
    render: (node, ctx, key) => {
      const sel = node as A2uiSelectNode;
      const keyName = sel.stateKey ?? sel.id;
      const selected = typeof ctx.values[keyName] === 'string'
        ? (ctx.values[keyName] as string)
        : sel.value;
      return (
        <View key={key} style={styles.inputGroup}>
          {sel.label && <Text style={styles.inputLabel}>{sel.label}</Text>}
          <View style={styles.selectRow}>
            {sel.options.map((opt) => {
              const active = selected === opt;
              return (
                <Pressable
                  key={opt}
                  testID={`a2ui-select-${sel.id}-${opt}`}
                  disabled={ctx.isLocked}
                  style={[styles.selectChip, active && styles.selectChipActive]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  onPress={() => ctx.setValue(keyName, opt)}
                >
                  <Text style={[styles.selectChipText, active && styles.selectChipTextActive]}>
                    {opt}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      );
    },
  },
  {
    type: 'Badge',
    alias: 'tag',
    propAliases: { l: 'label', tn: 'tone', b: 'bind', m: 'map' },
    enumAliases: { tone: { d: 'default', s: 'success', w: 'warning', e: 'danger' } },
    validate: (raw, _depth, state) => {
      const id = optionalUniqueId(raw, state.usedIds);
      const label = readString(raw, 'label', 32, false);
      if (label !== undefined && label.trim().length === 0) {
        throw new Error('Blank badge label');
      }
      const bind = readOptionalIdentifier(raw, 'bind');
      const map = readOptionalStringMap(raw, 'map', 8, 32);
      if (label === undefined && bind === undefined) {
        throw new Error('Badge requires label or bind');
      }
      if (map !== undefined && bind === undefined) {
        throw new Error('Badge map requires bind');
      }
      const tone = readEnum(raw, 'tone', BADGE_TONES, 'default');
      return {
        type: 'Badge',
        ...(id !== undefined ? { id } : {}),
        ...(label !== undefined ? { label } : {}),
        tone,
        ...(bind !== undefined ? { bind } : {}),
        ...(map !== undefined ? { map } : {}),
      };
    },
    render: (node, ctx, key) => {
      const badge = node as A2uiBadgeNode;
      const resolvedLabel = resolveBoundText(badge.bind, badge.map, badge.label, ctx.values);
      const toneStyle =
        badge.tone === 'success'
          ? styles.badgeSuccess
          : badge.tone === 'warning'
            ? styles.badgeWarning
            : badge.tone === 'danger'
              ? styles.badgeDanger
              : styles.badgeDefault;
      return (
        <View key={key} style={[styles.badge, toneStyle]}>
          <Text style={styles.badgeText}>{resolvedLabel}</Text>
        </View>
      );
    },
  },
  {
    type: 'Spacer',
    alias: 'spc',
    propAliases: { sz: 'size' },
    validate: (raw, _depth, state) => {
      const id = optionalUniqueId(raw, state.usedIds);
      return {
        type: 'Spacer',
        ...(id !== undefined ? { id } : {}),
        size: readEnum(raw, 'size', SPACER_SIZES, 'md'),
      };
    },
    render: (node, _ctx, key) => {
      const spacer = node as A2uiSpacerNode;
      const px = SPACER_MAP[spacer.size ?? 'md'];
      return <View key={key} style={{ height: px, width: px }} />;
    },
  },
];

export function createA2uiRegistry(customDefinitions: A2uiComponentDefinition[] = []): A2uiRegistry {
  const map = new Map<string, A2uiComponentDefinition>();
  const aliasOwner = new Map<string, string>();
  const lowerNameOwner = new Map<string, string>();

  const registerDef = (def: A2uiComponentDefinition, allowOverrideCheck: boolean) => {
    if (allowOverrideCheck && map.has(def.type)) {
      throw new Error(`Duplicate or core-override A2UI component: ${def.type}`);
    }
    const lowerType = def.type.toLowerCase();
    const existingLower = lowerNameOwner.get(lowerType);
    if (existingLower && existingLower !== def.type) {
      throw new Error(`Case-insensitive duplicate A2UI component: ${def.type}`);
    }
    const existingAliasCollision = aliasOwner.get(lowerType);
    if (existingAliasCollision && existingAliasCollision !== def.type) {
      throw new Error(`A2UI component ${def.type} collides with alias of ${existingAliasCollision}`);
    }
    lowerNameOwner.set(lowerType, def.type);

    if (def.alias !== undefined) {
      if (!ALIAS_RE.test(def.alias) || A2UI_RESERVED_KEYS.has(def.alias)) {
        throw new Error(`Invalid or reserved A2UI component alias: ${def.alias}`);
      }
      const existingAliasOwner = aliasOwner.get(def.alias);
      if (existingAliasOwner && existingAliasOwner !== def.type) {
        throw new Error(`Duplicate A2UI component alias: ${def.alias}`);
      }
      const collidingName = lowerNameOwner.get(def.alias.toLowerCase());
      if (collidingName && collidingName !== def.type) {
        throw new Error(`A2UI alias ${def.alias} collides with component ${collidingName}`);
      }
      aliasOwner.set(def.alias, def.type);
    }

    if (def.propAliases) {
      const seenPropAliases = new Set<string>();
      for (const [aliasKey, fullProp] of Object.entries(def.propAliases)) {
        if (!ALIAS_RE.test(aliasKey) || A2UI_RESERVED_KEYS.has(aliasKey)) {
          throw new Error(`Invalid or reserved prop alias '${aliasKey}' on ${def.type}`);
        }
        if (aliasKey === fullProp || seenPropAliases.has(aliasKey)) {
          throw new Error(`Colliding prop alias '${aliasKey}' on ${def.type}`);
        }
        seenPropAliases.add(aliasKey);
      }
    }

    map.set(def.type, def);
  };

  for (const def of CORE_DEFINITIONS) {
    registerDef(def, false);
  }
  for (const custom of customDefinitions) {
    registerDef(custom, true);
  }
  return map;
}

export const defaultA2uiRegistry: A2uiRegistry = createA2uiRegistry();

const styles = StyleSheet.create({
  column: {
    flexDirection: 'column',
    minWidth: 0,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  card: {
    backgroundColor: color.surfaceSubtle,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.md,
    padding: space.md,
    gap: space.sm,
    minWidth: 0,
    overflow: 'hidden',
    ...elevation(1),
  },
  textTitle: {
    ...font.heading,
    color: color.text,
    flexShrink: 1,
  },
  textBody: {
    ...font.body,
    color: color.text,
    flexShrink: 1,
  },
  textCaption: {
    ...font.caption,
    color: color.textSubtle,
    flexShrink: 1,
  },
  inputGroup: {
    gap: 4,
  },
  inputLabel: {
    ...font.label,
    color: color.textMuted,
    flexShrink: 1,
  },
  input: {
    minHeight: hit.control,
    borderWidth: 1,
    borderColor: color.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    paddingVertical: 7,
    fontSize: 14,
    lineHeight: 20,
    color: color.text,
    backgroundColor: color.surface,
  },
  inputMultiline: {
    minHeight: 68,
    textAlignVertical: 'top',
  },
  button: {
    minHeight: hit.control,
    backgroundColor: color.primary,
    borderRadius: radius.sm,
    paddingHorizontal: space.lg,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
    ...webOnly({ cursor: 'pointer', userSelect: 'none' }),
  },
  buttonPressed: {
    backgroundColor: color.primaryPressed,
  },
  buttonSubmitted: {
    backgroundColor: color.successSoft,
    borderWidth: 1,
    borderColor: color.successBorder,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  buttonText: {
    color: color.onPrimary,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
  },
  buttonSubmittedText: {
    color: color.success,
  },
  divider: {
    height: 1,
    backgroundColor: color.border,
    marginVertical: 2,
  },
  switchRow: {
    minHeight: hit.control,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: 2,
  },
  selectRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  selectChip: {
    minHeight: hit.webMin,
    borderWidth: 1,
    borderColor: color.borderStrong,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 5,
    backgroundColor: color.surface,
    justifyContent: 'center',
    ...webOnly({ cursor: 'pointer', userSelect: 'none' }),
  },
  selectChipActive: {
    borderColor: color.primary,
    backgroundColor: color.primarySoft,
  },
  selectChipText: {
    ...font.caption,
    color: color.textMuted,
  },
  selectChipTextActive: {
    color: color.primaryPressed,
    fontWeight: '700',
  },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeDefault: {
    backgroundColor: color.surfaceMuted,
  },
  badgeSuccess: {
    backgroundColor: color.successSoft,
  },
  badgeWarning: {
    backgroundColor: color.warningSoft,
  },
  badgeDanger: {
    backgroundColor: color.dangerSoft,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: color.text,
  },
});
