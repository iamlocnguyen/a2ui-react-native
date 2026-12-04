import { expandCompactNode, expandCompactProps, hasDangerousKeysDeep } from './compact';
import { defaultA2uiRegistry } from './registry';
import {
  A2UI_RESERVED_KEYS,
  A2uiDocument,
  A2uiNode,
  A2uiRegistry,
  A2uiStatePatch,
  A2uiValues,
  MAX_PATCH_OPS,
} from './types';
import { validateA2uiDocument, validateStateValues } from './validate';

export type ApplyPatchResult =
  | { ok: true; document: A2uiDocument }
  | { ok: false; reason: string };

const ROOT_ALIASES = new Set(['root', 'r', '$root']);

function findUniqueTarget(
  root: Record<string, unknown>,
  requestedId: string
): { status: 'found'; node: Record<string, unknown>; isRoot: boolean } | { status: 'missing' | 'duplicate' } {
  const matches = findUniqueNode(root, requestedId);
  if (matches.length > 1) {
    return { status: 'duplicate' };
  }
  if (matches.length === 1) {
    return { status: 'found', node: matches[0], isRoot: matches[0] === root };
  }
  if (ROOT_ALIASES.has(requestedId) && (root.id === undefined || root.id === null)) {
    return { status: 'found', node: root, isRoot: true };
  }
  return { status: 'missing' };
}

function cloneNode(node: A2uiNode): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === 'children' && Array.isArray(v)) {
      copy.children = v.map((child) => cloneNode(child as A2uiNode));
    } else if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      copy[k] = { ...(v as Record<string, unknown>) };
    } else if (Array.isArray(v)) {
      copy[k] = [...v];
    } else {
      copy[k] = v;
    }
  }
  return copy;
}

function findUniqueNode(
  node: Record<string, unknown>,
  targetId: string,
  matches: Record<string, unknown>[] = []
): Record<string, unknown>[] {
  if (node.id === targetId) {
    matches.push(node);
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      if (child && typeof child === 'object') {
        findUniqueNode(child as Record<string, unknown>, targetId, matches);
      }
    }
  }
  return matches;
}

function replaceChildById(
  node: Record<string, unknown>,
  targetId: string,
  replacement: Record<string, unknown>
): boolean {
  if (!Array.isArray(node.children)) {
    return false;
  }
  const children = node.children as Record<string, unknown>[];
  for (let i = 0; i < children.length; i++) {
    if (children[i]?.id === targetId) {
      children[i] = replacement;
      return true;
    }
    if (replaceChildById(children[i], targetId, replacement)) {
      return true;
    }
  }
  return false;
}

function removeChildById(node: Record<string, unknown>, targetId: string): boolean {
  if (!Array.isArray(node.children)) {
    return false;
  }
  const children = node.children as Record<string, unknown>[];
  for (let i = 0; i < children.length; i++) {
    if (children[i]?.id === targetId) {
      children.splice(i, 1);
      return true;
    }
    if (removeChildById(children[i], targetId)) {
      return true;
    }
  }
  return false;
}

export function applyStatePatch(
  currentState: A2uiValues,
  patch: A2uiStatePatch | null | undefined
): { ok: true; state: A2uiValues } | { ok: false; reason: string } {
  if (!patch) {
    return { ok: true, state: currentState };
  }
  if (typeof patch !== 'object' || Array.isArray(patch) || hasDangerousKeysDeep(patch, 1)) {
    return { ok: false, reason: 'invalid_state_patch' };
  }

  const next: A2uiValues = { ...currentState };
  if (patch.set !== undefined && patch.set !== null) {
    try {
      const validatedSet = validateStateValues(patch.set);
      if (validatedSet) {
        for (const [k, v] of Object.entries(validatedSet)) {
          if (A2UI_RESERVED_KEYS.has(k)) {
            return { ok: false, reason: 'forbidden_key' };
          }
          next[k] = v;
        }
      }
    } catch {
      return { ok: false, reason: 'invalid_state_set' };
    }
  }

  if (patch.unset !== undefined && patch.unset !== null) {
    if (!Array.isArray(patch.unset)) {
      return { ok: false, reason: 'invalid_state_unset' };
    }
    for (const k of patch.unset) {
      if (typeof k !== 'string' || A2UI_RESERVED_KEYS.has(k)) {
        return { ok: false, reason: 'forbidden_key' };
      }
      delete next[k];
    }
  }

  try {
    const finalValidated = validateStateValues(next);
    return { ok: true, state: finalValidated ?? {} };
  } catch {
    return { ok: false, reason: 'state_bounds_exceeded' };
  }
}

