/**
 * @jest-environment jsdom
 *
 * 发货「发货单号」→「备注」改造（渲染层）。
 *
 * 覆盖：
 *  - 表单 label 是「备注」，不再出现「发货单号」
 *  - 提交时写 header.remark（payload 里不再有 docNo）
 *  - 编辑态预填读 shipment.remark
 *  - 卡片 / 抽屉标题展示 remark
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import ShipmentCard from '../../renderer/components/ShipmentCard';

const mockItems = [
  { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250 },
];

function mockShipmentQueries(shipments = []) {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) return shipments;
    if (sql.includes('FROM shipment_items si')) return [];
    if (sql.includes('attachments')) return [];
    return [];
  });
}

describe('发货表单 · 备注字段', () => {
  beforeEach(() => {
    mockShipmentQueries([]);
    global.resetWriteMocks();
  });

  test('表单标签是「备注」，不再有「发货单号」', async () => {
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    fireEvent.click(screen.getByText(/^记录发货$/));
    await screen.findByText(/发货录入/);

    // 断言收敛到录入弹窗内（列表表格里也有「备注」列）
    const modal = screen.getByText(/发货录入/).closest('.modal-content');
    expect(within(modal).getByText('备注')).toBeInTheDocument();
    expect(within(modal).queryByText('发货单号')).not.toBeInTheDocument();
  });

  test('保存时把内容写进 header.remark（payload 里不再有 docNo）', async () => {
    const createMock = global.writeApiMock('shipment.create');
    createMock.mockResolvedValue({ id: 99 });

    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    fireEvent.click(screen.getByText(/^记录发货$/));
    await screen.findByText(/发货录入/);

    fireEvent.change(screen.getByPlaceholderText('可选'), { target: { value: '首批到货说明' } });

    // 从合同清单选一项
    fireEvent.click(screen.getByText(/从合同清单选择/));
    await screen.findByText(/选择合同清单项/);
    const picker = screen.getByText('选择合同清单项').closest('.modal-content');
    const cbs = Array.from(picker.querySelectorAll('tbody input[type="checkbox"]'));
    if (cbs.length > 0) fireEvent.click(cbs[0]);
    const confirms = screen.getAllByRole('button', { name: /^确定$/ });
    fireEvent.click(confirms[confirms.length - 1]);

    await waitFor(() => {
      expect(document.querySelectorAll('input[type="number"]').length).toBeGreaterThanOrEqual(1);
    });
    fireEvent.change(document.querySelectorAll('input[type="number"]')[0], { target: { value: '3' } });

    const saves = screen.getAllByRole('button', { name: /^保存$/ });
    fireEvent.click(saves[saves.length - 1]);

    await waitFor(() => expect(createMock).toHaveBeenCalled());
    const payload = createMock.mock.calls[0][0];
    expect(payload.header.remark).toBe('首批到货说明');
    expect(payload.header.docNo).toBeUndefined();
  });

  test('编辑态预填读 shipment.remark', async () => {
    mockShipmentQueries([
      { id: 1, contract_id: 1, record_date: '2026-01-15', remark: '首批到货说明', customer_confirmed: 0, created_at: '2026-01-15 10:00' },
    ]);

    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('2026-01-15');

    // 编辑入口在列表操作列（抽屉只读）
    fireEvent.click(screen.getAllByRole('button', { name: /^编辑$/ })[0]);

    await screen.findByText(/编辑发货/);
    expect(screen.getByPlaceholderText('可选').value).toBe('首批到货说明');
  });
});

describe('发货展示 · 统一读 remark', () => {
  test('卡片显示 remark', () => {
    render(
      <ShipmentCard
        shipment={{ id: 1, record_date: '2026-06-20', remark: '首批到货说明', customer_confirmed: 0 }}
        summary={{ itemCount: 1, totalQty: 1 }}
        onClick={() => {}}
      />
    );
    expect(screen.getByText('首批到货说明')).toBeInTheDocument();
  });

  test('抽屉标题固定为「发货详情」，remark 仍在摘要信息里', async () => {
    mockShipmentQueries([
      { id: 1, contract_id: 1, record_date: '2026-06-20', remark: '首批到货说明', customer_confirmed: 0, created_at: '' },
    ]);

    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('2026-06-20');

    // 点单行打开只读抽屉
    fireEvent.click(screen.getByTestId('shipment-table').querySelectorAll('tbody tr')[0]);
    expect(await screen.findByText('发货详情')).toBeInTheDocument();
    // remark 不再拼进标题，但仍在抽屉的摘要信息里
    const panel = screen.getByText('发货详情').closest('.record-drawer-panel');
    expect(within(panel).getByText('首批到货说明')).toBeInTheDocument();
  });
});
