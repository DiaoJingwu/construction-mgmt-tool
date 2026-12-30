/**
 * @jest-environment jsdom
 *
 * 发货记录页（Task 6）：通用表格 + 只读抽屉 + 列表勾选驱动导出
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import ShipmentFormPage from '../../renderer/pages/forms/ShipmentFormPage';

const mockItems = [
  { id: 1, contract_id: 1, sort_order: 1, category: '监控', name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, is_supplement: 0, remark: '' },
];

const mockShipments = [
  { id: 1, contract_id: 1, record_date: '2026-06-20', remark: 'SH-001', customer_confirmed: 0 },
  { id: 2, contract_id: 1, record_date: '2026-06-21', remark: 'SH-002', customer_confirmed: 1 },
];

const mockShipmentItems = {
  1: [{ id: 1, shipment_id: 1, item_id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, quantity: 3, cumulative: 3 }],
  2: [{ id: 2, shipment_id: 2, item_id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, quantity: 5, cumulative: 8 }],
};

function mockShipmentQueries() {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) return mockShipments;
    if (sql.includes('FROM shipment_items si')) return mockShipmentItems[params?.[0]] || [];
    if (sql.includes('FROM attachments')) return [];
    if (sql.includes('shipment_express')) return [];
    if (sql.includes('contact_phone')) return [{ contact_phone: '13800001234' }];
    return [];
  });
}

function renderTab() {
  return render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
}

describe('ShipmentsTab — 勾选导出到货确认单', () => {
  beforeEach(() => {
    mockShipmentQueries();
    window.api.word.generateConfirmation.mockClear();
  });

  test('列表勾选后直接导出到货确认单，不再弹多选窗口', async () => {
    renderTab();

    const table = await screen.findByTestId('shipment-table');
    // 没勾选时导出按钮禁用
    const exportBtn = screen.getByRole('button', { name: /导出到货确认单/ });
    expect(exportBtn).toBeDisabled();

    // 勾选第一行
    fireEvent.click(table.querySelectorAll('tbody input[type="checkbox"]')[0]);
    await waitFor(() => expect(screen.getByRole('button', { name: /导出到货确认单/ })).not.toBeDisabled());

    fireEvent.click(screen.getByRole('button', { name: /导出到货确认单/ }));
    await waitFor(() => {
      expect(window.api.word.generateConfirmation).toHaveBeenCalledWith({
        contractId: 1,
        shipmentIds: [1],
      });
    });
    // 不再出现多选弹窗
    expect(screen.queryByText(/选择发货记录/)).toBeNull();
  });

  test('表头带全选框，全选后导出带上两条 id', async () => {
    renderTab();
    const table = await screen.findByTestId('shipment-table');

    fireEvent.click(table.querySelector('thead input[type="checkbox"]'));
    await waitFor(() => expect(screen.getByRole('button', { name: /导出到货确认单/ })).not.toBeDisabled());

    fireEvent.click(screen.getByRole('button', { name: /导出到货确认单/ }));
    await waitFor(() => {
      expect(window.api.word.generateConfirmation).toHaveBeenCalledWith({
        contractId: 1,
        shipmentIds: [1, 2],
      });
    });
  });

  test('操作列是 编辑 / 删除 / 回填快递单 / 请购单，点行打开只读抽屉', async () => {
    renderTab();

    const table = await screen.findByTestId('shipment-table');
    const row = table.querySelectorAll('tbody tr')[0];
    expect(within(row).getByText('编辑')).toBeInTheDocument();
    expect(within(row).getByText('删除')).toBeInTheDocument();
    expect(within(row).getByText('回填快递单')).toBeInTheDocument();
    expect(within(row).getByText(/请购单/)).toBeInTheDocument();
    // 数量列、附件列下线
    expect(within(table).queryByText('数量')).toBeNull();
    expect(within(table).queryByText('附件')).toBeNull();

    fireEvent.click(row);
    const drawer = await screen.findByText(/发货详情/);
    const panel = drawer.closest('.record-drawer-panel');
    expect(panel).toBeTruthy();
    // 抽屉里没有删除 / 编辑
    expect(within(panel).queryByText('删除发货记录')).toBeNull();
    expect(within(panel).queryByText('编辑')).toBeNull();
  });

  test('备注列固定在操作列前一格', async () => {
    renderTab();
    const table = await screen.findByTestId('shipment-table');
    const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent);
    expect(headers.indexOf('备注')).toBe(headers.indexOf('操作') - 1);
  });

  test('操作列里没有「查看」按钮', async () => {
    renderTab();
    const table = await screen.findByTestId('shipment-table');
    expect(within(table).queryByText('查看')).toBeNull();
  });

  test('图片上传入口在发货录入整页表单里（附件入口已下线），列表内没有上传区', async () => {
    // 需求③（2026-12-30）：新增/编辑改走整页表单路由，上传区随表单搬到 ShipmentFormPage
    const onOpenForm = jest.fn();
    const view = render(
      <ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} onOpenForm={onOpenForm} />
    );
    const table = await screen.findByTestId('shipment-table');

    // 列表里没有上传区
    expect(within(table).queryByTestId('shipment-image-drop-zone')).toBeNull();
    expect(within(table).queryByTestId('shipment-file-drop-zone')).toBeNull();

    // 点「新增」不再就地渲染表单，而是交给路由导航（onOpenForm 由 ContractDetail 注入）
    fireEvent.click(screen.getByText(/^新增$/));
    expect(onOpenForm).toHaveBeenCalled();
    view.unmount();

    // 整页表单里：图片上传区在；附件上传区第 5 轮已下线
    render(<ShipmentFormPage contractId={1} items={mockItems} onExit={() => {}} />);
    await screen.findByText('发货录入');
    expect(screen.getByTestId('shipment-image-drop-zone')).toBeInTheDocument();
    expect(screen.queryByTestId('shipment-file-drop-zone')).toBeNull();
  });

  test('请购单按钮仍在操作列，点击调用 excel.generateRequisition', async () => {
    window.api.excel.generateRequisition.mockClear();
    renderTab();
    const table = await screen.findByTestId('shipment-table');

    const btns = within(table).getAllByText('请购单');
    expect(btns.length).toBe(2);
    fireEvent.click(btns[0]);

    await waitFor(() => {
      expect(window.api.excel.generateRequisition).toHaveBeenCalledWith({
        contractId: 1,
        shipmentId: expect.any(Number),
      });
    });
  });
});
