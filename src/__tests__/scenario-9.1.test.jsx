/**
 * @jest-environment jsdom
 *
 * 场景 9.1：合同金额联动（Dashboard ↔ ContractDetail）
 *   - 前置条件：合同初始金额 0
 *   - 操作：依次：新增清单项 1000 → 修改为 2000 → 删除
 *   - 预期结果：Dashboard 合同金额依次 = 1000 → 2000 → 0
 *   - 成功判据：每次变更后 Dashboard 同步
 *
 * 场景 9.2：进度条联动
 *   - 操作：清单 100×10=1000，发货 50
 *   - 预期结果：发货进度条 = 50%；安装进度条 = 0%
 *   - 成功判据：进度条百分比与实际比例一致
 */
import React from 'react';
import ModuleNav from '../../jest-module-nav';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Dashboard from '../../renderer/pages/Dashboard';
import ContractDetail from '../../renderer/pages/ContractDetail';

function renderDashboard() {
  return render(
    <MemoryRouter>
      <ModuleNav />
      <Dashboard />
    </MemoryRouter>
  );
}

function renderContractDetail(contractId = '1') {
  return render(
    <MemoryRouter initialEntries={[`/contract/${contractId}`]}>
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

// =========================================================================
// 场景 9.1：合同金额联动
// =========================================================================
describe('场景 9.1 - 合同金额联动', () => {
  // 初始金额 0；变更后会变成 1000 → 2000 → 0
  let contractAmount = 0;
  let items = [];
  let nextItemId = 100;
  const contractId = 1;

  function setupMocks() {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) {
        return [{ id: contractId, name: '联动测试项目', contract_amount: contractAmount, status: '进行中', created_at: '2026-06-22' }];
      }
      if (sql.includes('SELECT * FROM contract_items')) {
        return items;
      }
      if (sql.includes('SELECT SUM(total_price)')) {
        return [{ total: contractAmount }];
      }
      if (sql.includes('shipment_items')) return [];
      if (sql.includes('installation_items')) return [];
      if (sql.includes('outsource_orders')) return [];
      if (sql.includes('UNION ALL')) return [];
      return [];
    });

    window.api.db.run.mockImplementation((sql, params) => {
      if (sql.includes('UPDATE contracts')) {
        contractAmount = params[0];
        return { changes: 1, lastInsertRowid: 0 };
      }
      if (sql.includes('INSERT INTO contract_items')) {
        const id = nextItemId++;
        const totalPrice = (params[6] || 0) * (params[7] || 0);
        items = [...items, {
          id,
          contract_id: params[0],
          sort_order: params[1],
          category: params[2] || '',
          name: params[3],
          spec: params[4] || '',
          unit: params[5] || '',
          quantity: params[6] || 0,
          unit_price: params[7] || 0,
          total_price: totalPrice,
          is_supplement: params[9] || 0,
          remark: params[10] || '',
        }];
        // 立即联动：把新行 total_price 加到合同金额
        contractAmount = items.reduce((s, i) => s + i.total_price, 0);
        return { changes: 1, lastInsertRowid: id };
      }
      if (sql.includes('UPDATE contract_items')) {
        // params: [category, name, spec, unit, quantity, unit_price, total_price, remark, is_supplement, id]
        const updatedId = params[9];
        items = items.map(it => it.id === updatedId
          ? { ...it, category: params[0], name: params[1], spec: params[2], unit: params[3], quantity: params[4], unit_price: params[5], total_price: params[6], remark: params[7], is_supplement: params[8] }
          : it);
        contractAmount = items.reduce((s, i) => s + i.total_price, 0);
        return { changes: 1, lastInsertRowid: 0 };
      }
      if (sql.includes('DELETE FROM contract_items')) {
        const id = params[0];
        items = items.filter(it => it.id !== id);
        contractAmount = items.reduce((s, i) => s + i.total_price, 0);
        return { changes: 1, lastInsertRowid: 0 };
      }
      return { changes: 1, lastInsertRowid: 0 };
    });
  }

  beforeEach(() => {
    contractAmount = 0;
    items = [];
    nextItemId = 100;
    setupMocks();
  });

  test('步骤 1：合同初始金额 = 0（Dashboard）', async () => {
    renderDashboard();
    // 等待合同加载
    await screen.findByText('合同金额');
    // 初始 contract_amount = 0, formatCurrency(0) = "0"
    await waitFor(() => {
      expect(screen.getAllByText('0').length).toBeGreaterThan(0);
    });
  });

  test('步骤 2：新增清单项（数量 1 × 单价 1000）→ Dashboard 合同金额 = 1,000', async () => {
    renderContractDetail();
    // 等待合同详情加载
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    // ⑦：点「新增清单项」在表尾开行内编辑行（弹窗已下线）
    const addButtons = await screen.findAllByText(/^新增清单项$/);
    fireEvent.click(addButtons[0]);
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());
    const gi = (field) => document.querySelector(`tr.editing [data-cell-input="${field}"]`);

    // 填名称、数量、单价
    fireEvent.change(gi('name'), { target: { value: '测试设备A' } });
    fireEvent.change(gi('quantity'), { target: { value: '1' } });
    fireEvent.change(gi('unit_price'), { target: { value: '1000' } });

    // 保存
    fireEvent.click(screen.getByText('保存'));

    // 等待 db.run 的 UPDATE contracts（联动发生）
    await waitFor(() => {
      const updateCalls = window.api.db.run.mock.calls.filter(
        (c) => c[0] && c[0].includes('UPDATE contracts SET contract_amount')
      );
      expect(updateCalls.length).toBeGreaterThan(0);
    });

    // 验证最后一次 UPDATE 把 contract_amount 设为了 1000
    const updateCall = window.api.db.run.mock.calls
      .filter((c) => c[0] && c[0].includes('UPDATE contracts SET contract_amount'))
      .pop();
    expect(updateCall[1][0]).toBe(1000);

    // 校验内存模型中 contractAmount 已为 1000
    expect(contractAmount).toBe(1000);
    expect(items.length).toBe(1);
    expect(items[0].total_price).toBe(1000);
  });

  test('步骤 3：把清单项修改为 2×1000=2000 → Dashboard 合同金额 = 2,000', async () => {
    // 预置一个清单项
    items = [{
      id: 100, contract_id: 1, sort_order: 1, category: '监控',
      name: '测试设备A', spec: '', unit: '台', quantity: 1,
      unit_price: 1000, total_price: 1000, is_supplement: 0, remark: '',
    }];
    contractAmount = 1000;

    renderContractDetail();
    expect(await screen.findByText('测试设备A')).toBeInTheDocument();

    // 点击行内「编辑」→ 该行切进行内形态并预填
    const editButtons = await screen.findAllByText('编辑');
    fireEvent.click(editButtons[0]);
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());
    const gi = (field) => document.querySelector(`tr.editing [data-cell-input="${field}"]`);
    expect(gi('name').value).toBe('测试设备A');

    // 修改数量为 2（单价仍为 1000；总价联动 2000）
    fireEvent.change(gi('quantity'), { target: { value: '2' } });
    expect(document.querySelector('tr.editing .ro-total').textContent).toBe('2,000');

    // 保存
    fireEvent.click(screen.getByText('保存'));

    await waitFor(() => {
      const updateCalls = window.api.db.run.mock.calls.filter(
        (c) => c[0] && c[0].includes('UPDATE contracts SET contract_amount')
      );
      expect(updateCalls.length).toBeGreaterThan(0);
    });

    // 验证最后一次 UPDATE 金额 = 2000
    const updateCall = window.api.db.run.mock.calls
      .filter((c) => c[0] && c[0].includes('UPDATE contracts SET contract_amount'))
      .pop();
    expect(updateCall[1][0]).toBe(2000);
    expect(contractAmount).toBe(2000);
    expect(items[0].total_price).toBe(2000);
  });

  test('步骤 4：删除清单项 → Dashboard 合同金额 = 0', async () => {
    // 预置清单项，金额 2000
    items = [{
      id: 100, contract_id: 1, sort_order: 1, category: '监控',
      name: '测试设备A', spec: '', unit: '台', quantity: 2,
      unit_price: 1000, total_price: 2000, is_supplement: 0, remark: '',
    }];
    contractAmount = 2000;
    renderContractDetail();
    expect(await screen.findByText('测试设备A')).toBeInTheDocument();

    // ⑦：行级「删除」下线 —— 勾选未发货行 → 工具栏「批量删除」→ 应用内确认弹窗
    fireEvent.click(screen.getByRole('checkbox', { name: '选择清单项 测试设备A' }));
    fireEvent.click(screen.getByRole('button', { name: /批量删除/ }));
    const confirmDel = await screen.findByRole('button', { name: /^确认删除/ });
    fireEvent.click(confirmDel);

    // 等待 DELETE FROM contract_items
    await waitFor(() => {
      const deleteCalls = window.api.db.run.mock.calls.filter(
        (c) => c[0] && c[0].includes('DELETE FROM contract_items')
      );
      expect(deleteCalls.length).toBeGreaterThan(0);
    });

    // 验证合同金额变为 0
    await waitFor(() => {
      const updateCalls = window.api.db.run.mock.calls.filter(
        (c) => c[0] && c[0].includes('UPDATE contracts SET contract_amount')
      );
      expect(updateCalls.length).toBeGreaterThan(0);
    });
    const lastUpdate = window.api.db.run.mock.calls
      .filter((c) => c[0] && c[0].includes('UPDATE contracts SET contract_amount'))
      .pop();
    expect(lastUpdate[1][0]).toBe(0);
    expect(contractAmount).toBe(0);
    expect(items.length).toBe(0);
  });

  test('端到端：依次执行新增→修改→删除，Dashboard 合同金额依次 = 1000 → 2000 → 0', async () => {
    renderContractDetail();
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    // ---- 新增清单项：1 × 1000 = 1000（⑦ 行内录入）----
    const addButtons1 = await screen.findAllByText(/^新增清单项$/);
    fireEvent.click(addButtons1[0]);
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());
    const gi = (field) => document.querySelector(`tr.editing [data-cell-input="${field}"]`);

    fireEvent.change(gi('name'), { target: { value: '端到端设备' } });
    fireEvent.change(gi('quantity'), { target: { value: '1' } });
    fireEvent.change(gi('unit_price'), { target: { value: '1000' } });
    fireEvent.click(screen.getByText('保存'));

    // 等待首个 UPDATE contracts
    await waitFor(() => {
      const us = window.api.db.run.mock.calls.filter(
        (c) => c[0] && c[0].includes('UPDATE contracts SET contract_amount')
      );
      expect(us.length).toBeGreaterThan(0);
    });
    let lastUs = window.api.db.run.mock.calls
      .filter((c) => c[0] && c[0].includes('UPDATE contracts SET contract_amount'))
      .pop();
    expect(lastUs[1][0]).toBe(1000);
    expect(contractAmount).toBe(1000);

    // ---- 修改清单项：2 × 1000 = 2000 ----
    // 等待列表渲染出「端到端设备」
    expect(await screen.findByText('端到端设备')).toBeInTheDocument();
    const editButtons = await screen.findAllByText('编辑');
    fireEvent.click(editButtons[0]);
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());
    expect(gi('name').value).toBe('端到端设备');
    fireEvent.change(gi('quantity'), { target: { value: '2' } });
    fireEvent.click(screen.getByText('保存'));

    await waitFor(() => {
      const us = window.api.db.run.mock.calls
        .filter((c) => c[0] && c[0].includes('UPDATE contracts SET contract_amount'));
      expect(us.length).toBeGreaterThan(1);
      expect(us[us.length - 1][1][0]).toBe(2000);
    });
    expect(contractAmount).toBe(2000);

    // ---- 删除清单项：2000 → 0（⑦：行级删除下线，走勾选 + 工具栏「批量删除」）----
    expect(await screen.findByText('端到端设备')).toBeInTheDocument();
    // 未发货行复选框可勾选
    const rowBox = screen.getByRole('checkbox', { name: '选择清单项 端到端设备' });
    fireEvent.click(rowBox);
    fireEvent.click(screen.getByRole('button', { name: /批量删除/ }));
    // 批量删除确认弹窗的按钮文案带计数「确认删除 (N)」
    const confirmDel = await screen.findByRole('button', { name: /^确认删除/ });
    fireEvent.click(confirmDel);

    await waitFor(() => {
      const us = window.api.db.run.mock.calls
        .filter((c) => c[0] && c[0].includes('UPDATE contracts SET contract_amount'));
      expect(us.length).toBeGreaterThan(2);
      expect(us[us.length - 1][1][0]).toBe(0);
    });
    expect(contractAmount).toBe(0);
    expect(items.length).toBe(0);
  });
});

