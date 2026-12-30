/**
 * @jest-environment jsdom
 *
 * 场景 12.3 + 12.4 + 12.5：特殊字符 / emoji / 超长字符串（M-4）
 *
 * 场景 12.3：合同名含特殊字符
 *   - 操作：新建合同，名称输入 `O'Brien 项目 "主楼" ; sub\path`
 *   - 预期：合同创建成功；下拉框显示原字符串
 *   - 判据：DB 中无 SQL 报错；名称无截断或转义异常；Dashboard 标题与下拉一致
 *
 * 场景 12.4：设备名含 emoji 与超长字符串
 *   - 操作：新增清单项，名称「风机盘管🔥 FP-204（主楼1-3层）」，规格填 200 字长字符串
 *   - 预期：保存成功；列表完整显示（含 emoji）
 *   - 判据：DB 中字段无损；UI 不截断（除非 CSS 截断属预期）；无 SQL 报错
 *
 * 场景 12.5：单号含 `/` 与特殊分隔符
 *   - 操作：单号输入 `FH/2026/06/A-001`
 *   - 预期：保存成功；卡片显示原单号
 *   - 判据：DB 无报错；显示一致
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Dashboard from '../../renderer/pages/Dashboard';
import AppShell from '../../renderer/components/AppShell';
import ContractDetail from '../../renderer/pages/ContractDetail';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import ShipmentFormPage from '../../renderer/pages/forms/ShipmentFormPage';

// ──────────────────────────────────────────────────────────────────────────────
// 场景 12.3 共享 fixture
// ──────────────────────────────────────────────────────────────────────────────
const SPECIAL_NAME = `O'Brien 项目 "主楼" ; sub\\path`;

// 200 字长字符串（场景 12.4 用）
const LONG_SPEC_200 = 'A'.repeat(50) + 'B'.repeat(50) + 'C'.repeat(50) + 'D'.repeat(50); // 共 200 字符

const EMOJI_NAME = '风机盘管🔥 FP-204（主楼1-3层）';

// 场景 12.5 单号
const SPECIAL_DOC_NO = 'FH/2026/06/A-001';

// 通用 mock 合同 / 清单
const baseContract = {
  id: 1, name: '基础合同', contract_amount: 0, status: '进行中',
  created_at: '2026-06-22 10:00:00',
};
const baseItems = [
  { id: 1, contract_id: 1, sort_order: 1, category: '监控', name: '枪机', spec: 'DS-2CD', unit: '台',
    quantity: 10, unit_price: 100, total_price: 1000, is_supplement: 0, remark: '' },
];

function setupDashboardMocks(contracts = []) {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return contracts;
    if (sql.includes('shipment_items')) return [{ total: 0 }];
    if (sql.includes('installation_items')) return [{ total: 0 }];
    if (sql.includes('outsource_orders')) return [{ total: 0 }];
    if (sql.includes('UNION ALL')) return [];
    return [];
  });
}

function setupContractDetailMocks(extraItems = []) {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  const items = [...baseItems, ...extraItems];
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts WHERE')) return [baseContract];
    if (sql.includes('SELECT * FROM contract_items')) return items;
    if (sql.includes('shipment_items')) return [];
    if (sql.includes('installation_items')) return [];
    return [];
  });
}

function setupShipmentTabMocks(shipments = []) {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) return shipments;
    if (sql.includes('shipment_items si JOIN')) return [];
    if (sql.includes('SUM(si.quantity)')) return [];
    return [];
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// 场景 12.3：合同名含特殊字符
// ──────────────────────────────────────────────────────────────────────────────
describe('场景 12.3 - 合同名含特殊字符', () => {
  test('12.3.1 空状态下点击「新增项目」打开弹窗并接收特殊字符', async () => {
    setupDashboardMocks([]);
    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    );

    // 1) 空状态可见
    expect(await screen.findByText(/暂无项目/)).toBeInTheDocument();

    // 2) 点击「新增项目」按钮（空状态下唯一入口）
    const newBtn = await screen.findByText(/^新增项目$/);
    fireEvent.click(newBtn);

    // 3) 弹窗出现
    const input = await screen.findByPlaceholderText(/项目名称/);
    expect(input).toBeInTheDocument();

    // 4) 输入特殊字符
    fireEvent.change(input, { target: { value: SPECIAL_NAME } });
    expect(input.value).toBe(SPECIAL_NAME);
  });

  test('12.3.2 点击「确定」调用 INSERT INTO contracts 且参数完整无截断', async () => {
    setupDashboardMocks([]);
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 42 });

    render(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    );

    const newBtn = await screen.findByText(/^新增项目$/);
    fireEvent.click(newBtn);

    const input = await screen.findByPlaceholderText(/项目名称/);
    fireEvent.change(input, { target: { value: SPECIAL_NAME } });

    // 点确定
    const confirmBtn = screen.getByText(/^确认$/);
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO contracts'),
        expect.arrayContaining([SPECIAL_NAME])
      );
    });

    // 进一步断言：参数完全一致，长度 = SPECIAL_NAME.length
    const insertCall = window.api.db.run.mock.calls.find(
      (call) => call[0].includes('INSERT INTO contracts')
    );
    expect(insertCall).toBeDefined();
    const paramValue = insertCall[1][0];
    expect(paramValue).toBe(SPECIAL_NAME);
    expect(paramValue.length).toBe(SPECIAL_NAME.length);
    // 不应出现额外转义（来源字符串与目标字符串完全一致）
    expect(paramValue).toContain("'");
    expect(paramValue).toContain('"');
    expect(paramValue).toContain(';');
    expect(paramValue).toContain('\\');
    expect(paramValue).toContain('主楼');
  });

  test('12.3.3 创建后再次加载，Dashboard 下拉框显示原字符串（无截断）', async () => {
    // 第二次进入页面时，DB 中已存在含特殊字符的合同
    setupDashboardMocks([
      { id: 42, name: SPECIAL_NAME, contract_amount: 0, status: '进行中', created_at: '2026-06-22 10:00' },
    ]);

    render(
      <MemoryRouter>
        <AppShell>
          <Dashboard />
        </AppShell>
      </MemoryRouter>
    );

    // 等待下拉框出现
    const select = await screen.findByRole('combobox');
    expect(select).toBeInTheDocument();
    // 下拉框的 option 必须包含完整原字符串
    expect(screen.getByRole('option', { name: SPECIAL_NAME })).toBeInTheDocument();

    // 同时 Dashboard 标题区（如导出按钮标题）若出现，应与下拉一致
    // Dashboard 顶部没有直接渲染合同名字（仅有 select），但确保无报错
    expect(window.api.db.query).toHaveBeenCalled();
  });

  test('12.3.4 特殊字符在第二次 SELECT 返回原字符串（验证 DB↔UI 通路）', async () => {
    // 模拟一个"完整往返"：DB 返回原字符串，Dashboard 正确显示
    const roundTripName = SPECIAL_NAME;
    setupDashboardMocks([
      { id: 42, name: roundTripName, contract_amount: 0, status: '进行中', created_at: '2026-06-22 10:00' },
    ]);

    render(
      <MemoryRouter>
        <AppShell>
          <Dashboard />
        </AppShell>
      </MemoryRouter>
    );

    const select = await screen.findByRole('combobox');
    const options = Array.from(select.querySelectorAll('option'));
    expect(options.length).toBe(1);
    expect(options[0].textContent).toBe(roundTripName);
    expect(options[0].textContent).not.toMatch(/&apos;|&quot;|&amp;|&#39;/);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// 场景 12.4：设备名含 emoji 与超长字符串
// ──────────────────────────────────────────────────────────────────────────────
describe('场景 12.4 - 设备名含 emoji 与超长字符串', () => {
  test('12.4.1 新增清单项：emoji 名称与 200 字规格可写入表单', async () => {
    setupContractDetailMocks();

    render(
      <MemoryRouter initialEntries={[`/contract/1`]}>
        <Routes>
          <Route path="/contract/:id" element={<ContractDetail />} />
        </Routes>
      </MemoryRouter>
    );

    // 等加载完成
    await screen.findByText('枪机');

    // ⑦：打开表尾行内编辑行
    const newBtns = await screen.findAllByText(/新增清单项/);
    fireEvent.click(newBtns[0]);
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());
    const gi = (field) => document.querySelector(`tr.editing [data-cell-input="${field}"]`);

    // 输入设备名称（emoji + 括号中文）
    fireEvent.change(gi('name'), { target: { value: EMOJI_NAME } });
    expect(gi('name').value).toBe(EMOJI_NAME);

    // 输入 200 字规格
    fireEvent.change(gi('spec'), { target: { value: LONG_SPEC_200 } });
    expect(gi('spec').value).toBe(LONG_SPEC_200);
    expect(gi('spec').value.length).toBe(200);
  });

  test('12.4.2 保存时 db.run 收到的参数完整无损（emoji + 200 字）', async () => {
    setupContractDetailMocks();
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 99 });

    render(
      <MemoryRouter initialEntries={[`/contract/1`]}>
        <Routes>
          <Route path="/contract/:id" element={<ContractDetail />} />
        </Routes>
      </MemoryRouter>
    );

    await screen.findByText('枪机');
    const newBtns = await screen.findAllByText(/新增清单项/);
    fireEvent.click(newBtns[0]);
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());
    const gi = (field) => document.querySelector(`tr.editing [data-cell-input="${field}"]`);

    fireEvent.change(gi('name'), { target: { value: EMOJI_NAME } });
    fireEvent.change(gi('spec'), { target: { value: LONG_SPEC_200 } });

    // 点行尾保存
    const saveBtn = screen.getByText(/^保存$/);
    fireEvent.click(saveBtn);

    // 等待 db.run 被调用
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalled();
    });

    // 找到 INSERT INTO contract_items 的调用
    const insertCall = window.api.db.run.mock.calls.find(
      (call) => call[0].includes('INSERT INTO contract_items')
    );
    expect(insertCall).toBeDefined();

    const params = insertCall[1];
    // INSERT 顺序：(contract_id, sort_order, category, name, spec, unit, quantity, unit_price, total_price, is_supplement, remark)
    // name 是第 4 个参数（索引 3），spec 是第 5 个参数（索引 4）
    expect(params[3]).toBe(EMOJI_NAME);
    expect(params[4]).toBe(LONG_SPEC_200);
    expect(params[4].length).toBe(200);

    // emoji 字符完整性：'🔥' 的 UTF-16 代理对应保持不变
    expect(EMOJI_NAME).toContain('🔥');
    expect(params[3]).toContain('🔥');
  });

  test('12.4.3 重新加载后列表中显示完整 emoji 名称与超长规格（DOM textContent）', async () => {
    // 模拟"DB 中已存"的场景：把刚保存的项放进 items
    const savedItem = {
      id: 99, contract_id: 1, sort_order: 2, category: '暖通',
      name: EMOJI_NAME, spec: LONG_SPEC_200, unit: '台',
      quantity: 5, unit_price: 800, total_price: 4000,
      is_supplement: 0, remark: '',
    };
    setupContractDetailMocks([savedItem]);

    render(
      <MemoryRouter initialEntries={[`/contract/1`]}>
        <Routes>
          <Route path="/contract/:id" element={<ContractDetail />} />
        </Routes>
      </MemoryRouter>
    );

    // 等渲染
    await screen.findByText('枪机');

    // 验证 emoji 名称出现在文档中（整串匹配，避免按字符拆段）
    const nameCell = await screen.findByText(EMOJI_NAME);
    expect(nameCell).toBeInTheDocument();
    // 该文本节点的 textContent 与原字符串完全一致
    expect(nameCell.textContent).toBe(EMOJI_NAME);

    // 验证 200 字规格也被完整渲染
    const specCell = screen.getByText(LONG_SPEC_200);
    expect(specCell).toBeInTheDocument();
    expect(specCell.textContent).toBe(LONG_SPEC_200);
    expect(specCell.textContent.length).toBe(200);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// 场景 12.5：单号含 `/` 与特殊分隔符
// ──────────────────────────────────────────────────────────────────────────────
describe('场景 12.5 - 单号含 `/` 与特殊分隔符', () => {
  test('12.5.1 整页发货表单可输入特殊备注（含 /、-）', async () => {
    setupShipmentTabMocks();
    render(<ShipmentFormPage contractId={1} items={baseItems} onExit={() => {}} />);

    // 需求③：发货录入 = 整页表单，挂载即可见
    expect(screen.getByText(/发货录入/)).toBeInTheDocument();

    // 找到「备注」输入框（placeholder = "可选"）
    const docNoInput = screen.getByPlaceholderText(/可选/);
    fireEvent.change(docNoInput, { target: { value: SPECIAL_DOC_NO } });
    expect(docNoInput.value).toBe(SPECIAL_DOC_NO);
  });

  test('12.5.2 保存时 db.run 收到的 remark 参数完整无损', async () => {
    setupShipmentTabMocks();
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 77 });

    render(<ShipmentFormPage contractId={1} items={baseItems} onExit={() => {}} />);

    const docNoInput = screen.getByPlaceholderText(/可选/);
    fireEvent.change(docNoInput, { target: { value: SPECIAL_DOC_NO } });

    // 从合同清单选一项（否则无法保存）
    fireEvent.click(screen.getByRole('button', { name: '从合同清单选择' }));
    // 等待选择器弹窗出现（含「选择合同清单项」标题）
    await screen.findByText(/选择合同清单项/);
    // 默认未勾选：手动勾选第一项
    const selectorModal12 = screen.getByText('选择合同清单项').closest('.modal-content');
    const cbs12 = Array.from(selectorModal12.querySelectorAll('tbody input[type="checkbox"]'));
    if (cbs12.length > 0) fireEvent.click(cbs12[0]);
    // 选择器中的"确定"：使用 getAllByRole 限定为 button
    const confirmBtns = screen.getAllByRole('button', { name: /^确认$/ });
    fireEvent.click(confirmBtns[confirmBtns.length - 1]);

    // 等待弹窗中的「设备名称」行出现（含合同清单项）
    await waitFor(() => {
      const qtyInputs = document.querySelectorAll('input[type="number"]');
      expect(qtyInputs.length).toBeGreaterThanOrEqual(1);
    });

    // 数量输入（取第一个 number input）
    const qtyInputs = document.querySelectorAll('input[type="number"]');
    fireEvent.change(qtyInputs[0], { target: { value: '3' } });

    // 保存
    const saveBtns = screen.getAllByRole('button', { name: /^保存$/ });
    fireEvent.click(saveBtns[saveBtns.length - 1]);

    // 等待 db.run 被调用
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalled();
    });

    // 找到 INSERT INTO shipments 的调用
    const insertCall = window.api.db.run.mock.calls.find(
      (call) => call[0].includes('INSERT INTO shipments')
    );
    expect(insertCall).toBeDefined();

    // INSERT INTO shipments (contract_id, record_date, remark, customer_confirmed, ...)
    const params = insertCall[1];
    expect(params[2]).toBe(SPECIAL_DOC_NO);
    expect(params[2]).toContain('/');
    expect(params[2]).toContain('-');
    // 不应被截断
    expect(params[2].length).toBe(SPECIAL_DOC_NO.length);
  });

  test('12.5.3 卡片显示原单号（无转义字符）', async () => {
    // 模拟"已存"的发货记录，含特殊单号
    const shipment = {
      id: 77, contract_id: 1, record_date: '2026-06-22',
      remark: SPECIAL_DOC_NO, customer_confirmed: 0,
      created_at: '2026-06-22 10:00:00',
    };
    setupShipmentTabMocks([shipment]);

    render(<ShipmentsTab contractId={1} items={baseItems} onDataChange={() => {}} />);

    // 等卡片渲染
    await screen.findByText('2026-06-22');

    // 卡片中应显示完整原单号
    const docNoCell = screen.getByText(SPECIAL_DOC_NO);
    expect(docNoCell).toBeInTheDocument();
    expect(docNoCell.textContent).toBe(SPECIAL_DOC_NO);
    // 不应出现转义后残留的 \/
    expect(docNoCell.textContent).not.toMatch(/\\\//);
    expect(docNoCell.textContent).not.toMatch(/&sol;|&#47;/);
  });
});