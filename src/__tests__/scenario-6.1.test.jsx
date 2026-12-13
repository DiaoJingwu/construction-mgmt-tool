/**
 * @jest-environment jsdom
 *
 * 测试场景 6.1+6.2+6.3：
 *   6.1 进入外协 Tab
 *   6.2 必填校验
 *   6.3 记录外协 - 正常流程
 *
 * 场景 6.1：
 *   操作：切换到「外协记录」Tab
 *   预期结果：空状态或已有外协卡片
 *   成功判据：Tab 切换正常
 *
 * 场景 6.2：
 *   操作：留空外协单位或日期点保存
 *   预期结果：保存按钮 disabled
 *   成功判据：无法提交空字段
 *
 * 场景 6.3：
 *   操作：
 *     1. 施工日期「2026-06-18」
 *     2. 外协单位「XX 安装公司」
 *     3. 添加 2 行：设备安装费 5×200=1000；安装耗材费 1×300=300
 *   预期结果：
 *     - 外协卡片显示总额 1300
 *     - Dashboard 外协成本 = 1300
 *     - 顶部「外协总成本」标签 = 1300
 *   成功判据：
 *     - 总金额计算正确
 *     - 联动正确
 *     - 点外协弹窗头部 ✕ 按钮可关闭弹窗（M-2）
 */

import React from 'react';
import ModuleNav from '../../jest-module-nav';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';

// 通过 MemoryRouter + initialEntries 模拟跳转到 #/contract/<id>
function renderContractDetail(contractId = 1) {
  return render(
    <MemoryRouter initialEntries={[`/contract/${contractId}`]}>
      <ModuleNav />
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('场景 6.1 - 进入外协 Tab', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });
    // 默认无外协记录
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) {
        return [{ id: 1, name: '测试合同', contract_amount: 0, status: '进行中', created_at: '2026-01-01' }];
      }
      if (sql.includes('contract_items')) return [];
      if (sql.includes('shipment_items')) return [];
      if (sql.includes('installation_items')) return [];
      if (sql.includes('outsource_orders')) return [];
      return [];
    });
  });

  // React Testing Library 在 text 没有专属元素包裹时会返回 TextNode，
  // 因此通过 closest('.module-nav-item') 找到真正的 tab-item div。
  function getTabItem(label) {
    const text = screen.getByText(label);
    return text.closest('.module-nav-item');
  }

  test('默认显示「合同清单」模块，「外协记录」模块可见但未激活', async () => {
    renderContractDetail();
    // 等待 ContractDetail 加载完成（"加载中..." 消失）
    await screen.findByText('新增清单项');

    const itemsTab = getTabItem('合同清单');
    const outsourceTab = getTabItem('外协记录');

    expect(itemsTab).toBeInTheDocument();
    expect(outsourceTab).toBeInTheDocument();
    // itemsTab 应带 active class
    expect(itemsTab).toHaveClass('active');
    // outsourceTab 不应带 active class
    expect(outsourceTab).not.toHaveClass('active');
  });

  test('点击「外协记录」模块后激活态切换，显示空状态', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    const outsourceTab = getTabItem('外协记录');
    expect(outsourceTab).not.toHaveClass('active');

    // 点击切到外协 Tab
    fireEvent.click(outsourceTab);

    await waitFor(() => {
      expect(outsourceTab).toHaveClass('active');
    });
    // 空状态下 OutsourceTab 显示「暂无外协记录」
    expect(screen.getByText(/暂无外协记录/)).toBeInTheDocument();
    // 也能看到「记录外协」按钮
    expect(screen.getByText(/记录外协/)).toBeInTheDocument();
  });

  test('点击「外协记录」模块时，其他模块不再处于 active', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    const itemsTab = getTabItem('合同清单');
    const outsourceTab = getTabItem('外协记录');

    expect(itemsTab).toHaveClass('active');

    fireEvent.click(outsourceTab);

    await waitFor(() => {
      expect(outsourceTab).toHaveClass('active');
    });
    expect(itemsTab).not.toHaveClass('active');
  });
});

