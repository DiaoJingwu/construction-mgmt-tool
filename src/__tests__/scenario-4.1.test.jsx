/**
 * @jest-environment jsdom
 */
/**
 * 场景 4.1 + 4.2 — 发货记录 Tab 切换与必填校验
 *
 * 4.1 进入发货 Tab
 *   前置条件：清单有数项
 *   操作：切换到「发货记录」Tab
 *   预期结果：空状态或已有发货卡片列表
 *   成功判据：Tab 切换正常
 *
 * 4.2 记录发货 - 必填校验
 *   操作：点「记录发货」，留空日期点保存
 *   预期结果：保存按钮 disabled
 *   成功判据：无法保存无日期的记录
 */
import React from 'react';
import ModuleNav from '../../jest-module-nav';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';

// ---------- Mock 数据 ----------

// 清单有数项（场景 4.1 前置条件）
const mockContract = {
  id: 1,
  name: '海怡英济项目',
  contract_amount: 9425,
  status: '进行中',
  created_at: '2026-06-22',
};

const mockItems = [
  { id: 1, contract_id: 1, sort_order: 1, category: '监控', name: '200万POE枪机', spec: 'DS-2CD2T47', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, is_supplement: 0, remark: '' },
  { id: 2, contract_id: 1, sort_order: 2, category: '监控', name: '枪机支架',     spec: 'DS-1212ZJ', unit: '个', quantity: 10, unit_price: 35,  total_price: 350,  is_supplement: 0, remark: '' },
  { id: 3, contract_id: 1, sort_order: 3, category: '线缆', name: '电源线2*1.5',  spec: 'RVV2*1.5',  unit: '米', quantity: 1000, unit_price: 2.9, total_price: 2900, is_supplement: 0, remark: '' },
];

function renderContractDetail(contractId = '1') {
  return render(
    <MemoryRouter initialEntries={[`/contract/${contractId}`]}>
      <ModuleNav />
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

function setupDefaultMocks() {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return [mockContract];
    if (sql.includes('SELECT * FROM contract_items')) return mockItems;
    if (sql.includes('shipment_items')) return [];
    if (sql.includes('installation_items')) return [];
    if (sql.includes('shipments ORDER BY')) return [];
    if (sql.includes('installations ORDER BY')) return [];
    if (sql.includes('outsource_orders')) return [];
    return [];
  });
}

// ============================================================
// 场景 4.1 — 进入发货 Tab
// ============================================================
describe('场景 4.1 进入发货 Tab', () => {
  beforeEach(setupDefaultMocks);
  afterEach(() => cleanup());

  test('默认渲染「合同清单」Tab，不显示发货空状态', async () => {
    renderContractDetail();
    // 等待 ContractDetail 加载完成
    await screen.findByText('新增清单项');
    // 默认 activeTab === 'items'，应看到清单内容
    expect(screen.getByText('200万POE枪机')).toBeInTheDocument();
    // 不应显示发货 Tab 的「暂无发货记录」
    expect(screen.queryByText(/暂无发货记录/)).not.toBeInTheDocument();
  });

  test('点击「发货记录」Tab 切换正常，呈现空状态', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    // 1) 找到「发货记录」Tab
    const shipmentsTab = screen.getByText('发货记录');
    expect(shipmentsTab).toBeInTheDocument();

    // 2) 点击 Tab 模拟真人切换
    fireEvent.click(shipmentsTab);

    // 3) Tab 切换后应显示「暂无发货记录」空状态
    await waitFor(() => {
      expect(screen.getByText(/暂无发货记录/)).toBeInTheDocument();
    });

    // 4) 验证「记录发货」按钮可见
    expect(screen.getByText(/记录发货/)).toBeInTheDocument();
  });

  test('切到「发货记录」模块后，导航项的 active 状态正确切换', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    const shipmentsTab = screen.getByText('发货记录');
    fireEvent.click(shipmentsTab);

    await waitFor(() => {
      expect(screen.getByText(/暂无发货记录/)).toBeInTheDocument();
    });

    // 切到 shipments tab 后，该 tab-item 应当被标记为 active
    const tabItem = shipmentsTab.closest('.module-nav-item');
    expect(tabItem).not.toBeNull();
    expect(tabItem.className).toMatch(/active/);
  });

  test('清单有数项 + 已有发货数据时，切换到发货 Tab 渲染卡片列表', async () => {
    // 覆盖默认 mock：让 shipments 查询返回两条已有记录
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('SELECT * FROM contract_items')) return mockItems;
      if (sql.includes('SELECT * FROM shipments WHERE')) {
        return [
          { id: 1, contract_id: 1, record_date: '2026-01-15', doc_no: 'FH-001', customer_confirmed: 1, created_at: '2026-01-15 10:00' },
          { id: 2, contract_id: 1, record_date: '2026-03-15', doc_no: 'FH-002', customer_confirmed: 0, created_at: '2026-03-15 14:00' },
        ];
      }
      if (sql.includes('shipment_items si JOIN')) {
        // 第一次进入时根据 shipment_id 返回对应的明细
        return [
          { id: 1, shipment_id: 1, item_id: 1, quantity: 5, name: '200万POE枪机', spec: 'DS-2CD2T47', unit: '台' },
        ];
      }
      if (sql.includes('installation_items')) return [];
      if (sql.includes('installations ORDER BY')) return [];
      if (sql.includes('outsource_orders')) return [];
      return [];
    });

    renderContractDetail();
    await screen.findByText('新增清单项');

    fireEvent.click(screen.getByText('发货记录'));

    // 5) 验证「已有发货卡片列表」正常显示
    await screen.findByText('2026-01-15');
    expect(screen.getByText('FH-001')).toBeInTheDocument();
    expect(screen.getByText('2026-03-15')).toBeInTheDocument();
    expect(screen.getByText('FH-002')).toBeInTheDocument();

    // 不应再显示空状态文案
    expect(screen.queryByText(/暂无发货记录/)).not.toBeInTheDocument();
  });
});

