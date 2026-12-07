/**
 * @jest-environment jsdom
 *
 * 场景 A：应用外壳（通栏顶栏 + 深色侧栏 + 自适应工作区）
 *  - 顶栏：品牌名 + 全局项目切换器（原生 select，空库时不渲染 select）
 *  - 侧栏：业务模块树（9 个一级项 + 3 个可折叠二级分组）、激活态、合同相关项禁用态
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import AppShell from '../../renderer/components/AppShell';
import Dashboard from '../../renderer/pages/Dashboard';

const CONTRACTS = [
  { id: 1, name: '海怡英济项目', contract_amount: 100000, status: '进行中', created_at: '2026-01-15' },
  { id: 2, name: '阳光花园项目', contract_amount: 200000, status: '进行中', created_at: '2026-02-10' },
];

function setupMocks(contracts = CONTRACTS) {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return contracts;
    return [];
  });
}

/** 把当前路由（含查询串）暴露到 DOM，便于断言 URL 同步 */
function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname + location.search}</span>;
}

function renderShell(initialPath = '/') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AppShell>
        <LocationProbe />
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/contracts" element={<div>项目管理页</div>} />
          <Route path="/contract/:id" element={<div>合同详情页</div>} />
        </Routes>
      </AppShell>
    </MemoryRouter>
  );
}

describe('场景 A · 应用外壳', () => {
  beforeEach(() => setupMocks());
  afterEach(() => { window.api.db.query.mockReset(); });

  test('顶栏渲染品牌名与项目切换器，切换器选项来自 contract:list', async () => {
    renderShell('/');
    expect(screen.getByText('智慧工地项目管理工具')).toBeInTheDocument();

    const select = await screen.findByRole('combobox');
    const options = within(select).getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0].textContent).toBe('海怡英济项目');
    expect(options[1].textContent).toBe('阳光花园项目');
  });

  test('空库时不渲染 combobox（只显示占位文案）', async () => {
    setupMocks([]);
    renderShell('/');
    await waitFor(() => {
      expect(screen.getByText('暂无项目')).toBeInTheDocument();
    });
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  test('切换顶栏项目 → URL 写入 ?contractId=', async () => {
    renderShell('/');
    const select = await screen.findByRole('combobox');
    fireEvent.change(select, { target: { value: '2' } });
    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toContain('contractId=2');
    });
  });

  test('侧栏渲染 9 个一级菜单项与 3 个可折叠分组', async () => {
    renderShell('/');
    await screen.findByRole('combobox');

    // 一级项
    ['总览', '合同清单', '发货管理', '安装管理', '外协管理', '项目账号管理', '发货报表', '安装报表', '项目管理']
      .forEach(label => expect(screen.getByText(label)).toBeInTheDocument());

    // 二级项（默认展开）
    ['发货记录', '发货验收上传', '安装记录', '安装验收上传', '外协记录', '外协结算上传']
      .forEach(label => expect(screen.getByText(label)).toBeInTheDocument());

    // 分组可折叠
    fireEvent.click(screen.getByText('发货管理'));
    expect(screen.queryByText('发货记录')).toBeNull();
    expect(screen.getByText('安装记录')).toBeInTheDocument();
  });

  test('侧栏激活态随路由变化（当前选中状态）', async () => {
    renderShell('/contract/1?tab=shipments');
    await screen.findByRole('combobox');
    const active = document.querySelectorAll('.sidebar-item.active');
    expect(active.length).toBe(1);
    expect(active[0].textContent).toContain('发货记录');
  });

  test('无当前合同时，合同相关菜单项渲染为禁用态', async () => {
    setupMocks([]);
    renderShell('/');
    await waitFor(() => {
      expect(screen.getByText('暂无项目')).toBeInTheDocument();
    });
    const disabled = document.querySelectorAll('.sidebar-item[aria-disabled="true"]');
    expect(disabled.length).toBeGreaterThan(0);
  });
});
