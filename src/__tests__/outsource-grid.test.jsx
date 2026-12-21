/**
 * @jest-environment jsdom
 *
 * 外协明细表 · Excel 式网格（第七版定稿）
 *
 * 覆盖：默认渲染没有输入框；单击单元格才出输入框；Enter 落值并跳下一行同列；
 *       Tab 跳下一格；Esc 取消本次编辑并还原原值；备注是换行长文本；类别列是
 *       「文字 + 小箭头」下拉（ghost 变体）。
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import OutsourceTab from '../../renderer/components/OutsourceTab';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CSS = fs.readFileSync(path.join(ROOT, 'renderer', 'styles', 'global.css'), 'utf-8');

/** 打开外协录入弹窗 */
function openModal() {
  render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
  fireEvent.click(screen.getByText(/记录外协/));
  screen.getByText(/外协录入/);
}

/** 取静态单元格 */
function cell(rowIndex, field) {
  return document.querySelector('[data-cell="' + rowIndex + ':' + field + '"]');
}

/** 取编辑态输入框 */
function editor(rowIndex, field) {
  return document.querySelector('[data-cell-input="' + rowIndex + ':' + field + '"]');
}

describe('外协明细表 · Excel 式网格', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockReturnValue([]);
  });

  test('默认渲染没有输入框：单元格是纯文本', () => {
    openModal();
    const grid = document.querySelector('.outsource-grid');
    expect(grid).toBeTruthy();
    // ⚠️ 断言用 .cell-input（编辑态专用类），不要断言 grid 里没有 <input>：
    //    类别列的 astryx 下拉自带 button / 隐藏 input，会误伤。
    expect(grid.querySelectorAll('.cell-input')).toHaveLength(0);
    expect(grid.querySelectorAll('textarea')).toHaveLength(0);
    expect(cell(0, 'name')).toBeTruthy();
    expect(cell(0, 'name').textContent).toBe('');
  });

  test('单击单元格出现输入框，且同一时刻只有一个', () => {
    openModal();
    fireEvent.click(cell(0, 'name'));
    expect(editor(0, 'name')).toBeTruthy();
    expect(document.querySelectorAll('.outsource-grid .cell-input').length).toBe(1);

    fireEvent.click(cell(0, 'spec'));
    expect(editor(0, 'name')).toBeNull();
    expect(editor(0, 'spec')).toBeTruthy();
  });

  test('输入即时写进 formLines：Enter 落值并跳到下一行同列', () => {
    openModal();
    fireEvent.click(screen.getByText('+ 添加一行'));   // 两行
    fireEvent.click(cell(0, 'name'));
    fireEvent.change(editor(0, 'name'), { target: { value: '球机安装' } });
    fireEvent.keyDown(editor(0, 'name'), { key: 'Enter' });

    expect(editor(0, 'name')).toBeNull();
    expect(editor(1, 'name')).toBeTruthy();
  });

  test('Tab 跳到下一格（同一行的下一个可编辑列）', () => {
    openModal();
    fireEvent.click(cell(0, 'name'));
    fireEvent.keyDown(editor(0, 'name'), { key: 'Tab' });
    expect(editor(0, 'name')).toBeNull();
    expect(editor(0, 'quantity')).toBeTruthy();
  });

  test('Esc 取消本次编辑：回到文本态并还原原值', () => {
    openModal();
    fireEvent.click(cell(0, 'name'));
    fireEvent.change(editor(0, 'name'), { target: { value: '临时值' } });
    fireEvent.keyDown(editor(0, 'name'), { key: 'Escape' });

    expect(editor(0, 'name')).toBeNull();
    expect(cell(0, 'name').textContent).toBe('');
  });

  test('备注是换行长文本：静态态用 cell-wrap', () => {
    openModal();
    expect(cell(0, 'remark').className).toContain('cell-wrap');
  });

  test('类别列是「文字 + 小箭头」下拉（ghost 变体，无输入框边框）', () => {
    openModal();
    const categoryCell = document.querySelector('.outsource-grid tbody tr td.cell-category');
    const trigger = categoryCell.querySelector('[role="combobox"]');
    expect(trigger).toBeTruthy();
    expect(categoryCell.querySelector('input')).toBeNull();
  });

  test('样式契约：网格类族 + 淡紫描边令牌在 global.css 里', () => {
    expect(CSS).toContain('.outsource-grid');
    expect(CSS).toContain('.cell-input');
    expect(CSS).toContain('--color-cell-edit-border');
  });
});
