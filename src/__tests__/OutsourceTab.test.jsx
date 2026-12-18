/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import OutsourceTab from '../../renderer/components/OutsourceTab';

describe('OutsourceTab - empty state', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockReturnValue([]);
  });

  test('shows empty state', () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    expect(screen.getByText(/暂无外协记录/)).toBeInTheDocument();
  });
});

describe('OutsourceTab - with records', () => {
  const mockOrders = [
    { id: 1, contract_id: 1, outsourcer: '华润安装', order_date: '2026-03-01', remark: '', total_amount: 8500, is_settled: 0, created_at: '' },
    { id: 2, contract_id: 1, outsourcer: '中劲建工', order_date: '2026-03-05', remark: '', total_amount: 3200, is_settled: 1, created_at: '' },
  ];

  const mockItems = {
    1: [
      { id: 1, order_id: 1, category: '设备安装费', name: '枪机安装调试', spec: '', unit: '台', quantity: 10, unit_price: 500, total_price: 5000 },
      { id: 2, order_id: 1, category: '安装耗材费', name: '电源线', spec: 'RVV2*1.5', unit: '米', quantity: 500, unit_price: 2.9, total_price: 1450 },
    ],
    2: [
      { id: 3, order_id: 2, category: '设备安装费', name: '球机安装', spec: '国产', unit: '台', quantity: 3, unit_price: 300, total_price: 900 },
    ],
  };

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('FROM outsource_orders')) return mockOrders;
      if (sql.includes('outsource_items WHERE')) return mockItems[params?.[0]] || [];
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('外协记录显示在表格里', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    await screen.findByText('华润安装');
    expect(screen.getByText(/8,?500/)).toBeInTheDocument();
  });

  test('shows record outsource button', () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    expect(screen.getByText(/记录外协/)).toBeInTheDocument();
  });

  test('opens modal on record button click', () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    fireEvent.click(screen.getByText(/记录外协/));
    expect(screen.getByText(/外协录入/)).toBeInTheDocument();
  });

  test('shows batch export button when records exist', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    await screen.findByText('华润安装');
    expect(screen.getByText(/导出外协明细表/)).toBeInTheDocument();
  });

  test('点行打开只读抽屉，操作列只有 编辑 / 删除', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('outsource-table');

    const row = table.querySelectorAll('tbody tr')[0];
    expect(within(row).getByText('编辑')).toBeInTheDocument();
    expect(within(row).getByText('删除')).toBeInTheDocument();
    // 附件列下线
    expect(within(table).queryByText('附件')).toBeNull();

    fireEvent.click(row);
    const drawer = await screen.findByText(/外协详情/);
    const panel = drawer.closest('.record-drawer-panel');
    expect(panel).toBeTruthy();
    expect(within(panel).queryByText('删除外协记录')).toBeNull();
    expect(within(panel).queryByText('编辑')).toBeNull();
  });
});

describe('OutsourceTab — 导出外协明细表', () => {
  const mockOrders = [
    { id: 1, contract_id: 1, outsourcer: '华润安装', order_date: '2026-03-01', remark: '', total_amount: 8500, is_settled: 0, created_at: '' },
    { id: 2, contract_id: 1, outsourcer: '中劲建工', order_date: '2026-03-05', remark: '', total_amount: 3200, is_settled: 1, created_at: '' },
  ];
  const mockItems = {
    1: [
      { id: 1, order_id: 1, category: '设备安装费', name: '枪机安装调试', spec: '', unit: '台', quantity: 10, unit_price: 500, total_price: 5000 },
    ],
    2: [
      { id: 3, order_id: 2, category: '设备安装费', name: '球机安装', spec: '国产', unit: '台', quantity: 3, unit_price: 300, total_price: 900 },
    ],
  };

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.excel.generateOutsourceDetail.mockClear();
    window.api.excel.generateOutsourceDetail.mockResolvedValue('/fake/path.xlsx');
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('FROM outsource_orders')) return mockOrders;
      if (sql.includes('outsource_items WHERE')) return mockItems[params?.[0]] || [];
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('未勾选任何行时导出按钮禁用', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    const exportBtn = await screen.findByRole('button', { name: '导出外协明细表' });
    expect(exportBtn).toBeDisabled();
  });

  test('勾选后直接导出，不再弹多选窗口', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('outsource-table');

    fireEvent.click(table.querySelectorAll('tbody input[type="checkbox"]')[0]);
    await waitFor(() => expect(screen.getByRole('button', { name: '导出外协明细表' })).not.toBeDisabled());

    fireEvent.click(screen.getByRole('button', { name: '导出外协明细表' }));
    await waitFor(() => {
      expect(window.api.excel.generateOutsourceDetail).toHaveBeenCalledWith({
        contractId: 1,
        orderIds: [1],
      });
    });
    expect(screen.queryByText(/选择外协记录/)).toBeNull();
  });

  test('表头全选后导出带上全部 id', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('outsource-table');

    fireEvent.click(table.querySelector('thead input[type="checkbox"]'));
    await waitFor(() => expect(screen.getByRole('button', { name: '导出外协明细表' })).not.toBeDisabled());

    fireEvent.click(screen.getByRole('button', { name: '导出外协明细表' }));
    await waitFor(() => {
      expect(window.api.excel.generateOutsourceDetail).toHaveBeenCalledWith({
        contractId: 1,
        orderIds: [1, 2],
      });
    });
  });
});

describe('OutsourceTab — 上传入口', () => {
  const mockOrders = [
    { id: 1, contract_id: 1, outsourcer: '华润安装', order_date: '2026-03-01', remark: '', total_amount: 8500, is_settled: 0, created_at: '' },
  ];
  const mockItems = { 1: [] };

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('FROM outsource_orders')) return mockOrders;
      if (sql.includes('outsource_items WHERE')) return mockItems[params?.[0]] || [];
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('上传入口只在新增/编辑弹窗里，且只保留图片（附件入口已下线）', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('outsource-table');

    expect(within(table).queryByTestId('outsource-image-drop-zone')).toBeNull();
    expect(within(table).queryByTestId('outsource-file-drop-zone')).toBeNull();

    fireEvent.click(screen.getByText(/记录外协/));
    await screen.findByText(/外协录入/);
    // ⚠️ v15 改造：弹窗内的图片上传控件已下线 —— 图片改为从关联记录自动拉取
    expect(screen.queryByTestId('outsource-image-drop-zone')).toBeNull();
    // 附件（PDF / Word）上传区下线
    expect(screen.queryByTestId('outsource-file-drop-zone')).toBeNull();
    // 图片区仍在原位（自动取自关联记录）
    expect(screen.getByText(/现场图片（自动取自关联记录）/)).toBeInTheDocument();
  });
});
