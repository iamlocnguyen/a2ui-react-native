import { MAX_A2UI_DEPTH, MAX_A2UI_NODES, validateA2uiDocument } from '../a2ui/validate';

const VALID_DOC = {
  version: '0.1',
  root: {
    type: 'Card',
    children: [
      { type: 'Text', variant: 'title', text: 'Đăng nhập' },
      { type: 'Divider' },
      {
        type: 'Column',
        gap: 'sm',
        children: [
          { type: 'TextInput', id: 'email', label: 'Email', placeholder: 'you@example.com', maxLength: 100 },
          { type: 'TextInput', id: 'note', label: 'Ghi chú', multiline: true, maxLength: 250 },
        ],
      },
      {
        type: 'Row',
        gap: 'md',
        children: [{ type: 'Button', id: 'submit_btn', label: 'Gửi', action: 'submit_login' }],
      },
    ],
  },
};

describe('validateA2uiDocument', () => {
  it('accepts a valid 7-primitive A2UI tree', () => {
    const doc = validateA2uiDocument(VALID_DOC);
    expect(doc).not.toBeNull();
    expect(doc?.version).toBe('0.1');
    expect(doc?.root.type).toBe('Card');
  });

  it('rejects unsupported primitive types such as Image or Link', () => {
    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Image', src: 'https://evil.example/a.png' },
      })
    ).toBeNull();

    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Link', href: 'javascript:alert(1)', text: 'Click' },
      })
    ).toBeNull();
  });

  it('rejects duplicate ids and invalid id formats', () => {
    expect(
      validateA2uiDocument({
        version: '0.1',
        root: {
          type: 'Column',
          children: [
            { type: 'TextInput', id: 'dup_id' },
            { type: 'Button', id: 'dup_id', label: 'OK', action: 'ok' },
          ],
        },
      })
    ).toBeNull();

    expect(
      validateA2uiDocument({
        version: '0.1',
        root: {
          type: 'Button',
          id: 'Invalid-ID',
          label: 'OK',
          action: 'ok',
        },
      })
    ).toBeNull();
  });

  it('rejects trees deeper than MAX_A2UI_DEPTH', () => {
    let node: Record<string, unknown> = { type: 'Text', text: 'Leaf' };
    for (let i = 0; i < MAX_A2UI_DEPTH; i++) {
      node = { type: 'Column', children: [node] };
    }
    expect(validateA2uiDocument({ version: '0.1', root: node })).toBeNull();
  });

  it('rejects trees with more than MAX_A2UI_NODES nodes', () => {
    const children = [];
    for (let i = 0; i < MAX_A2UI_NODES; i++) {
      children.push({ type: 'Text', text: `Item ${i}` });
    }
    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Column', children: children.slice(0, 20), ...{} },
      })
    ).not.toBeNull();

    const fourColumns = [0, 1, 2, 3].map(() => ({
      type: 'Column',
      children: Array.from({ length: 15 }, (_, idx) => ({ type: 'Text', text: `T${idx}` })),
    }));
    // 1 root + 4 columns + 60 texts = 65 > 60
    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Column', children: fourColumns },
      })
    ).toBeNull();
  });

  it('rejects null bytes, blank button labels, invalid maxLength, and empty Card', () => {
    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Text', text: 'bad\u0000text' },
      })
    ).toBeNull();

    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Button', id: 'b1', label: '   ', action: 'go' },
      })
    ).toBeNull();

    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'TextInput', id: 'i1', maxLength: 501 },
      })
    ).toBeNull();

    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Card', children: [] },
      })
    ).toBeNull();
  });
});
