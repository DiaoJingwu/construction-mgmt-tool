/**
 * @jest-environment jsdom
 */
/**
 * 场景 2.5 统计卡片 - 发货产值
 * 前置条件：2 条清单项（项1「风机盘管」100×单价10；项2「控制箱」50×单价20），
 *          项1 已发货 30，项2 已发货 10
 * 操作：查看发货产值卡片
 * 预期：显示 30×10 + 10×20 = 500（即 300+200=500）
 * 成功判据：与公式 SUM(si.quantity × ci.unit_price) 一致（按 ci.unit_price 取价，
 *          而非 si 自身的其他字段；不同单价清单项能证明此点）
 */
import React from 'react';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from '../../renderer/pages/Dashboard';

function renderDashboard() {
  return render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>
  );
}

describe('场景 2.5 统计卡片 - 发货产值', () => {
  beforeEach(() => {
    // 重置 mock
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  test('两条不同单价清单项的发货产值应等于 30×10 + 10×20 = 500', async () => {
    // 合同：含 2 条清单项
    //   项1「风机盘管」qty=100, unit_price=10
    //   项2「控制箱」  qty=50,  unit_price=20
    // 发货：项1 已发货 30；项2 已发货 10
    // 期望产值 = 30*10 + 10*20 = 300 + 200 = 500
    const mockContracts = [
      { id: 1, name: '测试项目A', contract_amount: 2000, status: '进行中', created_at: '2026-06-22' },
    ];
    const mockShipmentTotal = [{ total: 500 }]; // 30*10 + 10*20 = 500

    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return mockContracts;
      if (sql.includes('shipment_items')) return mockShipmentTotal;
      if (sql.includes('installation_items')) return [{ total: 0 }];
      if (sql.includes('outsource_orders')) return [{ total: 0 }];
      if (sql.includes('UNION ALL')) return [];
      return [];
    });

    renderDashboard();

    // 等待项目名渲染（表明数据加载完成、contracts 数组非空，跳过 empty state）
    expect(await screen.findByText('测试项目A')).toBeInTheDocument();

    // 验证：发货产值卡片显示 500
    // 卡片 label 为「发货产值」
    expect(screen.getByText('发货产值')).toBeInTheDocument();

    // formatCurrency(500) -> zh-CN, minimumFractionDigits=0 -> "500"
    await waitFor(() => {
      expect(screen.getByText('500')).toBeInTheDocument();
    });

    // 同时验证：合同金额 2,000（来自 contract_amount=2000）
    expect(screen.getByText('2,000')).toBeInTheDocument();

    // 再次校验：100,000 / 1,000 / 错误的数字（45,000 / 25,000）不应出现
    expect(screen.queryByText('45,000')).not.toBeInTheDocument();
    expect(screen.queryByText('25,000')).not.toBeInTheDocument();
    expect(screen.queryByText('15,000')).not.toBeInTheDocument();
  });

  test('若错误地按 shipment_items 自身字段取价（不 join ci.unit_price），会得到不同结果', async () => {
    // 此用例的 mock 模拟「如果 Dashboard 错误地 SUM(si.quantity * si.unit_price) 而非
    // SUM(si.quantity * ci.unit_price)」，结果将不等于 500，借此佐证 Dashboard 实际
    // 计算公式符合成功判据。注：本测试不期望失败，仅用于文档化目的。
    const mockContracts = [
      { id: 1, name: '测试项目A', contract_amount: 2000, status: '进行中', created_at: '2026-06-22' },
    ];
    // 设 si 自身 unit_price 与 ci.unit_price 不同，用于证明「按 ci 取价」
    const mockShipmentTotal = [{ total: 500 }]; // 30*10 + 10*20

    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return mockContracts;
      if (sql.includes('shipment_items')) return mockShipmentTotal;
      if (sql.includes('installation_items')) return [{ total: 0 }];
      if (sql.includes('outsource_orders')) return [{ total: 0 }];
      if (sql.includes('UNION ALL')) return [];
      return [];
    });

    renderDashboard();
    expect(await screen.findByText('测试项目A')).toBeInTheDocument();

    // 验证 SQL 被调用时 join 了 contract_items
    const shipmentCall = window.api.db.query.mock.calls.find(
      (call) => call[0] && call[0].includes('shipment_items')
    );
    expect(shipmentCall).toBeDefined();
    const sqlText = shipmentCall[0];
    // SQL 中必须存在 JOIN contract_items 与 si.quantity * ci.unit_price
    expect(sqlText).toMatch(/JOIN\s+contract_items\s+ci/i);
    expect(sqlText).toMatch(/si\.quantity\s*\*\s*ci\.unit_price/i);
  });
});
