import { expandA2uiDocument } from '../a2ui/compact';
import { createA2uiRegistry, defaultA2uiRegistry } from '../a2ui/registry';
import { A2uiComponentDefinition, MAX_A2UI_DEPTH, MAX_A2UI_NODES } from '../a2ui/types';
import { validateA2uiDocument } from '../a2ui/validate';

describe('A2UI compact protocol expansion & contract', () => {
  it('expands compact v:1 across all 11 core components and preserves literal values', () => {
    const compact = {
      v: 1,
      r: {
        t: 'card',
        c: [
          { t: 'txt', vr: 't', x: 'col' },
          { t: 'txt', x: 'txt' },
          { t: 'hr' },
          {
            t: 'col',
            c: [
              { t: 'inp', id: 'col', l: 'lbl', ph: 'btn', ml: true, mx: 120, val: 'txt' },
              { t: 'sw', id: 'sw_id', l: 'Notify', val: true },
              { t: 'sel', id: 'sel_id', l: 'Tier', opt: ['b', 't', 'col'], val: 'b' },
            ],
          },
          {
            t: 'row',
            g: 'lg',
            c: [
              { t: 'tag', l: 'btn', tn: 's' },
              { t: 'spc', sz: 'lg' },
              { t: 'btn', id: 'btn', l: 'Go', act: 'btn', onc: true },
            ],
          },
          { t: 'col' },
        ],
      },
    };

    const expanded = expandA2uiDocument(compact);
    expect(expanded.ok).toBe(true);
    if (expanded.ok) {
      expect(expanded.format).toBe('compact-v1');
    }

    const doc = validateA2uiDocument(compact);
    expect(doc).not.toBeNull();
    expect(doc?.version).toBe('0.1');
    expect(doc?.root.type).toBe('Card');

    const children = doc!.root.children!;
    expect(children[0]).toMatchObject({ type: 'Text', variant: 'title', text: 'col' });
    expect(children[1]).toMatchObject({ type: 'Text', variant: 'body', text: 'txt' });
    expect(children[2]).toMatchObject({ type: 'Divider' });
    expect(children[3].children![0]).toMatchObject({
      type: 'TextInput',
      id: 'col',
      label: 'lbl',
      placeholder: 'btn',
      multiline: true,
      maxLength: 120,
      value: 'txt',
    });
    expect(children[3].children![2]).toMatchObject({
      type: 'Select',
      id: 'sel_id',
      options: ['b', 't', 'col'],
      value: 'b',
    });
    expect(children[4].children![0]).toMatchObject({ type: 'Badge', label: 'btn', tone: 'success' });
    expect(children[4].children![1]).toMatchObject({ type: 'Spacer', size: 'lg' });
    expect(children[4].children![2]).toMatchObject({
      type: 'Button',
      id: 'btn',
      label: 'Go',
      action: 'btn',
      once: true,
    });
    expect(children[5]).toMatchObject({ type: 'Column', children: [] });

    // Idempotent when validated again
    expect(validateA2uiDocument(doc)).toEqual(doc);
  });

  it('matches the backend A2uiCatalog alias contract 1-to-1 for all 11 core components', () => {
    const expectedContract: Record<
      string,
      { alias: string; propAliases?: Record<string, string>; enumAliases?: Record<string, Record<string, string>> }
    > = {
      Column: { alias: 'col', propAliases: { g: 'gap' } },
      Row: { alias: 'row', propAliases: { g: 'gap' } },
      Card: { alias: 'card' },
      Text: {
        alias: 'txt',
        propAliases: { x: 'text', vr: 'variant', b: 'bind', m: 'map' },
        enumAliases: { variant: { b: 'body', t: 'title', c: 'caption' } },
      },
      TextInput: {
        alias: 'inp',
        propAliases: { l: 'label', ph: 'placeholder', ml: 'multiline', mx: 'maxLength', val: 'value', k: 'stateKey' },
      },
      Button: { alias: 'btn', propAliases: { l: 'label', act: 'action', onc: 'once', dis: 'disabled' } },
      Divider: { alias: 'hr' },
      Switch: { alias: 'sw', propAliases: { l: 'label', val: 'value', k: 'stateKey' } },
      Select: { alias: 'sel', propAliases: { l: 'label', opt: 'options', val: 'value', k: 'stateKey' } },
      Badge: {
        alias: 'tag',
        propAliases: { l: 'label', tn: 'tone', b: 'bind', m: 'map' },
        enumAliases: { tone: { d: 'default', s: 'success', w: 'warning', e: 'danger' } },
      },
      Spacer: { alias: 'spc', propAliases: { sz: 'size' } },
    };

    expect(defaultA2uiRegistry.size).toBe(11);
    for (const [name, spec] of Object.entries(expectedContract)) {
      const def = defaultA2uiRegistry.get(name);
      expect(def?.alias).toBe(spec.alias);
      expect(def?.propAliases).toEqual(spec.propAliases);
      expect(def?.enumAliases).toEqual(spec.enumAliases);
    }
  });

  it('supports custom registries with and without aliases and enforces depth/node bounds', () => {
    const unaliasedRating: A2uiComponentDefinition = {
      type: 'Rating',
      validate: (raw) => {
        if (typeof raw.stars !== 'number' || raw.stars < 1 || raw.stars > 5) {
          throw new Error('Invalid stars');
        }
        return { type: 'Rating', stars: raw.stars };
      },
      render: () => null,
    };
    const aliasedProgress: A2uiComponentDefinition = {
      type: 'Progress',
      alias: 'prog',
      propAliases: { pct: 'percent' },
      validate: (raw) => ({ type: 'Progress', percent: Number(raw.percent ?? 0) }),
      render: () => null,
    };
    const customReg = createA2uiRegistry([unaliasedRating, aliasedProgress]);

    const doc = validateA2uiDocument(
      { v: 1, r: { t: 'col', c: [{ t: 'Rating', stars: 5 }, { t: 'prog', pct: 80 }] } },
      customReg
    );
    expect(doc?.root.children).toHaveLength(2);
    expect(doc?.root.children![0]).toMatchObject({ type: 'Rating', stars: 5 });
    expect(doc?.root.children![1]).toMatchObject({ type: 'Progress', percent: 80 });

    // Depth 6 passes, depth 7 fails during expansion
    let depth6: Record<string, unknown> = { t: 'txt', x: 'leaf' };
    for (let i = 1; i < MAX_A2UI_DEPTH; i++) {
      depth6 = { t: 'col', c: [depth6] };
    }
    expect(expandA2uiDocument({ v: 1, r: depth6 }).ok).toBe(true);
    expect(expandA2uiDocument({ v: 1, r: { t: 'col', c: [depth6] } })).toEqual({
      ok: false,
      reason: 'depth_exceeded',
    });

    // 60 nodes pass, 61 fail
    const cols60 = [0, 1, 2].map(() => ({
      t: 'col',
      c: Array.from({ length: 18 }, (_, i) => ({ t: 'txt', x: `T${i}` })),
    }));
    // 1 + 3 + 54 = 58 <= 60
    expect(expandA2uiDocument({ v: 1, r: { t: 'col', c: cols60 } }).ok).toBe(true);
    const cols65 = [0, 1, 2, 3].map(() => ({
      t: 'col',
      c: Array.from({ length: 15 }, (_, i) => ({ t: 'txt', x: `T${i}` })),
    }));
    expect(MAX_A2UI_NODES).toBe(60);
    expect(expandA2uiDocument({ v: 1, r: { t: 'col', c: cols65 } })).toEqual({
      ok: false,
      reason: 'node_count_exceeded',
    });
  });

  it('rejects mixed dialects, bad versions, prototype pollution, type coercion, and colliding custom aliases', () => {
    // S1: Mixed dialect / envelope / missing fields
    expect(expandA2uiDocument(null).ok).toBe(false);
    expect(expandA2uiDocument([]).ok).toBe(false);
    expect(expandA2uiDocument({}).ok).toBe(false);
    expect(expandA2uiDocument({ v: 1, version: '0.1', r: { t: 'hr' } }).ok).toBe(false);
    expect(expandA2uiDocument({ v: 1, root: { t: 'hr' } }).ok).toBe(false);
    expect(expandA2uiDocument({ version: '0.1', r: { t: 'hr' } }).ok).toBe(false);
    expect(expandA2uiDocument({ v: 1, r: { t: 'col', type: 'Column', c: [] } }).ok).toBe(false);
    expect(expandA2uiDocument({ v: 1, r: { t: 'col', children: [] } }).ok).toBe(false);
    expect(expandA2uiDocument({ v: 1, r: { t: 'Column' } }).ok).toBe(false);
    expect(expandA2uiDocument({ v: 1, r: { t: 'txt', x: 'hi', text: 'hi' } }).ok).toBe(false);
    expect(expandA2uiDocument({ v: 1, r: { t: 'txt', text: 'hi' } }).ok).toBe(false);
    expect(validateA2uiDocument({ v: 1, r: { t: 'txt' } })).toBeNull();

    // S2: Unsupported compact versions & enum violations
    expect(expandA2uiDocument({ v: 2, r: { t: 'hr' } }).ok).toBe(false);
    expect(expandA2uiDocument({ v: '1', r: { t: 'hr' } }).ok).toBe(false);
    expect(expandA2uiDocument({ v: 1, r: { t: 'txt', x: 'hi', vr: 'title' } }).ok).toBe(false);
    expect(validateA2uiDocument({ v: 1, r: { t: 'txt', x: 'hi', vr: 'z' } })).toBeNull();
    expect(validateA2uiDocument({ v: 1, r: { t: 'unknown' } })).toBeNull();

    // S6/S9: Prototype pollution & strict boolean types
    const pollutedCompact = JSON.parse('{"v":1,"r":{"t":"txt","x":"hi","__proto__":{"polluted":true}}}');
    expect(expandA2uiDocument(pollutedCompact).ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const pollutedLegacy = JSON.parse('{"version":"0.1","root":{"type":"Text","text":"hi","__proto__":{"polluted":true}}}');
    expect(expandA2uiDocument(pollutedLegacy).ok).toBe(false);
    expect(expandA2uiDocument({ v: 1, r: { t: 'txt', x: 'hi', constructor: 'bad' } }).ok).toBe(false);
    expect(expandA2uiDocument({ v: 1, r: { t: 'txt', x: 'hi', toString: 'bad' } }).ok).toBe(false);

    expect(validateA2uiDocument({ v: 1, r: { t: 'sw', id: 's1', l: 'On', val: 'true' } })).toBeNull();

    // Registry collision checks
    expect(() =>
      createA2uiRegistry([{ type: 'ProductCard', alias: 'card', validate: (r) => r as never, render: () => null }])
    ).toThrow('Duplicate A2UI component alias: card');

    expect(() =>
      createA2uiRegistry([{ type: 'Col', validate: (r) => r as never, render: () => null }])
    ).toThrow('A2UI component Col collides with alias of Column');

    expect(() =>
      createA2uiRegistry([{ type: 'Widget', alias: 't', validate: (r) => r as never, render: () => null }])
    ).toThrow('Invalid or reserved A2UI component alias: t');
  });
});
