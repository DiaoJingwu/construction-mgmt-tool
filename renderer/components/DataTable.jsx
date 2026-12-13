/**
 * DataTable —— 通用表格（所有列表页共用一套表头与交互）
 *
 * 职责边界（设计稿 §4.1）：
 *   · DataTable 只管表格：表头、列宽拖拽、复选框、省略号浮层、行点击；
 *   · 操作列的内容由各页面自己渲染，通过列定义的 render 插槽传入；
 *   · 抽屉是独立组件 RecordDrawer.jsx，不塞进 DataTable。
 *
 * 列宽规则：
 *   · colgroup 用百分比 + table-layout: fixed，容器伸缩按比例走；
 *   · resizable === false 的列（复选框列、操作列）固定，不参与拖拽；
 *   · 其余列可拖，拖拽计算与持久化在 hooks/useColumnWidths.js。
 *
 * 宽度归一（与计划的唯一差异，理由见 normalizeColumnWidths）：
 *   固定列（复选框列 / 操作列）保持列定义里的宽度不变，可拖拽列按比例缩放，
 *   恰好填满「100% − 固定列合计」，因此 colgroup 的百分比合计恒为 100%，
 *   不会出现横向溢出或列错位。
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Checkbox from './ui/Checkbox';
import useColumnWidths from '../hooks/useColumnWidths';

/** 超过这个字数就认为「可能有全文要看」，悬停时给浮层（不依赖布局测量）。 */
const TOOLTIP_MIN_LENGTH = 12;

/** 复选框列：固定宽度、不可拖拽。 */
const CHECKBOX_COLUMN = { key: '__select', title: '', width: 4, resizable: false };

/**
 * 列宽归一：固定列保持原宽度，可拖拽列按比例缩放填满剩余宽度。
 *
 * 计划里的 DataTable 片段直接用列定义的 width 渲染 colgroup，但列定义
 * （含复选框列）常常不足 100%，与「总宽恒为 100%，不出现横向溢出」的约束
 * 冲突。这里统一归一：固定列不动，可拖拽列等比缩放，最后一列吸收舍入误差，
 * 保证合计精确等于 100。
 */
export function normalizeColumnWidths(columns) {
  const list = columns || [];
  const fixedTotal = list
    .filter((col) => col.resizable === false)
    .reduce((sum, col) => sum + (Number(col.width) || 0), 0);
  const resizable = list.filter((col) => col.resizable !== false);
  const rawTotal = resizable.reduce((sum, col) => sum + (Number(col.width) || 0), 0);
  const available = Math.max(0, 100 - fixedTotal);
  const scale = rawTotal > 0 ? available / rawTotal : 0;

  const scaled = new Map();
  resizable.forEach((col, index) => {
    const raw = (Number(col.width) || 0) * scale;
    const isLast = index === resizable.length - 1;
    scaled.set(col.key, isLast ? raw : Math.round(raw * 100) / 100);
  });
  // 最后一列吸收舍入误差，保证可拖拽列合计 === available
  if (resizable.length > 0) {
    const lastKey = resizable[resizable.length - 1].key;
    const others = resizable
      .slice(0, -1)
      .reduce((sum, col) => sum + Math.round((Number(col.width) || 0) * scale * 100) / 100, 0);
    scaled.set(lastKey, Math.round((available - others) * 100) / 100);
  }

  return list.map((col) =>
    col.resizable === false ? col : { ...col, width: scaled.get(col.key) }
  );
}

