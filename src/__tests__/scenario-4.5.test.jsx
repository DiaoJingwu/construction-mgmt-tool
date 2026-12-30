/**
 * @jest-environment jsdom
 *
 * 测试场景 4.5 删除发货单 + 4.6 子表 - 添加/删除行
 *
 * 来源：docs/测试场景与成功标准.md 273-287 行
 *
 * 场景 4.5:
 *   操作:
 *     子步骤 A：对发货卡点删除 → 确认 → 卡片消失；清单项「已发货」回退；Dashboard 发货产值回退
 *     子步骤 B：点删除 → 在 confirm 弹窗点「取消」→ 卡片保留（M-8）
 *   成功判据:
 *     A：级联到 shipment_items 同步删除；清单项「已发货」回退数值 = 被删子项数量之和（S-3）
 *     B：取消生效，卡片与清单项不变
 *
 * 场景 4.6:
 *   操作：整页表单（需求③，原弹窗）内多次添加/删除子表行
 *   预期结果:
 *     - 删除行至少保留 1 行（如果有限制）
 *     - 添加行可成功
 *     - 数量输入支持小数（REAL）
 *   成功判据：行数变化正确；无报错
 */
import React from 'react';
import ModuleNav from '../../jest-module-nav';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import ShipmentFormPage from '../../renderer/pages/forms/ShipmentFormPage';

/**
 * 记录列表改版后：删除入口在列表操作列（详情抽屉只读，没有删除按钮）。
 */
function getDeleteButtonForShipment() {
  const table = screen.getByTestId('shipment-table');
  const row = Array.from(table.querySelectorAll('tbody tr')).find((tr) =>
    tr.textContent.includes('2026-06-15')
  );
  expect(row).toBeTruthy();
  return within(row).getByRole('button', { name: '删除' });
}

/**
 * 删除确认走应用内弹窗（不再是浏览器原生确认框）。
 * confirmChoice 由所在 describe 的 beforeEach 设定：
 *   '确认删除' → 子步骤 A（真删）；'取消' → 子步骤 B（不删）。
 */
let confirmChoice = '确认删除';

async function clickDeleteAndChoose() {
  fireEvent.click(getDeleteButtonForShipment());
  await global.clickConfirmDialog(confirmChoice);
}

// ============= 共享 mock 数据 =============

const mockContract = {
  id: 1,
  name: '测试合同-4.5',
  contract_amount: 3600,
  status: '进行中',
  created_at: '2026-06-22',
};

