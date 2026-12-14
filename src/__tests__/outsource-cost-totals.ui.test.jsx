/**
 * @jest-environment jsdom
 *
 * 外协两个成本口径在三个界面的落地：
 *   1. 外协记录页工具栏 → 「外协总提出成本」（= Σ outsource_orders.total_amount，口径不变）
 *   2. 外协结算上传页工具栏 → 「外协总实际发生成本」（= Σ 结算上传单的施工 + 采购）
 *   3. 总览页「外协成本」项 → 数值取外协总实际发生成本
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import OutsourceTab from '../../renderer/components/OutsourceTab';
import AcceptanceWorkbench from '../../renderer/components/AcceptanceWorkbench';
import Dashboard from '../../renderer/pages/Dashboard';

const OUTSOURCE_ORDERS = [
  { id: 1, contract_id: 1, outsourcer: '华润安装', order_date: '2026-06-20', remark: '', total_amount: 2700, is_settled: 1, installation_id: null, installation_date: null },
];

describe('① 外协记录页 · 外协总提出成本', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('FROM outsource_orders')) return OUTSOURCE_ORDERS;
      if (sql.includes('outsource_items WHERE')) return [];
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('工具栏显示「外协总提出成本」，数值 = Σ 外协记录 total_amount', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    await waitFor(() => expect(screen.getByText('华润安装')).toBeInTheDocument());

    expect(screen.getByText(/外协总提出成本/)).toBeInTheDocument();
    // 2,700 = 本项目全部外协记录的 total_amount 之和（口径与改名前完全一致）
    expect(screen.getByText('2,700')).toBeInTheDocument();
  });

  test('旧文案「外协总成本」不再出现', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    await waitFor(() => expect(screen.getByText('华润安装')).toBeInTheDocument());
    expect(screen.queryByText(/外协总成本/)).toBeNull();
  });
});

describe('② 外协结算上传页 · 外协总实际发生成本', () => {
  beforeEach(() => {
    global.resetWriteMocks();
    window.api.acceptanceUpload.list.mockResolvedValue([
      {
        id: 1,
        upload_date: '2026-12-08',
        remark: '外协结算确认',
        total_amount: 2700,
        date_from: '2026-12-01',
        date_to: '2026-12-05',
        record_ids: [11],
        construction_amount: 1000,
        purchase_amount: 500,
        attachments: [],
      },
    ]);
    window.api.acceptanceUpload.actualCostTotal.mockResolvedValue({ total: 1500 });
  });

  test('外协来源：工具栏显示「外协总实际发生成本」与金额', async () => {
    render(<AcceptanceWorkbench contractId={1} sourceType="outsource" />);
    await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());

    expect(screen.getByText(/外协总实际发生成本/)).toBeInTheDocument();
    expect(screen.getByText('1,500')).toBeInTheDocument();
    // 取数走 service / IPC，按项目 + 外协来源过滤
    expect(window.api.acceptanceUpload.actualCostTotal).toHaveBeenCalledWith({
      contractId: 1,
      sourceType: 'outsource',
    });
  });

  test('发货 / 安装验收上传页不出现这个外协口径的合计', async () => {
    render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
    await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());

    expect(screen.queryByText(/外协总实际发生成本/)).toBeNull();
    expect(window.api.acceptanceUpload.actualCostTotal).not.toHaveBeenCalled();
  });
});

describe('③ 总览页 · 外协成本取外协总实际发生成本', () => {
  const contracts = [
    { id: 1, name: '测试项目A', contract_amount: 1000, status: '进行中', created_at: '2026-06-01' },
  ];

  beforeEach(() => {
    global.resetWriteMocks();
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return contracts;
      if (sql.includes('shipment_items')) return [{ total: 0 }];
      if (sql.includes('installation_items')) return [{ total: 0 }];
      if (sql.includes('UNION ALL')) return [];
      return [];
    });
    window.api.acceptanceUpload.actualCostTotal.mockResolvedValue({ total: 1500 });
  });

  test('「外协成本」卡片的数值取外协总实际发生成本', async () => {
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    );
    expect(await screen.findByText('合同金额')).toBeInTheDocument();

    const label = screen.getByText('外协成本');
    const card = label.closest('.stat-card');
    const value = card.querySelector('.value.amber');
    expect(value.textContent).toBe('1,500');
    expect(window.api.acceptanceUpload.actualCostTotal).toHaveBeenCalledWith({
      contractId: 1,
      sourceType: 'outsource',
    });
  });
});
