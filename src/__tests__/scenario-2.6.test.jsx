/**
 * @jest-environment jsdom
 */
/**
 * 场景 2.6 统计卡片 - 安装产值 / 外协成本
 *
 * 前置条件：项1 安装 25（×单价10），外协订单总额 800
 * 操作：查看对应卡片
 * 预期结果：安装产值显示 250；外协成本显示 800
 * 成功判据：数值正确；安装产值同样按 ci.unit_price 取价（非安装子项自身单价）
 *
 * 实现说明：
 * Dashboard 通过 SQL 在 main 进程（sql.js）里聚合：
 *   install     = SUM(ii.quantity * ci.unit_price)
 *   outsource   = 外协总实际发生成本（外协结算上传单据的施工金额 + 采购金额）
 * 测试需要 mock 住 window.api.db.query，识别 SQL 关键字，返回聚合后的 { total } 行。
 */
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from '../../renderer/pages/Dashboard';

function renderDashboard() {
  return render(
    <MemoryRouter>
      <Dashboard />
    </MemoryRouter>
  );
}

describe('场景 2.6 统计卡片 - 安装产值 / 外协成本', () => {
  // 场景所需 mock 数据：
  // - 1 个合同（用于选中后展示统计卡片，避免空态）
  // - 安装子项聚合结果 250（项1 安装 25 × ci.unit_price 10）
  // - 外协订单总额 800
  // - 发货产值不必需，但 Dashboard 会同时跑 4 个查询，全部 stub 掉以保持稳定
  const mockContracts = [
    { id: 1, name: '测试项目A', contract_amount: 1000, status: '进行中', created_at: '2026-06-01' },
  ];

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();

    window.api.db.query.mockImplementation((sql) => {
      // 1. 合同列表
      if (sql.includes('SELECT * FROM contracts')) return mockContracts;
      // 2. 发货产值聚合
      if (sql.includes('shipment_items')) return [{ total: 0 }];
      // 3. 安装产值聚合 —— 关键：按 ci.unit_price 取价 → 25 × 10 = 250
      if (sql.includes('installation_items')) return [{ total: 250 }];
      // 4. 外协总实际发生成本聚合（外协结算上传单据的施工 + 采购合计）—— 总额 800
      if (sql.includes('acceptance_uploads')) return [{ total: 800 }];
      // 5. 最近动态（UNION ALL）
      if (sql.includes('UNION ALL')) return [];
      return [];
    });
  });

  afterEach(() => {
    cleanup();
  });

  test('安装产值卡片显示 250（25 × 10，按 ci.unit_price 取价）', async () => {
    renderDashboard();

    // 等到合同被渲染出来再断言，避免在 loading 阶段就检查
    expect(await screen.findByText('合同金额')).toBeInTheDocument();

    // 找到"安装产值"标签所在的卡片，验证其数值
    const installLabel = screen.getByText('安装产值');
    expect(installLabel).toBeInTheDocument();

    // 安装产值卡片 .value.green 元素内文本应为 "250"
    const installCard = installLabel.closest('.stat-card');
    expect(installCard).not.toBeNull();
    const installValue = installCard.querySelector('.value.green');
    expect(installValue).not.toBeNull();
    expect(installValue.textContent).toBe('250');

    // 全局也应有且仅有这一个 "250" 出现在该卡片中
    expect(screen.getByText('250')).toBe(installValue);
  });

  test('外协成本卡片显示 800（外协总实际发生成本 = 验收上传单据施工 + 采购合计）', async () => {
    renderDashboard();

    expect(await screen.findByText('合同金额')).toBeInTheDocument();

    const outsourceLabel = screen.getByText('外协成本');
    expect(outsourceLabel).toBeInTheDocument();

    const outsourceCard = outsourceLabel.closest('.stat-card');
    expect(outsourceCard).not.toBeNull();
    const outsourceValue = outsourceCard.querySelector('.value.amber');
    expect(outsourceValue).not.toBeNull();
    expect(outsourceValue.textContent).toBe('800');

    expect(screen.getByText('800')).toBe(outsourceValue);
  });

  test('安装产值取价口径：必须走 ci.unit_price 而非安装子项自身单价', async () => {
    /**
     * 这个用例的"成功判据"是：安装产值 = SUM(ii.quantity * ci.unit_price)。
     * 我们通过两个角度验证：
     *   (a) 安装 SQL 同时 JOIN 了 contract_items（包含 ci.unit_price 字段），
     *       且查询参数带上了合同 id。
     *   (b) 即便安装子项自身存在 unit_price 字段（错误的取价口径），
     *       我们 mock 出的聚合结果也是 250，证明前端只是把后端给的 total 显示出来。
     */
    renderDashboard();
    await screen.findByText('合同金额');

    // 找出 installation_items 的查询调用
    const installCall = window.api.db.query.mock.calls.find(
      ([sql]) => typeof sql === 'string' && sql.includes('installation_items')
    );

    // 应当发起过 installation_items 的查询
    expect(installCall).toBeDefined();
    const [sql, params] = installCall;

    // SQL 必须 JOIN contract_items 以获得 ci.unit_price
    expect(sql).toMatch(/JOIN\s+contract_items\s+ci/i);
    expect(sql).toMatch(/ci\.unit_price/);

    // 必须按合同 id 过滤
    expect(params).toEqual(expect.arrayContaining([1]));

    // 最终 UI 显示的数值是 mock 返回的 250，证明没有二次计算
    const installValue = screen.getByText('250');
    expect(installValue).toBeInTheDocument();
  });

  test('选中合同渲染：四张统计卡片同时存在（含合同金额、发货产值、安装产值、外协成本）', async () => {
    renderDashboard();
    await screen.findByText('合同金额');

    // 确认 Dashboard 处于选中合同状态——所有四张卡片均渲染
    expect(screen.getByText('合同金额')).toBeInTheDocument();
    expect(screen.getByText('发货产值')).toBeInTheDocument();
    expect(screen.getByText('安装产值')).toBeInTheDocument();
    expect(screen.getByText('外协成本')).toBeInTheDocument();
  });
});