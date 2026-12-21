/**
 * @jest-environment jsdom
 *
 * 测试场景 6.4 + 6.5
 *  - 6.4 类别下拉固定值
 *  - 6.5 删除外协单 (A: 确认删除；B: 取消删除)
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import OutsourceTab from '../../renderer/components/OutsourceTab';

describe('场景 6.4 - 类别下拉固定值', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    // 返回空数组以显示空状态, 然后由点击「记录外协」打开模态框
    window.api.db.query.mockReturnValue([]);
  });

  test('打开外协录入弹窗后, 类别下拉包含「设备安装费」「安装辅材费」「其他费用」', () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);

    // 1) 点击「记录外协」打开弹窗
    fireEvent.click(screen.getByText(/记录外协/));

    // 2) 弹窗标题可见
    expect(screen.getByText(/外协录入/)).toBeInTheDocument();

    // 3) 找到表格内每行类别列中的下拉触发器
    //    astryx Selector 的触发器是 role=combobox 的按钮，选项在浮层里
    const categorySelects = screen.getAllByRole('combobox');
    expect(categorySelects.length).toBeGreaterThan(0);

    // 4) 验证每个下拉的浮层选项只有两个
    //    用触发器的 aria-controls 定位它自己的 listbox，再在 listbox 内取 option
    categorySelects.forEach((sel) => {
      fireEvent.click(sel);
      const listbox = document.getElementById(sel.getAttribute('aria-controls'));
      expect(listbox).not.toBeNull();
      const options = within(listbox).getAllByRole('option');
      const optionTexts = options.map(o => o.textContent);
      expect(optionTexts).toEqual(['设备安装费', '安装辅材费', '其他费用']);
    });
  });

  test('添加多行后, 每行的类别下拉选项仍然是三个', () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);

    fireEvent.click(screen.getByText(/记录外协/));

    // 添加两行, 共有三行明细
    fireEvent.click(screen.getByText(/\+ 添加一行/));
    fireEvent.click(screen.getByText(/\+ 添加一行/));

    const categorySelects = screen.getAllByRole('combobox');
    expect(categorySelects.length).toBe(3);

    categorySelects.forEach((sel) => {
      fireEvent.click(sel);
      const listbox = document.getElementById(sel.getAttribute('aria-controls'));
      expect(listbox).not.toBeNull();
      const options = within(listbox).getAllByRole('option');
      expect(options).toHaveLength(3);
      expect(options[0].textContent).toBe('设备安装费');
      expect(options[1].textContent).toBe('安装辅材费');
      expect(options[2].textContent).toBe('其他费用');
    });
  });

  test('渲染层的类别枚举与主进程解析器的枚举一致', () => {
    const { CATEGORIES: MAIN_CATEGORIES } = require('../main/services/outsourceTextParser');

    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    fireEvent.click(screen.getByText(/记录外协/));

    const sel = screen.getAllByRole('combobox')[0];
    fireEvent.click(sel);
    const listbox = document.getElementById(sel.getAttribute('aria-controls'));
    const optionTexts = within(listbox).getAllByRole('option').map((o) => o.textContent);

    expect(optionTexts).toEqual(MAIN_CATEGORIES);
    expect(MAIN_CATEGORIES).toContain('其他费用');
  });
});

describe('场景 6.5 - 删除外协单', () => {
  const mockOrders = [
    { id: 1, contract_id: 1, outsourcer: '华润安装', order_date: '2026-03-01', remark: '', total_amount: 8500, is_settled: 0, created_at: '' },
    { id: 2, contract_id: 1, outsourcer: '宏达施工', order_date: '2026-03-05', remark: '', total_amount: 3000, is_settled: 0, created_at: '' },
  ];

  const mockItems = {
    1: [
      { id: 1, order_id: 1, category: '设备安装费', name: '枪机安装调试', spec: '', unit: '台', quantity: 10, unit_price: 500, total_price: 5000, remark: '' },
      { id: 2, order_id: 1, category: '安装辅材费', name: '电源线', spec: 'RVV2*1.5', unit: '米', quantity: 500, unit_price: 2.9, total_price: 1450, remark: '' },
    ],
    2: [
      { id: 3, order_id: 2, category: '设备安装费', name: '支架安装', spec: '', unit: '套', quantity: 6, unit_price: 500, total_price: 3000, remark: '' },
    ],
  };

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.alert = jest.fn();
  });

  // 子步骤 A: 点删除 -> 确认 -> 卡片消失, 总成本回退
  test('6.5 A: 确认删除后卡片消失, 总成本回退', async () => {
    // 模拟: 第一次拉取返回 2 条, 删除后再次 loadData 返回 1 条
    const ordersAfterDelete = mockOrders.filter(o => o.id !== 1);
    let orderQueryCount = 0;
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('FROM outsource_orders')) {
        orderQueryCount += 1;
        return orderQueryCount === 1 ? mockOrders : ordersAfterDelete;
      }
      if (sql.includes('outsource_items WHERE')) return mockItems[params?.[0]] || [];
      if (sql.includes('SELECT * FROM attachments')) return [];
      return [];
    });
    // run 返回模拟 lastInsertRowid
    window.api.db.run.mockResolvedValue({ changes: 1, lastInsertRowid: 99 });
    window.api.file.deleteFile.mockResolvedValue(true);
    window.api.shell.openPath.mockResolvedValue('');

    const onDataChange = jest.fn();
    render(<OutsourceTab contractId={1} onDataChange={onDataChange} />);

    // 等待两张卡片加载完成
    await screen.findByText('华润安装');
    await screen.findByText('宏达施工');

    // 验证初始总成本 = 8500 + 3000 = 11500
    expect(screen.getByText('11,500')).toBeInTheDocument();

    // 删除入口在列表操作列
    const row = screen.getByText('华润安装').closest('tr');
    const deleteBtn = within(row).getByText('删除');
    fireEvent.click(deleteBtn);

    // 应用内确认弹窗 → 点「确认删除」才真删
    const box = await global.waitForConfirmDialog();
    expect(box.textContent).toContain('确定删除');
    await global.clickConfirmDialog('确认删除');

    // 等待 DELETE SQL 执行
    await waitFor(() => {
      const calls = window.api.db.run.mock.calls;
      const deleteCall = calls.find(c => typeof c[0] === 'string' && c[0].includes('DELETE FROM outsource_orders'));
      expect(deleteCall).toBeDefined();
    });
    const deleteCall = window.api.db.run.mock.calls.find(
      c => typeof c[0] === 'string' && c[0].includes('DELETE FROM outsource_orders')
    );
    expect(deleteCall[1]).toEqual([1]); // orderId === 1

    // 等待 UI 重新渲染 (loadData 完成), 卡片应消失
    await waitFor(() => {
      expect(screen.queryByText('华润安装')).not.toBeInTheDocument();
    });
    expect(screen.getByText('宏达施工')).toBeInTheDocument();

    // 验证总成本回退: 3000 (只剩余 3000)
    await waitFor(() => {
      expect(screen.getByText('3,000')).toBeInTheDocument();
    });

    // 验证 onDataChange 被回调 (父组件联动)
    expect(onDataChange).toHaveBeenCalled();
  });

  // 子步骤 B: 点删除 -> 取消 -> 卡片保留
  test('6.5 B: 在 confirm 弹窗点「取消」后, 卡片保留且不调用 DELETE', async () => {
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('FROM outsource_orders')) return mockOrders;
      if (sql.includes('outsource_items WHERE')) return mockItems[params?.[0]] || [];
      if (sql.includes('SELECT * FROM attachments')) return [];
      return [];
    });
    window.api.db.run.mockResolvedValue({ changes: 1, lastInsertRowid: 99 });
    window.api.file.deleteFile.mockResolvedValue(true);
    window.api.shell.openPath.mockResolvedValue('');

    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);

    await screen.findByText('华润安装');
    await screen.findByText('宏达施工');

    // 验证总成本初始 = 11500
    expect(screen.getByText('11,500')).toBeInTheDocument();

    // 删除入口在列表操作列
    const row = screen.getByText('宏达施工').closest('tr');
    const deleteBtn = within(row).getByText('删除');
    fireEvent.click(deleteBtn);

    // 应用内确认弹窗 → 点「取消」→ 不执行任何 DELETE
    const box = await global.waitForConfirmDialog();
    expect(box.textContent).toContain('确定删除');
    await global.clickConfirmDialog('取消');

    // 点了取消，不应该执行任何 DELETE
    // 给一点时间让任何可能异步操作执行
    await new Promise(r => setTimeout(r, 50));
    const deleteCall = window.api.db.run.mock.calls.find(
      c => typeof c[0] === 'string' && c[0].includes('DELETE FROM outsource_orders')
    );
    expect(deleteCall).toBeUndefined();

    // 两张卡片都还在
    expect(screen.getByText('华润安装')).toBeInTheDocument();
    expect(screen.getByText('宏达施工')).toBeInTheDocument();
    // 总成本依旧 = 11500
    expect(screen.getByText('11,500')).toBeInTheDocument();
  });
});

// =====================================================================
// Bug F 回归测试: loadData 中 for...of 模式
// 根因: 原代码使用 forEach(async) 不 await 内部回调, itemsMap 在子查询完成前就设置
// 期望: 修复后 (改用 for...of), loadData 等待所有子项查询完成再设置 orderItems
// =====================================================================
describe('Bug F 回归 - loadData 必须等待所有子项查询完成', () => {
  const mockOrders = [
    { id: 1, contract_id: 1, outsourcer: '华润安装', order_date: '2026-03-01', remark: '', total_amount: 8500, is_settled: 0, created_at: '' },
    { id: 2, contract_id: 1, outsourcer: '宏达施工', order_date: '2026-03-05', remark: '', total_amount: 3000, is_settled: 0, created_at: '' },
  ];
  const mockItems = {
    1: [
      { id: 1, order_id: 1, category: '设备安装费', name: '枪机安装调试', spec: '', unit: '台', quantity: 10, unit_price: 500, total_price: 5000, remark: '' },
    ],
    2: [
      { id: 2, order_id: 2, category: '设备安装费', name: '支架安装', spec: '', unit: '套', quantity: 6, unit_price: 500, total_price: 3000, remark: '' },
    ],
  };

  // 用真正的 microtask 延迟, 模拟真实异步行为, 暴露 forEach(async) 的 race condition
  const asyncDelay = (value) => new Promise(resolve => setTimeout(() => resolve(value), 5));

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('FROM outsource_orders')) return asyncDelay(mockOrders);
      if (sql.includes('outsource_items WHERE')) return asyncDelay(mockItems[params?.[0]] || []);
      if (sql.includes('SELECT * FROM attachments')) return asyncDelay([]);
      return asyncDelay([]);
    });
  });

  test('F.1 loadData 必须等待所有子项查询完成, 点击卡片可看到明细', async () => {
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);

    // 等待两个外协单都加载完
    await screen.findByText('华润安装');
    await screen.findByText('宏达施工');

    // 点击华润安装卡片打开详情弹窗
    fireEvent.click(screen.getByText('华润安装'));
    await screen.findByText(/外协详情/);

    // 在详情模态框中验证明细项显示（证明 loadData 正确等待了子项查询）
    // 用 findByText 等待：卡片先渲染，明细随子查询完成后再出现
    expect(await screen.findByText('枪机安装调试')).toBeInTheDocument();

    // 关闭抽屉（底部「关闭」按钮）
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));

    // 点击宏达施工卡片
    fireEvent.click(screen.getByText('宏达施工'));
    await screen.findByText(/外协详情/);

    // 验证明细项
    expect(await screen.findByText('支架安装')).toBeInTheDocument();
  });
});
