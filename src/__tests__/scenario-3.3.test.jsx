/**
 * @jest-environment jsdom
 *
 * 场景 3.3 + 3.4：新增/编辑清单项（行内录入）- 正常流程与联动
 *
 * 场景 3.3：
 *  - 操作：点「新增清单项」→ 表尾编辑行逐格填：类别「暖通」/ 名称「风机盘管」/
 *          规格「FP-204」/ 单位「台」/ 数量「100」/ 单价「800」→ 行尾【保存】
 *  - 预期：总价灰底只读自动联动 = 80,000；保存后清单出现新行；
 *          tfoot 总数量=100；合同金额重算 80000；Dashboard 同步
 *
 * 场景 3.4：
 *  - 操作：对刚加的项点行内「编辑」，把数量改为 50 → 保存
 *  - 预期：总价联动 40,000；合计行/合同金额/Dashboard 全部随动
 */
import React from 'react';
import ModuleNav from '../../jest-module-nav';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';
import Dashboard from '../../renderer/pages/Dashboard';

function renderContractDetail(contractId = '1') {
  return render(
    <MemoryRouter initialEntries={[`/contract/${contractId}`]}>
      <ModuleNav />
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
        <Route path="/" element={<Dashboard />} />
      </Routes>
    </MemoryRouter>
  );
}

function renderDashboard() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

// 初始合同：合同金额 = 0（无清单项）
const mockContract = { id: 1, name: '暖通项目测试', contract_amount: 0, status: '进行中' };

// 添加的清单项
const mockItemAfterAdd = {
  id: 5, contract_id: 1, sort_order: 1, category: '暖通', name: '风机盘管',
  spec: 'FP-204', unit: '台', quantity: 100, unit_price: 800, total_price: 80000,
  is_supplement: 0, remark: '',
};

// mock 状态机：动态返回不同的 contract + items
let currentContract = { ...mockContract };
let currentItems = [];

function setupDynamicMock() {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM contracts') && !sql.includes('ORDER BY')) return [currentContract];
    if (sql.includes('SELECT * FROM contract_items')) return currentItems;
    if (sql.includes('shipment_items')) return [];
    if (sql.includes('installation_items')) return [];
    if (sql.includes('SUM(total_price)')) {
      return [{ total: currentItems.reduce((s, i) => s + (i.total_price || 0), 0) }];
    }
    if (sql.includes('SELECT * FROM contracts ORDER BY')) return [currentContract];
    if (sql.includes('SUM(si.quantity')) return [{ total: 0 }];
    if (sql.includes('SUM(ii.quantity')) return [{ total: 0 }];
    if (sql.includes('SUM(total_amount)')) return [{ total: 0 }];
    if (sql.includes('UNION ALL')) return [];
    return [];
  });
  window.api.db.run.mockImplementation((sql, params) => {
    if (sql.includes('INSERT INTO contract_items')) {
      const newItem = {
        ...mockItemAfterAdd,
        ...(params && params.length >= 10 ? {
          contract_id: params[0],
          sort_order: params[1],
          category: params[2],
          name: params[3],
          spec: params[4],
          unit: params[5],
          quantity: params[6],
          unit_price: params[7],
          total_price: params[8],
          is_supplement: params[9],
        } : {}),
      };
      currentItems = [newItem];
      return { changes: 1, lastInsertRowid: 5 };
    }
    if (sql.includes('UPDATE contracts SET contract_amount')) {
      const newAmount = params[0];
      currentContract = { ...currentContract, contract_amount: newAmount };
      return { changes: 1, lastInsertRowid: 1 };
    }
    if (sql.includes('UPDATE contract_items SET')) {
      const updated = {
        ...currentItems[0],
        category: params[0],
        name: params[1],
        spec: params[2],
        unit: params[3],
        quantity: params[4],
        unit_price: params[5],
        total_price: params[6],
        remark: params[7],
        is_supplement: params[8],
      };
      currentItems = [updated];
      return { changes: 1, lastInsertRowid: updated.id };
    }
    return { changes: 1, lastInsertRowid: 1 };
  });
}

function resetState() {
  currentContract = { ...mockContract };
  currentItems = [];
}

function gridInput(field) {
  return document.querySelector(`tr.editing [data-cell-input="${field}"]`);
}

/** 行内编辑行的总价只读格 */
function gridTotalCell() {
  return document.querySelector('tr.editing .ro-total');
}

async function startNewRow() {
  fireEvent.click(await screen.findByRole('button', { name: '新增清单项' }));
  await waitFor(() => expect(gridInput('name')).toBeTruthy());
}

