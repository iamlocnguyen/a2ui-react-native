import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { color, font, radius, space } from '../theme/tokens';
import { extendedPrimitiveComponents } from './extendedPrimitives';
import { createA2uiRegistry } from './registry';
import type {
  A2uiComponentDefinition,
  A2uiRegistry,
  A2uiTableCell,
  A2uiTableColumn,
  A2uiTableNode,
  A2uiTableTypeHint,
} from './types';

export const MAX_SQL_COLS = 12;
export const MAX_SQL_ROWS = 50;
export const MAX_SQL_CELL_CHARS = 120;
export const MAX_SQL_COL_NAME_CHARS = 40;
export const TABLE_COL_MIN_WIDTH = 88;
export const TABLE_COL_MAX_WIDTH = 240;

const ID_RE = /^[a-z][a-z0-9_]{0,31}$/;
const VALID_TYPE_HINTS = new Set<A2uiTableTypeHint>(['s', 'n', 'o', 'j', 'd', 'b', 'u']);

function hasControlChar(value: string, allowNewlines: boolean): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code === 0) {
      return true;
    }
    if (code < 32 || code === 127) {
      if (allowNewlines && (code === 9 || code === 10 || code === 13)) {
        continue;
      }
      return true;
    }
  }
  return false;
}

function readOptionalId(raw: Record<string, unknown>, usedIds: Set<string>): string | undefined {
  if (raw.id === undefined || raw.id === null) {
    return undefined;
  }
  if (typeof raw.id !== 'string' || !ID_RE.test(raw.id) || usedIds.has(raw.id)) {
    throw new Error('Invalid or duplicate Table id');
  }
  usedIds.add(raw.id);
  return raw.id;
}

function readNonNegInt(rawVal: unknown, max: number, fallback: number): number {
  if (rawVal === undefined || rawVal === null) {
    return fallback;
  }
  if (typeof rawVal !== 'number' || !Number.isInteger(rawVal) || rawVal < 0 || rawVal > max) {
    throw new Error('Invalid integer Table prop');
  }
  return rawVal;
}

function validateColumns(rawCols: unknown): A2uiTableColumn[] {
  if (!Array.isArray(rawCols) || rawCols.length === 0 || rawCols.length > MAX_SQL_COLS) {
    throw new Error('Table columns must contain 1..12 columns');
  }
  return rawCols.map((col) => {
    if (!Array.isArray(col) || col.length !== 2) {
      throw new Error('Each Table column must be [name, typeHint]');
    }
    const [name, hint] = col;
    if (
      typeof name !== 'string' ||
      name.trim().length === 0 ||
      name.length > MAX_SQL_COL_NAME_CHARS ||
      hasControlChar(name, false)
    ) {
      throw new Error('Invalid Table column name');
    }
    if (typeof hint !== 'string' || !VALID_TYPE_HINTS.has(hint as A2uiTableTypeHint)) {
      throw new Error('Invalid Table column typeHint');
    }
    return [name, hint as A2uiTableTypeHint];
  });
}

function validateRows(rawRows: unknown, colCount: number): A2uiTableCell[][] {
  if (!Array.isArray(rawRows) || rawRows.length > MAX_SQL_ROWS) {
    throw new Error('Table rows must contain 0..50 rows');
  }
  return rawRows.map((row) => {
    if (!Array.isArray(row) || row.length !== colCount) {
      throw new Error('Table row length must match columns length');
    }
    return row.map((cell) => {
      if (cell === null || typeof cell === 'boolean') {
        return cell;
      }
      if (typeof cell === 'number') {
        if (!Number.isFinite(cell)) {
          throw new Error('Table numeric cell must be finite');
        }
        return cell;
      }
      if (typeof cell === 'string') {
        if (cell.length > MAX_SQL_CELL_CHARS || hasControlChar(cell, true)) {
          throw new Error('Invalid Table string cell');
        }
        return cell;
      }
      throw new Error('Table cell must be scalar');
    });
  });
}

function formatCellText(cell: A2uiTableCell): string {
  if (cell === null) {
    return 'NULL';
  }
  if (typeof cell === 'boolean') {
    return cell ? 'true' : 'false';
  }
  return String(cell);
}

