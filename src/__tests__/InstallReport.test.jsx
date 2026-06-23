/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import InstallReport from '../../renderer/components/InstallReport';

const mockItems = [
  { id: 1, sort_order: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, remark: '' },
];

const mockInstallData = {
  dates: ['2026-02-20', '2026-04-10'],
  items: [
    { item_id: 1, record_date: '2026-02-20', quantity: 4 },
    { item_id: 1, record_date: '2026-04-10', quantity: 4 },
  ],
};

describe('InstallReport', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('DISTINCT record_date')) return mockInstallData.dates.map(d => ({ record_date: d }));
      if (sql.includes('installation_items ii')) return mockInstallData.items;
      return [];
    });
  });

  test('shows cross-table with dynamic date columns', async () => {
    render(<InstallReport contractId={1} items={mockItems} />);
    await screen.findByText('2026-02-20');
    expect(screen.getByText('枪机')).toBeInTheDocument();
    expect(screen.getByText('2026-04-10')).toBeInTheDocument();
  });

  test('shows summary columns', async () => {
    render(<InstallReport contractId={1} items={mockItems} />);
    await screen.findByText('已装合计');
    expect(screen.getByText('已装产值')).toBeInTheDocument();
    expect(screen.getByText('单价')).toBeInTheDocument();
    expect(screen.getByText('总价')).toBeInTheDocument();
  });
});
