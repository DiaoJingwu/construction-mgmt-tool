/**
 * @jest-environment jsdom
 *
 * 外协明细表 · 行选择与批量删除（定稿第七版）
 *
 * 覆盖：行首复选框 + 表头全选 + 行号列；【批量删除】未勾选时置灰；
 *       勾选后只删被勾选的行；行尾不再有逐行删除的 ✕。
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import OutsourceFormPage from '../../renderer/pages/forms/OutsourceFormPage';

/** 打开外协录入整页表单（需求③：弹窗改整页） */
function openModal() {
  render(<OutsourceFormPage contractId={1} recordId={null} onExit={() => {}} />);
  screen.getByText(/外协录入/);
}

function rowCount() {
  return document.querySelectorAll('.outsource-grid tbody tr').length;
}

describe('外协明细表 · 行选择与批量删除', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockReturnValue([]);
  });

  test('表头有全选框，每行有复选框与行号', () => {
    openModal();
    // astryx CheckboxInput 渲染原生 input[type=checkbox] + 隐藏 label → 用 role + name 取
    expect(screen.getByRole('checkbox', { name: '选择全部行' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '选择第 1 行' })).toBeInTheDocument();
    expect(document.querySelector('.outsource-grid tbody .cell-rownum').textContent).toBe('1');
  });

  test('未勾选任何行时【批量删除】置灰不可点', () => {
    openModal();
    expect(screen.getByRole('button', { name: '批量删除' })).toBeDisabled();
  });

  test('勾选一行后【批量删除】可点，点了只删勾选的行', () => {
    openModal();
    fireEvent.click(screen.getByText('添加一行'));
    fireEvent.click(screen.getByText('添加一行'));
    expect(rowCount()).toBe(3);

    fireEvent.click(screen.getByRole('checkbox', { name: '选择第 2 行' }));
    expect(screen.getByRole('button', { name: '批量删除' })).not.toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '批量删除' }));
    expect(rowCount()).toBe(2);
  });

  test('表头全选一次勾上所有行', () => {
    openModal();
    fireEvent.click(screen.getByText('添加一行'));
    fireEvent.click(screen.getByRole('checkbox', { name: '选择全部行' }));
    expect(screen.getByRole('checkbox', { name: '选择第 1 行' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: '选择第 2 行' })).toBeChecked();
  });

  test('行尾不再有逐行删除的 ✕', () => {
    openModal();
    // ⚠️ 不能用 screen.queryByRole('button', { name: '关闭' })：弹窗头部的关闭按钮也叫 ✕。
    //    也不能断言 grid 里没有 <button>：类别列的 astryx 下拉本身就是 button。
    //    正确做法：只在网格里找文本为 ✕ 的按钮。
    const grid = document.querySelector('.outsource-grid');
    const crossButtons = Array.from(grid.querySelectorAll('button'))
      .filter((b) => b.textContent.trim() === '✕');
    expect(crossButtons).toHaveLength(0);
  });
});