// 2 条清单项
const mockItems = [
  { id: 1, contract_id: 1, sort_order: 1, category: '监控', name: '200万POE枪机', spec: 'DS-2CD2T47', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, is_supplement: 0, remark: '' },
  { id: 2, contract_id: 1, sort_order: 2, category: '监控', name: '枪机支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 35, total_price: 350, is_supplement: 0, remark: '' },
];

// 1 张发货单，含有 2 个子项（item_id=1 qty=5、item_id=2 qty=10）
const mockShipment1 = {
  id: 100, contract_id: 1, record_date: '2026-06-15', remark: 'FH-001',
  customer_confirmed: 1, created_at: '2026-06-15 10:00',
};

const mockShipmentItems1 = [
  { id: 1001, shipment_id: 100, item_id: 1, quantity: 5, name: '200万POE枪机', spec: 'DS-2CD2T47', unit: '台' },
  { id: 1002, shipment_id: 100, item_id: 2, quantity: 10, name: '枪机支架', spec: 'DS-1212', unit: '个' },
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

// 检查 "200万POE枪机" span 后面是否紧跟 × 5
function assertItemRowHas(itemName, qtyText) {
  const allSpans = document.querySelectorAll('span');
  for (const sp of allSpans) {
    // 只看直接子文本中包含 itemName 的 span
    if (sp.textContent.includes(itemName) && sp.textContent.includes(qtyText)) {
      return true;
    }
  }
  return false;
}

/**
 * 历史记录：旧版 ShipmentsTab.loadData() 用 data.forEach(async ...) 异步填充 itemsMap，
 * setShipmentItems 先于 await 完成被调用 → 卡片子项「名称 ×数量」不渲染（当时记为 Bug D）。
 * 现行实现已改为 for...of + await，明细会正常渲染进设备摘要列，
 * 因此 A.1 / B.3 的断言从「偏差复现（toBe(false)）」翻转为「子项数量确实渲染」。
 */

/**
 * 六表单重设计口径⑨（2026-12-30）：行尾垃圾桶已撤——
 * 删行 = 行前复选框 + 子标题行「批量删除」+ 应用内确认。
 * 下面两个辅助按 1-based 行号勾选并确认删除；行级删除按钮存在性作回归哨兵。
 */
function gridRowCount() {
  return document.querySelectorAll('.pageform-gridwrap tbody td.cell-check').length;
}
function hasRowTrash() {
  return Array.from(document.querySelectorAll('.pageform-gridwrap tbody button'))
    .some((b) => b.getAttribute('aria-label') === '移除该行');
}
function deleteRowsViaBatchDelete(rowNos) {
  rowNos.forEach((n) => {
    fireEvent.click(screen.getByRole('checkbox', { name: `选择第 ${n} 行` }));
  });
  fireEvent.click(screen.getByRole('button', { name: '批量删除' }));
  const dlg = screen.getByText('删除明细行');
  fireEvent.click(within(dlg.closest('.modal-content')).getByRole('button', { name: '删除' }));
}

// ============= 场景 4.5 =============

describe('场景 4.5 删除发货单 - 子步骤 A（确认删除）', () => {
  let currentShipments;
  let currentShippedMap;

  beforeEach(() => {
    currentShipments = [mockShipment1];
    currentShippedMap = { 1: 5, 2: 10 };

    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('SELECT * FROM contract_items')) return mockItems;
      // shipment_items 聚合（已发货）— 必须在 shipment_items si JOIN 之前匹配，
      // 因为 SUM(si.quantity)...GROUP BY si.item_id 也包含 "shipment_items si JOIN"
      if (sql.includes('SUM(si.quantity)') && sql.includes('GROUP BY si.item_id')) {
        return Object.entries(currentShippedMap).map(([k, v]) => ({ item_id: Number(k), total: v }));
      }
      // ShipmentsTab.loadData 明细查询（FROM 与 JOIN 之间有换行，不能用 'si JOIN' 连续串匹配）
      if (sql.includes('FROM shipment_items si') && sql.includes('WHERE si.shipment_id = ?')) {
        const sid = params?.[0];
        if (sid === mockShipment1.id) return [...mockShipmentItems1];
        return [];
      }
      if (sql.includes('shipment_items si JOIN')) {
        const sid = params?.[0];
        if (sid === mockShipment1.id) return [...mockShipmentItems1];
        return [];
      }
      if (sql.includes('SELECT * FROM shipments WHERE')) return currentShipments;
      if (sql.includes('installation_items ii')) return [];
      if (sql.includes('installations ORDER BY')) return [];
      if (sql.includes('outsource_orders')) return [];
      return [];
    });

    window.api.db.run.mockImplementation((sql, params) => {
      if (sql.includes('DELETE FROM shipments WHERE id = ?')) {
        currentShipments = [];
        currentShippedMap = {};
        return { changes: 1, lastInsertRowid: null };
      }
      return { changes: 1, lastInsertRowid: 1 };
    });

    confirmChoice = '确认删除';
  });

  test('A.1 切换到发货 Tab：渲染发货卡片（含子项数量）', async () => {
    renderContractDetail();
    // 切换到发货 Tab
    const shipTab = await screen.findByText(/^发货记录$/);
    fireEvent.click(shipTab);

    // 等待发货卡片渲染（出现日期）
    expect(await screen.findByText('2026-06-15')).toBeInTheDocument();

    // 数据层验证：shipment_items 子项查询被调用（按 shipment_id=100）
    await waitFor(() => {
      const itemQueries = window.api.db.query.mock.calls.filter(
        (c) => c[0] && c[0].includes('shipment_items si') && c[0].includes('shipment_id = ?')
      );
      expect(itemQueries.length).toBeGreaterThan(0);
      // params[0] = 100 (shipment_id)
      expect(itemQueries[0][1]).toEqual([100]);
    });

    // === 子项渲染验证（旧「偏差 toBe(false)」的根因是 mock 分支与 loadData SQL 换行
    // 不再匹配，已补分支；用例本意就是「发货卡片含子项数量」）===
    // 设备摘要列渲染「名称 ×数量」：'200万POE枪机 ×5' / '枪机支架 ×10' 应在 DOM 中
    expect(assertItemRowHas('200万POE枪机', '5')).toBe(true);
    expect(assertItemRowHas('枪机支架', '10')).toBe(true);
  });

  test('A.2 删除按钮弹出应用内确认弹窗（提示文案含「确定删除此发货记录」）', async () => {
    renderContractDetail();
    const shipTab = await screen.findByText(/^发货记录$/);
    fireEvent.click(shipTab);
    await screen.findByText('2026-06-15');

    // Task 7：点列表操作列的「删除」→ 应用内确认弹窗
    fireEvent.click(getDeleteButtonForShipment());

    const box = await global.waitForConfirmDialog();
    expect(box.textContent).toContain('确定删除');
    expect(box.textContent).toContain('发货记录');
  });

  test('A.3 确认后调用 DELETE FROM shipments WHERE id = 100', async () => {
    renderContractDetail();
    const shipTab = await screen.findByText(/^发货记录$/);
    fireEvent.click(shipTab);
    await screen.findByText('2026-06-15');

    await clickDeleteAndChoose();

    await waitFor(() => {
      const calls = window.api.db.run.mock.calls;
      const deleteCall = calls.find(
        (c) => c[0] && c[0].includes('DELETE FROM shipments WHERE id = ?')
      );
      expect(deleteCall).toBeDefined();
      expect(deleteCall[1]).toEqual([100]);
    });
  });

  test('A.4 删除后发货卡片消失', async () => {
    renderContractDetail();
    const shipTab = await screen.findByText(/^发货记录$/);
    fireEvent.click(shipTab);
    await screen.findByText('2026-06-15');

    await clickDeleteAndChoose();

    // 等待卡片消失
    await waitFor(() => {
      expect(screen.queryByText('2026-06-15')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.getByText(/暂无发货记录/)).toBeInTheDocument();
    });
  });

  test('A.5 切回合同清单 Tab：清单项「已发货」回退', async () => {
    renderContractDetail();
    const shipTab = await screen.findByText(/^发货记录$/);
    fireEvent.click(shipTab);
    await screen.findByText('2026-06-15');

    await clickDeleteAndChoose();

    // 等待发货记录清空
    await waitFor(() => {
      expect(screen.queryByText('2026-06-15')).not.toBeInTheDocument();
    });

    // 切回「合同清单」Tab
    const itemsTab = await screen.findByText(/^合同清单$/);
    fireEvent.click(itemsTab);

    await screen.findByText('200万POE枪机');

    // 验证 SUM 聚合已被调用
    const sumCalls = window.api.db.query.mock.calls.filter(
      (c) => c[0] && c[0].includes('SUM(si.quantity)') && c[0].includes('GROUP BY si.item_id')
    );
    expect(sumCalls.length).toBeGreaterThan(0);

    // 当前实现: shippedMap[item.id] || 0 = 0，而 0 是 falsy 显示「-」
    // 删除后：所有清单项已发货 = 0 -> 显示「-」
    const dashes = screen.queryAllByText('-');
    expect(dashes.length).toBeGreaterThanOrEqual(2);
  });

  test('A.6 删除后 onDataChange 触发 ContractDetail 重新查询 shipment_items 聚合', async () => {
    renderContractDetail();
    const shipTab = await screen.findByText(/^发货记录$/);
    fireEvent.click(shipTab);
    await screen.findByText('2026-06-15');

    await clickDeleteAndChoose();

    // onDataChange -> ContractDetail.loadData -> 再次查询 SUM(si.quantity) ...
    await waitFor(() => {
      const sumCalls = window.api.db.query.mock.calls.filter(
        (c) => c[0] && c[0].includes('SUM(si.quantity)') && c[0].includes('GROUP BY si.item_id')
      );
      // 初次加载 + 删除后再加载 => 至少 2 次
      expect(sumCalls.length).toBeGreaterThanOrEqual(2);
    });
  });
});