// =========================================================================
// 场景 9.2：进度条联动
// =========================================================================
describe('场景 9.2 - 进度条联动', () => {
  const contractId = 1;
  // 清单：100 × 10 = 1000
  const mockItem = {
    id: 1, contract_id: 1, sort_order: 1, category: '监控',
    name: '200万POE枪机', spec: 'DS-2CD', unit: '台',
    quantity: 100, unit_price: 10, total_price: 1000,
    is_supplement: 0, remark: '',
  };
  // 发货：50
  const mockShipped = [{ item_id: 1, total: 50 }];
  // 安装：0
  const mockInstalled = [];

  function setupMocks() {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) {
        return [{ id: contractId, name: '进度联动测试项目', contract_amount: 1000, status: '进行中', created_at: '2026-06-22' }];
      }
      if (sql.includes('SELECT * FROM contract_items')) {
        return [mockItem];
      }
      if (sql.includes('shipment_items') && sql.includes('GROUP BY')) {
        // ContractDetail 内部查询（汇总发货/安装数量）
        return mockShipped;
      }
      if (sql.includes('shipment_items')) {
        // Dashboard 统计查询：sum(qty * unit_price) => 50 * 10 = 500
        return [{ total: 500 }];
      }
      if (sql.includes('installation_items') && sql.includes('GROUP BY')) {
        return mockInstalled;
      }
      if (sql.includes('installation_items')) {
        // Dashboard 统计查询：sum = 0
        return [{ total: 0 }];
      }
      if (sql.includes('outsource_orders')) return [{ total: 0 }];
      if (sql.includes('UNION ALL')) return [];
      if (sql.includes('shipments ORDER BY')) return [];
      if (sql.includes('installations ORDER BY')) return [];
      return [];
    });
  }

  beforeEach(() => {
    setupMocks();
  });

  test('Dashboard 发货进度条宽度 = 50%（500/1000）', async () => {
    renderDashboard();
    // 等待合同名加载
    await screen.findByText('合同金额');

    // 等待发货产值 500 出现
    await waitFor(() => {
      expect(screen.getAllByText('500').length).toBeGreaterThan(0);
    });

    // 进度条文字「发货进度: 500 / 1,000」
    expect(screen.getByText(/发货进度: 500 \/ 1,000/)).toBeInTheDocument();

    // 进度条宽度：500 / 1000 = 50%
    const widths = Array.from(document.querySelectorAll('div[style*="width"]'))
      .map((el) => el.getAttribute('style'))
      .filter((s) => s && s.includes('width:'));
    expect(widths.some((s) => s.includes('width: 50%'))).toBe(true);
  });

  test('Dashboard 安装进度条宽度 = 0%（0/1000）', async () => {
    renderDashboard();
    await screen.findByText('合同金额');

    // 安装产值文字
    await waitFor(() => {
      expect(screen.getByText(/安装进度: 0 \/ 1,000/)).toBeInTheDocument();
    });

    // 安装进度条宽度应为 0%
    const widths = Array.from(document.querySelectorAll('div[style*="width"]'))
      .map((el) => el.getAttribute('style'))
      .filter((s) => s && s.includes('width:'));
    // 至少有一个 width: 0% 元素（安装进度条），以及一个 width: 50% 元素（发货）
    expect(widths.some((s) => s.includes('width: 0%'))).toBe(true);
  });

  test('Dashboard 进度条两端并存：发货 50% + 安装 0% 同时出现', async () => {
    renderDashboard();
    await screen.findByText('合同金额');

    // 同时等待两个进度文字出现
    await waitFor(() => {
      expect(screen.getByText(/发货进度: 500 \/ 1,000/)).toBeInTheDocument();
      expect(screen.getByText(/安装进度: 0 \/ 1,000/)).toBeInTheDocument();
    });

    const widths = Array.from(document.querySelectorAll('div[style*="width"]'))
      .map((el) => el.getAttribute('style'))
      .filter((s) => s && s.includes('width:'));

    const has50 = widths.some((s) => s.includes('width: 50%'));
    const has0 = widths.some((s) => s.includes('width: 0%'));

    expect(has50).toBe(true);
    expect(has0).toBe(true);
  });

  test('ContractDetail 已发货列 = 50（与 Dashboard 发货产值 500 一致：50×10）', async () => {
    renderContractDetail();
    // 等待清单行出现
    await screen.findByText('200万POE枪机');

    // 「已发货」列应显示 50
    expect(screen.getByText('50')).toBeInTheDocument();

    // 合计行的「已发货」产值 = 500 (合同内小计和总计行都包含 500)
    expect(screen.getAllByText('500').length).toBeGreaterThan(0);
  });
});