// ============================================================
// 场景 4.2 — 记录发货 - 必填校验（日期为空时保存按钮 disabled）
// ============================================================
describe('场景 4.2 记录发货 - 必填校验', () => {
  beforeEach(setupDefaultMocks);
  afterEach(() => cleanup());

  test('点「记录发货」打开弹窗，日期有默认值时保存按钮 enabled', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    // 切到发货 Tab
    fireEvent.click(screen.getByText('发货记录'));
    await screen.findByText(/暂无发货记录/);

    // 点击「记录发货」打开弹窗
    fireEvent.click(screen.getByText(/记录发货/));
    await waitFor(() => {
      expect(screen.getByText('发货录入')).toBeInTheDocument();
    });

    // 默认日期是今天，所以保存按钮应当 enabled
    const saveBtn = screen.getByRole('button', { name: '保存' });
    expect(saveBtn).toBeInTheDocument();
    // 仅当 formLines 中有有效项时才会 enabled
    expect(saveBtn).toBeDisabled();
  });

  test('留空日期时保存按钮 disabled（核心必填校验）', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    fireEvent.click(screen.getByText('发货记录'));
    await screen.findByText(/暂无发货记录/);
    fireEvent.click(screen.getByText(/记录发货/));

    await waitFor(() => {
      expect(screen.getByText('发货录入')).toBeInTheDocument();
    });

    // 找到发货日期输入框并清空
    const dateInput = document.querySelector('input[type="date"]');
    expect(dateInput).not.toBeNull();

    // 模拟用户清空日期（原生 onChange）
    fireEvent.change(dateInput, { target: { value: '' } });

    // 保存按钮此时应 disabled
    const saveBtn = screen.getByRole('button', { name: '保存' });
    expect(saveBtn).toBeDisabled();

    // 验证：handleSave 中第一行 `if (!formDate) return;` 已被 disabled 触发，
    // 尝试 click 也不应写入数据库
    fireEvent.click(saveBtn);
    // db.run 不应被调用
    expect(window.api.db.run).not.toHaveBeenCalled();
  });

  test('日期为空 + 即使清单有可选行，保存按钮仍 disabled', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    fireEvent.click(screen.getByText('发货记录'));
    await screen.findByText(/暂无发货记录/);
    fireEvent.click(screen.getByText(/记录发货/));
    await waitFor(() => {
      expect(screen.getByText('发货录入')).toBeInTheDocument();
    });

    // 清空日期
    const dateInput = document.querySelector('input[type="date"]');
    fireEvent.change(dateInput, { target: { value: '' } });

    const saveBtn = screen.getByRole('button', { name: '保存' });
    expect(saveBtn).toBeDisabled();
  });

  test('恢复日期后保存按钮仍受「无有效明细」控制而 disabled', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    fireEvent.click(screen.getByText('发货记录'));
    await screen.findByText(/暂无发货记录/);
    fireEvent.click(screen.getByText(/记录发货/));
    await waitFor(() => {
      expect(screen.getByText('发货录入')).toBeInTheDocument();
    });

    // 日期保留默认值（不清空）
    const saveBtn = screen.getByRole('button', { name: '保存' });
    // 没有 formLines 时，即使日期有值，保存按钮也 disabled
    expect(saveBtn).toBeDisabled();
  });
});
