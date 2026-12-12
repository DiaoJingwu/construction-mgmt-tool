/**
 * @jest-environment jsdom
 *
 * 账号管理：统一搜索框 + 删除计数文字
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import CredentialsTab from '../../renderer/components/CredentialsTab';

beforeEach(() => {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation(() => Promise.resolve([]));
  global.resetWriteMocks();
});

test('搜索框是共用的 SearchInput（框内放大镜 + 300px 宽）', async () => {
  render(<CredentialsTab contractId={1} />);
  const input = await screen.findByPlaceholderText('搜索平台/网址/账号/备注...');
  expect(input).toBeInTheDocument();
  expect(input.closest('.search-input-wrap')).toBeTruthy();
  expect(document.querySelector('.search-input-icon')).toBeTruthy();
});

test('不再显示「共 N 个平台 · M 个账号」计数文字', async () => {
  render(<CredentialsTab contractId={1} />);
  await screen.findByPlaceholderText('搜索平台/网址/账号/备注...');
  expect(screen.queryByText(/共 d+ 个平台/)).toBeNull();
  expect(document.querySelector('.credential-count')).toBeNull();
});
