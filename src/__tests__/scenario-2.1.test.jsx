/**
 * @jest-environment jsdom
 *
 * 场景 2.1：下拉框切换合同
 * 前置条件：至少 2 个合同
 * 操作：在顶部下拉框切换
 * 预期结果：4 个统计卡片、2 个进度条、最近动态列表全部刷新为新合同的数据
 * 成功判据：切换后数据不串；进度条百分比正确
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from '../../renderer/pages/Dashboard';
import AppShell from '../../renderer/components/AppShell';

function renderDashboard() {
  return render(
    <MemoryRouter>
      <AppShell>
        <Dashboard />
      </AppShell>
    </MemoryRouter>
  );
}

describe('场景 2.1 - 下拉框切换合同', () => {
  const contractA = {
    id: 1,
    name: '海怡英济项目',
    contract_amount: 100000,
    status: '进行中',
    created_at: '2026-01-15',
  };
  const contractB = {
    id: 2,
    name: '阳光花园项目',
    contract_amount: 200000,
    status: '进行中',
    created_at: '2026-02-10',
  };
  const allContracts = [contractB, contractA]; // DESC order, B first

  // 合同 A 的统计与活动
  const statsA = { shipment: 45000, install: 25000, outsource: 15000 };
  const activityA = [
    { type: 'shipment', date: '2026-01-20', ref: 'SH-A-001', created_at: '2026-01-20' },
    { type: 'installation', date: '2026-01-25', ref: '', created_at: '2026-01-25' },
  ];

  // 合同 B 的统计与活动（与 A 完全不同，避免串数据）
  const statsB = { shipment: 120000, install: 80000, outsource: 40000 };
  const activityB = [
    { type: 'shipment', date: '2026-02-15', ref: 'SH-B-001', created_at: '2026-02-15' },
    { type: 'outsource', date: '2026-02-18', ref: '某某外协单位', created_at: '2026-02-18' },
  ];

  function mockDbForContract(cid) {
    if (cid === 1) {
      return {
        shipment: [{ total: statsA.shipment }],
        install: [{ total: statsA.install }],
        outsource: [{ total: statsA.outsource }],
        activity: activityA,
      };
    }
    return {
      shipment: [{ total: statsB.shipment }],
      install: [{ total: statsB.install }],
      outsource: [{ total: statsB.outsource }],
      activity: activityB,
    };
  }

  function setupMockDb() {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM contracts')) return allContracts;
      if (sql.includes('shipment_items')) {
        return mockDbForContract(params[0]).shipment;
      }
      if (sql.includes('installation_items')) {
        return mockDbForContract(params[0]).install;
      }
      // 外协总实际发生成本：外协结算上传单据的施工金额 + 采购金额合计
      if (sql.includes('acceptance_uploads') && sql.includes('construction_amount')) {
        return mockDbForContract(params[0]).outsource;
      }
      if (sql.includes('UNION ALL')) {
        // UNION ALL 查询传 3 次 contract_id，取第一个
        return mockDbForContract(params[0]).activity;
      }
      return [];
    });
  }

  beforeEach(() => {
    setupMockDb();
  });

  test('下拉框至少显示 2 个合同，且初始选中第一个', async () => {
    renderDashboard();
    // 等待下拉框出现
    const select = await screen.findByRole('combobox');
    const options = within(select).getAllByRole('option');
    expect(options.length).toBeGreaterThanOrEqual(2);
    expect(within(select).getByRole('option', { name: '海怡英济项目' })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: '阳光花园项目' })).toBeInTheDocument();
    // 默认选中 DESC 排序的第一个，即 B
    expect(select.value).toBe('2');
  });

  test('切换下拉框到「海怡英项目」后，统计卡片、进度条、活动列表均刷新为 A 的数据', async () => {
    renderDashboard();
    const select = await screen.findByRole('combobox');

    // 切到合同 A
    fireEvent.change(select, { target: { value: '1' } });

    // 统计卡片值
    await waitFor(() => {
      // 4 个卡片：合同金额 / 发货产值 / 安装产值 / 外协成本
      // A: 100,000 / 45,000 / 25,000 / 15,000
      expect(screen.getAllByText('100,000').length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText('45,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('25,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('15,000').length).toBeGreaterThan(0);

    // 进度条文字
    expect(screen.getByText(/发货进度: 45,000 \/ 100,000/)).toBeInTheDocument();
    expect(screen.getByText(/安装进度: 25,000 \/ 100,000/)).toBeInTheDocument();

    // 最近动态应包含 A 的单据号
    expect(screen.getByText('SH-A-001')).toBeInTheDocument();
    // 不应出现 B 的单据号
    expect(screen.queryByText('SH-B-001')).not.toBeInTheDocument();
  });

  test('切换下拉框到「阳光花园项目」后，数据刷新为 B 的数据', async () => {
    renderDashboard();
    const select = await screen.findByRole('combobox');

    // 切到合同 B
    fireEvent.change(select, { target: { value: '2' } });

    // B: 合同金额 200,000 / 发货 120,000 / 安装 80,000 / 外协 40,000
    await waitFor(() => {
      expect(screen.getAllByText('200,000').length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText('120,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('80,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('40,000').length).toBeGreaterThan(0);

    // 进度条文字
    expect(screen.getByText(/发货进度: 120,000 \/ 200,000/)).toBeInTheDocument();
    expect(screen.getByText(/安装进度: 80,000 \/ 200,000/)).toBeInTheDocument();

    // 最近动态应包含 B 的单据号
    expect(screen.getByText('SH-B-001')).toBeInTheDocument();
    // 不应出现 A 的单据号
    expect(screen.queryByText('SH-A-001')).not.toBeInTheDocument();
  });

  test('A → B → A 来回切换后，数据不串', async () => {
    renderDashboard();
    const select = await screen.findByRole('combobox');

    // 切到 A
    fireEvent.change(select, { target: { value: '1' } });
    await waitFor(() => {
      expect(screen.getByText('SH-A-001')).toBeInTheDocument();
    });

    // 切到 B
    fireEvent.change(select, { target: { value: '2' } });
    await waitFor(() => {
      expect(screen.getByText('SH-B-001')).toBeInTheDocument();
      expect(screen.queryByText('SH-A-001')).not.toBeInTheDocument();
    });
    expect(screen.getAllByText('200,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('120,000').length).toBeGreaterThan(0);

    // 再切回 A
    fireEvent.change(select, { target: { value: '1' } });
    await waitFor(() => {
      expect(screen.getByText('SH-A-001')).toBeInTheDocument();
      expect(screen.queryByText('SH-B-001')).not.toBeInTheDocument();
    });
    expect(screen.getAllByText('100,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('45,000').length).toBeGreaterThan(0);
  });

  test('进度条宽度百分比正确：发货进度 = 45000/100000 = 45%', async () => {
    renderDashboard();
    const select = await screen.findByRole('combobox');

    fireEvent.change(select, { target: { value: '1' } });

    // 等待渲染完成
    await waitFor(() => {
      expect(screen.getAllByText('100,000').length).toBeGreaterThan(0);
    });

    // 查询两个进度条的内层 div（style.width = X%）
    const widths = Array.from(document.querySelectorAll('div[style*="width"]'))
      .map((el) => el.getAttribute('style'))
      .filter((s) => s && s.includes('width:'));

    // 期望出现 width: 45% (发货) 和 width: 25% (安装)
    expect(widths.some((s) => s.includes('width: 45%'))).toBe(true);
    expect(widths.some((s) => s.includes('width: 25%'))).toBe(true);
  });

  test('进度条宽度百分比正确（合同 B）：发货 60%，安装 40%', async () => {
    renderDashboard();
    const select = await screen.findByRole('combobox');

    fireEvent.change(select, { target: { value: '2' } });

    await waitFor(() => {
      expect(screen.getAllByText('200,000').length).toBeGreaterThan(0);
    });

    const widths = Array.from(document.querySelectorAll('div[style*="width"]'))
      .map((el) => el.getAttribute('style'))
      .filter((s) => s && s.includes('width:'));

    // B: 120000/200000 = 60%, 80000/200000 = 40%
    expect(widths.some((s) => s.includes('width: 60%'))).toBe(true);
    expect(widths.some((s) => s.includes('width: 40%'))).toBe(true);
  });
});
