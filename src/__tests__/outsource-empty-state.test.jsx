/**
 * @jest-environment jsdom
 *
 * 外协整页表单 · 现场图片展开条（需求③ 弹窗改整页）
 *
 * 覆盖：「现场图片」收进费用明细子标题行右侧展开条，按钮带张数计数，点击切换开合；
 *       没有关联记录时条内写「未关联安装记录」。
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import OutsourceFormPage from '../../renderer/pages/forms/OutsourceFormPage';

function openForm() {
  render(<OutsourceFormPage contractId={1} recordId={null} onExit={() => {}} />);
  screen.getByText(/外协录入/);
}

describe('外协整页表单 · 现场图片展开条', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockReturnValue([]);
  });

  test('展开条按钮是「现场图片（N）▾」，无图时 N=0', () => {
    openForm();
    expect(screen.getByRole('button', { name: /^现场图片（0）/ })).toBeInTheDocument();
  });

  test('没有关联记录时条内写「未关联安装记录」', () => {
    openForm();
    expect(screen.getByText('未关联安装记录')).toBeInTheDocument();
    // 提示文案常驻展开条
    expect(screen.getByText('图片自动拉自关联记录')).toBeInTheDocument();
  });

  test('点展开条按钮切换 open 类名', () => {
    openForm();
    const bar = document.querySelector('.pageform-imgbar');
    expect(bar.className).not.toContain('open');
    fireEvent.click(screen.getByRole('button', { name: /^现场图片（0）/ }));
    expect(document.querySelector('.pageform-imgbar').className).toContain('open');
  });
});