describe('场景 4.5 删除发货单 - 子步骤 B（取消删除）', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('SELECT * FROM contract_items')) return mockItems;
      // SUM 聚合必须在 shipment_items si JOIN 之前匹配
      if (sql.includes('SUM(si.quantity)') && sql.includes('GROUP BY si.item_id')) {
        return [
          { item_id: 1, total: 5 },
          { item_id: 2, total: 10 },
        ];
      }
      // 明细查询：FROM 与 JOIN 之间有换行（同 A describe 补丁）
      if (sql.includes('FROM shipment_items si') && sql.includes('WHERE si.shipment_id = ?')) {
        const sid = params?.[0];
        if (sid === mockShipment1.id) return [...mockShipmentItems1];
        return [];
      }
      if (sql.includes('shipment_items si JOIN')) {
        const sid = params?.[0];
        if (sid === mockShipment1.id) return [...mockShipmentItems1];
        return [];
      }
      if (sql.includes('SELECT * FROM shipments WHERE')) return [mockShipment1];
      if (sql.includes('installation_items ii')) return [];
      if (sql.includes('installations ORDER BY')) return [];
      if (sql.includes('outsource_orders')) return [];
      return [];
    });
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });

    confirmChoice = '取消';
  });

  test('B.1 取消时应用内确认弹窗出现', async () => {
    renderContractDetail();
    const shipTab = await screen.findByText(/^发货记录$/);
    fireEvent.click(shipTab);
    await screen.findByText('2026-06-15');

    // Task 7：点列表操作列的「删除」→ 应用内确认弹窗
    fireEvent.click(getDeleteButtonForShipment());

    const box = await global.waitForConfirmDialog();
    expect(box.textContent).toContain('确定删除');
  });

  test('B.2 取消时不应调用 DELETE FROM shipments', async () => {
    renderContractDetail();
    const shipTab = await screen.findByText(/^发货记录$/);
    fireEvent.click(shipTab);
    await screen.findByText('2026-06-15');

    const card = screen.getByText('2026-06-15').closest('tr');
    fireEvent.click(card);
    await screen.findByText(/发货详情/);

    await clickDeleteAndChoose();

    await new Promise((r) => setTimeout(r, 50));

    const deleteCalls = window.api.db.run.mock.calls.filter(
      (c) => c[0] && c[0].includes('DELETE FROM shipments')
    );
    expect(deleteCalls.length).toBe(0);
  });

  test('B.3 取消后发货卡片保留', async () => {
    renderContractDetail();
    const shipTab = await screen.findByText(/^发货记录$/);
    fireEvent.click(shipTab);
    await screen.findByText('2026-06-15');

    const card = screen.getByText('2026-06-15').closest('tr');
    fireEvent.click(card);
    await screen.findByText(/发货详情/);

    await clickDeleteAndChoose();

    await new Promise((r) => setTimeout(r, 50));

    // 卡片仍然存在
    await waitFor(() => {
      expect(screen.getAllByText('2026-06-15').length).toBeGreaterThan(0);
    });
    // 不显示「暂无发货记录」
    expect(screen.queryByText(/暂无发货记录/)).not.toBeInTheDocument();
    // 数据层验证：DELETE 没有被调用
    const deleteCalls = window.api.db.run.mock.calls.filter(
      (c) => c[0] && c[0].includes('DELETE FROM shipments')
    );
    expect(deleteCalls.length).toBe(0);

    // === 同 A.1：子项数量已正常渲染进设备摘要列 ===
    expect(assertItemRowHas('200万POE枪机', '5')).toBe(true);
  });

  test('B.4 取消后切回清单 Tab：清单项「已发货」仍为原值（5 / 10）', async () => {
    renderContractDetail();
    const shipTab = await screen.findByText(/^发货记录$/);
    fireEvent.click(shipTab);
    await screen.findByText('2026-06-15');

    const card = screen.getByText('2026-06-15').closest('tr');
    fireEvent.click(card);
    await screen.findByText(/发货详情/);

    await clickDeleteAndChoose();

    await new Promise((r) => setTimeout(r, 50));

    const itemsTab = await screen.findByText(/^合同清单$/);
    fireEvent.click(itemsTab);

    await screen.findByText('200万POE枪机');

    // 表格「已发货」列：item_id=1 -> 5, item_id=2 -> 10
    // td 元素因缩进可能有空白，用正则匹配
    const cells = document.querySelectorAll('td');
    const cellTexts = Array.from(cells).map((c) => c.textContent.trim());
    expect(cellTexts).toContain('5');
    expect(cellTexts).toContain('10');
  });
});

