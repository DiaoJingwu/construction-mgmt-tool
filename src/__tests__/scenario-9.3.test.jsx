/**
 * @jest-environment jsdom
 *
 * 场景 9.3 + 9.4：安装超额边界 / 切换合同 - 数据不串
 *
 * 场景 9.3：清单 100，发货 100；安装 100（恰好等于）
 *   - 预期：无「超出!」提示；保存按钮可点
 *   - 成功判据：等于发货量不报警
 *
 * 场景 9.4：Dashboard 下拉切换合同
 *   - 前置：2 个合同各有不同数据
 *   - 预期：所有统计、进度、列表完全刷新为另一个合同的数据
 *   - 成功判据：无数据串号
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import InstallationsTab from '../../renderer/components/InstallationsTab';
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

// =======================================================
// 场景 9.3 安装超额边界
// =======================================================
describe('场景 9.3 - 安装超额边界（清单100已发货100，安装100恰好等于）', () => {
  // 1 个清单项：清单 100，台，单价 100
  const mockItems = [
    { id: 1, name: '摄像头', spec: 'DS-2CD', unit: '台', quantity: 100, unit_price: 100, total_price: 10000 },
  ];

  // 发货聚合: 已发货 100
  const mockShippedRows = [{ item_id: 1, total: 100 }];

  // 安装聚合: 已安装 0（前置：尚未安装）
  const mockInstalledRows = [];

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      // installations list
      if (sql.includes('SELECT * FROM installations WHERE')) return [];
      // shipment aggregation
      if (sql.includes('shipment_items si') && sql.includes('SUM')) return mockShippedRows;
      // installation aggregation
      if (sql.includes('installation_items ii') && sql.includes('SUM')) return mockInstalledRows;
      // installation_items join (used for record items)
      if (sql.includes('installation_items ii JOIN')) return [];
      return [];
    });
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 999 });
  });

  test('打开记录安装弹窗，选择合同清单项，输入数量=已发货=100，不显示「超出!」', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

    // 1) 点「记录安装」打开弹窗
    const recordBtns = await screen.findAllByText(/记录安装/);
    fireEvent.click(recordBtns[0]);

    // 2) 弹窗打开
    await screen.findByText('安装录入');

    // 3) 点「从合同清单选择」打开选择器
    fireEvent.click(screen.getByText(/从合同清单选择/));

    // 4) 选择器出现：通过「确定」按钮判断（选择器 modal 独有）
    const confirmButtons = await screen.findAllByText('确定');
    expect(confirmButtons.length).toBeGreaterThan(0);
    // 选择器弹窗文案「选择合同清单项（仅显示已发货设备）」
    expect(screen.getByText(/选择合同清单项/)).toBeInTheDocument();

    // 5) 勾选 checkbox，然后点「确定」
    const selModals1 = document.querySelectorAll('.modal-content');
    const selModal1 = selModals1[selModals1.length - 1];
    const selCb1 = selModal1.querySelector('input[type="checkbox"]');
    if (selCb1) fireEvent.click(selCb1);
    fireEvent.click(confirmButtons[0]);

    // 6) 找到「本次安装」输入框（type=number），输入 100
    // 找到对应 number input（type=number）
    const numberInputs = document.querySelectorAll('input[type="number"]');
    expect(numberInputs.length).toBeGreaterThan(0);
    const qtyField = numberInputs[0];
    fireEvent.change(qtyField, { target: { value: '100' } });

    // 7) 关键断言：页面不出现「超出!」文字
    expect(screen.queryByText('超出!')).toBeNull();

    // 8) 保存按钮可点（formLines 有 item_id 且 quantity > 0）
    const saveBtn = screen.getByText('保存');
    expect(saveBtn).not.toBeDisabled();

    // 9) 点保存，验证 db.run 被调用（INSERT INTO installations），未触发任何超额拦截逻辑
    fireEvent.click(saveBtn);
    await waitFor(() => {
      const insertCalls = window.api.db.run.mock.calls.filter(
        (call) => call[0] && call[0].includes('INSERT INTO installations')
      );
      expect(insertCalls.length).toBeGreaterThan(0);
    });
  });

  test('边界值：安装数量 99 < 已发货 100，也应不报警', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

    fireEvent.click((await screen.findAllByText(/记录安装/))[0]);
    await screen.findByText('安装录入');

    fireEvent.click(screen.getByText(/从合同清单选择/));
    const confirmButtons = await screen.findAllByText('确定');
    expect(confirmButtons.length).toBeGreaterThan(0);
    const selModals2 = document.querySelectorAll('.modal-content');
    const selModal2 = selModals2[selModals2.length - 1];
    const selCb2 = selModal2.querySelector('input[type="checkbox"]');
    if (selCb2) fireEvent.click(selCb2);
    fireEvent.click(confirmButtons[0]);

    const numberInputs = document.querySelectorAll('input[type="number"]');
    fireEvent.change(numberInputs[0], { target: { value: '99' } });

    expect(screen.queryByText('超出!')).toBeNull();
    expect(screen.getByText('保存')).not.toBeDisabled();
  });

  test('边界对照：安装数量 101 > 已发货 100，应显示「超出!」', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

    fireEvent.click((await screen.findAllByText(/记录安装/))[0]);
    await screen.findByText('安装录入');

    fireEvent.click(screen.getByText(/从合同清单选择/));
    const confirmButtons2 = await screen.findAllByText('确定');
    const selModals3 = document.querySelectorAll('.modal-content');
    const selModal3 = selModals3[selModals3.length - 1];
    const selCb3 = selModal3.querySelector('input[type="checkbox"]');
    if (selCb3) fireEvent.click(selCb3);
    fireEvent.click(confirmButtons2[0]);

    const numberInputs = document.querySelectorAll('input[type="number"]');
    fireEvent.change(numberInputs[0], { target: { value: '101' } });

    // 此时应该出现「超出!」
    expect(screen.getByText('超出!')).toBeInTheDocument();
  });

  test('边界对照：已安装 50 + 本次 51 = 101 > 已发货 100，应显示「超出!」', async () => {
    // 调整 mock: 已安装 = 50
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM installations WHERE')) return [];
      if (sql.includes('shipment_items si') && sql.includes('SUM')) return [{ item_id: 1, total: 100 }];
      if (sql.includes('installation_items ii') && sql.includes('SUM')) return [{ item_id: 1, total: 50 }];
      if (sql.includes('installation_items ii JOIN')) return [];
      return [];
    });

    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

    fireEvent.click((await screen.findAllByText(/记录安装/))[0]);
    await screen.findByText('安装录入');

    fireEvent.click(screen.getByText(/从合同清单选择/));
    const confirmButtons3 = await screen.findAllByText('确定');
    const selModals4 = document.querySelectorAll('.modal-content');
    const selModal4 = selModals4[selModals4.length - 1];
    const selCb4 = selModal4.querySelector('input[type="checkbox"]');
    if (selCb4) fireEvent.click(selCb4);
    fireEvent.click(confirmButtons3[0]);

    const numberInputs = document.querySelectorAll('input[type="number"]');
    fireEvent.change(numberInputs[0], { target: { value: '51' } });

    // 50 + 51 = 101 > 100, 应报警
    expect(screen.getByText('超出!')).toBeInTheDocument();
  });
});

// =======================================================
// 场景 9.4 切换合同 - 数据不串
// =======================================================
describe('场景 9.4 - Dashboard 下拉切换合同，所有数据完全刷新', () => {
  // 两个合同，数据完全不同
  const contracts = [
    { id: 1, name: '海怡英济项目', contract_amount: 100000, status: '进行中', created_at: '2026-01-15' },
    { id: 2, name: '云数据中心项目', contract_amount: 80000, status: '进行中', created_at: '2026-02-01' },
  ];

  // 合同 1 的统计/活动数据
  const contract1Data = {
    shipment: [{ total: 45000 }],  // 发货产值 45,000
    install: [{ total: 25000 }],   // 安装产值 25,000
    outsource: [{ total: 15000 }], // 外协成本 15,000
    activity: [
      { type: 'shipment', date: '2026-02-10', ref: 'SH-001', created_at: '2026-02-10 10:00' },
      { type: 'installation', date: '2026-02-20', ref: '', created_at: '2026-02-20 11:00' },
    ],
  };

  // 合同 2 的统计/活动数据（完全不同）
  const contract2Data = {
    shipment: [{ total: 72000 }],  // 发货产值 72,000
    install: [{ total: 60000 }],   // 安装产值 60,000
    outsource: [{ total: 8000 }],  // 外协成本 8,000
    activity: [
      { type: 'outsource', date: '2026-03-05', ref: '外协A单位', created_at: '2026-03-05 09:00' },
      { type: 'shipment', date: '2026-03-15', ref: 'SH-200', created_at: '2026-03-15 14:00' },
    ],
  };

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    // Reset URL hash so Dashboard defaults to contract 1 (not affected by previous tests)
    window.location.hash = '';
    // 根据 SQL 关键字和参数 cid 区分数据
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM contracts ORDER BY')) return contracts;
      // UNION ALL 必须优先于 outsource_orders 匹配（UNION ALL 中包含 outsource_orders）
      if (sql.includes('UNION ALL')) {
        const cid = params && params[0];
        return cid === 2 ? contract2Data.activity : contract1Data.activity;
      }
      if (sql.includes('shipment_items si')) {
        // 参数 params = [cid]
        const cid = params && params[0];
        return cid === 2 ? contract2Data.shipment : contract1Data.shipment;
      }
      if (sql.includes('installation_items ii')) {
        const cid = params && params[0];
        return cid === 2 ? contract2Data.install : contract1Data.install;
      }
      // 外协总实际发生成本：外协结算上传单据的施工金额 + 采购金额合计
      if (sql.includes('acceptance_uploads') && sql.includes('construction_amount')) {
        const cid = params && params[0];
        return cid === 2 ? contract2Data.outsource : contract1Data.outsource;
      }
      return [];
    });
  });

  test('初始显示合同1的统计数据', async () => {
    renderDashboard();

    // 等待初始 loadData 完成（合同1）
    expect(await screen.findByText('100,000')).toBeInTheDocument(); // 合同金额
    expect(screen.getByText('45,000')).toBeInTheDocument();  // 发货产值
    expect(screen.getByText('25,000')).toBeInTheDocument();  // 安装产值
    expect(screen.getByText('15,000')).toBeInTheDocument();  // 外协成本

    // 合同1的活动 - 验证「SH-001」单据号出现（在最近动态卡片中）
    const activityCard1 = document.querySelectorAll('.card')[1];
    expect(activityCard1).toBeTruthy();
    expect(activityCard1.textContent).toContain('SH-001');
    expect(activityCard1.textContent).toContain('2026-02-10');

    // 合同2的数据不能出现
    expect(screen.queryByText('72,000')).toBeNull();
    expect(screen.queryByText('60,000')).toBeNull();
    expect(activityCard1.textContent).not.toContain('SH-200');
  });

  test('切换下拉到合同2，统计数据完全刷新为合同2的', async () => {
    renderDashboard();

    // 等待合同1数据加载
    await screen.findByText('100,000');

    // 找到 select 元素（项目下拉），切换到合同2
    const select = document.querySelector('select');
    expect(select).toBeTruthy();
    fireEvent.change(select, { target: { value: '2' } });

    // 等待重新加载合同2的数据
    await waitFor(() => {
      expect(screen.getByText('80,000')).toBeInTheDocument(); // 合同2金额
    });

    // 合同2的统计数据应出现
    expect(screen.getByText('72,000')).toBeInTheDocument();  // 发货产值
    expect(screen.getByText('60,000')).toBeInTheDocument();  // 安装产值
    expect(screen.getByText('8,000')).toBeInTheDocument();   // 外协成本

    // 合同1的统计数据应消失（数据不串）
    expect(screen.queryByText('100,000')).toBeNull();
    expect(screen.queryByText('45,000')).toBeNull();
    expect(screen.queryByText('25,000')).toBeNull();
    expect(screen.queryByText('15,000')).toBeNull();

    // 合同1活动中的 SH-001 不应再出现
    expect(screen.queryByText(/SH-001/)).toBeNull();

    // 合同2活动中的 SH-200 出现（活动列表中"外协"+"发货"两个 tag 都应存在）
    expect(screen.getByText('外协')).toBeInTheDocument();
    expect(screen.getByText('发货')).toBeInTheDocument();
    // SH-200 单据号和 外协A单位 出现在最近动态卡片中
    const activityCard = document.querySelectorAll('.card')[1]; // 第二个 .card 是「最近动态」
    expect(activityCard).toBeTruthy();
    expect(activityCard.textContent).toContain('SH-200');
    expect(activityCard.textContent).toContain('外协A单位');
    expect(activityCard.textContent).toContain('2026-03-05');
    // 不应包含合同1的活动
    expect(activityCard.textContent).not.toContain('SH-001');
    expect(activityCard.textContent).not.toContain('2026-02-10');
  });

  test('切换合同后，进度条百分比基于新合同金额重算', async () => {
    renderDashboard();
    await screen.findByText('100,000');

    // 切到合同2
    const select = document.querySelector('select');
    fireEvent.change(select, { target: { value: '2' } });

    // 等待合同2数据加载
    await waitFor(() => {
      expect(screen.getByText('80,000')).toBeInTheDocument();
    });

    // 进度条元素：查找「发货进度: X / Y」文本
    // 合同2的发货产值=72000，合同金额=80000 → 90%
    // 安装产值=60000 → 75%
    const progressLabels = document.querySelectorAll('div');
    let foundShipmentProgress = false;
    let foundInstallProgress = false;
    progressLabels.forEach(el => {
      if (el.textContent.includes('发货进度: 72,000 / 80,000')) foundShipmentProgress = true;
      if (el.textContent.includes('安装进度: 60,000 / 80,000')) foundInstallProgress = true;
    });
    expect(foundShipmentProgress).toBe(true);
    expect(foundInstallProgress).toBe(true);
  });

  test('切换合同后，下拉框显示当前合同名', async () => {
    renderDashboard();
    await screen.findByText('海怡英济项目');

    const select = document.querySelector('select');
    fireEvent.change(select, { target: { value: '2' } });

    await waitFor(() => {
      expect(screen.getByText('云数据中心项目')).toBeInTheDocument();
    });

    // 验证 select 的当前值
    expect(select.value).toBe('2');
  });
});