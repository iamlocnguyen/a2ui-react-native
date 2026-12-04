import { A2uiRenderer } from './A2uiRenderer';
import { A2uiDocument, A2uiValues } from './types';

interface A2uiSurfaceProps {
  messageId: string;
  document: A2uiDocument;
  serverState?: A2uiValues;
  serverRevision?: number;
  disabled: boolean;
  submittedButtonIds?: ReadonlySet<string>;
  onStateChange?: (messageId: string, values: A2uiValues) => void;
  onSubmitAction: (
    messageId: string,
    buttonId: string,
    values: A2uiValues,
    idempotencyKey: string
  ) => Promise<boolean>;
}

export function A2uiSurface({
  messageId,
  document,
  serverState,
  serverRevision,
  disabled,
  submittedButtonIds,
  onStateChange,
  onSubmitAction,
}: A2uiSurfaceProps) {
  return (
    <A2uiRenderer
      surfaceId={messageId}
      document={document}
      serverState={serverState}
      serverRevision={serverRevision}
      disabled={disabled}
      submittedButtonIds={submittedButtonIds}
      onStateChange={onStateChange ? (vals) => onStateChange(messageId, vals) : undefined}
      onAction={(evt) =>
        onSubmitAction(evt.surfaceId, evt.buttonId, evt.values, evt.idempotencyKey)
      }
    />
  );
}
