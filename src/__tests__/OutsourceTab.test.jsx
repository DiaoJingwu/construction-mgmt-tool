/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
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

  test('shows outsource cards', async () => {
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

  test('opens batch export modal on button click', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    await screen.findByText('华润安装');
    fireEvent.click(screen.getByText(/导出外协明细表/));
    expect(screen.getByText(/选择外协记录/)).toBeInTheDocument();
  });

  test('batch modal shows order rows with checkboxes', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    await screen.findByText('华润安装');
    fireEvent.click(screen.getByText(/导出外协明细表/));
    // Both order companies appear (one in card + one in modal = duplicates OK with getAllByText)
    expect(screen.getAllByText('华润安装').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('中劲建工').length).toBeGreaterThanOrEqual(2);
    // Checkboxes should be present
    const checkboxes = document.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes.length).toBeGreaterThanOrEqual(3);
  });

  test('select-all toggles all valid orders', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    await screen.findByText('华润安装');
    fireEvent.click(screen.getByText(/导出外协明细表/));
    const checkboxes = document.querySelectorAll('input[type="checkbox"]');
    // First checkbox is select-all
    expect(checkboxes[0].checked).toBe(false);
    fireEvent.click(checkboxes[0]);
    // After select-all, row checkboxes should be checked
    const rowCheckboxes = document.querySelectorAll('tbody input[type="checkbox"]');
    expect(rowCheckboxes[0].checked).toBe(true);
    expect(rowCheckboxes[1].checked).toBe(true);
  });

  test('export button disabled when nothing selected', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    await screen.findByText('华润安装');
    fireEvent.click(screen.getByText(/导出外协明细表/));
    const exportBtn = screen.getByRole('button', { name: '导出明细表' });
    expect(exportBtn).toBeDisabled();
  });

  test('export calls IPC with selected order ids', async () => {
    window.api.excel.generateOutsourceDetail.mockResolvedValue('/fake/path.xlsx');
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    await screen.findByText('华润安装');
    fireEvent.click(screen.getByText(/导出外协明细表/));
    // Check the first order
    const rowCheckboxes = document.querySelectorAll('tbody input[type="checkbox"]');
    fireEvent.click(rowCheckboxes[0]);
    // Click export
    const exportBtn = screen.getByRole('button', { name: '导出明细表' });
    expect(exportBtn).not.toBeDisabled();
    fireEvent.click(exportBtn);
    expect(window.api.excel.generateOutsourceDetail).toHaveBeenCalledWith({
      contractId: 1,
      orderIds: [1],
    });
  });
});
