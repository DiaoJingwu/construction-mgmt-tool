/**
 * @jest-environment jsdom
 *
 * 外协录入弹窗 · 现场图片空态（定稿第七版）
 *
 * 覆盖：标题不带括号注释；没有关联记录时写「未关联安装记录」。
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import OutsourceTab from '../../renderer/components/OutsourceTab';

function openModal() {
  render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
  fireEvent.click(screen.getByText(/记录外协/));
  screen.getByText(/外协录入/);
}

describe('外协录入弹窗 · 现场图片空态', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockReturnValue([]);
  });

  test('标题是「现场图片」，不带括号注释', () => {
    openModal();
    expect(screen.getByText('现场图片')).toBeInTheDocument();
    expect(screen.queryByText(/现场图片（/)).toBeNull();
  });

  test('没有关联记录时写「未关联安装记录」', () => {
    openModal();
    expect(screen.getByText('未关联安装记录')).toBeInTheDocument();
  });
});
