import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useA2uiRegistry } from './A2uiProvider';
import {
  A2UI_RESERVED_KEYS,
  A2uiDocument,
  A2uiNode,
  A2uiRegistry,
  A2uiRenderContext,
  A2uiValue,
  A2uiValues,
} from './types';
import { MAX_A2UI_DEPTH } from './validate';

export interface A2uiActionEvent {
  surfaceId: string;
  buttonId: string;
  action: string;
  values: A2uiValues;
  idempotencyKey: string;
}

export interface A2uiRendererProps {
  surfaceId: string;
  document: A2uiDocument;
  initialValues?: A2uiValues;
  serverState?: A2uiValues;
  serverRevision?: number;
  disabled?: boolean;
  submittedButtonIds?: ReadonlySet<string>;
  registry?: A2uiRegistry;
  onStateChange?: (values: A2uiValues) => void;
  onAction: (event: A2uiActionEvent) => Promise<boolean> | boolean;
}

export interface SurfaceValuesState {
  inputs: A2uiValues;
  bound: A2uiValues;
  dirtyKeys: ReadonlySet<string>;
}

export type SurfaceValuesAction =
  | { type: 'SET'; id: string; value: A2uiValue }
  | { type: 'SYNC_SERVER'; serverState: A2uiValues; inputKeys: ReadonlySet<string>; defaults: A2uiValues }
  | { type: 'SYNC_DOC'; inputKeys: ReadonlySet<string>; defaults: A2uiValues };

const INPUT_COMPONENT_TYPES = new Set(['TextInput', 'Switch', 'Select']);

function isPrimitiveValue(val: unknown): val is A2uiValue {
  return (
    typeof val === 'string' ||
    typeof val === 'boolean' ||
    (typeof val === 'number' && Number.isFinite(val))
  );
}

