const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

function splitSafePath(path: string): string[] | null {
  if (!path || path.includes('\u0000')) {
    return null;
  }
  const segments = path.split('.');
  for (const segment of segments) {
    if (segment.length === 0 || FORBIDDEN_SEGMENTS.has(segment)) {
      return null;
    }
  }
  return segments;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads a value from a nested JSON state object using a dot-separated binding path
 * (e.g. `"form.customerName"` or `"city"`).
 *
 * Returns `undefined` when the path is invalid, attempts prototype traversal, or any intermediate
 * segment is missing.
 *
 * @param state - Root state object.
 * @param path - Dot-separated binding path from `ReactUiNode.bind`.
 * @returns The bound value if present, otherwise `undefined`.
 */
export function getByPath(state: Record<string, unknown>, path: string): unknown {
  const segments = splitSafePath(path);
  if (!segments) {
    return undefined;
  }
  let current: unknown = state;
  for (const segment of segments) {
    if (!isPlainRecord(current) || !Object.prototype.hasOwnProperty.call(current, segment)) {
      return undefined;
    }
    current = current[segment];
  }
  return current;
}

/**
 * Immutably sets a value inside a nested JSON state object at a dot-separated binding path.
 *
 * Creates intermediate plain objects along the path when missing and silently ignores forbidden
 * prototype-pollution segments (`__proto__`, `constructor`, `prototype`).
 *
 * @param state - Current root state object (never mutated).
 * @param path - Dot-separated binding path to update.
 * @param value - New value to assign at the leaf segment.
 * @returns New root state object with the updated path.
 */
export function setByPath(
  state: Record<string, unknown>,
  path: string,
  value: unknown
): Record<string, unknown> {
  const segments = splitSafePath(path);
  if (!segments) {
    return state;
  }

  const rootCopy: Record<string, unknown> = { ...state };
  let cursor: Record<string, unknown> = rootCopy;

  for (let i = 0; i < segments.length - 1; i++) {
    const key = segments[i];
    const existing = cursor[key];
    const nextLevel: Record<string, unknown> = isPlainRecord(existing) ? { ...existing } : {};
    cursor[key] = nextLevel;
    cursor = nextLevel;
  }

  cursor[segments[segments.length - 1]] = value;
  return rootCopy;
}

/**
 * Merges locally modified (dirty) binding paths onto the latest server state during
 * `409 VERSION_CONFLICT` recovery.
 *
 * Uses a local-wins policy strictly for keys the user actively edited while preserving every
 * other key updated on the server (e.g. by `/edit-state`).
 *
 * @param serverState - Latest state object fetched from `GET /state`.
 * @param localState - Current local state containing unsaved user edits.
 * @param dirtyPaths - Set of dot-separated paths edited locally since the last successful save.
 * @returns Merged state object ready to retry `PUT /state`.
 */
export function mergeDirtyPaths(
  serverState: Record<string, unknown>,
  localState: Record<string, unknown>,
  dirtyPaths: ReadonlySet<string>
): Record<string, unknown> {
  let merged: Record<string, unknown> = { ...serverState };
  for (const path of dirtyPaths) {
    const localVal = getByPath(localState, path);
    if (localVal !== undefined) {
      merged = setByPath(merged, path, localVal);
    }
  }
  return merged;
}

/**
 * Compares two JSON-compatible state values for equality so in-flight saves only clear dirty keys
 * that have not been edited again while the network request was running.
 *
 * @param a - Value captured when the save started.
 * @param b - Latest local value when the save completed.
 * @returns `true` if both values are equivalent.
 */
export function isStateValueEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    return false;
  }
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}
