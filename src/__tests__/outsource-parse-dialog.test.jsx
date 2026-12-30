/**
 * @jest-environment jsdom
 *
 * 外协录入弹窗 · 【解析】独立小弹窗（定稿第七版）
 *
 * 覆盖：工具条【解析】只开弹窗不解析；弹窗宽度固定 460px、文本框 428×170（token 重调后）；
 *       点弹窗内【解析】才执行；覆盖已有明细前弹确认；关闭后不留任何提示。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import OutsourceFormPage from '../../renderer/pages/forms/OutsourceFormPage';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CSS = fs.readFileSync(path.join(ROOT, 'renderer', 'styles', 'global.css'), 'utf-8');

const PARSED = {
  rows: [
    { category: '设备安装费', name: '球机安装', quantity: 2, unitPrice: 300, amount: 600, remark: '', flags: [] },
    { category: '安装辅材费', name: '网线', quantity: null, unitPrice: null, amount: 150, remark: '含税', flags: [] },
  ],
  hints: [{ level: 'info', text: '解析完成：填入 2 行明细' }],
  dateCandidate: { month: 12, day: 15 },
};

/** 打开外协录入整页表单（需求③：录入本身改整页，解析仍走小弹窗） */
function openModal() {
  render(<OutsourceFormPage contractId={1} recordId={null} onExit={() => {}} />);
  screen.getByText(/外协录入/);
}

function openParseDialog() {
  fireEvent.click(screen.getByRole('button', { name: '解析' }));
  return screen.getByText('解析工作量清单').closest('.modal-content');
}

describe('外协录入弹窗 · 解析独立小弹窗', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockReturnValue([]);
    window.api.ai.parseWorkload.mockReset();
    window.api.ai.parseWorkload.mockResolvedValue(PARSED);
  });

  test('工具条【解析】只开弹窗，不解析', () => {
    openModal();
    openParseDialog();
    expect(window.api.ai.parseWorkload).not.toHaveBeenCalled();
  });

  test('解析弹窗宽度固定 460px、文本框 428×170（样式契约）', () => {
    expect(CSS).toMatch(/\.modal-sm\s*\{\s*max-width:\s*460px/);
    expect(CSS).toMatch(/\.outsource-parse-textarea\s*\{[^}]*width:\s*428px/);
    expect(CSS).toMatch(/\.outsource-parse-textarea\s*\{[^}]*height:\s*170px/);
  });

  test('点弹窗内【解析】才执行，结果写进费用明细表', async () => {
    openModal();
    const dialog = openParseDialog();
    fireEvent.change(dialog.querySelector('textarea'), { target: { value: '球机安装 2*300=600\n网线 150' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '解析' }));

    await waitFor(() => expect(window.api.ai.parseWorkload).toHaveBeenCalled());
    await waitFor(() => {
      expect(document.querySelectorAll('.outsource-grid tbody tr').length).toBe(2);
    });
    // 解析落表后不残留任何编辑态（实机验收反馈：旧编辑格会挂到被替换的行上）
    expect(document.querySelectorAll('.outsource-grid .cell-input')).toHaveLength(0);
  });

  test('覆盖已有明细前弹一次确认', async () => {
    openModal();
    // 先手填一行明细
    fireEvent.click(document.querySelector('[data-cell="0:name"]'));
    fireEvent.change(document.querySelector('[data-cell-input="0:name"]'), { target: { value: '旧明细' } });

    const dialog = openParseDialog();
    fireEvent.change(dialog.querySelector('textarea'), { target: { value: '球机安装 2*300=600' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '解析' }));

    await waitFor(() => expect(screen.getByText('解析结果将覆盖明细')).toBeInTheDocument());
    expect(window.api.ai.parseWorkload).not.toHaveBeenCalled();
  });

  test('关闭后不留任何提示文字', async () => {
    openModal();
    const dialog = openParseDialog();
    fireEvent.change(dialog.querySelector('textarea'), { target: { value: '今天天气不错' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '解析' }));
    await waitFor(() => expect(window.api.ai.parseWorkload).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('解析工作量清单')).toBeNull());
    // 关闭后不留提示（整页表单本身不是弹窗，直接查页面文案）
    expect(document.querySelector('.pageform').textContent).not.toContain('解析完成');
  });
});