export function computeTableColumnWidth(
  header: string,
  cells: readonly A2uiTableCell[]
): number {
  let maxChars = typeof header === 'string' ? header.length : 0;
  const sampleLimit = Math.min(cells.length, MAX_SQL_ROWS);
  for (let i = 0; i < sampleLimit; i++) {
    const text = formatCellText(cells[i] ?? null);
    if (text.length > maxChars) {
      maxChars = text.length;
    }
  }
  const estimated = Math.round(maxChars * 7.5 + 24);
  return Math.max(TABLE_COL_MIN_WIDTH, Math.min(TABLE_COL_MAX_WIDTH, estimated));
}

/**
 * Dynamic tabular data component for rendering arbitrary SQL query results in A2UI surfaces.
 */
export const sqlTableComponent: A2uiComponentDefinition = {
  type: 'Table',
  alias: 'tbl',
  propAliases: {
    cols: 'columns',
    rw: 'rows',
    tr: 'truncated',
    hc: 'hiddenCols',
    ms: 'elapsedMs',
    ly: 'layout',
  },
  enumAliases: {
    layout: {
      t: 'table',
      c: 'cards',
    },
  },
  validate: (raw, _depth, state): A2uiTableNode => {
    const id = readOptionalId(raw, state.usedIds);
    const columns = validateColumns(raw.columns);
    const rows = validateRows(raw.rows, columns.length);
    const truncated =
      raw.truncated === undefined || raw.truncated === null
        ? false
        : typeof raw.truncated === 'boolean'
          ? raw.truncated
          : (() => {
              throw new Error('Invalid Table truncated flag');
            })();
    const hiddenCols = readNonNegInt(raw.hiddenCols, 1000, 0);
    const elapsedMs = readNonNegInt(raw.elapsedMs, 600000, 0);
    const layout =
      raw.layout === undefined || raw.layout === null
        ? 'table'
        : raw.layout === 'table' || raw.layout === 'cards'
          ? raw.layout
          : (() => {
              throw new Error('Invalid Table layout');
            })();

    return {
      type: 'Table',
      ...(id !== undefined ? { id } : {}),
      columns,
      rows,
      truncated,
      hiddenCols,
      elapsedMs,
      layout,
    };
  },
  render: (node, _ctx, key) => {
    const tbl = node as A2uiTableNode;
    const cols = tbl.columns;
    const rows = tbl.rows;
    const truncated = Boolean(tbl.truncated);
    const hiddenCols = tbl.hiddenCols ?? 0;
    const isCards = tbl.layout === 'cards';
    const colWidths = isCards
      ? []
      : cols.map(([colName], colIdx) =>
          computeTableColumnWidth(
            colName,
            rows.map((r) => r[colIdx] ?? null)
          )
        );

    return (
      <View key={key} style={styles.wrapper}>
        {isCards ? (
          <View style={styles.cardsContainer}>
            {rows.length === 0 ? (
              <View style={styles.emptyRow}>
                <Text style={styles.emptyText}>Không có dữ liệu (0 hàng)</Text>
              </View>
            ) : (
              rows.map((row, rowIdx) => (
                <View key={rowIdx} style={styles.rowCard}>
                  {row.map((cell, colIdx) => {
                    const colName = cols[colIdx]?.[0] ?? `col_${colIdx + 1}`;
                    const hint = cols[colIdx]?.[1] ?? 's';
                    const isNull = cell === null;
                    const isBool = typeof cell === 'boolean';
                    const isNumeric = hint === 'n' && !isNull;
                    return (
                      <View key={colIdx} style={styles.cardFieldRow}>
                        <Text style={styles.cardFieldLabel} numberOfLines={1}>
                          {colName}
                        </Text>
                        <Text
                          selectable
                          style={[
                            styles.cardFieldValue,
                            isNumeric && styles.numericText,
                            isNull && styles.nullText,
                            isBool && (cell ? styles.boolTrue : styles.boolFalse),
                          ]}
                        >
                          {formatCellText(cell)}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ))
            )}
          </View>
        ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <View style={styles.table}>
            <View style={styles.headerRow}>
              {cols.map(([colName, hint], colIdx) => (
                <View
                  key={`${colIdx}-${colName}`}
                  style={[
                    styles.cell,
                    styles.headerCell,
                    { width: colWidths[colIdx] ?? TABLE_COL_MIN_WIDTH },
                    hint === 'n' && styles.numericCell,
                  ]}
                >
                  <Text
                    style={[styles.headerText, hint === 'n' && styles.numericText]}
                    numberOfLines={1}
                  >
                    {colName}
                  </Text>
                </View>
              ))}
            </View>

            {rows.length === 0 ? (
              <View style={styles.emptyRow}>
                <Text style={styles.emptyText}>Không có dữ liệu (0 hàng)</Text>
              </View>
            ) : (
              rows.map((row, rowIdx) => (
                <View
                  key={rowIdx}
                  style={[styles.dataRow, rowIdx % 2 === 1 && styles.dataRowAlt]}
                >
                  {row.map((cell, colIdx) => {
                    const hint = cols[colIdx]?.[1] ?? 's';
                    const isNull = cell === null;
                    const isBool = typeof cell === 'boolean';
                    const isNumeric = hint === 'n' && !isNull;
                    return (
                      <View
                        key={colIdx}
                        style={[
                          styles.cell,
                          { width: colWidths[colIdx] ?? TABLE_COL_MIN_WIDTH },
                          isNumeric && styles.numericCell,
                        ]}
                      >
                        <Text
                          selectable
                          style={[
                            styles.cellText,
                            isNumeric && styles.numericText,
                            isNull && styles.nullText,
                            isBool && (cell ? styles.boolTrue : styles.boolFalse),
                          ]}
                        >
                          {formatCellText(cell)}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ))
            )}
          </View>
        </ScrollView>
        )}

        {(truncated || hiddenCols > 0) && (
          <View style={styles.footerNotice}>
            <Text style={styles.footerText}>
              {truncated ? `Hiển thị tối đa ${rows.length} hàng` : `${rows.length} hàng`}
              {hiddenCols > 0 ? ` · Đã ẩn ${hiddenCols} cột vượt giới hạn` : ''}
            </Text>
          </View>
        )}
      </View>
    );
  },
};

export const appA2uiRegistry: A2uiRegistry = createA2uiRegistry([
  sqlTableComponent,
  ...extendedPrimitiveComponents,
]);

const styles = StyleSheet.create({
  wrapper: {
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.md,
    backgroundColor: color.surface,
    overflow: 'hidden',
  },
  table: {
    minWidth: '100%',
  },
  headerRow: {
    flexDirection: 'row',
    backgroundColor: color.surfaceMuted,
    borderBottomWidth: 1,
    borderBottomColor: color.borderStrong,
  },
  dataRow: {
    flexDirection: 'row',
    backgroundColor: color.surface,
    borderBottomWidth: 1,
    borderBottomColor: color.border,
  },
  dataRowAlt: {
    backgroundColor: color.surfaceSubtle,
  },
  cell: {
    paddingHorizontal: space.md,
    paddingVertical: 6,
    justifyContent: 'center',
  },
  headerCell: {
    paddingVertical: 7,
  },
  numericCell: {
    alignItems: 'flex-end',
  },
  headerText: {
    ...font.caption,
    fontWeight: '700',
    color: color.textMuted,
  },
  cellText: {
    ...font.small,
    fontSize: 13,
    lineHeight: 18,
    color: color.text,
  },
  numericText: {
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  nullText: {
    color: color.textSubtle,
    fontStyle: 'italic',
  },
  boolTrue: {
    color: color.success,
    fontWeight: '700',
  },
  boolFalse: {
    color: color.textMuted,
    fontWeight: '600',
  },
  emptyRow: {
    padding: space.lg,
    alignItems: 'center',
  },
  emptyText: {
    ...font.caption,
    color: color.textSubtle,
    fontStyle: 'italic',
  },
  footerNotice: {
    borderTopWidth: 1,
    borderTopColor: color.border,
    backgroundColor: color.warningSoft,
    paddingHorizontal: space.md,
    paddingVertical: 6,
  },
  footerText: {
    ...font.caption,
    fontSize: 11,
    color: color.warning,
    fontWeight: '600',
  },
  cardsContainer: {
    padding: 6,
    gap: 6,
    backgroundColor: color.surfaceSubtle,
  },
  rowCard: {
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    gap: 4,
  },
  cardFieldRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: space.md,
  },
  cardFieldLabel: {
    ...font.caption,
    color: color.textMuted,
    fontWeight: '600',
    flexShrink: 0,
    maxWidth: '42%',
  },
  cardFieldValue: {
    ...font.small,
    fontSize: 13,
    lineHeight: 18,
    color: color.text,
    flex: 1,
    textAlign: 'right',
  },
});