export function sanitizeA2uiValues(raw: A2uiValues | undefined): A2uiValues {
  const out: A2uiValues = {};
  if (!raw || typeof raw !== 'object') {
    return out;
  }
  for (const [k, v] of Object.entries(raw)) {
    if (!A2UI_RESERVED_KEYS.has(k) && isPrimitiveValue(v)) {
      Object.defineProperty(out, k, {
        value: v,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return out;
}

export function collectInputMetadata(
  node: A2uiNode | undefined,
  defaults: A2uiValues,
  inputKeys: Set<string>
): void {
  if (!node) {
    return;
  }
  if (INPUT_COMPONENT_TYPES.has(node.type)) {
    const stateKey =
      typeof node.stateKey === 'string' && node.stateKey.length > 0 ? node.stateKey : node.id;
    if (stateKey && !A2UI_RESERVED_KEYS.has(stateKey)) {
      inputKeys.add(stateKey);
      if (isPrimitiveValue(node.value)) {
        Object.defineProperty(defaults, stateKey, {
          value: node.value,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectInputMetadata(child, defaults, inputKeys);
    }
  }
}

export function surfaceValuesReducer(
  state: SurfaceValuesState,
  action: SurfaceValuesAction
): SurfaceValuesState {
  if (action.type === 'SET') {
    if (A2UI_RESERVED_KEYS.has(action.id)) {
      return state;
    }
    const nextDirty = new Set(state.dirtyKeys);
    nextDirty.add(action.id);
    const nextInputs: A2uiValues = { ...state.inputs };
    Object.defineProperty(nextInputs, action.id, {
      value: action.value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    return {
      inputs: nextInputs,
      bound: state.bound,
      dirtyKeys: nextDirty,
    };
  }
  if (action.type === 'SYNC_SERVER') {
    const nextBound = sanitizeA2uiValues(action.serverState);
    const nextInputs: A2uiValues = {};
    const nextDirty = new Set<string>();
    for (const key of action.inputKeys) {
      const serverChanged =
        Object.hasOwn(nextBound, key) &&
        (!Object.hasOwn(state.bound, key) || state.bound[key] !== nextBound[key]);
      if (serverChanged) {
        nextInputs[key] = nextBound[key];
      } else if (state.dirtyKeys.has(key) && Object.hasOwn(state.inputs, key)) {
        nextInputs[key] = state.inputs[key];
        nextDirty.add(key);
      } else if (Object.hasOwn(nextBound, key)) {
        nextInputs[key] = nextBound[key];
      } else if (Object.hasOwn(action.defaults, key)) {
        nextInputs[key] = action.defaults[key];
      }
    }
    return { inputs: nextInputs, bound: nextBound, dirtyKeys: nextDirty };
  }
  if (action.type === 'SYNC_DOC') {
    const nextInputs: A2uiValues = {};
    const nextDirty = new Set<string>();
    for (const key of action.inputKeys) {
      if (state.dirtyKeys.has(key) && Object.hasOwn(state.inputs, key)) {
        nextInputs[key] = state.inputs[key];
        nextDirty.add(key);
      } else if (Object.hasOwn(state.inputs, key)) {
        nextInputs[key] = state.inputs[key];
      } else if (Object.hasOwn(state.bound, key)) {
        nextInputs[key] = state.bound[key];
      } else if (Object.hasOwn(action.defaults, key)) {
        nextInputs[key] = action.defaults[key];
      }
    }
    return { inputs: nextInputs, bound: state.bound, dirtyKeys: nextDirty };
  }
  return state;
}

interface NodeRenderParams {
  registry: A2uiRegistry;
  values: A2uiValues;
  setValue: (id: string, value: A2uiValue) => void;
  triggerAction: (buttonId: string, action: string, once: boolean) => void;
  isLocked: boolean;
  submittingButtonId: string | null;
  submittedButtonIds: ReadonlySet<string>;
}

function renderA2uiNode(
  node: A2uiNode,
  depth: number,
  key: string,
  params: NodeRenderParams
): React.ReactNode {
  if (depth > MAX_A2UI_DEPTH) {
    return null;
  }
  const def = params.registry.get(node.type);
  if (!def) {
    return null;
  }
  const ctx: A2uiRenderContext = {
    values: params.values,
    setValue: params.setValue,
    triggerAction: params.triggerAction,
    renderChildren: (children, nextDepth, keyPrefix) =>
      children?.map((child, idx) =>
        renderA2uiNode(child, nextDepth, `${keyPrefix}-${idx}`, params)
      ) ?? null,
    isLocked: params.isLocked,
    submittingButtonId: params.submittingButtonId,
    submittedButtonIds: params.submittedButtonIds,
    depth,
  };
  return def.render(node, ctx, key);
}

function useA2uiActionDispatcher(
  surfaceId: string,
  disabled: boolean,
  submittedButtonIds: ReadonlySet<string>,
  values: A2uiValues,
  onAction: (event: A2uiActionEvent) => Promise<boolean> | boolean
) {
  const [submittingButtonId, setSubmittingButtonId] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  const triggerAction = useCallback(
    (buttonId: string, action: string, once: boolean) => {
      if (disabled || submittingRef.current) {
        return;
      }
      if (once && submittedButtonIds.has(buttonId)) {
        return;
      }

      submittingRef.current = true;
      setSubmittingButtonId(buttonId);
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = Crypto.randomUUID();
      }

      void Promise.resolve(
        onAction({
          surfaceId,
          buttonId,
          action,
          values,
          idempotencyKey: idempotencyKeyRef.current,
        })
      )
        .then((ok) => {
          if (ok) {
            idempotencyKeyRef.current = null;
          }
        })
        .finally(() => {
          submittingRef.current = false;
          setSubmittingButtonId(null);
        });
    },
    [disabled, onAction, submittedButtonIds, surfaceId, values]
  );

  return { submittingButtonId, triggerAction };
}

export function A2uiRenderer({
  surfaceId,
  document,
  initialValues,
  serverState,
  serverRevision,
  disabled = false,
  submittedButtonIds = new Set<string>(),
  registry,
  onStateChange,
  onAction,
}: A2uiRendererProps) {
  const contextRegistry = useA2uiRegistry();
  const activeRegistry = registry ?? contextRegistry;

  const { defaults, inputKeys } = useMemo(() => {
    const nextDefaults: A2uiValues = {};
    const nextInputKeys = new Set<string>();
    collectInputMetadata(document.root, nextDefaults, nextInputKeys);
    return { defaults: nextDefaults, inputKeys: nextInputKeys };
  }, [document]);

  const [state, dispatch] = useReducer(surfaceValuesReducer, undefined, () => {
    const sanitizedDocState = sanitizeA2uiValues(document.state);
    const sanitizedServerState = sanitizeA2uiValues(serverState);
    const sanitizedInitial = sanitizeA2uiValues(initialValues);
    const bound: A2uiValues = { ...sanitizedDocState, ...sanitizedServerState };
    const combinedInputs = { ...defaults, ...bound, ...sanitizedInitial };
    const inputs: A2uiValues = {};
    for (const key of inputKeys) {
      if (Object.hasOwn(combinedInputs, key)) {
        inputs[key] = combinedInputs[key];
      }
    }
    return {
      inputs,
      bound,
      dirtyKeys: new Set<string>(),
    };
  });

  const lastServerRevisionRef = useRef<number | undefined>(serverRevision);
  useEffect(() => {
    if (serverState && serverRevision !== undefined && serverRevision !== lastServerRevisionRef.current) {
      lastServerRevisionRef.current = serverRevision;
      dispatch({ type: 'SYNC_SERVER', serverState, inputKeys, defaults });
    } else {
      dispatch({ type: 'SYNC_DOC', inputKeys, defaults });
    }
  }, [defaults, inputKeys, serverRevision, serverState]);

  const mergedValues = useMemo<A2uiValues>(
    () => ({ ...state.bound, ...state.inputs }),
    [state.bound, state.inputs]
  );

  useEffect(() => {
    onStateChange?.(mergedValues);
  }, [mergedValues, onStateChange]);

  const { submittingButtonId, triggerAction } = useA2uiActionDispatcher(
    surfaceId,
    disabled,
    submittedButtonIds,
    state.inputs,
    onAction
  );

  const setValue = useCallback((id: string, value: A2uiValue) => {
    dispatch({ type: 'SET', id, value });
  }, []);

  return (
    <View testID={`a2ui-surface-${surfaceId}`} style={styles.surface}>
      {renderA2uiNode(document.root, 1, 'root', {
        registry: activeRegistry,
        values: mergedValues,
        setValue,
        triggerAction,
        isLocked: disabled,
        submittingButtonId,
        submittedButtonIds,
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  surface: {
    marginTop: 4,
  },
});
