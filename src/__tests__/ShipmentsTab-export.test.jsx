/**
 * @jest-environment jsdom
 */
import React from 'react';
import ModuleNav from '../../jest-module-nav';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';

const mockContract = {
  id: 1, name: '测试项目', contract_amount: 10000, status: '进行中',
  contract_no: null, client_name: null, signing_org: null,
  delivery_address: null, contact_person: null, our_rep: null, project_overview: null,
};

const mockItems = [
  { id: 1, contract_id: 1, sort_order: 1, category: '监控', name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, is_supplement: 0, remark: '' },
];

const mockShipments = [
  { id: 101, contract_id: 1, record_date: '2026-06-20', doc_no: 'SH-001', customer_confirmed: 0 },
  { id: 102, contract_id: 1, record_date: '2026-06-21', doc_no: 'SH-002', customer_confirmed: 1 },
];

const mockShipmentItems = {
  101: [{ id: 1, shipment_id: 101, item_id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, quantity: 3, cumulative: 3 }],
  102: [{ id: 2, shipment_id: 102, item_id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, quantity: 5, cumulative: 8 }],
};

function renderContractDetail(contractId = '1') {
  return render(
    <MemoryRouter initialEntries={[`/contract/${contractId}`]}>
      <ModuleNav />
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

function setupMocksWithShipments() {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM contracts WHERE id')) return [mockContract];
    if (sql.includes('SELECT * FROM contract_items WHERE contract_id')) return mockItems;
    if (sql.includes('shipments WHERE contract_id') && sql.includes('ORDER BY')) {
      if (params && params[0] === 1) return mockShipments;
      return [];
    }
    // Shipment items queries
    if (sql.includes('WHERE si.shipment_id = ?')) {
      if (params && params[0] === 101) return mockShipmentItems[101];
      if (params && params[0] === 102) return mockShipmentItems[102];
      return [];
    }
    if (sql.includes('FROM attachments')) return [];
    if (sql.includes('installation_items')) return [];
    if (sql.includes('installations ORDER BY')) return [];
    if (sql.includes('outsource_orders')) return [];
    return [];
  });
}

describe('ShipmentsTab — 导出到货确认单', () => {
  beforeEach(setupMocksWithShipments);

  test('shows 导出到货确认单 button in toolbar when shipments exist', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('发货记录'));

    expect(await screen.findByText('📋 导出到货确认单')).toBeInTheDocument();
  });

  test('clicking 导出到货确认单 opens multi-select modal', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('发货记录'));
    await screen.findByText('📋 导出到货确认单');

    fireEvent.click(screen.getByText('📋 导出到货确认单'));
    expect(await screen.findByText(/选择发货记录/)).toBeInTheDocument();
  });

  test('modal shows shipments with checkboxes', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('发货记录'));
    await screen.findByText('📋 导出到货确认单');

    fireEvent.click(screen.getByText('📋 导出到货确认单'));

    await screen.findByText(/选择发货记录/);
    // SH-001 and SH-002 appear both in cards and modal table
    expect(screen.getAllByText('SH-001').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('SH-002').length).toBeGreaterThanOrEqual(1);
  });

  test('生成确认单 button disabled when nothing selected', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('发货记录'));
    await screen.findByText('📋 导出到货确认单');

    fireEvent.click(screen.getByText('📋 导出到货确认单'));
    await screen.findByText(/选择发货记录/);

    const generateBtn = screen.getByText('生成确认单');
    expect(generateBtn.closest('button')).toBeDisabled();
  });

  test('selecting shipments and clicking generate calls word.generateConfirmation', async () => {
    window.api.word.generateConfirmation.mockClear();
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('发货记录'));
    await screen.findByText('📋 导出到货确认单');

    fireEvent.click(screen.getByText('📋 导出到货确认单'));
    await screen.findByText(/选择发货记录/);

    // Click the 全选 checkbox
    const checkboxes = screen.getAllByRole('checkbox');
    fireEvent.click(checkboxes[0]); // 全选 checkbox

    fireEvent.click(screen.getByText('生成确认单'));

    await waitFor(() => {
      expect(window.api.word.generateConfirmation).toHaveBeenCalledWith({
        contractId: 1,
        shipmentIds: expect.arrayContaining([101, 102]),
      });
    });
  });

  test('ShipmentCard renders 请购单 button when in shipments tab', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('发货记录'));

    const btns = await screen.findAllByText('📋 请购单');
    expect(btns.length).toBe(2); // one per shipment card
  });

  test('clicking 请购单 on a card calls excel.generateRequisition', async () => {
    window.api.excel.generateRequisition.mockClear();
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('发货记录'));

    const btns = await screen.findAllByText('📋 请购单');
    fireEvent.click(btns[0]);

    await waitFor(() => {
      expect(window.api.excel.generateRequisition).toHaveBeenCalledWith({
        contractId: 1,
        shipmentId: expect.any(Number),
      });
    });
  });
});
