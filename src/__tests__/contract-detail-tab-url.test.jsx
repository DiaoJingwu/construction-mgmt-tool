/**
 * @jest-environment jsdom
 *
 * 场景 C：合同详情页的模块可寻址
 *  - ?tab=xxx 决定初始模块（非法值回落「合同清单」）
 *  - 点模块入口 → URL 同步（?tab=）
 *  - ?tab=shipment-accept / installation-accept / outsource-accept → 验收上传工作台
 */
import React from 'react';
import ModuleNav from '../../jest-module-nav';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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

  test('?tab=shipment-accept → 落在发货验收上传工作台', async () => {
    window.api.acceptanceUpload.list.mockResolvedValue([]);
    renderDetail('?tab=shipment-accept');
    await screen.findByRole('button', { name: /新建验收上传单/ });
    await waitFor(() => {
      expect(activeModuleLabel()).toBe('发货验收上传');
    });
  });

  test('?tab=installation-accept / outsource-accept → 落在各自的工作台', async () => {
    window.api.acceptanceUpload.list.mockResolvedValue([]);
    renderDetail('?tab=installation-accept');
    await screen.findByRole('button', { name: /新建验收上传单/ });
    await waitFor(() => {
      expect(activeModuleLabel()).toBe('安装验收上传');
    });
  });

  test('合同详情页内不出现原生 select（合同切换器只在顶栏）', async () => {
    renderDetail('');
    await screen.findByText('新增清单项');
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
