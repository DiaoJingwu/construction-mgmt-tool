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

  test('creates a new contract from the empty state', async () => {
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 2 });
    renderDashboard();
    await screen.findByText(/暂无项目/);
    fireEvent.click(screen.getByRole('button', { name: /新建项目/ }));
    const input = await screen.findByPlaceholderText(/项目名称/);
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
      if (sql.includes('acceptance_uploads')) return [{ total: 15000 }];
      if (sql.includes('UNION ALL')) return emptyActivity;
      return [];
    });
  });

  test('渲染统计卡片（页眉已移除，页面直接从统计卡开始）', async () => {
    renderDashboard();
    expect(await screen.findByText('100,000')).toBeInTheDocument();
    expect(screen.getByText('45,000')).toBeInTheDocument();
    expect(screen.getByText('25,000')).toBeInTheDocument();
    expect(screen.getByText('15,000')).toBeInTheDocument();
  });

  test('页眉已移除：不再出现「查看项目详情」「导出项目报表」与 .page-header', async () => {
    renderDashboard();
    await screen.findByText('100,000');
    expect(screen.queryByText(/查看项目详情/)).not.toBeInTheDocument();
    expect(screen.queryByText(/导出项目报表/)).not.toBeInTheDocument();
    expect(document.querySelector('.page-header')).toBeNull();
  });

  test('新建入口已统一到项目管理页：总览页不再显示「新建项目」', async () => {
    renderDashboard();
    await screen.findByText('100,000');
    expect(screen.queryByText(/新建项目/)).not.toBeInTheDocument();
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