describe('场景 6.2 - 必填校验', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) {
        return [{ id: 1, name: '测试合同', contract_amount: 0, status: '进行中', created_at: '2026-01-01' }];
      }
      if (sql.includes('contract_items')) return [];
      if (sql.includes('shipment_items')) return [];
      if (sql.includes('installation_items')) return [];
      if (sql.includes('outsource_orders')) return [];
      return [];
    });
  });

  test('打开外协录入弹窗时，初始保存按钮 disabled（无外协单位、无项目名称）', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    // 切到外协 Tab
    fireEvent.click(screen.getByText('外协记录'));
    // 打开录入弹窗
    fireEvent.click(screen.getByText(/记录外协/));

    // 弹窗打开
    await screen.findByText(/外协录入/);
    const saveBtn = screen.getByRole('button', { name: '保存' });
    expect(saveBtn).toBeDisabled();
  });

  test('仅清空外协单位（保留日期）保存按钮应保持 disabled', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('外协记录'));
    fireEvent.click(screen.getByText(/记录外协/));
    await screen.findByText(/外协录入/);

    // 日期 input 有默认值（new Date().toISOString().slice(0, 10)），
    // 但项目名称为空、且外协单位为空 -> 保存按钮 disabled
    const saveBtn = screen.getByRole('button', { name: '保存' });
    expect(saveBtn).toBeDisabled();

    // 把日期显式清空
    const dateInput = document.querySelector('input[type="date"]');
    fireEvent.change(dateInput, { target: { value: '' } });
    expect(saveBtn).toBeDisabled();
  });

  test('仅清空日期（保留外协单位但无项目名称）保存按钮仍 disabled', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('外协记录'));
    fireEvent.click(screen.getByText(/记录外协/));
    await screen.findByText(/外协录入/);

    // 输入外协单位
    const outsourcerInput = screen.getByPlaceholderText(/单位名称/);
    fireEvent.change(outsourcerInput, { target: { value: 'XX 安装公司' } });

    // 清空日期
    const dateInput = document.querySelector('input[type="date"]');
    fireEvent.change(dateInput, { target: { value: '' } });

    // 项目名称行仍为空（仅有默认空行），保存按钮应 disabled
    const saveBtn = screen.getByRole('button', { name: '保存' });
    expect(saveBtn).toBeDisabled();

    // 不应触发任何 INSERT/UPDATE
    expect(window.api.db.run).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO outsource_orders'),
      expect.anything()
    );
  });
});

