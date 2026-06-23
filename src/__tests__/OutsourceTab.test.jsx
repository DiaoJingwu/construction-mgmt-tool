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
    { id: 1, contract_id: 1, outsourcer: '华润安装', order_date: '2026-03-01', remark: '', total_amount: 8500, created_at: '' },
  ];

  const mockItems = {
    1: [
      { id: 1, order_id: 1, category: '设备安装费', name: '枪机安装调试', spec: '', unit: '台', quantity: 10, unit_price: 500, total_price: 5000 },
      { id: 2, order_id: 1, category: '安装耗材费', name: '电源线', spec: 'RVV2*1.5', unit: '米', quantity: 500, unit_price: 2.9, total_price: 1450 },
    ],
  };

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM outsource_orders')) return mockOrders;
      if (sql.includes('outsource_items WHERE')) return mockItems[params?.[0]] || [];
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('shows outsource cards', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    await screen.findByText('华润安装');
    expect(screen.getByText('8,500')).toBeInTheDocument();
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
});
