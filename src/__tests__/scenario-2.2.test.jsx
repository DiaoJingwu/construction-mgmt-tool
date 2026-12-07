/**
 * @jest-environment jsdom
 *
 * 场景 2.2：从左侧导航进入合同详情页
 *
 * 前置条件：顶栏已选中一个合同
 * 操作：点击左侧「合同清单」
 * 预期结果：URL 变为 /contract/<id>?tab=items，进入合同详情页，直接渲染清单内容
 * 成功判据：
 *   - 左侧「合同清单」为选中态
 *   - 清单数据直接可见（无页内 Tab 条中转）
 *   - 页面不再出现页眉（项目名标题）/「返回总览」/「编辑项目信息」/「删除项目」
 *     —— 这些与顶栏、侧栏、项目管理页重复，已按「同一功能全站只保留一个主入口」收敛
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import Dashboard from '../../renderer/pages/Dashboard';
import ContractDetail from '../../renderer/pages/ContractDetail';
import AppShell from '../../renderer/components/AppShell';

/** 把当前路由（含查询串）暴露到 DOM，便于断言 URL */
function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname + location.search}</span>;
}

// 用真实外壳（顶栏 + 侧栏 + 工作区），让 MemoryRouter 也能跨页面路由
function Shell() {
  return (
    <AppShell>
      <LocationProbe />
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

describe('场景 2.2 - 从左侧导航进入合同详情页', () => {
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
      // Dashboard / 顶栏切换器的合同列表查询
      if (sql === 'SELECT * FROM contracts ORDER BY created_at DESC') {
        return [mockContract];
      }
      // ContractDetail 的合同查询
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

  /**
   * 合同上下文选中项落定（列表加载完成）后，侧栏合同相关项才解除禁用态。
   * 这是上下文 effect → 重渲染的时序，需要显式等待。
   */
  async function waitForSidebarReady() {
    await waitFor(() => {
      expect(screen.getByText('合同清单').closest('button')).not.toHaveAttribute('aria-disabled');
    });
  }

  test('顶栏下拉框显示该合同', async () => {
    renderAppAt('/');

    const select = await screen.findByRole('combobox');
    expect(select).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '海怡英济项目' })).toBeInTheDocument();
    // 默认选中唯一合同
    expect(select.value).toBe('42');
  });

  test('点击左侧「合同清单」→ URL 变为 /contract/42?tab=items', async () => {
    renderAppAt('/');
    await screen.findByRole('combobox');
    await waitForSidebarReady();

    fireEvent.click(screen.getByText('合同清单'));

    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/contract/42?tab=items');
    });
  });

  test('进入后直接渲染清单内容，左侧「合同清单」为选中态', async () => {
    renderAppAt('/');
    await screen.findByRole('combobox');
    await waitForSidebarReady();

    fireEvent.click(screen.getByText('合同清单'));

    expect(await screen.findByText('200万POE枪机')).toBeInTheDocument();
    const active = document.querySelectorAll('.sidebar-item.active');
    expect(active.length).toBe(1);
    expect(active[0].textContent).toContain('合同清单');
  });

  test('重复入口已移除：无页眉 / 无返回总览 / 无页内 Tab 条', async () => {
    renderAppAt('/');
    await screen.findByRole('combobox');
    await waitForSidebarReady();

    fireEvent.click(screen.getByText('合同清单'));
    await screen.findByText('200万POE枪机');

    expect(document.querySelector('.page-header')).toBeNull();
    expect(document.querySelector('.tab-bar')).toBeNull();
    expect(screen.queryByText(/返回总览/)).not.toBeInTheDocument();
    expect(screen.queryByText('编辑项目信息')).not.toBeInTheDocument();
    expect(screen.queryByText('删除项目')).not.toBeInTheDocument();
  });
});