describe('场景 6.3 - 记录外协 - 正常流程', () => {
  // 模拟保存后数据库已有该外协订单 + 2 条明细
  const savedOrder = {
    id: 100,
    contract_id: 1,
    outsourcer: 'XX 安装公司',
    order_date: '2026-06-18',
    remark: '',
    total_amount: 1300,
    is_settled: 0,
    created_at: '2026-06-18 10:00:00',
  };
  const savedItems = {
    100: [
      { id: 1, order_id: 100, category: '设备安装费', name: '枪机安装', spec: '', unit: '台', quantity: 5, unit_price: 200, total_price: 1000, remark: '' },
      { id: 2, order_id: 100, category: '安装辅材费', name: '线材', spec: '', unit: '批', quantity: 1, unit_price: 300, total_price: 300, remark: '' },
    ],
  };

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 100 });

    // 用 mutable 状态模拟数据库
    let ordersState = [];

    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM contracts')) {
        return [{ id: 1, name: '测试合同', contract_amount: 0, status: '进行中', created_at: '2026-01-01' }];
      }
      if (sql.includes('contract_items')) return [];
      if (sql.includes('shipment_items')) return [];
      if (sql.includes('installation_items')) return [];
      if (sql.includes('FROM outsource_orders')) {
        return ordersState;
      }
      if (sql.includes('outsource_items WHERE order_id')) {
        return savedItems[params?.[0]] || [];
      }
      return [];
    });

    // mock db.run，把 INSERT 行为反映到内存状态
    const origRun = window.api.db.run.getMockImplementation();
    window.api.db.run.mockImplementation(async (sql, params) => {
      if (sql.includes('INSERT INTO outsource_orders')) {
        const order = {
          id: 100 + ordersState.length,
          contract_id: params[0],
          outsourcer: params[1],
          order_date: params[2],
          remark: params[3],
          total_amount: params[4],
          created_at: new Date().toISOString(),
        };
        ordersState = [order, ...ordersState];
        return { changes: 1, lastInsertRowid: order.id };
      }
      return { changes: 1, lastInsertRowid: 1 };
    });
  });

  test('完整填写外协单：日期 + 外协单位 + 2 行明细，保存后卡片显示 1,300', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    // 1) 切到外协 Tab
    fireEvent.click(screen.getByText('外协记录'));
    await screen.findByText(/暂无外协记录/);

    // 2) 打开录入弹窗
    fireEvent.click(screen.getByText(/记录外协/));
    await screen.findByText(/外协录入/);

    // 3) 填日期「2026-06-18」
    const dateInput = document.querySelector('input[type="date"]');
    fireEvent.change(dateInput, { target: { value: '2026-06-18' } });

    // 4) 填外协单位「XX 安装公司」
    const outsourcerInput = screen.getByPlaceholderText(/单位名称/);
    fireEvent.change(outsourcerInput, { target: { value: 'XX 安装公司' } });

    // 5) 第一行：设备安装费 5×200=1000
    // 项目名称 input 是弹窗中第一个文本输入（按 table 顺序）
    const textInputs = document.querySelectorAll('.modal-content input[type="text"]');
    // [0] 项目名称, [1] 规格, [2] 单位
    fireEvent.change(textInputs[0], { target: { value: '枪机安装' } });
    fireEvent.change(textInputs[2], { target: { value: '台' } });
    // 数量与单价
    const numberInputs = document.querySelectorAll('.modal-content input[type="number"]');
    // [0] 数量, [1] 单价
    fireEvent.change(numberInputs[0], { target: { value: '5' } });
    fireEvent.change(numberInputs[1], { target: { value: '200' } });

    // 6) 添加一行：安装耗材费 1×300=300
    fireEvent.click(screen.getByText(/\+ 添加一行/));

    // 7) 切换第二行的类别为「安装辅材费」（默认就是「设备安装费」）
    // astryx Selector：每行一个 role=combobox 的触发器，选项在浮层 listbox 里
    const selectors = screen.getAllByRole('combobox');
    expect(selectors.length).toBe(2);
    fireEvent.click(selectors[1]);
    const listbox = document.getElementById(selectors[1].getAttribute('aria-controls'));
    expect(listbox).not.toBeNull();
    fireEvent.click(within(listbox).getByRole('option', { name: '安装辅材费' }));

    // 8) 填写第二行
    // 重新查询 inputs（DOM 已变化）- 每行 4 个 text inputs: 项目名称, 规格, 单位, 备注
    const textInputs2 = document.querySelectorAll('.modal-content input[type="text"]');
    // 第二行的项目名称在索引 4
    fireEvent.change(textInputs2[4], { target: { value: '线材' } });
    fireEvent.change(textInputs2[6], { target: { value: '批' } });
    const numberInputs2 = document.querySelectorAll('.modal-content input[type="number"]');
    // 第二行数量在索引 2, 单价在索引 3
    fireEvent.change(numberInputs2[2], { target: { value: '1' } });
    fireEvent.change(numberInputs2[3], { target: { value: '300' } });

    // 9) 保存按钮此时应可用
    const saveBtn = screen.getByRole('button', { name: '保存' });
    expect(saveBtn).not.toBeDisabled();

    // 10) 点击保存
    fireEvent.click(saveBtn);

    // 11) 验证 db.run 被正确调用：INSERT INTO outsource_orders 使用 total_amount = 1300
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO outsource_orders'),
        [1, 'XX 安装公司', '2026-06-18', '', 1300, null]
      );
    });
    // 两条 INSERT INTO outsource_items (now with remark column)
    expect(window.api.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO outsource_items'),
      expect.arrayContaining([100, '设备安装费', '枪机安装', '', '台', 5, 200, 1000])
    );
    expect(window.api.db.run).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO outsource_items'),
      expect.arrayContaining([100, '安装辅材费', '线材', '', '批', 1, 300, 300])
    );

    // 12) 弹窗关闭，外协卡片显示总额 1,300
    await waitFor(() => {
      expect(screen.queryByText(/外协录入/)).not.toBeInTheDocument();
    });
    // 顶部「外协总成本」标签 = 1300
    expect(screen.getByText('1,300')).toBeInTheDocument();
    // 卡片显示「XX 安装公司」
    expect(screen.getByText('XX 安装公司')).toBeInTheDocument();
    // 卡片显示日期
    expect(screen.getByText('2026-06-18')).toBeInTheDocument();
  });

  test('保存后刷新页面，外协总成本仍 = 1300（来自数据库 total_amount 求和）', async () => {
    // 这次直接在 mock 中返回已保存的订单 + 明细
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM contracts')) {
        return [{ id: 1, name: '测试合同', contract_amount: 0, status: '进行中', created_at: '2026-01-01' }];
      }
      if (sql.includes('contract_items')) return [];
      if (sql.includes('shipment_items')) return [];
      if (sql.includes('installation_items')) return [];
      if (sql.includes('FROM outsource_orders')) return [savedOrder];
      if (sql.includes('outsource_items WHERE order_id')) return savedItems[params?.[0]] || [];
      return [];
    });

    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('外协记录'));

    // 等卡片渲染
    await screen.findByText('XX 安装公司');
    // 顶部「外协总成本: 1,300」
    expect(screen.getByText('1,300')).toBeInTheDocument();
    // 卡片显示金额
    expect(screen.getByText(/¥1,300/)).toBeInTheDocument();
    // 外协单位在卡片中显示
    expect(screen.getByText('XX 安装公司')).toBeInTheDocument();
    // 第 5 轮：外协记录列表去掉「明细」列，不再显示项数
    expect(screen.queryByText(/2 项/)).not.toBeInTheDocument();
    // 点击卡片打开详情，验证明细
    fireEvent.click(screen.getByText('XX 安装公司'));
    await screen.findByText(/外协详情/);
    expect(screen.getByText('设备安装费')).toBeInTheDocument();
    expect(screen.getByText('安装辅材费')).toBeInTheDocument();
  });

  test('M-2：点击外协弹窗的关闭按钮可关闭弹窗', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    fireEvent.click(screen.getByText('外协记录'));
    await screen.findByText(/暂无外协记录/);

    // 打开弹窗
    fireEvent.click(screen.getByText(/记录外协/));
    const modalOverlay = await screen.findByText(/外协录入/);
    expect(modalOverlay).toBeInTheDocument();

    // 数据录入弹窗不再支持点击遮罩关闭，改为点击头部 ✕ 按钮
    const closeBtn = document.querySelector('.modal-header button');
    expect(closeBtn).toBeTruthy();
    fireEvent.click(closeBtn);

    // 弹窗应被关闭
    await waitFor(() => {
      expect(document.querySelector('.modal-overlay')).not.toBeInTheDocument();
    });
    // 未提交任何 INSERT
    expect(window.api.db.run).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO outsource_orders'),
      expect.anything()
    );
  });

  test('M-2 补充：点击弹窗内容（modal-content）不会关闭弹窗（stopPropagation）', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    fireEvent.click(screen.getByText('外协记录'));
    await screen.findByText(/暂无外协记录/);
    fireEvent.click(screen.getByText(/记录外协/));
    await screen.findByText(/外协录入/);

    // 点击 modal-content 不应关闭弹窗
    const content = document.querySelector('.modal-content');
    fireEvent.click(content);
    expect(document.querySelector('.modal-overlay')).toBeInTheDocument();
  });
});