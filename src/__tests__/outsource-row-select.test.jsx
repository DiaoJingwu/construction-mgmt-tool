/**
 * @jest-environment jsdom
 *
 * 外协明细表 · 行选择与批量删除（定稿第七版）
 *
 * 覆盖：行首复选框 + 表头全选 + 序号列（Q2：原「行号」统一改名「序号」）；
 *       【批量删除】未勾选时置灰；勾选后删除先过应用内确认（口径⑨）；行尾不再有逐行删除的 ✕。
 */
import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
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

  test('表头有全选框，序号列表头文案为「序号」，每行有复选框与自增序号', () => {
    openModal();
    // astryx CheckboxInput 渲染原生 input[type=checkbox] + 隐藏 label → 用 role + name 取
    expect(screen.getByRole('checkbox', { name: '选择全部行' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '选择第 1 行' })).toBeInTheDocument();
    // Q2（2026-12-30）：原「行号」表头统一改名「序号」
    expect(document.querySelector('.outsource-grid thead .th-rownum').textContent).toBe('序号');
    expect(document.querySelector('.outsource-grid tbody .cell-rownum').textContent).toBe('1');
  });

  test('未勾选任何行时【批量删除】置灰不可点', () => {
    openModal();
    expect(screen.getByRole('button', { name: '批量删除' })).toBeDisabled();
  });

  test('勾选一行后【批量删除】可点；删除先过应用内确认，确认才删（取消不删）', () => {
    openModal();
    fireEvent.click(screen.getByText('添加一行'));
    fireEvent.click(screen.getByText('添加一行'));
    expect(rowCount()).toBe(3);

    fireEvent.click(screen.getByRole('checkbox', { name: '选择第 2 行' }));
    expect(screen.getByRole('button', { name: '批量删除' })).not.toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '批量删除' }));
    // 应用内确认出现，此时不删（页头也有「取消」，限定在确认框内）
    let dlg = screen.getByText('删除明细行');
    fireEvent.click(within(dlg.closest('.modal-content')).getByRole('button', { name: '取消' }));
    expect(rowCount()).toBe(3);

    // 再来一次（勾选状态仍在），点「删除」才执行；序号列自动重排
    fireEvent.click(screen.getByRole('button', { name: '批量删除' }));
    dlg = screen.getByText('删除明细行');
    fireEvent.click(within(dlg.closest('.modal-content')).getByRole('button', { name: '删除' }));
    expect(rowCount()).toBe(2);
    const seqs = Array.from(document.querySelectorAll('.outsource-grid tbody .cell-rownum')).map((td) => td.textContent);
    expect(seqs).toEqual(['1', '2']);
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
