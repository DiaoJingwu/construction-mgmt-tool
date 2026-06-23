/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import ShipmentReport from '../../renderer/components/ShipmentReport';

const mockItems = [
  { id: 1, sort_order: 1, category: '监控', name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, remark: '' },
  { id: 2, sort_order: 2, category: '监控', name: '支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 35, total_price: 350, remark: '' },
];

const mockShipmentData = {
  dates: ['2026-01-15', '2026-03-15'],
  items: [
    { item_id: 1, record_date: '2026-01-15', quantity: 5 },
    { item_id: 1, record_date: '2026-03-15', quantity: 3 },
    { item_id: 2, record_date: '2026-01-15', quantity: 5 },
  ],
};

describe('ShipmentReport', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('DISTINCT record_date')) return mockShipmentData.dates.map(d => ({ record_date: d }));
      if (sql.includes('shipment_items si')) return mockShipmentData.items;
      return [];
    });
  });

  test('shows cross-table with dynamic date columns', async () => {
    render(<ShipmentReport contractId={1} items={mockItems} />);
    await screen.findByText('2026-01-15');
    expect(screen.getByText('枪机')).toBeInTheDocument();
    expect(screen.getByText('2026-03-15')).toBeInTheDocument();
  });

  test('shows summary columns', async () => {
    render(<ShipmentReport contractId={1} items={mockItems} />);
    await screen.findByText('已发合计');
    expect(screen.getByText('已发产值')).toBeInTheDocument();
    expect(screen.getByText('剩余')).toBeInTheDocument();
  });

  test('shows correct totals', async () => {
    render(<ShipmentReport contractId={1} items={mockItems} />);
    await screen.findByText('8');
    expect(screen.getByText('2,600')).toBeInTheDocument();
  });
});
