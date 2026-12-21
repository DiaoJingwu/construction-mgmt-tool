/**
 * @jest-environment jsdom
 *
 * 外协明细表 · 合计行与弹窗定宽（定稿第七版）
 *
 * 覆盖：合计数字对在金额列下方；弹窗总宽 795px、内容区左右 16px；
 *       工具条按钮顺序与「只有保存是主按钮」。
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import OutsourceTab from '../../renderer/components/OutsourceTab';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CSS = fs.readFileSync(path.join(ROOT, 'renderer', 'styles', 'global.css'), 'utf-8');

function openModal() {
  render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
  fireEvent.click(screen.getByText(/记录外协/));
  screen.getByText(/外协录入/);
}

describe('外协明细表 · 合计行与弹窗定宽', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockReturnValue([]);
  });

  test('合计数字落在金额列下方（第 7 格）', () => {
    openModal();
    const footCells = document.querySelectorAll('.outsource-grid tfoot td');
    // 6 格跨过 复选框/行号/类别/项目名称/数量/单价 → 第 7 格是金额列
    expect(footCells[0].getAttribute('colspan')).toBe('6');
    expect(footCells[1].textContent).toBe('0');
    expect(footCells[2].getAttribute('colspan')).toBe('3');
  });

  test('弹窗总宽 795px、内容区左右 16px（样式契约）', () => {
    expect(CSS).toContain('.outsource-modal');
    // 总宽 795px
    expect(CSS).toMatch(/\.outsource-modal\s*\{[^}]*max-width:\s*795px/);
    // 左右 16px（--space-4）
    expect(CSS).toMatch(/\.outsource-modal\s*>[^{]*\{[^}]*margin-left:\s*var\(--space-4\)/);
    expect(CSS).toMatch(/\.outsource-modal\s*>[^{]*\{[^}]*margin-right:\s*var\(--space-4\)/);
  });

  test('工具条顺序：下载模板 / 从Excel导入 / 添加一行 / 批量删除 / 解析', () => {
    openModal();
    const labels = Array.from(
      document.querySelectorAll('.picker-subhead-actions button')
    ).map((b) => b.textContent.trim());
    expect(labels).toEqual(['下载模板', '从Excel导入', '添加一行', '批量删除', '解析']);
  });

  test('弹窗里只有【保存】是实色主按钮', () => {
    openModal();
    const modal = document.querySelector('.modal-content');
    const primary = modal.querySelectorAll('.btn-primary');
    expect(primary).toHaveLength(1);
    expect(primary[0].textContent.trim()).toBe('保存');
  });
});
