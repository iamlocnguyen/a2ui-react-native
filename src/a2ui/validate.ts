import { expandA2uiDocument, hasDangerousKeysDeep } from './compact';
import { defaultA2uiRegistry } from './registry';
import {
  A2UI_RESERVED_KEYS,
  A2uiDocument,
  A2uiNode,
  A2uiRegistry,
  A2uiValidationState,
  A2uiValue,
  A2uiValues,
  MAX_A2UI_DEPTH,
  MAX_A2UI_NODES,
  MAX_STATE_KEYS,
} from './types';

export { MAX_A2UI_DEPTH, MAX_A2UI_NODES };

const STATE_KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateStateValues(rawState: unknown): A2uiValues | undefined {
  if (rawState === undefined || rawState === null) {
    return undefined;
  }
  if (!isPlainObject(rawState) || hasDangerousKeysDeep(rawState, 1)) {
    throw new Error('Invalid state object');
  }
  const entries = Object.entries(rawState);
  if (entries.length > MAX_STATE_KEYS) {
    throw new Error('Too many state keys');
  }
  const out: A2uiValues = {};
  for (const [k, v] of entries) {
    if (!STATE_KEY_RE.test(k) || A2UI_RESERVED_KEYS.has(k)) {
      throw new Error(`Invalid state key: ${k}`);
    }
    if (typeof v === 'string') {
      if (v.length > 500 || v.includes('\u0000')) {
        throw new Error(`Invalid string state value for ${k}`);
      }
    } else if (typeof v === 'number') {
      if (!Number.isFinite(v)) {
        throw new Error(`Invalid number state value for ${k}`);
      }
    } else if (typeof v !== 'boolean') {
      throw new Error(`Unsupported state value type for ${k}`);
    }
    Object.defineProperty(out, k, {
      value: v as A2uiValue,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

function validateNode(
  raw: unknown,
  depth: number,
  state: A2uiValidationState,
  registry: A2uiRegistry
): A2uiNode {
  if (depth > MAX_A2UI_DEPTH) {
    throw new Error('Depth exceeded');
  }
  state.nodeCount++;
  if (state.nodeCount > MAX_A2UI_NODES) {
    throw new Error('Node count exceeded');
  }
  if (!isPlainObject(raw)) {
    throw new Error('Node must be object');
  }

  const type = raw.type;
  if (typeof type !== 'string') {
    throw new Error('Missing type');
  }

  const def = registry.get(type);
  if (!def) {
    throw new Error(`Unsupported type: ${type}`);
  }

  return def.validate(raw, depth, state, (child, nextDepth) =>
    validateNode(child, nextDepth, state, registry)
  );
}

export function validateA2uiDocument(
  raw: unknown,
  registry: A2uiRegistry = defaultA2uiRegistry
): A2uiDocument | null {
  try {
    const expanded = expandA2uiDocument(raw, registry);
    if (!expanded.ok) {
      return null;
    }
    const normalized = expanded.doc;
    if (!isPlainObject(normalized)) {
      return null;
    }
    if (normalized.version !== undefined && normalized.version !== null && normalized.version !== '0.1') {
      return null;
    }
    const validatedState = validateStateValues(normalized.state);
    const state: A2uiValidationState = { nodeCount: 0, usedIds: new Set() };
    const root = validateNode(normalized.root, 1, state, registry);
    return {
      version: '0.1',
      ...(validatedState && Object.keys(validatedState).length > 0 ? { state: validatedState } : {}),
      root,
    };
  } catch {
    return null;
  }
}
