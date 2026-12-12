/**
 * @jest-environment jsdom
 *
 * 通用表格 DataTable：表头结构 / 列宽百分比 / 复选框 / 行点击
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import DataTable, { TruncatedText } from '../../renderer/components/DataTable';

const COLUMNS = [
  { key: 'date', title: '日期', width: 20 },
  { key: 'remark', title: '备注', width: 40 },
  { key: 'ops', title: '操作', width: 20, resizable: false },
];

const ROWS = [
  { id: 1, date: '2026-01-15', remark: '首批到货' },
  { id: 2, date: '2026-02-20', remark: '' },
];

function renderTable(props = {}) {
  const selection = {
    checked: new Set(),
    toggle: jest.fn(),
    toggleAll: jest.fn(),
  };
  const utils = render(
    <DataTable
      tableId="test-table"
      columns={COLUMNS}
      rows={ROWS}
      selectable
      selection={selection}
      {...props}
    />
  );
  return { ...utils, selection };
}

test('表头按列定义渲染，复选框列在最左', () => {
  renderTable();
  const headers = Array.from(
    screen.getByTestId('test-table').querySelectorAll('thead th')
  ).map((th) => th.textContent);
  expect(
    screen.getByTestId('test-table').querySelectorAll('thead th')[0]
      .querySelector('input[type="checkbox"]')
  ).toBeTruthy();
  expect(headers).toEqual(expect.arrayContaining(['日期', '备注', '操作']));
});

test('colgroup 百分比合计 100%，操作列不可拖、其余列有拖拽手柄', () => {
  renderTable();
  const cols = Array.from(screen.getByTestId('test-table').querySelectorAll('colgroup col'));
  const widths = cols.map((c) => parseFloat(c.style.width));
  expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 1);
  expect(screen.queryByTestId('resize-ops')).toBeNull();
  expect(screen.getByTestId('resize-date')).toBeTruthy();
  expect(screen.getByTestId('resize-remark')).toBeTruthy();
});

test('点行触发 onRowClick', () => {
  const onRowClick = jest.fn();
  renderTable({ onRowClick });
  fireEvent.click(screen.getByTestId('test-table').querySelectorAll('tbody tr')[0]);
  expect(onRowClick).toHaveBeenCalledWith(ROWS[0]);
});

test('勾选复选框不触发行点击', () => {
  const onRowClick = jest.fn();
  const { selection } = renderTable({ onRowClick });
  const box = screen.getByTestId('test-table').querySelector('tbody input[type="checkbox"]');
  fireEvent.click(box);
  expect(onRowClick).not.toHaveBeenCalled();
  expect(selection.toggle).toHaveBeenCalledWith(1, true);
});

test('表头复选框触发全选', () => {
  const { selection } = renderTable();
  const head = screen.getByTestId('test-table').querySelector('thead input[type="checkbox"]');
  fireEvent.click(head);
  expect(selection.toggleAll).toHaveBeenCalledWith([1, 2]);
});

test('TruncatedText 空值显示占位符', () => {
  render(<TruncatedText text="" />);
  expect(screen.getByText('—')).toBeInTheDocument();
});
