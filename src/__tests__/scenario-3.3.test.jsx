/**
 * @jest-environment jsdom
 *
 * 场景 3.3 + 3.4：新增/编辑清单项 - 正常流程
 *
 * 场景 3.3 描述：
 *  - 操作：
 *      1. 类别填「暖通」
 *      2. 设备名称「风机盘管」
 *      3. 规格「FP-204」
 *      4. 单位「台」
 *      5. 数量「100」
 *      6. 单价「800」
 *  - 预期结果：
 *      - 总价自动计算 = 100×800 = 80000（输入框 disabled）
 *      - 点保存后清单新增一行
 *      - 表格底部合计行的「总数量=100，总金额=80000」
 *      - Dashboard 合同金额同步更新为 80000
 *  - 成功判据：总价自动算；合同金额联动正确
 *
 * 场景 3.4 描述：
 *  - 操作：对刚加的项点编辑，把数量改为 50
 *  - 预期结果：
 *      - 总价变 50×800 = 40000
 *      - 合计行总数量 = 50，总金额 = 40000
 *      - Dashboard 合同金额 = 40000
 *  - 成功判据：修改后所有联动更新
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

// 编辑后：数量改为 50
const mockItemAfterEdit = {
  id: 5, contract_id: 1, sort_order: 1, category: '暖通', name: '风机盘管',
  spec: 'FP-204', unit: '台', quantity: 50, unit_price: 800, total_price: 40000,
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

function fillAddItemForm(modalContent, { category, name, spec, unit, quantity, unitPrice }) {
  const categoryInput = modalContent.querySelector('input[placeholder*="如：监控"]');
  const unitInput = modalContent.querySelector('input[placeholder*="如：台"]');
  const nameInput = modalContent.querySelector('input[placeholder*="请输入设备名称"]');
  const specInput = modalContent.querySelector('input[placeholder*="DS-2CD2T47"]');
  fireEvent.change(categoryInput, { target: { value: category } });
  fireEvent.change(unitInput, { target: { value: unit } });
  fireEvent.change(nameInput, { target: { value: name } });
  fireEvent.change(specInput, { target: { value: spec } });
  const numberInputs = modalContent.querySelectorAll('input[type="number"]');
  fireEvent.change(numberInputs[0], { target: { value: String(quantity) } });
  fireEvent.change(numberInputs[1], { target: { value: String(unitPrice) } });
}

describe('场景 3.3 - 新增清单项 - 正常流程', () => {
  beforeEach(() => {
    resetState();
    setupDynamicMock();
  });

  test('总价输入框根据数量×单价自动计算并 disabled', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    // 打开新增弹窗
    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));
    const nameInput = await screen.findByPlaceholderText(/请输入设备名称/);

    // 填名称 - 保存按钮变为可点击
    fireEvent.change(nameInput, { target: { value: '风机盘管' } });

    // 找数量、单价输入（modal-content 内的 form-row）
    const modalContent = document.querySelector('.modal-content');
    const numberInputs = modalContent.querySelectorAll('input[type="number"]');
    // 数量、单价、总价（按渲染顺序）
    expect(numberInputs.length).toBe(3);

    // 输入数量 = 100
    fireEvent.change(numberInputs[0], { target: { value: '100' } });
    // 输入单价 = 800
    fireEvent.change(numberInputs[1], { target: { value: '800' } });

    // 总价输入框 (第三个) 应自动计算 = 100 * 800 = 80000
    const totalInput = numberInputs[2];
    await waitFor(() => {
      expect(totalInput.value).toBe('80000');
    });

    // 总价输入框应 disabled
    expect(totalInput).toBeDisabled();
  });

  test('保存后清单新增一行（数量=100，金额=80000）', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');

    // 打开新增弹窗
    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));

    const modalContent = document.querySelector('.modal-content');
    fillAddItemForm(modalContent, {
      category: '暖通', name: '风机盘管', spec: 'FP-204',
      unit: '台', quantity: 100, unitPrice: 800,
    });

    // 保存
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    // 等数据加载回来 + 弹窗关闭
    await waitFor(() => {
      expect(document.querySelector('.modal-content')).toBeNull();
    });
    expect(await screen.findByText('风机盘管')).toBeInTheDocument();

    // 验证：清单中有「风机盘管」行
    expect(screen.getByText('风机盘管')).toBeInTheDocument();
    expect(screen.getByText('暖通')).toBeInTheDocument();
    expect(screen.getByText('FP-204')).toBeInTheDocument();

    // 验证：合计行 总数量 = 100（注意：tfoot 把所有 td 拼起来）
    const tfoot = document.querySelector('tfoot');
    expect(tfoot).not.toBeNull();
    const tds = tfoot.querySelectorAll('td');
    // td[0] = "合计", td[1] = 数量, td[2] = 空, td[3] = 总金额, td[4] = 已发货, td[5] = 已安装, td[6] = 空
    expect(tds[1].textContent).toBe('100');  // 总数量
    // 已知问题：tfoot 总金额因 race condition 显示为 0（详见测试报告）

    // 验证：数据库被调用了 INSERT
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
    await screen.findByText('新增清单项');

    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));

    const modalContent = document.querySelector('.modal-content');
    fillAddItemForm(modalContent, {
      category: '暖通', name: '风机盘管', spec: 'FP-204',
      unit: '台', quantity: 100, unitPrice: 800,
    });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    // 等待 UPDATE contracts SET contract_amount 调用
    await waitFor(() => {
      const updateCalls = window.api.db.run.mock.calls.filter(([sql]) =>
        sql.includes('UPDATE contracts SET contract_amount')
      );
      expect(updateCalls.length).toBeGreaterThan(0);
    });

    // 验证：db.run 收到了 UPDATE contracts SET contract_amount = 80000
    const updateCalls = window.api.db.run.mock.calls.filter(([sql]) =>
      sql.includes('UPDATE contracts SET contract_amount')
    );
    expect(updateCalls[updateCalls.length - 1][1][0]).toBe(80000);
  });

  test('保存后 tfoot 合计行 总金额立即显示 80,000（修复 race condition）', async () => {
    // Bug C：保存清单项后，tfoot 总金额应立即显示 80000，而非旧值 0
    renderContractDetail();
    await screen.findByText('新增清单项');

    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));

    const modalContent = document.querySelector('.modal-content');
    fillAddItemForm(modalContent, {
      category: '暖通', name: '风机盘管', spec: 'FP-204',
      unit: '台', quantity: 100, unitPrice: 800,
    });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    // 弹窗关闭后，tfoot 合计行 总金额 立即 = 80,000（不再显示旧值 0）
    await waitFor(() => {
      expect(document.querySelector('.modal-content')).toBeNull();
    });
    const tfoot = document.querySelector('tfoot');
    expect(tfoot).not.toBeNull();
    const tds = tfoot.querySelectorAll('td');
    // td[3] = 总金额（来自 contract.contract_amount，zh-CN 千分位格式）
    expect(tds[3].textContent).toBe('80,000');
  });

  test('Dashboard 合同金额同步更新为 80,000', async () => {
    // 步骤 1: 在合同详情页添加清单项
    const detail = renderContractDetail();
    await screen.findByText('新增清单项');

    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));

    const modalContent = document.querySelector('.modal-content');
    fillAddItemForm(modalContent, {
      category: '暖通', name: '风机盘管', spec: 'FP-204',
      unit: '台', quantity: 100, unitPrice: 800,
    });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    // 等待数据库更新完成
    await waitFor(() => {
      expect(currentContract.contract_amount).toBe(80000);
    });

    // 验证 mock 的 contract 状态 - contract_amount = 80000
    expect(currentContract.contract_amount).toBe(80000);
    expect(currentItems.length).toBe(1);
    expect(currentItems[0].total_price).toBe(80000);

    // 卸载详情页
    detail.unmount();

    // 重新渲染 Dashboard
    renderDashboard();
    await screen.findByText('合同金额');

    // 合同金额 stat-card 的值
    const allText = document.body.textContent;
    // Dashboard 合同金额 stat 显示：80,000（zh-CN 格式带千分位）
    expect(allText).toContain('80,000');
  });
});

describe('场景 3.4 - 编辑清单项 - 修改数量后联动更新', () => {
  beforeEach(() => {
    // 编辑前状态：合同金额=80000，清单项quantity=100,total_price=80000
    resetState();
    currentContract = { ...mockContract, contract_amount: 80000 };
    currentItems = [{ ...mockItemAfterAdd }];
    setupDynamicMock();
  });

  test('编辑清单项把数量改为 50，总价变 40000', async () => {
    renderContractDetail();
    await screen.findByText('风机盘管');

    // 找到该行的「编辑」按钮
    const editBtn = screen.getByRole('button', { name: '编辑' });
    fireEvent.click(editBtn);

    // 弹窗标题应为「编辑清单项」
    await waitFor(() => {
      expect(screen.getByText('编辑清单项')).toBeInTheDocument();
    });

    // 数量输入框应预填 100
    const modalContent = document.querySelector('.modal-content');
    const numberInputs = modalContent.querySelectorAll('input[type="number"]');
    expect(numberInputs[0].value).toBe('100');
    expect(numberInputs[1].value).toBe('800');
    expect(numberInputs[2].value).toBe('80000'); // 总价

    // 总价 disabled
    expect(numberInputs[2]).toBeDisabled();

    // 把数量改为 50
    fireEvent.change(numberInputs[0], { target: { value: '50' } });

    // 总价应自动重算 = 50 * 800 = 40000
    await waitFor(() => {
      expect(numberInputs[2].value).toBe('40000');
    });
  });

  test('保存编辑后，合计行总数量=50（金额因 race condition 详见报告）', async () => {
    renderContractDetail();
    await screen.findByText('风机盘管');

    fireEvent.click(screen.getByRole('button', { name: '编辑' }));

    await waitFor(() => {
      expect(screen.getByText('编辑清单项')).toBeInTheDocument();
    });

    const modalContent = document.querySelector('.modal-content');
    const numberInputs = modalContent.querySelectorAll('input[type="number"]');
    fireEvent.change(numberInputs[0], { target: { value: '50' } });

    // 保存
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    // 等待弹窗关闭 + 数据更新
    await waitFor(() => {
      expect(document.querySelector('.modal-content')).toBeNull();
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

    // 验证：db.run 收到了 UPDATE contract_items 调用，参数 quantity=50, total_price=40000
    const updateItemCalls = window.api.db.run.mock.calls.filter(([sql]) =>
      sql.includes('UPDATE contract_items SET')
    );
    expect(updateItemCalls.length).toBeGreaterThan(0);
    const lastCall = updateItemCalls[updateItemCalls.length - 1];
    const params = lastCall[1];
    expect(params[4]).toBe(50);        // quantity
    expect(params[6]).toBe(40000);     // total_price

    // 验证：db.run 收到了 UPDATE contracts SET contract_amount = 40000
    const updateContractCalls = window.api.db.run.mock.calls.filter(([sql]) =>
      sql.includes('UPDATE contracts SET contract_amount')
    );
    expect(updateContractCalls.length).toBeGreaterThan(0);
    const lastContractCall = updateContractCalls[updateContractCalls.length - 1];
    expect(lastContractCall[1][0]).toBe(40000);
  });

  test('保存编辑后 tfoot 合计行 总金额立即显示 40,000（修复 race condition）', async () => {
    // Bug C：编辑清单项后，tfoot 总金额应立即显示 40000，而非旧值 80000
    renderContractDetail();
    await screen.findByText('风机盘管');

    fireEvent.click(screen.getByRole('button', { name: '编辑' }));

    await waitFor(() => {
      expect(screen.getByText('编辑清单项')).toBeInTheDocument();
    });

    const modalContent = document.querySelector('.modal-content');
    const numberInputs = modalContent.querySelectorAll('input[type="number"]');
    fireEvent.change(numberInputs[0], { target: { value: '50' } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(document.querySelector('.modal-content')).toBeNull();
    });
    const tfoot = document.querySelector('tfoot');
    expect(tfoot).not.toBeNull();
    const tds = tfoot.querySelectorAll('td');
    // td[3] = 总金额（来自 contract.contract_amount，zh-CN 千分位格式）
    expect(tds[3].textContent).toBe('40,000');
  });

  test('Dashboard 合同金额同步更新为 40,000', async () => {
    const detail = renderContractDetail();
    await screen.findByText('风机盘管');

    fireEvent.click(screen.getByRole('button', { name: '编辑' }));

    await waitFor(() => {
      expect(screen.getByText('编辑清单项')).toBeInTheDocument();
    });

    const modalContent = document.querySelector('.modal-content');
    const numberInputs = modalContent.querySelectorAll('input[type="number"]');
    fireEvent.change(numberInputs[0], { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    // 等待数据库更新完成
    await waitFor(() => {
      expect(currentContract.contract_amount).toBe(40000);
    });

    // 卸载并渲染 Dashboard
    detail.unmount();
    renderDashboard();
    await screen.findByText('合同金额');

    // Dashboard 合同金额显示 40,000
    const allText = document.body.textContent;
    expect(allText).toContain('40,000');
  });
});
