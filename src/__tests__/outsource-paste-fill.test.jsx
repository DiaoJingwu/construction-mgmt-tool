/**
 * @jest-environment jsdom
 *
 * 外协录入弹窗 · 旧粘贴区下线（定稿第七版）
 *
 * 覆盖：录入弹窗里不再有解析长文本框、说明文字、提示文案；
 *       【解析】改为打开独立小弹窗（Task 9 实现交互）。
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import OutsourceTab from '../../renderer/components/OutsourceTab';

function openModal() {
  render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
  fireEvent.click(screen.getByText(/记录外协/));
  screen.getByText(/外协录入/);
}

describe('外协录入弹窗 · 旧粘贴区已下线', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockReturnValue([]);
    window.api.ai.parseWorkload.mockReset();
    window.api.ai.parseWorkload.mockResolvedValue({ rows: [], hints: [], dateCandidate: null });
  });

  test('弹窗里没有解析长文本框', () => {
    openModal();
    expect(screen.queryByPlaceholderText('把外协单位发来的工作量粘贴到这里')).toBeNull();
    // ⚠️ 弹窗里唯一合法的 textarea 是既有的「备注」字段（计划模板没算到它）
    const textareas = Array.from(document.querySelectorAll('.modal-content textarea'));
    expect(textareas).toHaveLength(1);
  });

  test('弹窗里没有任何说明 / 提示 / 统计文字', () => {
    openModal();
    const modal = document.querySelector('.modal-content');
    expect(modal.textContent).not.toContain('解析只读这段文字');
    expect(modal.textContent).not.toContain('解析完成');
    expect(modal.textContent).not.toContain('没有读懂');
    expect(modal.textContent).not.toContain('已把');
  });

  test('没有【清空】/【重新解析】按钮', () => {
    openModal();
    expect(screen.queryByRole('button', { name: '清空' })).toBeNull();
    expect(screen.queryByRole('button', { name: '重新解析' })).toBeNull();
  });

  test('工具条里有【解析】（开独立小弹窗）', () => {
    openModal();
    expect(screen.getByRole('button', { name: '解析' })).toBeTruthy();
  });
});
