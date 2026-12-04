import { createA2uiRegistry } from '../a2ui/registry';
import { A2uiComponentDefinition } from '../a2ui/types';
import { validateA2uiDocument } from '../a2ui/validate';

describe('A2UI extensible framework & 11 core components', () => {
  it('validates Switch, Select, Badge, Spacer, and Button.once', () => {
    const doc = validateA2uiDocument({
      version: '0.1',
      root: {
        type: 'Column',
        children: [
          { type: 'Badge', label: 'Active', tone: 'success' },
          { type: 'Spacer', size: 'lg' },
          { type: 'Switch', id: 'dark_mode', label: 'Dark Mode', value: true },
          { type: 'Select', id: 'plan', label: 'Plan', options: ['Free', 'Pro'], value: 'Pro' },
          { type: 'Button', id: 'save_btn', label: 'Lưu', action: 'save_prefs', once: true },
        ],
      },
    });

    expect(doc).not.toBeNull();
    expect(doc?.root.children).toHaveLength(5);
  });

  it('rejects invalid Switch, Select, Badge, Spacer, and Button.once props', () => {
    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Switch', id: 's1', label: 'On', value: 'true' },
      })
    ).toBeNull();

    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Select', id: 'sel1', options: [] },
      })
    ).toBeNull();

    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Select', id: 'sel2', options: ['A', 'A'] },
      })
    ).toBeNull();

    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Select', id: 'sel3', options: ['A', 'B'], value: 'C' },
      })
    ).toBeNull();

    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Badge', label: 'OK', tone: 'invalid' },
      })
    ).toBeNull();

    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Spacer', size: 'xl' },
      })
    ).toBeNull();

    expect(
      validateA2uiDocument({
        version: '0.1',
        root: { type: 'Button', id: 'b1', label: 'Go', action: 'go', once: 'yes' },
      })
    ).toBeNull();
  });

  it('supports custom component registration and prevents overriding core components', () => {
    const ratingDef: A2uiComponentDefinition = {
      type: 'Rating',
      validate: (raw) => {
        if (typeof raw.stars !== 'number' || raw.stars < 1 || raw.stars > 5) {
          throw new Error('Invalid stars');
        }
        return { type: 'Rating', stars: raw.stars };
      },
      render: () => null,
    };

    const customRegistry = createA2uiRegistry([ratingDef]);
    expect(
      validateA2uiDocument(
        { version: '0.1', root: { type: 'Rating', stars: 5 } },
        customRegistry
      )
    ).not.toBeNull();

    expect(
      validateA2uiDocument(
        { version: '0.1', root: { type: 'Rating', stars: 9 } },
        customRegistry
      )
    ).toBeNull();

    expect(() =>
      createA2uiRegistry([
        {
          type: 'Button',
          validate: () => ({ type: 'Button' }),
          render: () => null,
        },
      ])
    ).toThrow('Duplicate or core-override A2UI component: Button');
  });
});
