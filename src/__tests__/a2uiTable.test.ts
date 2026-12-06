import { expandA2uiDocument } from '../a2ui/compact';
import { defaultA2uiRegistry } from '../a2ui/registry';
import {
  MAX_SQL_CELL_CHARS,
  MAX_SQL_COLS,
  MAX_SQL_ROWS,
  TABLE_COL_MAX_WIDTH,
  TABLE_COL_MIN_WIDTH,
  appA2uiRegistry,
  computeTableColumnWidth,
} from '../a2ui/sqlTable';
import { validateA2uiDocument } from '../a2ui/validate';
import { applyPatchEnvelopeToMessage } from '../hooks/useChatMessages';
import type { ChatMessage } from '../services/chatMessageApi';

describe('A2UI Table framework component & sql.refresh patching', () => {
  it('keeps defaultA2uiRegistry at 11 core primitives and registers Table + extended primitives in appA2uiRegistry', () => {
    expect(defaultA2uiRegistry.size).toBe(11);
    expect(appA2uiRegistry.size).toBe(18);
    expect(appA2uiRegistry.get('Table')?.alias).toBe('tbl');
  });

  it('expands compact v:1 Table payloads and applies sql.refresh UI_PATCH cleanly', () => {
    const compactSqlDoc = {
      v: 1,
      r: {
        t: 'col',
        id: 'sql_root',
        g: 'md',
        c: [
          { t: 'txt', id: 'sql_title', vr: 't', x: 'Phiên chat' },
          { t: 'tag', id: 'sql_meta', l: '1 hàng · 4ms', tn: 's' },
          {
            t: 'tbl',
            id: 'sql_tbl',
            cols: [
              ['id', 'u'],
              ['title', 's'],
              ['active', 'o'],
              ['count', 'n'],
            ],
            rw: [['11111111-1111-1111-1111-111111111111', 'Demo', true, 5]],
            tr: false,
            hc: 0,
            ms: 4,
          },
          {
            t: 'row',
            id: 'sql_actions',
            c: [{ t: 'btn', id: 'sql_refresh', l: 'Làm mới', act: 'sql_refresh' }],
          },
        ],
      },
    };

    const expanded = expandA2uiDocument(compactSqlDoc, appA2uiRegistry);
    expect(expanded.ok).toBe(true);
    const doc = validateA2uiDocument(compactSqlDoc, appA2uiRegistry);
    expect(doc).not.toBeNull();
    expect(doc?.root.children?.[2]).toMatchObject({
      type: 'Table',
      id: 'sql_tbl',
      columns: [
        ['id', 'u'],
        ['title', 's'],
        ['active', 'o'],
        ['count', 'n'],
      ],
      rows: [['11111111-1111-1111-1111-111111111111', 'Demo', true, 5]],
      truncated: false,
      hiddenCols: 0,
      elapsedMs: 4,
    });

    const msg0: ChatMessage = {
      id: '33333333-3333-3333-3333-333333333333',
      sessionId: '11111111-1111-1111-1111-111111111111',
      sender: 'ASSISTANT',
      content: 'Phiên chat',
      createdAt: '2026-12-05T09:00:00Z',
      kind: 'UI',
      uiPayload: compactSqlDoc,
      surfaceRevision: 0,
      surfaceState: {},
    };

    const patched = applyPatchEnvelopeToMessage(
      msg0,
      {
        surfaceMessageId: msg0.id,
        fromRevision: 0,
        toRevision: 1,
        uiPatch: [
          {
            op: 'replaceNode',
            id: 'sql_tbl',
            node: {
              t: 'tbl',
              id: 'sql_tbl',
              cols: [
                ['id', 'u'],
                ['title', 's'],
                ['active', 'o'],
                ['count', 'n'],
              ],
              rw: [
                ['11111111-1111-1111-1111-111111111111', 'Demo', true, 5],
                ['22222222-2222-2222-2222-222222222222', null, false, '9007199254740993'],
              ],
              tr: true,
              hc: 2,
              ms: 9,
            },
          },
          {
            op: 'updateProps',
            id: 'sql_meta',
            props: { l: '2+ hàng · 4/6 cột · 9ms', tn: 'w' },
          },
        ],
      },
      appA2uiRegistry
    );

    expect(patched).not.toBeNull();
    expect(patched?.surfaceRevision).toBe(1);
    const updatedDoc = validateA2uiDocument(patched?.uiPayload, appA2uiRegistry);
    expect(updatedDoc?.root.children?.[2]).toMatchObject({
      type: 'Table',
      rows: [
        ['11111111-1111-1111-1111-111111111111', 'Demo', true, 5],
        ['22222222-2222-2222-2222-222222222222', null, false, '9007199254740993'],
      ],
      truncated: true,
      hiddenCols: 2,
      elapsedMs: 9,
    });
  });

  it('rejects S1/S2 malformed, mismatched, oversized, non-scalar, and polluted Table payloads', () => {
    expect(
      validateA2uiDocument({ v: 1, r: { t: 'tbl', cols: [], rw: [] } }, appA2uiRegistry)
    ).toBeNull();

    const tooManyCols = Array.from({ length: MAX_SQL_COLS + 1 }, (_, i) => [`c${i}`, 's']);
    expect(
      validateA2uiDocument({ v: 1, r: { t: 'tbl', cols: tooManyCols, rw: [] } }, appA2uiRegistry)
    ).toBeNull();

    const tooManyRows = Array.from({ length: MAX_SQL_ROWS + 1 }, () => ['x']);
    expect(
      validateA2uiDocument(
        { v: 1, r: { t: 'tbl', cols: [['a', 's']], rw: tooManyRows } },
        appA2uiRegistry
      )
    ).toBeNull();

    expect(
      validateA2uiDocument(
        { v: 1, r: { t: 'tbl', cols: [['a', 's'], ['b', 'n']], rw: [['mismatch']] } },
        appA2uiRegistry
      )
    ).toBeNull();

    expect(
      validateA2uiDocument(
        { v: 1, r: { t: 'tbl', cols: [['a', 's']], rw: [[{ nested: true }]] } },
        appA2uiRegistry
      )
    ).toBeNull();

    expect(
      validateA2uiDocument(
        { v: 1, r: { t: 'tbl', cols: [['a', 'n']], rw: [[Number.NaN]] } },
        appA2uiRegistry
      )
    ).toBeNull();

    expect(
      validateA2uiDocument(
        { v: 1, r: { t: 'tbl', cols: [['a', 's']], rw: [['x'.repeat(MAX_SQL_CELL_CHARS + 1)]] } },
        appA2uiRegistry
      )
    ).toBeNull();

    expect(
      validateA2uiDocument(
        { v: 1, r: { t: 'tbl', cols: [['a', 'bad']], rw: [['ok']] } },
        appA2uiRegistry
      )
    ).toBeNull();

    const polluted = JSON.parse(
      '{"v":1,"r":{"t":"tbl","cols":[["a","s"]],"rw":[["ok"]],"__proto__":{"polluted":true}}}'
    );
    expect(validateA2uiDocument(polluted, appA2uiRegistry)).toBeNull();
  });

  it('computes dynamic Table column widths within [min, max] for happy, empty, and extreme cells (S1/S2/S5)', () => {
    expect(computeTableColumnWidth('id', [1, 2, 3])).toBe(TABLE_COL_MIN_WIDTH);
    expect(computeTableColumnWidth('', [])).toBe(TABLE_COL_MIN_WIDTH);
    expect(computeTableColumnWidth('flag', [null, true, false])).toBe(TABLE_COL_MIN_WIDTH);

    const midWidth = computeTableColumnWidth('customer_name', ['Nguyen Van A', 'Tran Thi Binh']);
    expect(midWidth).toBeGreaterThan(TABLE_COL_MIN_WIDTH);
    expect(midWidth).toBeLessThan(TABLE_COL_MAX_WIDTH);

    expect(computeTableColumnWidth('notes', ['x'.repeat(200)])).toBe(TABLE_COL_MAX_WIDTH);
    expect(computeTableColumnWidth('html', ['<script>alert("xss")</script>'])).toBeLessThanOrEqual(
      TABLE_COL_MAX_WIDTH
    );

    const manyRows = Array.from({ length: 100 }, (_, i) => (i < 50 ? 'a' : 'z'.repeat(200)));
    expect(computeTableColumnWidth('k', manyRows)).toBe(TABLE_COL_MIN_WIDTH);
  });
});