async function fillAddItemRow({ category, name, spec, unit, quantity, unitPrice }) {
  fireEvent.change(gridInput('category'), { target: { value: category } });
  fireEvent.change(gridInput('name'), { target: { value: name } });
  fireEvent.change(gridInput('spec'), { target: { value: spec } });
  fireEvent.change(gridInput('unit'), { target: { value: unit } });
  fireEvent.change(gridInput('quantity'), { target: { value: String(quantity) } });
  fireEvent.change(gridInput('unit_price'), { target: { value: String(unitPrice) } });
}

describe('场景 3.3 - 新增清单项（行内录入）- 正常流程', () => {
  beforeEach(() => {
    resetState();
    setupDynamicMock();
  });

  test('总价格灰底只读，随数量×单价自动联动 = 80,000', async () => {
    renderContractDetail();
    await startNewRow();

    // 总价是只读 div（不是输入框）
    expect(gridTotalCell()).toBeTruthy();
    expect(gridTotalCell().querySelector('input')).toBeNull();

    fireEvent.change(gridInput('quantity'), { target: { value: '100' } });
    fireEvent.change(gridInput('unit_price'), { target: { value: '800' } });

    await waitFor(() => {
      expect(gridTotalCell().textContent).toBe('80,000');
    });
  });

  test('保存后清单新增一行（数量=100，金额=80000）', async () => {
    renderContractDetail();
    await startNewRow();
    await fillAddItemRow({
      category: '暖通', name: '风机盘管', spec: 'FP-204',
      unit: '台', quantity: 100, unitPrice: 800,
    });

    // 保存
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    // 等数据加载回来 + 编辑行收起
    await waitFor(() => {
      expect(document.querySelector('tr.editing')).toBeNull();
    });
    expect(await screen.findByText('风机盘管')).toBeInTheDocument();
    expect(screen.getByText('暖通')).toBeInTheDocument();
    expect(screen.getByText('FP-204')).toBeInTheDocument();

    // 验证：合计行 总数量 = 100
    const tfoot = document.querySelector('tfoot');
    expect(tfoot).not.toBeNull();
    const tds = tfoot.querySelectorAll('td');
    expect(tds[1].textContent).toBe('100');

    // 验证：INSERT 参数完整
    const insertCalls = window.api.db.run.mock.calls.filter(([sql]) =>
      sql.includes('INSERT INTO contract_items')
    );
    expect(insertCalls.length).toBe(1);
    const insertParams = insertCalls[0][1];
    expect(insertParams[3]).toBe('风机盘管');  // name
    expect(insertParams[6]).toBe(100);         // quantity
    expect(insertParams[7]).toBe(800);         // unit_price
    expect(insertParams[8]).toBe(80000);       // total_price
  });

  test('保存后 contract_amount 联动更新为 80000（mock 状态）', async () => {
    renderContractDetail();
    await startNewRow();
    await fillAddItemRow({
      category: '暖通', name: '风机盘管', spec: 'FP-204',
      unit: '台', quantity: 100, unitPrice: 800,
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      const updateCalls = window.api.db.run.mock.calls.filter(([sql]) =>
        sql.includes('UPDATE contracts SET contract_amount')
      );
      expect(updateCalls.length).toBeGreaterThan(0);
    });

    const updateCalls = window.api.db.run.mock.calls.filter(([sql]) =>
      sql.includes('UPDATE contracts SET contract_amount')
    );
    expect(updateCalls[updateCalls.length - 1][1][0]).toBe(80000);
  });

  test('保存后 tfoot 合计行 总金额立即显示 80,000（修复 race condition）', async () => {
    // Bug C：保存清单项后，tfoot 总金额应立即显示 80000，而非旧值 0
    renderContractDetail();
    await startNewRow();
    await fillAddItemRow({
      category: '暖通', name: '风机盘管', spec: 'FP-204',
      unit: '台', quantity: 100, unitPrice: 800,
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    // 编辑行收起后，tfoot 合计行 总金额 立即 = 80,000（不再显示旧值 0）
    await waitFor(() => {
      expect(document.querySelector('tr.editing')).toBeNull();
    });
    const tfoot = document.querySelector('tfoot');
    expect(tfoot).not.toBeNull();
    const tds = tfoot.querySelectorAll('td');
    // td[3] = 总金额（来自 contract.contract_amount，zh-CN 千分位格式）
    expect(tds[3].textContent).toBe('80,000');
  });

  test('Dashboard 合同金额同步更新为 80,000', async () => {
    const detail = renderContractDetail();
    await startNewRow();
    await fillAddItemRow({
      category: '暖通', name: '风机盘管', spec: 'FP-204',
      unit: '台', quantity: 100, unitPrice: 800,
    });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(currentContract.contract_amount).toBe(80000);
    });
    expect(currentItems.length).toBe(1);
    expect(currentItems[0].total_price).toBe(80000);

    detail.unmount();
    renderDashboard();
    await screen.findByText('合同金额');
    const allText = document.body.textContent;
    expect(allText).toContain('80,000');
  });
});

