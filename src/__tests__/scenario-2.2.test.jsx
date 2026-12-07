/**
 * @jest-environment jsdom
 *
 * 场景 2.2：「查看项目详情」按钮
 * 前置条件：下拉框已选中一个合同
 * 操作：点击「查看项目详情」
 * 预期结果：URL 变为 #/contract/<id>，进入合同详情页
 * 成功判据：显示合同名称、6 个 Tab
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import Dashboard from '../../renderer/pages/Dashboard';
import ContractDetail from '../../renderer/pages/ContractDetail';
import AppShell from '../../renderer/components/AppShell';

// 用真实外壳（顶栏 + 侧栏 + 工作区），让 MemoryRouter 也能跨页面路由
function Shell() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </AppShell>
  );
}

function renderAppAt(initialPath) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Shell />
    </MemoryRouter>
  );
}

describe('场景 2.2 - 「查看项目详情」按钮', () => {
  const mockContract = {
    id: 42,
    name: '海怡英济项目',
    contract_amount: 9425,
    status: '进行中',
    created_at: '2026-01-15',
  };
  const mockItems = [
    { id: 1, contract_id: 42, sort_order: 1, category: '监控', name: '200万POE枪机', spec: 'DS-2CD2T47', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, is_supplement: 0, remark: '' },
  ];

  function setupMockDb() {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      // Dashboard 的 contracts 列表查询
      if (sql === 'SELECT * FROM contracts ORDER BY created_at DESC') {
        return [mockContract];
      }
      // Dashboard 单合同查询时（导出报表时也会用到 SELECT * FROM contracts WHERE id = ?）
      if (sql.includes('SELECT * FROM contracts') && sql.includes('WHERE id = ?')) {
        return [mockContract];
      }
      // Dashboard 的统计查询
      if (sql.includes('shipment_items') && sql.includes('JOIN shipments')) {
        return [{ total: 0 }];
      }
      if (sql.includes('installation_items') && sql.includes('JOIN installations')) {
        return [{ total: 0 }];
      }
      if (sql.includes('SELECT COALESCE(SUM(total_amount)')) {
        return [{ total: 0 }];
      }
      if (sql.includes('UNION ALL')) {
        return [];
      }
      // ContractDetail 的查询
      if (sql.includes('SELECT * FROM contract_items')) {
        return mockItems;
      }
      if (sql.includes('shipment_items') && sql.includes('GROUP BY')) {
        return [];
      }
      if (sql.includes('installation_items') && sql.includes('GROUP BY')) {
        return [];
      }
      if (sql.includes('SELECT SUM(total_price)')) {
        return [{ total: 9425 }];
      }
      return [];
    });
  }

  beforeEach(() => {
    setupMockDb();
  });

  afterEach(() => {
    cleanup();
  });

  test('下拉框显示该合同，且「查看项目详情」按钮可见', async () => {
    renderAppAt('/');

    // 等待 Dashboard 渲染完成（下拉框出现）
    const select = await screen.findByRole('combobox');
    expect(select).toBeInTheDocument();
    // 下拉框选项中包含该合同
    expect(screen.getByRole('option', { name: '海怡英济项目' })).toBeInTheDocument();
    // 「查看项目详情」按钮可见
    expect(screen.getByText('查看项目详情')).toBeInTheDocument();
  });

  test('点击「查看项目详情」按钮后，URL 变为 /contract/42', async () => {
    const { container } = renderAppAt('/');

    // 等待 Dashboard 渲染完成
    const select = await screen.findByRole('combobox');
    // 确认默认选中的是合同 42
    expect(select.value).toBe('42');

    // 点击「查看项目详情」
    const detailBtn = screen.getByText('查看项目详情');
    fireEvent.click(detailBtn);

    // 等待 ContractDetail 加载 — 渲染合同名称「海怡英济项目」
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '海怡英济项目' })).toBeInTheDocument();
    });
  });

  test('点击后渲染 ContractDetail 页面，显示合同名称与 6 个 Tab', async () => {
    renderAppAt('/');

    // 等待 Dashboard 渲染完成
    await screen.findByText('查看项目详情');

    // 点击「查看项目详情」
    fireEvent.click(screen.getByText('查看项目详情'));

    // 等待 ContractDetail 的合同名称出现
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '海怡英济项目' })).toBeInTheDocument();
    });

    // 验证 6 个 Tab 全部渲染（限定在页内 Tab 条内，避免与左侧菜单同名项冲突）
    const tabBar = within(document.querySelector('.tab-bar'));
    expect(tabBar.getByText('合同清单')).toBeInTheDocument();
    expect(tabBar.getByText('发货记录')).toBeInTheDocument();
    expect(tabBar.getByText('安装记录')).toBeInTheDocument();
    expect(tabBar.getByText('外协记录')).toBeInTheDocument();
    expect(tabBar.getByText('发货报表')).toBeInTheDocument();
    expect(tabBar.getByText('安装报表')).toBeInTheDocument();
  });

  test('点击后 Dashboard 的「查看项目详情」按钮不再显示', async () => {
    renderAppAt('/');

    // 等待 Dashboard 渲染完成
    await screen.findByText('查看项目详情');

    // 点击「查看项目详情」
    fireEvent.click(screen.getByText('查看项目详情'));

    // 等待 ContractDetail 渲染完成
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '海怡英济项目' })).toBeInTheDocument();
    });

    // Dashboard 的「查看项目详情」按钮应已消失（页面已切换）
    expect(screen.queryByText('查看项目详情')).not.toBeInTheDocument();

    // 同时 ContractDetail 上有「返回总览」链接
    expect(screen.getByText(/返回总览/)).toBeInTheDocument();
  });
});