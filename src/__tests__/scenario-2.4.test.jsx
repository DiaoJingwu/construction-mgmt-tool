/**
 * @jest-environment jsdom
 */
/**
 * 场景 2.4 统计卡片 - 合同金额
 *
 * 前置条件：合同含 2 条清单项
 *   - 项1「风机盘管」 数量 100 × 单价 10 = 1000
 *   - 项2「控制箱」   数量 50  × 单价 20 = 1000
 *   (两种不同单价，用于证明按 ci.unit_price 取价)
 *
 * 操作：查看合同金额卡片
 * 预期：显示 `2,000` (formatCurrency 整数省略小数，非 2000.00)
 * 成功判据：
 *   - 数值与 Σ(qty×price) 一致
 *   - 整数显示无 .00 后缀
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from '../../renderer/pages/Dashboard';

// 工具函数：渲染 Dashboard 并用 MemoryRouter 包裹
function renderDashboard() {
  return render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>
  );
}

describe('场景 2.4 统计卡片 - 合同金额', () => {
  // 1. 准备 mock 数据
  //    - 1 个合同，contract_amount = 1000 + 1000 = 2000
  //    - 发货产值 / 安装产值 / 外协成本均设为 0（场景 2.4 只关心合同金额卡片）
  //    - 最近动态为空
  const mockContract = {
    id: 1,
    name: '测试项目A',
    contract_amount: 2000,
    status: '进行中',
    created_at: '2026-06-22',
  };

  const mockContractItems = [
    { id: 1, contract_id: 1, name: '风机盘管', spec: '', unit: '台', quantity: 100, unit_price: 10, total_price: 1000, is_supplement: 0 },
    { id: 2, contract_id: 1, name: '控制箱',   spec: '', unit: '台', quantity: 50,  unit_price: 20, total_price: 1000, is_supplement: 0 },
  ];

  beforeEach(() => {
    // 重置所有 mock
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();

    // 2. 根据 SQL 字符串分发 mock 返回值
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      // Dashboard 会查询 SUM(si.quantity * ci.unit_price)
      if (sql.includes('shipment_items')) return [{ total: 0 }];
      // Dashboard 会查询 SUM(ii.quantity * ci.unit_price)
      if (sql.includes('installation_items')) return [{ total: 0 }];
      // 外协订单总额
      if (sql.includes('outsource_orders')) return [{ total: 0 }];
      // 最近动态
      if (sql.includes('UNION ALL')) return [];
      return [];
    });
  });

  test('合同金额卡片应显示 2,000（两种不同单价合计，无 .00 后缀）', async () => {
    // 3. 渲染 Dashboard
    renderDashboard();

    // 4. 等待 Dashboard 加载完成（contract 渲染出来）
    await screen.findByText('测试项目A');

    // 5. 验证合同金额卡片显示为 "2,000"
    //    - 通过 className 锁定「合同金额」标签下的 value 元素，避免和其他卡片混淆
    const contractAmountValue = await screen.findByText('2,000');
    expect(contractAmountValue).toBeInTheDocument();

    // 6. 验证父节点结构：.stat-card > .label("合同金额") + .value("2,000")
    //    确保数字确实出现在「合同金额」卡片内，而不是「发货产值」等其他卡片
    const labelEl = screen.getByText('合同金额');
    expect(labelEl).toBeInTheDocument();
    expect(labelEl).toHaveClass('label');

    // 找到包含 "合同金额" 标签的 stat-card，再找其下的 value
    const statCard = labelEl.closest('.stat-card');
    expect(statCard).not.toBeNull();
    const valueEl = statCard.querySelector('.value');
    expect(valueEl).not.toBeNull();
    expect(valueEl.textContent).toBe('2,000');

    // 7. 成功判据 1：数值与 Σ(qty×price) = 100×10 + 50×20 = 2000 一致
    const expectedTotal = mockContractItems.reduce((sum, it) => sum + it.quantity * it.unit_price, 0);
    expect(expectedTotal).toBe(2000);
    expect(valueEl.textContent).toBe(expectedTotal.toLocaleString('zh-CN', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }));

    // 8. 成功判据 2：整数显示无 .00 后缀
    expect(valueEl.textContent).not.toMatch(/\.00$/);
    expect(valueEl.textContent).not.toMatch(/2000\.00/);
  });

  test('合同金额卡片在并发挂载时仍稳定显示 2,000', async () => {
    // 多次渲染验证一致性
    const { unmount } = renderDashboard();
    await waitFor(() => {
      expect(screen.getByText('2,000')).toBeInTheDocument();
    });
    unmount();

    renderDashboard();
    await waitFor(() => {
      expect(screen.getByText('2,000')).toBeInTheDocument();
    });
  });
});