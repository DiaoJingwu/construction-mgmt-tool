/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import InstallationsTab from '../../renderer/components/InstallationsTab';

const mockItems = [
  { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250 },
  { id: 2, name: '支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 35, total_price: 350 },
];

describe('InstallationsTab - empty state', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockReturnValue([]);
  });

  test('shows empty state', () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    expect(screen.getByText(/暂无安装记录/)).toBeInTheDocument();
  });
});

describe('InstallationsTab - with records', () => {
  const mockInstallations = [
    { id: 1, contract_id: 1, record_date: '2026-02-20', customer_confirmed: 1, remark: '一期', created_at: '2026-02-20 10:00' },
    { id: 2, contract_id: 1, record_date: '2026-04-10', customer_confirmed: 0, remark: '', created_at: '2026-04-10 14:00' },
  ];

  const mockInstallItems = {
    1: [{ id: 1, item_id: 1, quantity: 4, remark: 'A栋', name: '枪机', spec: 'DS-2CD', unit: '台' }],
    2: [{ id: 2, item_id: 2, quantity: 2, remark: 'B栋', name: '支架', spec: 'DS-1212', unit: '个' }],
  };

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM installations WHERE')) return mockInstallations;
      if (sql.includes('FROM installation_items ii')) {
        return mockInstallItems[params?.[0]] || [];
      }
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('shows installation cards', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('2026-02-20');
    expect(screen.getByText('2026-04-10')).toBeInTheDocument();
  });

  test('shows confirm button for unconfirmed', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    // 卡片上无操作按钮，需先点击待确认卡片打开详情弹窗
    const pendingCard = (await screen.findByText('2026-04-10')).closest('.card');
    fireEvent.click(pendingCard);
    await screen.findByText(/安装详情/);
    const modal = document.querySelector('.modal-content');
    expect(within(modal).getByText(/上传 PDF 确认/)).toBeInTheDocument();
  });
});
