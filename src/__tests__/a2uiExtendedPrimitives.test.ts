import { defaultA2uiRegistry } from '../a2ui/registry';
import { appA2uiRegistry } from '../a2ui/sqlTable';
import { validateA2uiDocument } from '../a2ui/validate';

describe('Extended A2UI primitives (Metric, Progress, BarChart, Alert, Tabs, Rating)', () => {
  it('expands and validates all 6 compact v:1 primitives on appA2uiRegistry while leaving defaultA2uiRegistry untouched', () => {
    const compactDoc = {
      v: 1,
      r: {
        t: 'col',
        id: 'dash',
        c: [
          { t: 'kpi', l: 'Revenue', val: '$8,192', d: '+12%', tn: 's' },
          { t: 'prg', l: 'Goal', val: 80, mx: 100, tn: 's' },
          { t: 'bar', l: 'Sales', it: [['A', 100], ['B', 0]], tn: 'n' },
          { t: 'alrt', l: 'Info', x: 'Synced', tn: 'w' },
          { t: 'tab', id: 'vtab', opt: ['Overview', 'Details'], val: 'Overview', k: 'view' },
          { t: 'rtg', id: 'r1', l: 'Score', val: 4, mx: 5, k: 'rating' },
        ],
      },
    };

    const parsed = validateA2uiDocument(compactDoc, appA2uiRegistry);
    expect(parsed).not.toBeNull();
    expect(parsed?.root.type).toBe('Column');

    // Core 11-component registry must stay untouched
    expect(validateA2uiDocument(compactDoc, defaultA2uiRegistry)).toBeNull();
  });

  it('rejects NaN, negative values, max=0, invalid Tabs, and readOnly Rating with stateKey (S1/S2/S6/S8)', () => {
    expect(
      validateA2uiDocument({ v: 1, r: { t: 'prg', val: 10, mx: 0 } }, appA2uiRegistry)
    ).toBeNull();
    expect(
      validateA2uiDocument({ v: 1, r: { t: 'bar', it: [['A', Number.NaN]] } }, appA2uiRegistry)
    ).toBeNull();
    expect(
      validateA2uiDocument({ v: 1, r: { t: 'bar', it: [['A', -1]] } }, appA2uiRegistry)
    ).toBeNull();
    expect(
      validateA2uiDocument({ v: 1, r: { t: 'rtg', id: 'r1', val: 6, mx: 5 } }, appA2uiRegistry)
    ).toBeNull();
    expect(
      validateA2uiDocument({ v: 1, r: { t: 'rtg', id: 'r2', val: 3, ro: true, k: 'score' } }, appA2uiRegistry)
    ).toBeNull();
    expect(
      validateA2uiDocument({ v: 1, r: { t: 'tab', id: 't1', opt: ['A', 'A'] } }, appA2uiRegistry)
    ).toBeNull();
    expect(
      validateA2uiDocument({ v: 1, r: { t: 'tab', id: 't2', opt: ['A', 'B'], val: 'C' } }, appA2uiRegistry)
    ).toBeNull();
  });
});