export function DataTable({
  tableId,
  columns = [],
  rows = [],
  rowKey = 'id',
  selectable = false,
  selection = null,
  onRowClick,
  rowClassName,
  emptyText = '暂无数据',
  className = '',
  testId,
}) {
  const tableRef = useRef(null);

  const allColumns = useMemo(
    () => normalizeColumnWidths(selectable ? [CHECKBOX_COLUMN, ...columns] : columns),
    [selectable, columns]
  );

  const { widths, resizingKey, startResize } = useColumnWidths({
    tableId,
    columns: allColumns,
    tableRef,
  });

  const checked = selection && selection.checked instanceof Set ? selection.checked : new Set();
  const keys = rows.map((row) => row[rowKey]);
  const allChecked = keys.length > 0 && keys.every((key) => checked.has(key));
  const someChecked = keys.some((key) => checked.has(key));

  const widthOf = (col) => {
    if (col.resizable === false) return col.width + '%';
    const value = widths[col.key];
    return (typeof value === 'number' ? value : col.width) + '%';
  };

  const renderCell = (col, row, index) => {
    if (typeof col.render === 'function') return col.render(row, index);
    const value = row[col.key];
    return value === null || value === undefined || value === '' ? '—' : String(value);
  };

  return (
    <div className={'datatable-wrap ' + className}>
      {/* testId 缺省时回落到 tableId：调用方只给 tableId 也能拿到稳定的测试锚点 */}
      <table className="datatable" data-testid={testId || tableId} ref={tableRef}>
        <colgroup>
          {allColumns.map((col) => (
            <col key={col.key} style={{ width: widthOf(col) }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {allColumns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className={[
                  col.key === '__select' ? 'col-check' : '',
                  col.align === 'right' ? 'col-right' : '',
                  // 操作列：统一由 .col-ops 处理窄窗口下的按钮换行（见 global.css）
                  col.key === 'ops' ? 'col-ops' : '',
                ].filter(Boolean).join(' ')}
              >
                {col.key === '__select' ? (
                  <Checkbox
                    checked={allChecked}
                    indeterminate={someChecked && !allChecked}
                    onChange={() => selection && selection.toggleAll && selection.toggleAll(keys)}
                    label="全选该表记录"
                  />
                ) : (
                  <span className="datatable-th-text">{col.title}</span>
                )}
                {col.resizable === false ? null : (
                  <span
                    className={'datatable-resize-handle' + (resizingKey === col.key ? ' is-resizing' : '')}
                    data-testid={'resize-' + col.key}
                    role="separator"
                    aria-label={'调整 ' + col.title + ' 列宽'}
                    onMouseDown={(event) => startResize(col.key, event)}
                  />
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr className="datatable-empty-row">
              <td colSpan={allColumns.length} className="cell-muted">{emptyText}</td>
            </tr>
          ) : (
            rows.map((row, index) => {
              const key = row[rowKey];
              const isChecked = checked.has(key);
              return (
                <tr
                  key={key}
                  data-record-id={key}
                  className={rowClassName ? rowClassName(row) : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={
                    onRowClick
                      ? (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onRowClick(row);
                          }
                        }
                      : undefined
                  }
                >
                  {allColumns.map((col) => (
                    <td
                      key={col.key}
                      className={[
                        col.key === '__select' ? 'col-check' : '',
                        col.align === 'right' ? 'col-right num' : '',
                        col.key === 'ops' ? 'col-ops' : '',
                      ].filter(Boolean).join(' ') || undefined}
                      onClick={col.key === '__select' ? (event) => event.stopPropagation() : undefined}
                    >
                      {col.key === '__select' ? (
                        <Checkbox
                          checked={isChecked}
                          onChange={(event) =>
                            selection && selection.toggle && selection.toggle(key, event.target.checked)
                          }
                          label={'选择该行 ' + key}
                        />
                      ) : (
                        renderCell(col, row, index)
                      )}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

/**
 * 单行截断文本 + 悬停浮层提示。
 * （从旧 RecordTable.jsx 迁入：只读页面里也给「查看完整内容」提供入口。）
 */
export function TruncatedText({ text, className = '', placeholder = '—' }) {
  const [tip, setTip] = useState(null);
  const ref = useRef(null);

  const handleEnter = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const overflow = el.scrollWidth > el.clientWidth + 1;
    if (!overflow && String(text).length <= TOOLTIP_MIN_LENGTH) return;
    const rect = el.getBoundingClientRect();
    const margin = 140;
    const left = Math.min(
      Math.max(rect.left + rect.width / 2, margin),
      Math.max(margin, window.innerWidth - margin)
    );
    const flip = rect.bottom + 96 > window.innerHeight && rect.top > 96;
    setTip({
      text: String(text),
      top: flip ? rect.top - 8 : rect.bottom + 8,
      left,
    });
  }, [text]);

  const handleLeave = useCallback(() => setTip(null), []);

  const isEmpty = text === null || text === undefined || text === '';
  const content = isEmpty ? placeholder : String(text);

  return (
    <>
      <span
        ref={ref}
        className={('cell-text ' + className).trim()}
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
      >
        {content}
      </span>
      {tip && createPortal(
        <div
          className="cell-tooltip"
          role="tooltip"
          style={{ top: tip.top + 'px', left: tip.left + 'px' }}
        >
          {tip.text}
        </div>,
        document.body
      )}
    </>
  );
}

export default DataTable;
