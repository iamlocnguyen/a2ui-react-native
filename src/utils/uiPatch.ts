import {
  ReactTree,
  ReactUiAction,
  ReactUiNode,
  ReactUiNodeType,
  ReactUiPatchOp,
} from '../services/chatApi';

const CONTAINER_TYPES = new Set<ReactUiNodeType>(['column', 'row', 'card', 'list']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasNodeId(node: ReactUiNode, targetId: string): boolean {
  if (node.id === targetId) return true;
  for (const child of node.children) {
    if (hasNodeId(child, targetId)) return true;
  }
  return false;
}

function containsNodeId(node: ReactUiNode, targetId: string): boolean {
  return hasNodeId(node, targetId);
}

function insertChildNode(
  current: ReactUiNode,
  parentId: string,
  newNode: ReactUiNode,
  index?: number | null
): { next: ReactUiNode; inserted: boolean } {
  if (current.id === parentId) {
    if (!CONTAINER_TYPES.has(current.type)) {
      return { next: current, inserted: false };
    }
    const children = [...current.children];
    if (index === undefined || index === null) {
      children.push(newNode);
    } else if (index < 0 || index > children.length) {
      return { next: current, inserted: false };
    } else {
      children.splice(index, 0, newNode);
    }
    return { next: { ...current, children }, inserted: true };
  }

  if (current.children.length === 0) {
    return { next: current, inserted: false };
  }

  let changed = false;
  const nextChildren = current.children.map((child) => {
    if (changed) return child;
    const res = insertChildNode(child, parentId, newNode, index);
    if (res.inserted) {
      changed = true;
      return res.next;
    }
    return child;
  });

  return changed ? { next: { ...current, children: nextChildren }, inserted: true } : { next: current, inserted: false };
}

function updateNodeInTree(
  current: ReactUiNode,
  targetId: string,
  props?: Record<string, unknown> | null,
  bind?: string | null,
  clearBind?: boolean,
  action?: ReactUiAction | null,
  clearAction?: boolean
): { next: ReactUiNode; updated: boolean } {
  if (current.id === targetId) {
    const nextNode: ReactUiNode = {
      ...current,
      props: props ?? current.props,
    };
    if (clearBind) {
      delete nextNode.bind;
    } else if (typeof bind === 'string') {
      nextNode.bind = bind;
    }
    if (clearAction) {
      delete nextNode.action;
    } else if (action) {
      nextNode.action = action;
    }
    return { next: nextNode, updated: true };
  }

  if (current.children.length === 0) {
    return { next: current, updated: false };
  }

  let changed = false;
  const nextChildren = current.children.map((child) => {
    if (changed) return child;
    const res = updateNodeInTree(child, targetId, props, bind, clearBind, action, clearAction);
    if (res.updated) {
      changed = true;
      return res.next;
    }
    return child;
  });

  return changed ? { next: { ...current, children: nextChildren }, updated: true } : { next: current, updated: false };
}

function detachNodeFromTree(
  current: ReactUiNode,
  targetId: string
): { next: ReactUiNode; detached: ReactUiNode | null } {
  if (current.children.length === 0) {
    return { next: current, detached: null };
  }

  const directIdx = current.children.findIndex((c) => c.id === targetId);
  if (directIdx >= 0) {
    const detached = current.children[directIdx];
    const nextChildren = [
      ...current.children.slice(0, directIdx),
      ...current.children.slice(directIdx + 1),
    ];
    return { next: { ...current, children: nextChildren }, detached };
  }

  let detachedNode: ReactUiNode | null = null;
  const nextChildren = current.children.map((child) => {
    if (detachedNode) return child;
    const res = detachNodeFromTree(child, targetId);
    if (res.detached) {
      detachedNode = res.detached;
      return res.next;
    }
    return child;
  });

  return detachedNode
    ? { next: { ...current, children: nextChildren }, detached: detachedNode }
    : { next: current, detached: null };
}

/**
 * Applies an ordered sequence of backend-sanitized {@link ReactUiPatchOp} operations immutably onto
 * the active {@link ReactTree}.
 *
 * Returns `null` if any target/parent node is missing, a duplicate ID is encountered, or an
 * insertion index is out of bounds so callers can safely fall back to `hydrateMessage`.
 *
 * @param tree - Current active React UI tree.
 * @param ops - Ordered list of sanitized patch operations from `patchComponents` or `uiPatch`.
 * @returns Updated {@link ReactTree}, or `null` if the local tree cannot be patched cleanly.
 */
export function applyReactUiPatch(
  tree: ReactTree,
  ops: ReactUiPatchOp[]
): ReactTree | null {
  let root: ReactUiNode = tree.root;

  for (const op of ops) {
    switch (op.op) {
      case 'add': {
        if (!op.parentId || !op.node || hasNodeId(root, op.node.id)) {
          return null;
        }
        const res = insertChildNode(root, op.parentId, op.node, op.index);
        if (!res.inserted) return null;
        root = res.next;
        break;
      }

      case 'upd': {
        if (!op.targetId) return null;
        const res = updateNodeInTree(
          root,
          op.targetId,
          op.props,
          op.bind,
          op.clearBind,
          op.action,
          op.clearAction
        );
        if (!res.updated) return null;
        root = res.next;
        break;
      }

      case 'del': {
        if (!op.targetId || op.targetId === root.id) {
          return null;
        }
        const res = detachNodeFromTree(root, op.targetId);
        if (!res.detached) return null;
        root = res.next;
        break;
      }

      case 'mov': {
        if (!op.targetId || !op.parentId || op.targetId === root.id || op.targetId === op.parentId) {
          return null;
        }
        const detachedRes = detachNodeFromTree(root, op.targetId);
        if (!detachedRes.detached || containsNodeId(detachedRes.detached, op.parentId)) {
          return null;
        }
        const insertedRes = insertChildNode(
          detachedRes.next,
          op.parentId,
          detachedRes.detached,
          op.index
        );
        if (!insertedRes.inserted) return null;
        root = insertedRes.next;
        break;
      }

      default:
        return null;
    }
  }

  return { ...tree, root };
}

function stripNulls(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const val = obj[key];
    if (val === null) continue;
    out[key] = isPlainObject(val) ? stripNulls(val) : val;
  }
  return out;
}

/**
 * Applies an RFC 7386 JSON Merge Patch immutably onto the active UI state object.
 *
 * Plain objects merge recursively, `null` values delete keys, arrays and primitives replace
 * existing values, and prototype-pollution keys (`__proto__`, `constructor`, `prototype`) are ignored.
 *
 * @param current - Current local state object.
 * @param patch - Merge patch object from `patchDataModel` or `statePatch`.
 * @returns New state object with the patch applied.
 */
export function applyStateMergePatch(
  current: Record<string, unknown>,
  patch: Record<string, unknown>
): Record<string, unknown> {
  if (!isPlainObject(patch)) {
    return current;
  }
  const next: Record<string, unknown> = { ...current };
  for (const key of Object.keys(patch)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    const patchVal = patch[key];
    if (patchVal === null) {
      delete next[key];
    } else if (isPlainObject(patchVal)) {
      const existing = next[key];
      next[key] = isPlainObject(existing)
        ? applyStateMergePatch(existing, patchVal)
        : stripNulls(patchVal);
    } else {
      next[key] = patchVal;
    }
  }
  return next;
}