// ============= 场景 4.6 子表 - 添加/删除行 =============

describe('场景 4.6 子表 - 添加/删除行', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();

    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM shipments WHERE')) return [];
      // shipment_items si JOIN ... WHERE si.shipment_id = ?
      if (sql.includes('shipment_items si JOIN')) return [];
      // SUM(si.quantity) ... GROUP BY si.item_id (openSelectItems 调用)
      if (sql.includes('SUM(si.quantity)')) return [];
      return [];
    });

    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 999 });
    confirmChoice = '确认删除';
  });

  /** 每次 openModalWithItems 新建的 onExit spy，供「取消→确定离开」链路断言。 */
  let onExitSpy;

  /**
   * 需求③：发货录入改整页表单 —— 直挂 <ShipmentFormPage/>（新增态）
   * -> 点「从合同清单选择」-> picker 弹窗打开 -> 勾全选 -> 点「确认」
   * -> picker 关闭，整页明细网格带 2 行（来自合同清单项）。
   */
  async function openModalWithItems() {
    onExitSpy = jest.fn();
    render(<ShipmentFormPage contractId={1} items={mockItems} onExit={onExitSpy} />);
    await screen.findByText('发货录入');
    // 点「从合同清单选择」 -> 触发 async openSelectItems
    fireEvent.click(screen.getByRole('button', { name: '从合同清单选择' }));
    // 等待 picker 弹窗「选择合同清单项」
    await screen.findByText(/选择合同清单项/);
    // 默认未勾选：仅勾选 tbody 内的行复选框（跳过 thead 中的全选/全不选复选框，避免反复切换导致全不选）
    const selectorModal = screen.getByText('选择合同清单项').closest('.modal-content');
    const tbody = selectorModal.querySelector('tbody');
    const cbs = tbody.querySelectorAll('input[type="checkbox"]');
    cbs.forEach(cb => fireEvent.click(cb));
    // 点 picker 的「确认」
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    // 等待 picker 关闭 -> 整页明细网格渲染出 2 行
    await waitFor(() => {
      expect(screen.queryByText('选择合同清单项')).toBeNull();
      expect(document.querySelectorAll('.pageform-gridwrap tbody tr').length).toBe(2);
    });
  }

  test('4.6.1 打开弹窗并选择合同清单项后，默认渲染 2 行（与合同清单项数一致）', async () => {
    await openModalWithItems();

    // 表格中包含 2 个清单项
    expect(screen.getByText('200万POE枪机')).toBeInTheDocument();
    expect(screen.getByText('枪机支架')).toBeInTheDocument();

    // 口径⑨：行尾垃圾桶已撤（回归哨兵），行前复选框 + 序号 + 子标题行「批量删除」为唯一删除入口
    expect(hasRowTrash()).toBe(false);
    expect(gridRowCount()).toBe(2);
    expect(screen.getByRole('button', { name: '批量删除' })).toBeDisabled();
  });

  test('4.6.2 勾选第 2 行批量删除（应用内确认）：2 行 -> 1 行，序号自动重排', async () => {
    await openModalWithItems();

    expect(gridRowCount()).toBe(2);
    // 删掉第二行（枪机支架）
    deleteRowsViaBatchDelete([2]);

    await waitFor(() => {
      expect(gridRowCount()).toBe(1);
    });
    // 口径⑥：删除后序号重排（剩余行序号 = 1）
    expect(document.querySelector('.pageform-gridwrap tbody .cell-rownum').textContent).toBe('1');

    expect(screen.getByText('200万POE枪机')).toBeInTheDocument();
    expect(screen.queryByText('枪机支架')).not.toBeInTheDocument();
  });

  test('4.6.3 反复删除行：可删至 0 行（实现无最小行限制）', async () => {
    await openModalWithItems();

    // 第一轮：勾第 1 行 → 批量删除 → 应用内「删除」
    deleteRowsViaBatchDelete([1]);
    await waitFor(() => {
      expect(gridRowCount()).toBe(1);
    });

    // 第二轮：剩 1 行序号已重排为 1，同样删除
    deleteRowsViaBatchDelete([1]);

    // formLines 清空 → 空态行（无 .cell-check）；「批量删除」置灰
    await waitFor(() => {
      expect(gridRowCount()).toBe(0);
    });
    expect(screen.getByRole('button', { name: '批量删除' })).toBeDisabled();
  });

  test('4.6.4 数量输入支持小数（REAL）：输入 3.5 应能保存', async () => {
    await openModalWithItems();

    const numInputs = document.querySelectorAll('.pageform-gridwrap input[type="number"]');
    expect(numInputs.length).toBeGreaterThan(0);

    // 第一行输入 3.5
    fireEvent.change(numInputs[0], { target: { value: '3.5' } });

    expect(numInputs[0].value).toBe('3.5');

    // 保存按钮应可点
    const saveBtn = screen.getByRole('button', { name: '保存' });
    expect(saveBtn).not.toBeDisabled();

    fireEvent.click(saveBtn);

    // 验证 INSERT INTO shipments 被调用
    await waitFor(() => {
      const insertCalls = window.api.db.run.mock.calls.filter(
        (c) => c[0] && c[0].includes('INSERT INTO shipments')
      );
      expect(insertCalls.length).toBeGreaterThan(0);
    });

    // 验证 shipment_items INSERT 中包含 quantity = 3.5
    const itemInsert = window.api.db.run.mock.calls.find(
      (c) => c[0] && c[0].includes('INSERT INTO shipment_items')
    );
    expect(itemInsert).toBeDefined();
    // params = [shipmentId, item_id, quantity]
    expect(itemInsert[1][2]).toBe(3.5);
  });

  test('4.6.5 数量输入支持多位小数（如 1.2345）', async () => {
    await openModalWithItems();

    const numInputs = document.querySelectorAll('.pageform-gridwrap input[type="number"]');
    fireEvent.change(numInputs[0], { target: { value: '1.2345' } });

    expect(numInputs[0].value).toBe('1.2345');

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      const itemInsert = window.api.db.run.mock.calls.find(
        (c) => c[0] && c[0].includes('INSERT INTO shipment_items')
      );
      expect(itemInsert).toBeDefined();
      expect(itemInsert[1][2]).toBe(1.2345);
    });
  });

  test('4.6.6 删除一行后保存：只保留最后 1 行的数据写入', async () => {
    await openModalWithItems();

    // 删掉第二行（口径⑨：复选框 + 批量删除 + 应用内确认）
    expect(gridRowCount()).toBe(2);
    deleteRowsViaBatchDelete([2]);

    await waitFor(() => {
      expect(gridRowCount()).toBe(1);
    });

    // 给第一行输入数量 5
    const numInputs = document.querySelectorAll('.pageform-gridwrap input[type="number"]');
    fireEvent.change(numInputs[0], { target: { value: '5' } });

    // 保存
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      const itemInserts = window.api.db.run.mock.calls.filter(
        (c) => c[0] && c[0].includes('INSERT INTO shipment_items')
      );
      expect(itemInserts.length).toBe(1);
      expect(itemInserts[0][1][2]).toBe(5);
      expect(itemInserts[0][1][1]).toBe(1); // item_id = 1 (200万POE枪机)
    });
  });

  test('4.6.7 渲染/操作无 React 关键错误（无 NaN / 异常 throw）', async () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    await openModalWithItems();

    deleteRowsViaBatchDelete([1]);
    await waitFor(() => {
      expect(gridRowCount()).toBe(1);
    });

    // 需求③等价语义：整页表单无 ✕；已有未保存编辑（勾过明细/删过行）→ 点「取消」先弹「尚未保存」
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await screen.findByText('尚未保存');
    // 「继续编辑」→ 留在表单页
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
    await waitFor(() => {
      expect(screen.queryByText('尚未保存')).not.toBeInTheDocument();
    });
    expect(screen.getByText('发货录入')).toBeInTheDocument();
    // 「确定离开」→ 放弃编辑并触发 onExit
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await screen.findByText('尚未保存');
    fireEvent.click(screen.getByRole('button', { name: '确定离开' }));
    await waitFor(() => {
      expect(onExitSpy).toHaveBeenCalled();
    });

    // 过滤掉 React 在 jsdom 测试中的 act 警告（非关键）
    const allErrors = consoleErrorSpy.mock.calls.map((c) => String(c.join(' ')));
    const meaningfulErrors = allErrors.filter((msg) =>
      !/Warning.*not wrapped in act/i.test(msg) &&
      !/Warning.*ReactDOM.render/i.test(msg) &&
      !/Warning:.*Function components cannot be given refs/i.test(msg)
    );
    expect(meaningfulErrors.length).toBe(0);

    consoleErrorSpy.mockRestore();
  });
});