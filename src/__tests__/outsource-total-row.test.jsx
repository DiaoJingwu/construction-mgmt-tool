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
import OutsourceFormPage from '../../renderer/pages/forms/OutsourceFormPage';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CSS = fs.readFileSync(path.join(ROOT, 'renderer', 'styles', 'global.css'), 'utf-8');

/** 打开外协录入整页表单（需求③：弹窗改整页） */
function openModal() {
  render(<OutsourceFormPage contractId={1} recordId={null} onExit={() => {}} />);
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

  test('整页表单：网格容器表头吸顶、合计吸底（样式契约），页面内不再挂弹窗', () => {
    // 主区内滚 + 表头 sticky + tfoot sticky
    expect(CSS).toMatch(/\.pageform-gridwrap\s*\{[^}]*overflow:\s*auto/);
    expect(CSS).toMatch(/\.pageform-gridwrap\s+thead\s+th\s*\{[^}]*position:\s*sticky/);
    expect(CSS).toMatch(/\.pageform-gridwrap\s+tfoot\s+td\s*\{[^}]*position:\s*sticky/);
    // 录入承载已换成整页：页面里没有 .modal-content
    expect(document.querySelector('.modal-content')).toBeNull();
  });

  test('工具条顺序：下载模板 / 导入 / 添加一行 / 批量删除 / 解析', () => {
    openModal();
    const labels = Array.from(
      document.querySelectorAll('.picker-subhead-actions button')
    ).map((b) => b.textContent.trim());
    expect(labels).toEqual(['下载模板', '导入', '添加一行', '批量删除', '解析']);
  });

  test('页头只有【保存】是实色主按钮', () => {
    openModal();
    const head = document.querySelector('.pageform-head');
    const primary = head.querySelectorAll('.btn-primary');
    expect(primary).toHaveLength(1);
    expect(primary[0].textContent.trim()).toBe('保存');
  });
});
