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
import OutsourceFormPage from '../../renderer/pages/forms/OutsourceFormPage';

/** 打开外协录入整页表单（需求③：弹窗改整页） */
function openModal() {
  render(<OutsourceFormPage contractId={1} recordId={null} onExit={() => {}} />);
  screen.getByText(/外协录入/);
}

describe('外协录入弹窗 · 旧粘贴区已下线', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockReturnValue([]);
    window.api.ai.parseWorkload.mockReset();
    window.api.ai.parseWorkload.mockResolvedValue({ rows: [], hints: [], dateCandidate: null });
  });

  test('整页表单里没有解析长文本框', () => {
    openModal();
    expect(screen.queryByPlaceholderText('把外协单位发来的工作量粘贴到这里')).toBeNull();
    expect(document.querySelector('.outsource-parse-textarea')).toBeNull();
    // ⚠️ 页面里唯一合法的 textarea 是既有的「备注」字段
    const textareas = Array.from(document.querySelectorAll('.pageform-fields textarea'));
    expect(textareas).toHaveLength(1);
  });

  test('页面里没有任何说明 / 提示 / 统计文字', () => {
    openModal();
    const page = document.querySelector('.pageform');
    expect(page.textContent).not.toContain('解析只读这段文字');
    expect(page.textContent).not.toContain('解析完成');
    expect(page.textContent).not.toContain('没有读懂');
    expect(page.textContent).not.toContain('已把');
  });

  test('没有【清空】/【重新解析】按钮', () => {
    openModal();
    expect(screen.queryByRole('button', { name: '清空' })).toBeNull();
    expect(screen.queryByRole('button', { name: '重新解析' })).toBeNull();
  });

  test('工具条里有【解析】（仍开独立小弹窗）', () => {
    openModal();
    expect(screen.getByRole('button', { name: '解析' })).toBeTruthy();
  });
});
