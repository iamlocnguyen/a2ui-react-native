import { defaultA2uiRegistry } from './registry';
import {
  A2UI_RESERVED_KEYS,
  A2uiComponentDefinition,
  A2uiRegistry,
  MAX_A2UI_DEPTH,
  MAX_A2UI_NODES,
} from './types';

export const COMPACT_PROTOCOL_VERSION = 1;

export type A2uiDocumentFormat = 'legacy-full' | 'compact-v1';

export type ExpandResult =
  | { ok: true; format: A2uiDocumentFormat; doc: unknown }
  | { ok: false; reason: string };

const DANGEROUS_KEYS: ReadonlySet<string> = new Set([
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function defineProp(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

export function hasDangerousKeysDeep(node: unknown, depth: number): boolean {
  if (depth > MAX_A2UI_DEPTH + 3 || node === null || typeof node !== 'object') {
    return false;
  }
  if (Array.isArray(node)) {
    return node.some((item) => hasDangerousKeysDeep(item, depth + 1));
  }
  const obj = node as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (DANGEROUS_KEYS.has(key)) {
      return true;
    }
    if (hasDangerousKeysDeep(obj[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

function buildAliasMap(registry: A2uiRegistry): Map<string, A2uiComponentDefinition> {
  const aliases = new Map<string, A2uiComponentDefinition>();
  for (const def of registry.values()) {
    if (def.alias !== undefined) {
      aliases.set(def.alias, def);
    }
  }
  return aliases;
}

function resolveCompactComponent(
  rawType: string,
  registry: A2uiRegistry,
  aliasMap: Map<string, A2uiComponentDefinition>
): A2uiComponentDefinition | null {
  if (rawType.length === 0) {
    return null;
  }
  const first = rawType.charCodeAt(0);
  if (first >= 97 && first <= 122) {
    return aliasMap.get(rawType) ?? null;
  }
  const byName = registry.get(rawType);
  if (!byName || byName.alias !== undefined) {
    return null;
  }
  return byName;
}

function expandEnumValue(
  def: A2uiComponentDefinition,
  propName: string,
  val: unknown
): { ok: true; value: unknown } | { ok: false; reason: string } {
  if (typeof val !== 'string' || !def.enumAliases) {
    return { ok: true, value: val };
  }
  const propEnumObj = Object.hasOwn(def.enumAliases, propName)
    ? def.enumAliases[propName]
    : undefined;
  if (!propEnumObj) {
    return { ok: true, value: val };
  }
  const enumMap = new Map<string, string>(Object.entries(propEnumObj));
  const expanded = enumMap.get(val);
  if (expanded !== undefined) {
    return { ok: true, value: expanded };
  }
  for (const fullVal of enumMap.values()) {
    if (fullVal === val) {
      return { ok: false, reason: 'mixed_enum_dialect' };
    }
  }
  return { ok: true, value: val };
}

function expandCompactNodeRecursive(
  raw: unknown,
  depth: number,
  state: { nodeCount: number },
  registry: A2uiRegistry,
  aliasMap: Map<string, A2uiComponentDefinition>
): { ok: true; node: Record<string, unknown> } | { ok: false; reason: string } {
  if (depth > MAX_A2UI_DEPTH) {
    return { ok: false, reason: 'depth_exceeded' };
  }
  state.nodeCount++;
  if (state.nodeCount > MAX_A2UI_NODES) {
    return { ok: false, reason: 'node_count_exceeded' };
  }
  if (!isPlainObject(raw)) {
    return { ok: false, reason: 'node_not_object' };
  }

  for (const structuralFull of ['type', 'children', 'v', 'r', 'version', 'root', 'st', 'state']) {
    if (Object.hasOwn(raw, structuralFull)) {
      return { ok: false, reason: 'mixed_structural_key' };
    }
  }

  const rawType = raw.t;
  if (typeof rawType !== 'string' || rawType.trim().length === 0) {
    return { ok: false, reason: 'missing_t' };
  }

  const def = resolveCompactComponent(rawType, registry, aliasMap);
  if (!def) {
    return { ok: false, reason: 'unknown_or_unaliased_component' };
  }

  const out: Record<string, unknown> = {};
  defineProp(out, 'type', def.type);

  if (Object.hasOwn(raw, 'id')) {
    defineProp(out, 'id', raw.id);
  }

  const propAliasMap = new Map<string, string>();
  const aliasedFullProps = new Set<string>();
  if (def.propAliases) {
    for (const [aliasKey, fullName] of Object.entries(def.propAliases)) {
      propAliasMap.set(aliasKey, fullName);
      aliasedFullProps.add(fullName);
    }
  }

  for (const key of Object.keys(raw)) {
    if (key === 't' || key === 'id' || key === 'c') {
      continue;
    }
    if (A2UI_RESERVED_KEYS.has(key)) {
      return { ok: false, reason: 'forbidden_key' };
    }

    let fullPropName: string;
    const mapped = propAliasMap.get(key);
    if (mapped !== undefined) {
      fullPropName = mapped;
    } else if (aliasedFullProps.has(key)) {
      return { ok: false, reason: 'mixed_prop_dialect' };
    } else {
      fullPropName = key;
    }

    if (Object.hasOwn(out, fullPropName)) {
      return { ok: false, reason: 'duplicate_prop' };
    }

    if (typeof raw[key] === 'object' && raw[key] !== null && hasDangerousKeysDeep(raw[key], 1)) {
      return { ok: false, reason: 'forbidden_key' };
    }

    const enumResult = expandEnumValue(def, fullPropName, raw[key]);
    if (!enumResult.ok) {
      return enumResult;
    }
    defineProp(out, fullPropName, enumResult.value);
  }

  if (Object.hasOwn(raw, 'c')) {
    if (!Array.isArray(raw.c)) {
      return { ok: false, reason: 'invalid_children' };
    }
    const children: Record<string, unknown>[] = [];
    for (const child of raw.c) {
      const expandedChild = expandCompactNodeRecursive(child, depth + 1, state, registry, aliasMap);
      if (!expandedChild.ok) {
        return expandedChild;
      }
      children.push(expandedChild.node);
    }
    defineProp(out, 'children', children);
  } else if (def.hasChildren) {
    defineProp(out, 'children', []);
  }

  return { ok: true, node: out };
}

export function expandCompactNode(
  rawNode: unknown,
  registry: A2uiRegistry = defaultA2uiRegistry
): { ok: true; node: Record<string, unknown> } | { ok: false; reason: string } {
  if (!isPlainObject(rawNode)) {
    return { ok: false, reason: 'node_not_object' };
  }
  if (hasDangerousKeysDeep(rawNode, 1)) {
    return { ok: false, reason: 'forbidden_key' };
  }
  if (Object.hasOwn(rawNode, 't')) {
    const aliasMap = buildAliasMap(registry);
    return expandCompactNodeRecursive(rawNode, 1, { nodeCount: 0 }, registry, aliasMap);
  }
  if (Object.hasOwn(rawNode, 'type')) {
    return { ok: true, node: rawNode };
  }
  return { ok: false, reason: 'missing_t' };
}

export function expandCompactProps(
  def: A2uiComponentDefinition,
  rawProps: unknown
): { ok: true; props: Record<string, unknown> } | { ok: false; reason: string } {
  if (!isPlainObject(rawProps)) {
    return { ok: false, reason: 'props_not_object' };
  }
  if (hasDangerousKeysDeep(rawProps, 1)) {
    return { ok: false, reason: 'forbidden_key' };
  }
  const propAliasMap = new Map<string, string>();
  const aliasedFullProps = new Set<string>();
  if (def.propAliases) {
    for (const [aliasKey, fullName] of Object.entries(def.propAliases)) {
      propAliasMap.set(aliasKey, fullName);
      aliasedFullProps.add(fullName);
    }
  }

  const out: Record<string, unknown> = {};
  for (const key of Object.keys(rawProps)) {
    if (
      key === 't' ||
      key === 'type' ||
      key === 'id' ||
      key === 'c' ||
      key === 'children' ||
      A2UI_RESERVED_KEYS.has(key)
    ) {
      return { ok: false, reason: 'forbidden_key' };
    }
    let fullPropName: string;
    const mapped = propAliasMap.get(key);
    if (mapped !== undefined) {
      fullPropName = mapped;
    } else if (aliasedFullProps.has(key)) {
      return { ok: false, reason: 'mixed_prop_dialect' };
    } else {
      fullPropName = key;
    }
    if (Object.hasOwn(out, fullPropName)) {
      return { ok: false, reason: 'duplicate_prop' };
    }
    const enumResult = expandEnumValue(def, fullPropName, rawProps[key]);
    if (!enumResult.ok) {
      return enumResult;
    }
    defineProp(out, fullPropName, enumResult.value);
  }
  return { ok: true, props: out };
}

export function expandA2uiDocument(
  raw: unknown,
  registry: A2uiRegistry = defaultA2uiRegistry
): ExpandResult {
  if (!isPlainObject(raw)) {
    return { ok: false, reason: 'not_object' };
  }

  const hasV = Object.hasOwn(raw, 'v');
  const hasVersion = Object.hasOwn(raw, 'version');
  if (hasV && hasVersion) {
    return { ok: false, reason: 'mixed_dialect' };
  }

  if (hasV) {
    if (Object.hasOwn(raw, 'root') || Object.hasOwn(raw, 'state')) {
      return { ok: false, reason: 'mixed_envelope' };
    }
    if (raw.v !== COMPACT_PROTOCOL_VERSION) {
      return { ok: false, reason: 'unsupported_compact_version' };
    }
    if (!isPlainObject(raw.r)) {
      return { ok: false, reason: 'missing_compact_root' };
    }
    if (Object.hasOwn(raw, 'st') && hasDangerousKeysDeep(raw.st, 1)) {
      return { ok: false, reason: 'forbidden_key' };
    }
    const aliasMap = buildAliasMap(registry);
    const expandedRoot = expandCompactNodeRecursive(raw.r, 1, { nodeCount: 0 }, registry, aliasMap);
    if (!expandedRoot.ok) {
      return expandedRoot;
    }
    const doc: Record<string, unknown> = { version: '0.1', root: expandedRoot.node };
    if (Object.hasOwn(raw, 'st')) {
      defineProp(doc, 'state', raw.st);
    }
    return {
      ok: true,
      format: 'compact-v1',
      doc,
    };
  }

  if (Object.hasOwn(raw, 'r') || Object.hasOwn(raw, 'st')) {
    return { ok: false, reason: 'mixed_envelope' };
  }
  if (!hasVersion && !Object.hasOwn(raw, 'root')) {
    return { ok: false, reason: 'missing_dialect' };
  }
  if (hasDangerousKeysDeep(raw, 1)) {
    return { ok: false, reason: 'forbidden_key' };
  }
  return {
    ok: true,
    format: 'legacy-full',
    doc: raw,
  };
}
