/**
 * useColumnWidths —— 列宽拖拽 + localStorage 持久化
 *
 * 规则（与设计稿 §4.2 一一对应）：
 *   · 只存百分比不存像素，窗口尺寸变化仍然自适应；
 *   · 固定列（复选框列 / 操作列）不参与拖拽，也不进存储；
 *   · 拖拽时「本列变宽 = 右侧相邻可拖拽列等量变窄」，总宽恒为 100%；
 *   · 存储快照非法（缺列 / 多列 / 值 ≤0 或 >100 / 合计 >100）→ 回落默认，不报错；
 *   · 不做双击分隔线恢复默认（设计稿明确不做）。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export const COLUMN_WIDTHS_STORAGE_PREFIX = 'datatable.columns.';
export const MIN_COLUMN_PERCENT = 6;

/** 可拖拽列的 key 顺序（列定义里的先后顺序）。 */
export function resizableKeys(columns) {
  return (columns || []).filter((c) => c.resizable !== false).map((c) => c.key);
}

/** 默认列宽（只含可拖拽列）。 */
export function defaultWidths(columns) {
  const out = {};
  for (const col of columns || []) {
    if (col.resizable === false) continue;
    out[col.key] = Number(col.width);
  }
  return out;
}

/** 固定列占掉的百分比合计。 */
function fixedWidthTotal(columns) {
  let sum = 0;
  for (const col of columns || []) {
    if (col.resizable === false) sum += Number(col.width) || 0;
  }
  return sum;
}

/**
 * 校验 localStorage 里的快照。任一条不满足 → 返回 null（调用方回落默认列宽）。
 */
export function normalizeStoredWidths(stored, columns) {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return null;
  const keys = resizableKeys(columns);
  const storedKeys = Object.keys(stored);
  if (storedKeys.length !== keys.length) return null;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(stored, key)) return null;
    const value = stored[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 100) return null;
  }
  const total = keys.reduce((sum, key) => sum + stored[key], 0);
  if (total > 100.001) return null;
  const out = {};
  for (const key of keys) out[key] = stored[key];
  return out;
}

export function readStoredWidths(tableId) {
  if (!tableId) return null;
  try {
    const raw = window.localStorage.getItem(COLUMN_WIDTHS_STORAGE_PREFIX + tableId);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function writeStoredWidths(tableId, widths) {
  if (!tableId) return;
  try {
    window.localStorage.setItem(COLUMN_WIDTHS_STORAGE_PREFIX + tableId, JSON.stringify(widths));
  } catch {
    /* 隐私模式 / 配额满：忽略，拖拽本身不受影响 */
  }
}

/**
 * 拖拽计算：本列 +delta，右侧相邻可拖拽列 −delta，总宽守恒。
 * 最后一个可拖拽列没有右侧伙伴，只能自己长，且不许顶破总宽。
 * minPercent：单列最小宽度（默认全局 6%；合同清单 items-grid 默认列最窄 3.8%，
 * 由调用方传更小值，避免「默认值低于下限 → 一拖就跳宽」）。
 */
export function applyResize(current, keys, key, deltaPercent, fixedTotal = 0, minPercent = MIN_COLUMN_PERCENT) {
  const index = keys.indexOf(key);
  if (index < 0) return current;
  const next = { ...current };
  const partnerKey = index + 1 < keys.length ? keys[index + 1] : null;

  if (partnerKey) {
    const total = current[key] + current[partnerKey];
    let a = current[key] + deltaPercent;
    if (a < minPercent) a = minPercent;
    let b = total - a;
    if (b < minPercent) {
      b = minPercent;
      a = total - minPercent;
    }
    if (a < minPercent) a = minPercent;
    next[key] = Math.round(a * 100) / 100;
    // 伙伴列不取整，保证两列之和严格等于 total（否则存储快照会因合计 >100 被判非法）
    next[partnerKey] = total - next[key];
    return next;
  }

  const others = keys.filter((k) => k !== key).reduce((sum, k) => sum + current[k], 0);
  const max = 100 - fixedTotal - others;
  let a = current[key] + deltaPercent;
  if (a < minPercent) a = minPercent;
  if (a > max) a = max;
  next[key] = Math.round(a * 100) / 100;
  return next;
}

export default function useColumnWidths({ tableId, columns, tableRef, minPercent = MIN_COLUMN_PERCENT }) {
  const [widths, setWidths] = useState(() => defaultWidths(columns));
  const [resizingKey, setResizingKey] = useState(null);
  const widthsRef = useRef(widths);
  const dragRef = useRef(null);

  const signature = JSON.stringify(
    (columns || []).map((c) => [c.key, c.width, c.resizable !== false])
  );

  // 表格或列定义变化时重新读一次存储（首次挂载也走这里）
  useEffect(() => {
    const fallback = defaultWidths(columns);
    const stored = normalizeStoredWidths(readStoredWidths(tableId), columns);
    // 快照的合计必须与当前列定义的合计一致，否则说明列配置变了（或快照来自别的表），
    // 回落默认，保证渲染出来的总宽恒为 100%。
    const sumOf = (obj) => Object.keys(obj).reduce((sum, key) => sum + obj[key], 0);
    const next = stored && Math.abs(sumOf(stored) - sumOf(fallback)) < 0.01 ? stored : fallback;
    widthsRef.current = next;
    setWidths(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableId, signature]);

  const startResize = useCallback((key, event) => {
    if (!event || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const table = tableRef && tableRef.current;
    const tableWidth = table ? table.getBoundingClientRect().width : 0;
    if (!tableWidth) return;
    dragRef.current = {
      key,
      startX: event.clientX,
      tableWidth,
      keys: resizableKeys(columns),
      fixed: fixedWidthTotal(columns),
      base: widthsRef.current,
    };
    setResizingKey(key);
  }, [columns, tableRef]);

  useEffect(() => {
    if (!resizingKey) return undefined;
    const handleMove = (event) => {
      const drag = dragRef.current;
      if (!drag) return;
      const deltaPercent = ((event.clientX - drag.startX) / drag.tableWidth) * 100;
      // 每次都从拖拽起点的基准重算，避免增量叠加导致越拖越偏
      const next = applyResize(drag.base, drag.keys, drag.key, deltaPercent, drag.fixed, minPercent);
      widthsRef.current = next;
      setWidths(next);
    };
    const handleUp = () => {
      writeStoredWidths(tableId, widthsRef.current);
      dragRef.current = null;
      setResizingKey(null);
    };
    document.addEventListener('mousemove', handleMove);
    document.addEventListener('mouseup', handleUp);
    return () => {
      document.removeEventListener('mousemove', handleMove);
      document.removeEventListener('mouseup', handleUp);
    };
  }, [resizingKey, tableId, minPercent]);

  return { widths, resizingKey, startResize };
}
