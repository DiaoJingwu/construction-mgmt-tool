/**
 * @jest-environment jsdom
 *
 * 场景 C：合同详情页的 Tab 可寻址 + 上传视图筛选
 *  - ?tab=xxx 决定初始 Tab（非法值回落「合同清单」）
 *  - 点 Tab → URL 同步（?tab=，且清掉上传视图筛选）
 *  - ?filter=pending-confirm → 发货记录只显示待确认记录，且工具条出现可清除的筛选标记
 */
import React from 'react';
import ModuleNav from '../../jest-module-nav';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';

const mockContract = {
  id: 1, name: '海怡英济项目', contract_amount: 9425, status: '进行中', created_at: '2026-06-22',
};
const mockItems = [
  { id: 1, contract_id: 1, sort_order: 1, category: '监控', name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 500, total_price: 5000, is_supplement: 0, remark: '' },
];

function setupMocks(shipments = []) {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return [mockContract];
    if (sql.includes('SELECT * FROM contract_items')) return mockItems;
    if (sql.includes('FROM shipments')) return shipments;
    if (sql.includes('FROM installations')) return [];
    if (sql.includes('outsource_orders')) return [];
    return [];
  });
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname + location.search}</span>;
}

function renderDetail(search = '') {
  return render(
    <MemoryRouter initialEntries={[`/contract/1${search}`]}>
      <ModuleNav />
      <LocationProbe />
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

function activeModuleLabel() {
  const active = document.querySelector('.module-nav-item.active');
  return active ? active.textContent : null;
}

describe('场景 C · 合同详情 Tab 可寻址', () => {
  beforeEach(() => setupMocks());
  afterEach(() => { window.api.db.query.mockReset(); });

  test('?tab=shipments → 直接落在发货记录模块', async () => {
    renderDetail('?tab=shipments');
    await screen.findByText(/暂无发货记录/);
    await waitFor(() => {
      expect(activeModuleLabel()).toBe('发货记录');
    });
  });

  test('?tab=非法值 → 回落「合同清单」', async () => {
    renderDetail('?tab=not-exist');
    await screen.findByText('新增清单项');
    await waitFor(() => {
      expect(activeModuleLabel()).toBe('合同清单');
    });
  });

  test('点模块入口 → URL 同步 ?tab=', async () => {
    renderDetail('');
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('安装记录'));
    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toContain('tab=installations');
    });
    expect(activeModuleLabel()).toBe('安装记录');
  });

  test('?filter=pending-confirm → 只显示待确认记录 + 工具条出现可清除的筛选标记', async () => {
    const shipments = [
      { id: 1, contract_id: 1, record_date: '2026-06-10', doc_no: 'SH-001', customer_confirmed: 0, remark: '', created_at: '2026-06-10 10:00' },
      { id: 2, contract_id: 1, record_date: '2026-06-11', doc_no: 'SH-002', customer_confirmed: 1, remark: '', created_at: '2026-06-11 10:00' },
    ];
    setupMocks(shipments);
    renderDetail('?tab=shipments&filter=pending-confirm');
    await screen.findByText('SH-001');

    // 只剩待确认的那条
    await waitFor(() => {
      expect(screen.getByText('SH-001')).toBeInTheDocument();
    });
    expect(screen.queryByText('SH-002')).toBeNull();

    // 筛选标记可清除
    const chip = document.querySelector('.filter-chip');
    expect(chip).toBeTruthy();
    expect(chip.textContent).toContain('仅待确认');
    fireEvent.click(within(chip).getByRole('button', { name: '清除筛选' }));
    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).not.toContain('filter=');
    });
  });

  test('合同详情页内不出现原生 select（合同切换器只在顶栏）', async () => {
    renderDetail('');
    await screen.findByText('新增清单项');
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
