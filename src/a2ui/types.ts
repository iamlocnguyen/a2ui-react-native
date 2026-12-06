import type React from 'react';

export const MAX_A2UI_DEPTH = 6;
export const MAX_A2UI_NODES = 60;
export const MAX_STATE_KEYS = 16;
export const MAX_STATE_BYTES = 4 * 1024;
export const MAX_PATCH_OPS = 8;

export const A2UI_RESERVED_KEYS: ReadonlySet<string> = new Set([
  'type',
  'id',
  'children',
  'v',
  'r',
  't',
  'c',
  'version',
  'root',
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
  'toLocaleString',
  'propertyIsEnumerable',
]);

export type A2uiValue = string | boolean | number;
export type A2uiValues = Record<string, A2uiValue>;

export type A2uiGap = 'none' | 'sm' | 'md' | 'lg';
export type A2uiTextVariant = 'title' | 'body' | 'caption';
export type A2uiBadgeTone = 'default' | 'success' | 'warning' | 'danger';
export type A2uiSpacerSize = 'sm' | 'md' | 'lg';
export type A2uiTableTypeHint = 's' | 'n' | 'o' | 'j' | 'd' | 'b' | 'u';
export type A2uiTableColumn = [string, A2uiTableTypeHint];
export type A2uiTableCell = string | number | boolean | null;

export interface A2uiBaseNode {
  type: string;
  id?: string;
  children?: A2uiNode[];
  [key: string]: unknown;
}

export interface A2uiColumnNode extends A2uiBaseNode {
  type: 'Column';
  gap?: A2uiGap;
  children: A2uiNode[];
}

export interface A2uiRowNode extends A2uiBaseNode {
  type: 'Row';
  gap?: A2uiGap;
  children: A2uiNode[];
}

export interface A2uiCardNode extends A2uiBaseNode {
  type: 'Card';
  children: A2uiNode[];
}

export interface A2uiTextNode extends A2uiBaseNode {
  type: 'Text';
  variant?: A2uiTextVariant;
  text?: string;
  bind?: string;
  map?: Record<string, string>;
}

export interface A2uiTextInputNode extends A2uiBaseNode {
  type: 'TextInput';
  id: string;
  label?: string;
  placeholder?: string;
  multiline?: boolean;
  maxLength?: number;
  value?: string;
  stateKey?: string;
}

export interface A2uiButtonNode extends A2uiBaseNode {
  type: 'Button';
  id: string;
  label: string;
  action: string;
  once?: boolean;
  disabled?: boolean;
}

export interface A2uiDividerNode extends A2uiBaseNode {
  type: 'Divider';
}

export interface A2uiSwitchNode extends A2uiBaseNode {
  type: 'Switch';
  id: string;
  label: string;
  value?: boolean;
  stateKey?: string;
}

export interface A2uiSelectNode extends A2uiBaseNode {
  type: 'Select';
  id: string;
  label?: string;
  options: string[];
  value?: string;
  stateKey?: string;
}

export interface A2uiBadgeNode extends A2uiBaseNode {
  type: 'Badge';
  label?: string;
  tone?: A2uiBadgeTone;
  bind?: string;
  map?: Record<string, string>;
}

export interface A2uiSpacerNode extends A2uiBaseNode {
  type: 'Spacer';
  size?: A2uiSpacerSize;
}

export type A2uiTableLayout = 'table' | 'cards';

export interface A2uiTableNode extends A2uiBaseNode {
  type: 'Table';
  columns: A2uiTableColumn[];
  rows: A2uiTableCell[][];
  truncated?: boolean;
  hiddenCols?: number;
  elapsedMs?: number;
  layout?: A2uiTableLayout;
}

export type A2uiExtendedTone = 'neutral' | 'success' | 'warning' | 'danger';

export interface A2uiMetricNode extends A2uiBaseNode {
  type: 'Metric';
  label: string;
  value?: string;
  delta?: string;
  tone?: A2uiExtendedTone;
  bind?: string;
}

export interface A2uiProgressNode extends A2uiBaseNode {
  type: 'Progress';
  label?: string;
  value: number;
  max?: number;
  tone?: A2uiExtendedTone;
}

export type A2uiBarChartItem = [string, number];

export interface A2uiBarChartNode extends A2uiBaseNode {
  type: 'BarChart';
  label?: string;
  items: A2uiBarChartItem[];
  tone?: A2uiExtendedTone;
}

export interface A2uiAlertNode extends A2uiBaseNode {
  type: 'Alert';
  label?: string;
  text: string;
  tone?: A2uiExtendedTone;
}

export interface A2uiTabsNode extends A2uiBaseNode {
  type: 'Tabs';
  id: string;
  options: string[];
  value?: string;
  stateKey?: string;
}

export interface A2uiRatingNode extends A2uiBaseNode {
  type: 'Rating';
  id: string;
  label?: string;
  value?: number;
  max?: number;
  readOnly?: boolean;
  stateKey?: string;
}

export type A2uiNode =
  | A2uiColumnNode
  | A2uiRowNode
  | A2uiCardNode
  | A2uiTextNode
  | A2uiTextInputNode
  | A2uiButtonNode
  | A2uiDividerNode
  | A2uiSwitchNode
  | A2uiSelectNode
  | A2uiBadgeNode
  | A2uiSpacerNode
  | A2uiTableNode
  | A2uiMetricNode
  | A2uiProgressNode
  | A2uiBarChartNode
  | A2uiAlertNode
  | A2uiTabsNode
  | A2uiRatingNode
  | A2uiBaseNode;

export interface A2uiDocument {
  version: '0.1';
  state?: A2uiValues;
  root: A2uiNode;
}

export interface A2uiStatePatch {
  set?: A2uiValues;
  unset?: string[];
}

export type A2uiUiPatchOp =
  | { op: 'updateProps'; id: string; props: Record<string, unknown> }
  | { op: 'replaceNode'; id: string; node: Record<string, unknown> }
  | { op: 'insertChild'; parentId: string; index?: number; node: Record<string, unknown> }
  | { op: 'removeNode'; id: string };

export interface A2uiPatchEnvelope {
  surfaceMessageId: string;
  fromRevision: number;
  toRevision: number;
  statePatch?: A2uiStatePatch | null;
  uiPatch?: A2uiUiPatchOp[] | null;
  userMessageId?: string | null;
  userMessage?: unknown;
}

export interface A2uiValidationState {
  nodeCount: number;
  usedIds: Set<string>;
}

export interface A2uiRenderContext {
  values: A2uiValues;
  setValue: (id: string, value: A2uiValue) => void;
  triggerAction: (buttonId: string, action: string, once: boolean) => void;
  renderChildren: (children: A2uiNode[] | undefined, depth: number, keyPrefix: string) => React.ReactNode;
  isLocked: boolean;
  submittingButtonId: string | null;
  submittedButtonIds: ReadonlySet<string>;
  depth: number;
}

export interface A2uiComponentDefinition {
  type: string;
  alias?: string;
  hasChildren?: boolean;
  propAliases?: Readonly<Record<string, string>>;
  enumAliases?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  validate: (
    raw: Record<string, unknown>,
    depth: number,
    state: A2uiValidationState,
    validateChild: (child: unknown, nextDepth: number) => A2uiNode
  ) => A2uiNode;
  render: (node: A2uiNode, ctx: A2uiRenderContext, key: string) => React.ReactNode;
}

export type A2uiRegistry = ReadonlyMap<string, A2uiComponentDefinition>;
