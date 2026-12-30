/**
 * @jest-environment jsdom
 *
 * 场景 A：应用外壳（通栏顶栏 + 深色侧栏 + 自适应工作区）
 *  - 顶栏：品牌名 + 全局项目切换器（原生 select，空库时不渲染 select）
 *  - 侧栏：业务模块树（9 个一级项 + 3 个可折叠二级分组）、激活态、合同相关项禁用态
 *  - 侧栏收起（需求⑤，2026-12-30 改版）：开关固定底端（菜单区 .sidebar-scroll 自滚、
 *    开关在 .sidebar-foot 内不随滚动消失）、localStorage sidebar.collapsed 持久化与
 *    非法值回落、收起态一级只显图标（aria-label 兜名）、二级子项悬停浮出文字标签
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

const SIDEBAR_KEY = 'sidebar.collapsed';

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
  beforeEach(() => {
    setupMocks();
    window.localStorage.removeItem(SIDEBAR_KEY);
  });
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

  test('侧栏渲染 9 个一级菜单项与 3 个可折叠分组（展开态默认）', async () => {
    renderShell('/');
    await screen.findByRole('combobox');

    // 默认展开态（无 localStorage 记录）
    expect(document.querySelector('.sidebar.collapsed')).toBeNull();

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

  /* ---- 需求⑤：侧栏收起 ---- */

  test('收起开关固定侧栏底端：菜单区自滚、开关在 .sidebar-foot 内恒可见；点收起落 localStorage=1、点展开回落 0，DOM 同步切类', async () => {
    renderShell('/');
    await screen.findByRole('combobox');

    const sidebar = document.querySelector('.sidebar');
    const toggle = screen.getByRole('button', { name: '收起侧栏' });
    // 2026-12-30 改版：开关不在顶部，而是固定在底端 .sidebar-foot（推翻旧「侧栏内第一个按钮」）
    expect(sidebar.querySelector('.sidebar-foot')).toContainElement(toggle);
    expect(sidebar.querySelector('button')).not.toBe(toggle);
    // 菜单项全部在独立滚动区里，不随开关一起被钉住
    const scroll = sidebar.querySelector('.sidebar-scroll');
    expect(scroll).not.toBeNull();
    expect(scroll).toContainElement(screen.getByText('总览'));
    expect(scroll).not.toContainElement(toggle);

    fireEvent.click(toggle);
    expect(document.querySelector('.sidebar.collapsed')).not.toBeNull();
    expect(window.localStorage.getItem(SIDEBAR_KEY)).toBe('1');
    // 收起态：一级项只显图标，可访问名由 aria-label 兜底（文字不丢）
    expect(document.querySelector('.sidebar-item[aria-label="总览"]')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '展开侧栏' }));
    expect(document.querySelector('.sidebar.collapsed')).toBeNull();
    expect(window.localStorage.getItem(SIDEBAR_KEY)).toBe('0');
  });

  test('启动时读 sidebar.collapsed=1 → 直接渲染为收起态（下次启动保持）', async () => {
    window.localStorage.setItem(SIDEBAR_KEY, '1');
    renderShell('/');
    await screen.findByRole('combobox');
    expect(document.querySelector('.sidebar.collapsed')).not.toBeNull();
  });

  test('sidebar.collapsed 非法值静默回落展开态', async () => {
    window.localStorage.setItem(SIDEBAR_KEY, 'yes-please');
    renderShell('/');
    await screen.findByRole('combobox');
    expect(document.querySelector('.sidebar.collapsed')).toBeNull();
  });

  test('收起态：二级子项悬停浮出文字标签，移开即收', async () => {
    window.localStorage.setItem(SIDEBAR_KEY, '1');
    renderShell('/');
    await screen.findByRole('combobox');

    const sub = document.querySelector('.sidebar-item.sub[aria-label="发货记录"]');
    expect(sub).not.toBeNull();
    // 收起态二级恒渲染（含默认折叠的「基础设置」分组子项）
    expect(document.querySelector('.sidebar-item.sub[aria-label="外协单位"]')).not.toBeNull();

    fireEvent.mouseEnter(sub);
    const flyout = document.querySelector('.sidebar-flyout');
    expect(flyout).not.toBeNull();
    expect(flyout.textContent).toBe('发货记录');

    fireEvent.mouseLeave(sub);
    expect(document.querySelector('.sidebar-flyout')).toBeNull();
  });

  test('收起态：点击分组标题 = 展开侧栏（并恢复完整导航）', async () => {
    window.localStorage.setItem(SIDEBAR_KEY, '1');
    renderShell('/');
    await screen.findByRole('combobox');

    fireEvent.click(document.querySelector('.sidebar-group-toggle[aria-label="发货管理"]'));
    expect(document.querySelector('.sidebar.collapsed')).toBeNull();
    expect(window.localStorage.getItem(SIDEBAR_KEY)).toBe('0');
    expect(screen.getByText('发货记录')).toBeInTheDocument();
  });
});
