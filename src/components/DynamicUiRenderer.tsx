import { useState } from 'react';
import {
  Image,
  ImageResizeMode,
  ImageStyle,
  KeyboardTypeOptions,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { ReactUiAction, ReactUiNode, ReactUiSelectOption } from '../services/chatApi';
import { getByPath } from '../utils/statePath';

export type StateChangeKind = 'text' | 'discrete';

export interface DynamicUiRendererProps {
  node: ReactUiNode;
  state: Record<string, unknown>;
  onChangeState: (bindPath: string, value: unknown, kind: StateChangeKind) => void;
  onFlushState: () => void;
  onAction: (action: ReactUiAction | undefined, fallbackLabel: string) => void;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asStyle<T extends ViewStyle | TextStyle | ImageStyle>(value: unknown): T | undefined {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as T;
  }
  return undefined;
}

function asSelectOptions(value: unknown): ReactUiSelectOption[] {
  if (!Array.isArray(value)) return [];
  const result: ReactUiSelectOption[] = [];
  for (const item of value) {
    if (
      typeof item === 'object' &&
      item !== null &&
      typeof (item as { label?: unknown }).label === 'string' &&
      typeof (item as { value?: unknown }).value === 'string'
    ) {
      result.push({
        label: (item as { label: string }).label,
        value: (item as { value: string }).value,
      });
    }
  }
  return result;
}

function isSafeHttpUri(uri: string | undefined): uri is string {
  return Boolean(uri && (uri.startsWith('https://') || uri.startsWith('http://')));
}

interface SelectFieldProps {
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  options: ReactUiSelectOption[];
  selectedValue: string;
  customStyle?: ViewStyle;
  onSelect: (value: string) => void;
}

/**
 * Cross-platform dropdown selector built with `Pressable` and an inline option list so behavior
 * and appearance stay consistent across Expo Web, iOS, and Android without native Picker quirks.
 */
function SelectField({
  label,
  placeholder,
  disabled,
  options,
  selectedValue,
  customStyle,
  onSelect,
}: SelectFieldProps) {
  const [open, setOpen] = useState(false);
  const selectedOption = options.find((opt) => opt.value === selectedValue);

  return (
    <View style={[styles.fieldBlock, customStyle]}>
      {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
      <Pressable
        style={[styles.selectTrigger, disabled && styles.disabledControl]}
        disabled={disabled}
        onPress={() => setOpen((prev) => !prev)}
      >
        <Text style={selectedOption ? styles.selectValueText : styles.selectPlaceholderText}>
          {selectedOption ? selectedOption.label : (placeholder ?? 'Chọn một mục...')}
        </Text>
        <Text style={styles.selectChevron}>{open ? '▲' : '▼'}</Text>
      </Pressable>
      {open && !disabled ? (
        <View style={styles.selectDropdown}>
          {options.length === 0 ? (
            <Text style={styles.selectEmptyText}>Không có lựa chọn</Text>
          ) : (
            options.map((opt) => {
              const active = opt.value === selectedValue;
              return (
                <Pressable
                  key={opt.value}
                  style={[styles.selectOption, active && styles.selectOptionActive]}
                  onPress={() => {
                    onSelect(opt.value);
                    setOpen(false);
                  }}
                >
                  <Text style={[styles.selectOptionText, active && styles.selectOptionTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })
          )}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Renders a backend-sanitized `ReactUiNode` tree into live React Native components bound to
 * `chat_state`.
 *
 * Supports all 10 allowlisted A2UI component types (`column`, `row`, `card`, `list`, `text`,
 * `textInput`, `button`, `switch`, `select`, `image`) without `eval` or dynamic code execution.
 *
 * @param props - Current tree node, live state object, and state/action callbacks.
 * @returns Rendered React Native element subtree.
 */
export function DynamicUiRenderer({
  node,
  state,
  onChangeState,
  onFlushState,
  onAction,
}: DynamicUiRendererProps) {
  const { props } = node;
  const boundValue = node.bind ? getByPath(state, node.bind) : undefined;

  const renderChildren = () =>
    node.children.map((child) => (
      <DynamicUiRenderer
        key={child.id}
        node={child}
        state={state}
        onChangeState={onChangeState}
        onFlushState={onFlushState}
        onAction={onAction}
      />
    ));

  switch (node.type) {
    case 'column':
      return (
        <View style={[styles.column, asStyle<ViewStyle>(props.style)]}>{renderChildren()}</View>
      );

    case 'row':
      return <View style={[styles.row, asStyle<ViewStyle>(props.style)]}>{renderChildren()}</View>;

    case 'card': {
      const title = asString(props.title);
      return (
        <View style={[styles.card, asStyle<ViewStyle>(props.style)]}>
          {title ? <Text style={styles.cardTitle}>{title}</Text> : null}
          {renderChildren()}
        </View>
      );
    }

    case 'list':
      return <View style={[styles.list, asStyle<ViewStyle>(props.style)]}>{renderChildren()}</View>;

    case 'text': {
      const staticText = asString(props.text);
      const displayText =
        staticText !== undefined
          ? staticText
          : boundValue !== undefined && boundValue !== null
            ? String(boundValue)
            : '';
      const variant = asString(props.variant);
      const variantStyle =
        variant === 'title'
          ? styles.textTitle
          : variant === 'subtitle'
            ? styles.textSubtitle
            : variant === 'caption'
              ? styles.textCaption
              : styles.textBody;
      return (
        <Text
          style={[variantStyle, asStyle<TextStyle>(props.style)]}
          numberOfLines={asNumber(props.numberOfLines)}
        >
          {displayText}
        </Text>
      );
    }

    case 'textInput': {
      const label = asString(props.label);
      const placeholder = asString(props.placeholder);
      const multiline = asBoolean(props.multiline) ?? false;
      const secureTextEntry = asBoolean(props.secureTextEntry) ?? false;
      const editable = asBoolean(props.editable) ?? true;
      const maxLength = asNumber(props.maxLength);
      const keyboardType = asString(props.keyboardType) as KeyboardTypeOptions | undefined;
      const stringValue =
        boundValue === undefined || boundValue === null ? '' : String(boundValue);

      return (
        <View style={styles.fieldBlock}>
          {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
          <TextInput
            style={[
              styles.textInput,
              multiline && styles.textInputMultiline,
              !editable && styles.disabledControl,
              asStyle<TextStyle>(props.style),
            ]}
            value={stringValue}
            placeholder={placeholder}
            placeholderTextColor="#94a3b8"
            multiline={multiline}
            secureTextEntry={secureTextEntry}
            editable={editable}
            maxLength={maxLength}
            keyboardType={keyboardType}
            onChangeText={(text) => {
              if (node.bind) {
                onChangeState(node.bind, text, 'text');
              }
            }}
            onBlur={onFlushState}
          />
        </View>
      );
    }

    case 'button': {
      const label = asString(props.label) ?? node.action?.name ?? 'Thực hiện';
      const disabled = asBoolean(props.disabled) ?? false;
      const variant = asString(props.variant);
      const buttonVariantStyle =
        variant === 'secondary'
          ? styles.buttonSecondary
          : variant === 'outline'
            ? styles.buttonOutline
            : variant === 'danger'
              ? styles.buttonDanger
              : styles.buttonPrimary;
      const textVariantStyle =
        variant === 'secondary' || variant === 'outline'
          ? styles.buttonTextDark
          : styles.buttonTextLight;

      return (
        <Pressable
          style={[
            styles.buttonBase,
            buttonVariantStyle,
            disabled && styles.disabledControl,
            asStyle<ViewStyle>(props.style),
          ]}
          disabled={disabled}
          onPress={() => onAction(node.action, label)}
        >
          <Text style={[styles.buttonText, textVariantStyle]}>{label}</Text>
        </Pressable>
      );
    }

    case 'switch': {
      const label = asString(props.label);
      const disabled = asBoolean(props.disabled) ?? false;
      const checked = Boolean(boundValue);

      return (
        <View style={[styles.switchRow, asStyle<ViewStyle>(props.style)]}>
          {label ? <Text style={styles.switchLabel}>{label}</Text> : null}
          <Switch
            value={checked}
            disabled={disabled}
            onValueChange={(nextVal) => {
              if (node.bind) {
                onChangeState(node.bind, nextVal, 'discrete');
              }
            }}
          />
        </View>
      );
    }

    case 'select': {
      const options = asSelectOptions(props.options);
      const selectedValue =
        boundValue === undefined || boundValue === null ? '' : String(boundValue);
      return (
        <SelectField
          label={asString(props.label)}
          placeholder={asString(props.placeholder)}
          disabled={asBoolean(props.disabled)}
          options={options}
          selectedValue={selectedValue}
          customStyle={asStyle<ViewStyle>(props.style)}
          onSelect={(val) => {
            if (node.bind) {
              onChangeState(node.bind, val, 'discrete');
            }
          }}
        />
      );
    }

    case 'image': {
      const uri = asString(props.uri);
      if (!isSafeHttpUri(uri)) {
        return null;
      }
      const resizeMode = (asString(props.resizeMode) as ImageResizeMode | undefined) ?? 'cover';
      return (
        <Image
          source={{ uri }}
          accessibilityLabel={asString(props.alt)}
          resizeMode={resizeMode}
          style={[styles.image, asStyle<ImageStyle>(props.style)]}
        />
      );
    }

    default:
      return null;
  }
}

const styles = StyleSheet.create({
  column: {
    flexDirection: 'column',
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  card: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
    marginBottom: 2,
  },
  list: {
    flexDirection: 'column',
    gap: 6,
  },
  textTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0f172a',
  },
  textSubtitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#334155',
  },
  textCaption: {
    fontSize: 12,
    color: '#64748b',
  },
  textBody: {
    fontSize: 14,
    color: '#0f172a',
    lineHeight: 20,
  },
  fieldBlock: {
    gap: 4,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#334155',
  },
  textInput: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    backgroundColor: '#ffffff',
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    color: '#0f172a',
  },
  textInputMultiline: {
    minHeight: 72,
    textAlignVertical: 'top',
  },
  buttonBase: {
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
  },
  buttonPrimary: {
    backgroundColor: '#2563eb',
    borderColor: '#2563eb',
  },
  buttonSecondary: {
    backgroundColor: '#f1f5f9',
    borderColor: '#cbd5e1',
  },
  buttonOutline: {
    backgroundColor: '#ffffff',
    borderColor: '#94a3b8',
  },
  buttonDanger: {
    backgroundColor: '#dc2626',
    borderColor: '#dc2626',
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  buttonTextLight: {
    color: '#ffffff',
  },
  buttonTextDark: {
    color: '#0f172a',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 4,
  },
  switchLabel: {
    flex: 1,
    fontSize: 14,
    color: '#0f172a',
  },
  selectTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    backgroundColor: '#ffffff',
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  selectValueText: {
    fontSize: 14,
    color: '#0f172a',
  },
  selectPlaceholderText: {
    fontSize: 14,
    color: '#94a3b8',
  },
  selectChevron: {
    fontSize: 11,
    color: '#64748b',
    marginLeft: 8,
  },
  selectDropdown: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    backgroundColor: '#ffffff',
    overflow: 'hidden',
  },
  selectOption: {
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  selectOptionActive: {
    backgroundColor: '#eff6ff',
  },
  selectOptionText: {
    fontSize: 14,
    color: '#0f172a',
  },
  selectOptionTextActive: {
    fontWeight: '600',
    color: '#1d4ed8',
  },
  selectEmptyText: {
    padding: 10,
    fontSize: 13,
    color: '#64748b',
  },
  image: {
    width: '100%',
    height: 160,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  disabledControl: {
    opacity: 0.55,
  },
});