describe('场景 3.4 - 编辑清单项（行内录入）- 修改数量后联动更新', () => {
  beforeEach(() => {
    // 编辑前状态：合同金额=80000，清单项quantity=100,total_price=80000
    resetState();
    currentContract = { ...mockContract, contract_amount: 80000 };
    currentItems = [{ ...mockItemAfterAdd }];
    setupDynamicMock();
  });

  test('点行内「编辑」切进行内形态并预填原值', async () => {
    renderContractDetail();
    await screen.findByText('风机盘管');

    fireEvent.click(screen.getByRole('button', { name: '编辑' }));

    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());
    expect(gridInput('name').value).toBe('风机盘管');
    expect(gridInput('quantity').value).toBe('100');
    expect(gridInput('unit_price').value).toBe('800');
    // 总价联动保持 80,000
    expect(gridTotalCell().textContent).toBe('80,000');

    // 数量改 50 → 总价自动重算 40,000
    fireEvent.change(gridInput('quantity'), { target: { value: '50' } });
    await waitFor(() => {
      expect(gridTotalCell().textContent).toBe('40,000');
    });
  });

  test('保存编辑后，合计行总数量=50', async () => {
    renderContractDetail();
    await screen.findByText('风机盘管');
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    await waitFor(() => expect(gridInput('quantity')).toBeTruthy());
    fireEvent.change(gridInput('quantity'), { target: { value: '50' } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(document.querySelector('tr.editing')).toBeNull();
    });
    await waitFor(() => {
      expect(currentItems[0].quantity).toBe(50);
    });

    // 验证：合计行 总数量=50
    const tfoot = document.querySelector('tfoot');
    expect(tfoot).not.toBeNull();
    const tds = tfoot.querySelectorAll('td');
    expect(tds[1].textContent).toBe('50');

    // 验证：合同金额更新为 40000（mock 状态）
    expect(currentContract.contract_amount).toBe(40000);

    // 验证：UPDATE contract_items 参数 quantity=50, total_price=40000
    const updateItemCalls = window.api.db.run.mock.calls.filter(([sql]) =>
      sql.includes('UPDATE contract_items SET')
    );
    expect(updateItemCalls.length).toBeGreaterThan(0);
    const lastCall = updateItemCalls[updateItemCalls.length - 1];
    const params = lastCall[1];
    expect(params[4]).toBe(50);        // quantity
    expect(params[6]).toBe(40000);     // total_price

    // 验证：UPDATE contracts SET contract_amount = 40000
    const updateContractCalls = window.api.db.run.mock.calls.filter(([sql]) =>
      sql.includes('UPDATE contracts SET contract_amount')
    );
    expect(updateContractCalls.length).toBeGreaterThan(0);
    expect(updateContractCalls[updateContractCalls.length - 1][1][0]).toBe(40000);
  });

  test('保存编辑后 tfoot 合计行 总金额立即显示 40,000（修复 race condition）', async () => {
    renderContractDetail();
    await screen.findByText('风机盘管');
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    await waitFor(() => expect(gridInput('quantity')).toBeTruthy());
    fireEvent.change(gridInput('quantity'), { target: { value: '50' } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(document.querySelector('tr.editing')).toBeNull();
    });
    const tfoot = document.querySelector('tfoot');
    expect(tfoot).not.toBeNull();
    const tds = tfoot.querySelectorAll('td');
    expect(tds[3].textContent).toBe('40,000');
  });

  test('Dashboard 合同金额同步更新为 40,000', async () => {
    const detail = renderContractDetail();
    await screen.findByText('风机盘管');
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    await waitFor(() => expect(gridInput('quantity')).toBeTruthy());
    fireEvent.change(gridInput('quantity'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(currentContract.contract_amount).toBe(40000);
    });

    detail.unmount();
    renderDashboard();
    await screen.findByText('合同金额');
    expect(document.body.textContent).toContain('40,000');
  });
});
