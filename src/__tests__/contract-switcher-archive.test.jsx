/**
 * @jest-environment jsdom
 *
 * 归档项目在顶栏切换栏里的呈现
 *
 *  - 归档项目不出现在下拉选项里（选不到）
 *  - 正在查看归档项目时，用灰色「XXX（已归档）」的 disabled option 承接
 *  - 全部项目都归档时，切换栏提示「暂无进行中项目」
 */
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AppShell from '../../renderer/components/AppShell';

const ACTIVE_CONTRACT = { id: 1, name: '进行中项目', status: '进行中' };
const ARCHIVED_CONTRACT = { id: 2, name: '归档项目', status: '归档' };

function setup(contracts) {
  window.api.db.query.mockReset();
  window.api.contract.list.mockReset();
  window.api.contract.list.mockResolvedValue(contracts);
}

function renderApp(initialEntries = ['/']) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <AppShell>
        <div>页面</div>
      </AppShell>
    </MemoryRouter>
  );
}

describe('切换栏 · 归档项目', () => {
  test('归档项目不出现在下拉选项里', async () => {
    setup([ACTIVE_CONTRACT, ARCHIVED_CONTRACT]);
    renderApp();
    const select = await screen.findByRole('combobox');
    const options = within(select).getAllByRole('option');
    expect(options.map(o => o.textContent)).toEqual(['进行中项目']);
  });

  test('默认选中进行中的项目（不是归档项目）', async () => {
    setup([ARCHIVED_CONTRACT, ACTIVE_CONTRACT]);
    renderApp();
    const select = await screen.findByRole('combobox');
    expect(select.value).toBe('1');
  });

  test('全部项目都归档时显示「暂无进行中项目」', async () => {
    setup([ARCHIVED_CONTRACT]);
    renderApp();
    expect(await screen.findByText('暂无进行中项目')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  test('一个项目都没有时仍显示「暂无项目」', async () => {
    setup([]);
    renderApp();
    expect(await screen.findByText('暂无项目')).toBeInTheDocument();
  });

  test('查看归档项目时，切换栏用灰色不可选项承接', async () => {
    setup([ACTIVE_CONTRACT, ARCHIVED_CONTRACT]);
    renderApp(['/contract/2']);
    const select = await screen.findByRole('combobox');
    const options = within(select).getAllByRole('option');
    const archivedOption = options.find(o => o.textContent.includes('已归档'));
    expect(archivedOption).toBeTruthy();
    expect(archivedOption.disabled).toBe(true);
    expect(archivedOption.textContent).toBe('归档项目（已归档）');
    // 进行中项目照常可选
    expect(options.filter(o => !o.disabled).map(o => o.textContent)).toEqual(['进行中项目']);
  });
});
