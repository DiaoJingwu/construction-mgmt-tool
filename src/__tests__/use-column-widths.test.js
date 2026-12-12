/**
 * @jest-environment jsdom
 *
 * 列宽拖拽与持久化 —— useColumnWidths
 *
 * 覆盖：
 *   1. 只有可拖拽列参与列宽计算（复选框列 / 操作列固定）；
 *   2. 存储快照非法（缺列 / 多列 / 值非法 / 合计超 100）→ 回落默认；
 *   3. localStorage key 形如 datatable.columns.<tableId>；
 *   4. 拖宽一列 → 相邻可拖拽列等量变窄，总宽守恒；最小 6%。
 */
import {
  COLUMN_WIDTHS_STORAGE_PREFIX,
  MIN_COLUMN_PERCENT,
  applyResize,
  defaultWidths,
  normalizeStoredWidths,
  readStoredWidths,
  resizableKeys,
  writeStoredWidths,
} from '../../renderer/hooks/useColumnWidths';

const COLUMNS = [
  { key: '__select', title: '', width: 4, resizable: false },
  { key: 'date', title: '日期', width: 20 },
  { key: 'remark', title: '备注', width: 40 },
  { key: 'ops', title: '操作', width: 20, resizable: false },
];

beforeEach(() => {
  window.localStorage.clear();
});

test('只把可拖拽列算进列宽集合', () => {
  expect(resizableKeys(COLUMNS)).toEqual(['date', 'remark']);
  expect(defaultWidths(COLUMNS)).toEqual({ date: 20, remark: 40 });
});

test('存储快照缺列 / 多列 / 值非法 / 合计超 100 一律判为非法', () => {
  expect(normalizeStoredWidths({ date: 30 }, COLUMNS)).toBeNull();
  expect(normalizeStoredWidths({ date: 20, remark: 40, ops: 20 }, COLUMNS)).toBeNull();
  expect(normalizeStoredWidths({ date: 0, remark: 40 }, COLUMNS)).toBeNull();
  expect(normalizeStoredWidths({ date: -5, remark: 40 }, COLUMNS)).toBeNull();
  expect(normalizeStoredWidths({ date: 60, remark: 60 }, COLUMNS)).toBeNull();
  expect(normalizeStoredWidths(null, COLUMNS)).toBeNull();
  expect(normalizeStoredWidths('nope', COLUMNS)).toBeNull();
  expect(normalizeStoredWidths({ date: 30, remark: 40 }, COLUMNS)).toEqual({ date: 30, remark: 40 });
});

test('localStorage 存取：key 形如 datatable.columns.<tableId>', () => {
  writeStoredWidths('shipments', { date: 30, remark: 40 });
  expect(window.localStorage.getItem(COLUMN_WIDTHS_STORAGE_PREFIX + 'shipments')).toBe('{"date":30,"remark":40}');
  expect(readStoredWidths('shipments')).toEqual({ date: 30, remark: 40 });
});

test('拖宽一列时相邻可拖拽列等量变窄，总宽守恒', () => {
  const widths = { date: 20, remark: 40 };
  const next = applyResize(widths, ['date', 'remark'], 'date', 10);
  expect(next.date).toBe(30);
  expect(next.remark).toBe(30);
  expect(next.date + next.remark).toBeCloseTo(widths.date + widths.remark, 5);
});

test('列宽最小 6%，拖过头就停在 6%', () => {
  const next = applyResize({ date: 20, remark: 40 }, ['date', 'remark'], 'date', -100);
  expect(next.date).toBe(MIN_COLUMN_PERCENT);
  expect(next.remark).toBeCloseTo(54, 5);
});

test('最后一个可拖拽列不能顶破总宽', () => {
  // 固定列合计 24（复选框 4 + 操作 20）→ remark 上限 = 100 - 24 - 20 = 56
  const next = applyResize({ date: 20, remark: 40 }, ['date', 'remark'], 'remark', 100, 24);
  expect(next.remark).toBe(56);
  expect(next.date).toBe(20);
});