export function applyUiPatches(
  document: A2uiDocument,
  rawPatches: unknown,
  registry: A2uiRegistry = defaultA2uiRegistry
): ApplyPatchResult {
  if (!Array.isArray(rawPatches)) {
    return { ok: false, reason: 'ui_patch_not_array' };
  }
  if (rawPatches.length > MAX_PATCH_OPS) {
    return { ok: false, reason: 'too_many_patch_ops' };
  }
  if (hasDangerousKeysDeep(rawPatches, 1)) {
    return { ok: false, reason: 'forbidden_key' };
  }

  let rootClone = cloneNode(document.root);

  for (const rawOp of rawPatches) {
    if (!rawOp || typeof rawOp !== 'object' || Array.isArray(rawOp)) {
      return { ok: false, reason: 'invalid_patch_op' };
    }
    const opObj = rawOp as Record<string, unknown>;
    const op = opObj.op;

    if (op === 'updateProps') {
      const targetId = opObj.id;
      if (typeof targetId !== 'string' || targetId.trim().length === 0) {
        return { ok: false, reason: 'missing_target_id' };
      }
      const resolved = findUniqueTarget(rootClone, targetId);
      if (resolved.status !== 'found') {
        return { ok: false, reason: resolved.status === 'duplicate' ? 'duplicate_target_id' : 'target_not_found' };
      }
      const target = resolved.node;
      const def = typeof target.type === 'string' ? registry.get(target.type) : undefined;
      if (!def) {
        return { ok: false, reason: 'unknown_target_type' };
      }
      const expandedProps = expandCompactProps(def, opObj.props);
      if (!expandedProps.ok) {
        return expandedProps;
      }
      for (const [k, v] of Object.entries(expandedProps.props)) {
        target[k] = v;
      }
    } else if (op === 'replaceNode') {
      const targetId = opObj.id;
      if (typeof targetId !== 'string' || targetId.trim().length === 0) {
        return { ok: false, reason: 'missing_target_id' };
      }
      const expandedNode = expandCompactNode(opObj.node, registry);
      if (!expandedNode.ok) {
        return expandedNode;
      }
      if (rootClone.id === targetId || (ROOT_ALIASES.has(targetId) && rootClone.id === undefined)) {
        rootClone = expandedNode.node;
      } else if (!replaceChildById(rootClone, targetId, expandedNode.node)) {
        return { ok: false, reason: 'target_not_found' };
      }
    } else if (op === 'insertChild') {
      const parentId = opObj.parentId;
      if (typeof parentId !== 'string' || parentId.trim().length === 0) {
        return { ok: false, reason: 'missing_parent_id' };
      }
      const resolved = findUniqueTarget(rootClone, parentId);
      if (resolved.status !== 'found') {
        return { ok: false, reason: resolved.status === 'duplicate' ? 'duplicate_target_id' : 'target_not_found' };
      }
      const parent = resolved.node;
      const def = typeof parent.type === 'string' ? registry.get(parent.type) : undefined;
      if (!def || !def.hasChildren) {
        return { ok: false, reason: 'parent_not_container' };
      }
      const children = Array.isArray(parent.children) ? (parent.children as Record<string, unknown>[]) : [];
      parent.children = children;

      const rawIdx = opObj.index;
      const index = rawIdx === undefined || rawIdx === null ? children.length : rawIdx;
      if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index > children.length) {
        return { ok: false, reason: 'invalid_insert_index' };
      }
      const expandedNode = expandCompactNode(opObj.node, registry);
      if (!expandedNode.ok) {
        return expandedNode;
      }
      children.splice(index, 0, expandedNode.node);
    } else if (op === 'removeNode') {
      const targetId = opObj.id;
      if (typeof targetId !== 'string' || targetId.trim().length === 0) {
        return { ok: false, reason: 'missing_target_id' };
      }
      if (rootClone.id === targetId || (ROOT_ALIASES.has(targetId) && rootClone.id === undefined)) {
        return { ok: false, reason: 'cannot_remove_root' };
      }
      if (!removeChildById(rootClone, targetId)) {
        return { ok: false, reason: 'target_not_found' };
      }
    } else {
      return { ok: false, reason: 'unsupported_op' };
    }
  }

  const revalidated = validateA2uiDocument(
    {
      version: '0.1',
      ...(document.state ? { state: document.state } : {}),
      root: rootClone,
    },
    registry
  );
  if (!revalidated) {
    return { ok: false, reason: 'post_patch_validation_failed' };
  }
  return { ok: true, document: revalidated };
}
