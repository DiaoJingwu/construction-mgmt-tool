/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from '../../renderer/pages/Dashboard';

function renderDashboard() {
  return render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>
  );
}

describe('Dashboard - empty state', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockReturnValue([]);
  });

  test('shows empty state when no contracts exist', async () => {
    renderDashboard();
    expect(await screen.findByText(/暂无项目/)).toBeInTheDocument();
  });

  test('shows new project button in empty state', async () => {
    renderDashboard();
    expect(await screen.findByText(/新建项目/)).toBeInTheDocument();
  });
});

describe('Dashboard - normal state', () => {
  const mockContracts = [
    { id: 1, name: '海怡英济项目', contract_amount: 100000, status: '进行中', created_at: '2026-01-15' },
  ];
  const emptyActivity = [];

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return mockContracts;
      if (sql.includes('shipment_items')) return [{ total: 45000 }];
      if (sql.includes('installation_items')) return [{ total: 25000 }];
      if (sql.includes('outsource_orders')) return [{ total: 15000 }];
      if (sql.includes('UNION ALL')) return emptyActivity;
      return [];
    });
  });

  test('shows contract name and detail link', async () => {
    renderDashboard();
    expect(await screen.findByText('海怡英济项目')).toBeInTheDocument();
    expect(screen.getByText(/查看合同详情/)).toBeInTheDocument();
  });

  test('shows stat cards with correct values', async () => {
    renderDashboard();
    // contract amount, shipment value, install value, outsource cost
    expect(await screen.findByText('100,000')).toBeInTheDocument();
    expect(screen.getByText('45,000')).toBeInTheDocument();
    expect(screen.getByText('25,000')).toBeInTheDocument();
    expect(screen.getByText('15,000')).toBeInTheDocument();
  });

  test('export report button calls generateWorkbook', async () => {
    renderDashboard();
    await screen.findByText('海怡英济项目');
    const btn = screen.getByText('导出项目报表');
    fireEvent.click(btn);
    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalled();
    });
  });

  test('new contract button opens modal', async () => {
    renderDashboard();
    await screen.findByText('海怡英济项目');
    const btns = await screen.findAllByText(/新建项目/);
    fireEvent.click(btns[0]);
    expect(await screen.findByText(/请输入合同名称/)).toBeInTheDocument();
  });

  test('creates a new contract', async () => {
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 2 });
    renderDashboard();
    await screen.findByText('海怡英济项目');
    const btns = await screen.findAllByText(/新建项目/);
    fireEvent.click(btns[0]);
    const input = await screen.findByPlaceholderText(/合同名称/);
    fireEvent.change(input, { target: { value: '新项目' } });
    fireEvent.click(screen.getByText(/确定/));

    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO contracts'),
        ['新项目']
      );
    });
  });
});

describe('Dashboard - error state', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
  });

  test('shows error when db query fails', async () => {
    window.api.db.query.mockImplementation(() => { throw new Error('数据库连接失败'); });
    renderDashboard();
    expect(await screen.findByText(/数据库异常/)).toBeInTheDocument();
    expect(screen.getByText(/重试/)).toBeInTheDocument();
  });
});
